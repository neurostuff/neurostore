from __future__ import annotations

import json
import pathlib
from collections import defaultdict
from functools import lru_cache

import anyio
import connexion
from celery import group
from connexion import request
from marshmallow.exceptions import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import joinedload, load_only, selectinload
from webargs import fields

from neurosynth_compose.asgi_requests import parse_request_data, raise_http_error
from neurosynth_compose.database import commit_session, db

# Imported for dynamic resolution by `view_maker` on *View classes.
from neurosynth_compose.models.analysis import Condition  # noqa: F401
from neurosynth_compose.models.analysis import NeurostoreStudy  # noqa: F401
from neurosynth_compose.models.analysis import NeurovaultFile  # noqa: F401
from neurosynth_compose.models.analysis import (
    MetaAnalysis,
    MetaAnalysisResult,
    NeurostoreAnalysis,
    NeurostoreAnnotation,
    NeurostoreStudyset,
    NeurovaultCollection,
    Project,
    SnapshotAnnotation,
    SnapshotStudyset,
    Specification,
    SpecificationCondition,
    Tag,
)
from neurosynth_compose.models.auth import User
from neurosynth_compose.resources.common import (
    get_current_user,
    is_user_admin,
    make_json_response,
)
from neurosynth_compose.resources.data_views.common import (
    _MISSING,
    _serialize_base_record,
    _serialize_datetime,
    _set_if_present,
)
from neurosynth_compose.resources.data_views.tags_view import (
    _find_tag_by_name,
    _tag_accessible,
)
from neurosynth_compose.resources.resource_services import (
    queue_neurovault_publication,
    ensure_canonical_annotation,
    ensure_canonical_studyset,
    parse_upload_files,
    select_cluster_table_for_specification,
)
from neurosynth_compose.resources.tasks import (
    create_or_update_neurostore_analysis,
    file_upload_neurovault,
)
from neurosynth_compose.resources.view_core import (
    ListView,
    ObjectView,
    listed_clauses,
    view_maker,
)

# Imported for dynamic resolution by `view_maker` on *View classes.
from neurosynth_compose.schemas import MetaAnalysisResultSchema  # noqa: F401
from neurosynth_compose.schemas import MetaAnalysisSchema  # noqa: F401
from neurosynth_compose.schemas import NeurostoreAnnotationSchema  # noqa: F401
from neurosynth_compose.schemas import NeurostoreStudySchema  # noqa: F401
from neurosynth_compose.schemas import NeurostoreStudysetSchema  # noqa: F401
from neurosynth_compose.schemas import NeurovaultCollectionSchema  # noqa: F401
from neurosynth_compose.schemas import NeurovaultFileSchema  # noqa: F401
from neurosynth_compose.schemas.analysis import NV_BASE, get_ns_base


class _PreloadedFile:
    """Sync-compatible wrapper around pre-read multipart file content.

    Starlette UploadFile is async-only; this wrapper materialises the
    content at the async boundary so parse_upload_files can call .save()
    from a worker thread without re-entering the event loop.
    """

    def __init__(self, filename: str, content: bytes) -> None:
        self.filename = filename
        self._content = content

    def save(self, path) -> None:
        """Write the preloaded content to the given path."""
        pathlib.Path(path).write_bytes(self._content)


@lru_cache(maxsize=None)
def _meta_analysis_detail_nested_options():
    return (
        joinedload(MetaAnalysis.specification)
        .load_only(
            Specification.id,
            Specification.created_at,
            Specification.updated_at,
            Specification.user_id,
            Specification.type,
            Specification.estimator,
            Specification.filter,
            Specification.database_studyset,
            Specification.corrector,
        )
        .joinedload(Specification.user)
        .load_only(User.name),
        joinedload(MetaAnalysis.specification)
        .selectinload(Specification.specification_conditions)
        .load_only(
            SpecificationCondition.weight,
            SpecificationCondition.condition_id,
        )
        .selectinload(SpecificationCondition.condition)
        .load_only(
            Condition.id,
            Condition.created_at,
            Condition.updated_at,
            Condition.name,
            Condition.description,
        ),
    )


@lru_cache(maxsize=None)
def _meta_analysis_list_query_options(nested: bool):
    options = [
        load_only(
            MetaAnalysis.id,
            MetaAnalysis.created_at,
            MetaAnalysis.updated_at,
            MetaAnalysis.user_id,
            MetaAnalysis.name,
            MetaAnalysis.description,
            MetaAnalysis.public,
            MetaAnalysis.provenance,
            MetaAnalysis.specification_id,
            MetaAnalysis.project_id,
            MetaAnalysis.run_key,
            MetaAnalysis.neurostore_studyset_id,
            MetaAnalysis.neurostore_annotation_id,
        ),
        joinedload(MetaAnalysis.user).load_only(User.name),
        selectinload(MetaAnalysis.tags).load_only(
            Tag.id,
            Tag.created_at,
            Tag.updated_at,
            Tag.name,
            Tag.group,
            Tag.description,
            Tag.official,
        ),
        selectinload(MetaAnalysis.results).options(
            load_only(
                MetaAnalysisResult.id,
                MetaAnalysisResult.studyset_snapshot_id,
                MetaAnalysisResult.annotation_snapshot_id,
            ),
        ),
        joinedload(MetaAnalysis.neurostore_analysis).load_only(
            NeurostoreAnalysis.id,
            NeurostoreAnalysis.created_at,
            NeurostoreAnalysis.updated_at,
            NeurostoreAnalysis.neurostore_id,
            NeurostoreAnalysis.exception,
            NeurostoreAnalysis.traceback,
            NeurostoreAnalysis.status,
        ),
    ]
    if nested:
        options.extend(_meta_analysis_detail_nested_options())
    return tuple(options)


@lru_cache(maxsize=None)
def _meta_analysis_detail_query_options(nested: bool):
    options = [
        load_only(
            MetaAnalysis.id,
            MetaAnalysis.created_at,
            MetaAnalysis.updated_at,
            MetaAnalysis.user_id,
            MetaAnalysis.name,
            MetaAnalysis.description,
            MetaAnalysis.public,
            MetaAnalysis.provenance,
            MetaAnalysis.specification_id,
            MetaAnalysis.project_id,
            MetaAnalysis.run_key,
            MetaAnalysis.neurostore_studyset_id,
            MetaAnalysis.neurostore_annotation_id,
        ),
        joinedload(MetaAnalysis.user).load_only(User.name),
        selectinload(MetaAnalysis.tags).load_only(
            Tag.id,
            Tag.created_at,
            Tag.updated_at,
            Tag.name,
            Tag.group,
            Tag.description,
            Tag.official,
        ),
        selectinload(MetaAnalysis.results).options(
            load_only(
                MetaAnalysisResult.id,
                MetaAnalysisResult.studyset_snapshot_id,
                MetaAnalysisResult.annotation_snapshot_id,
            ),
        ),
        joinedload(MetaAnalysis.neurostore_analysis).load_only(
            NeurostoreAnalysis.id,
            NeurostoreAnalysis.created_at,
            NeurostoreAnalysis.updated_at,
            NeurostoreAnalysis.neurostore_id,
            NeurostoreAnalysis.exception,
            NeurostoreAnalysis.traceback,
            NeurostoreAnalysis.status,
        ),
    ]
    if nested:
        options.extend(_meta_analysis_detail_nested_options())
    return tuple(options)


@lru_cache(maxsize=None)
def _meta_analysis_result_query_options():
    return (
        joinedload(MetaAnalysisResult.neurovault_collection).selectinload(
            NeurovaultCollection.files
        ),
        joinedload(MetaAnalysisResult.meta_analysis).options(
            joinedload(MetaAnalysis.neurostore_analysis).load_only(
                NeurostoreAnalysis.id,
                NeurostoreAnalysis.created_at,
                NeurostoreAnalysis.updated_at,
                NeurostoreAnalysis.neurostore_id,
                NeurostoreAnalysis.exception,
                NeurostoreAnalysis.traceback,
                NeurostoreAnalysis.status,
            )
        ),
    )


def _serialize_tag(record):
    return {
        "id": getattr(record, "id", None),
        "created_at": _serialize_datetime(getattr(record, "created_at", None)),
        "updated_at": _serialize_datetime(getattr(record, "updated_at", None)),
        "name": getattr(record, "name", None),
        "group": getattr(record, "group", None),
        "description": getattr(record, "description", None),
        "official": getattr(record, "official", None),
    }


def _serialize_neurostore_analysis(record):
    return {
        "created_at": _serialize_datetime(getattr(record, "created_at", None)),
        "updated_at": _serialize_datetime(getattr(record, "updated_at", None)),
        "neurostore_id": getattr(record, "neurostore_id", None),
        "exception": getattr(record, "exception", None),
        "traceback": getattr(record, "traceback", None),
        "status": getattr(record, "status", None),
    }


def _serialize_specification(record):
    if record is None:
        return None

    payload = {
        **_serialize_base_record(record),
        "type": getattr(record, "type", None),
        "estimator": getattr(record, "estimator", None),
        "database_studyset": getattr(record, "database_studyset", None),
        "filter": getattr(record, "filter", None),
        "corrector": getattr(record, "corrector", None),
    }
    _set_if_present(payload, "mask", getattr(record, "mask", _MISSING))
    _set_if_present(payload, "transformer", getattr(record, "transformer", _MISSING))
    _set_if_present(payload, "name", getattr(record, "name", _MISSING))
    _set_if_present(payload, "description", getattr(record, "description", _MISSING))
    _set_if_present(payload, "contrast", getattr(record, "contrast", _MISSING))

    specification_conditions = getattr(record, "specification_conditions", _MISSING)
    if specification_conditions is not _MISSING:
        payload["conditions"] = [
            getattr(getattr(condition, "condition", None), "name", None)
            for condition in specification_conditions
        ]
        payload["weights"] = [
            getattr(condition, "weight", None) for condition in specification_conditions
        ]

    return payload


def _serialize_studyset(record):
    if record is None:
        return None
    neurostore_id = getattr(record, "neurostore_id", None)
    payload = {
        **_serialize_base_record(record),
        "snapshot": getattr(record, "snapshot", None),
        "version": getattr(record, "version", None),
        "annotations": [
            _serialize_snapshot_annotation_summary(annotation)
            for annotation in (getattr(record, "annotations", None) or [])
        ],
    }
    if neurostore_id:
        payload["neurostore_id"] = neurostore_id
        payload["url"] = "/".join([get_ns_base(), "studysets", neurostore_id])
    return payload


def _serialize_snapshot_studyset_summary(record):
    if record is None:
        return None
    return {
        "id": getattr(record, "id", None),
        "md5": getattr(record, "md5", None),
    }


def _serialize_snapshot_annotation_summary(record):
    if record is None:
        return None
    return {
        "id": getattr(record, "id", None),
        "md5": getattr(record, "md5", None),
    }


def _serialize_annotation(record):
    if record is None:
        return None
    neurostore_id = getattr(record, "neurostore_id", None)
    payload = {
        **_serialize_base_record(record),
        "snapshot": getattr(record, "snapshot", None),
        "studyset": getattr(
            getattr(record, "snapshot_studyset", None), "neurostore_id", None
        ),
        "snapshot_studyset": _serialize_snapshot_studyset_summary(
            getattr(record, "snapshot_studyset", None)
        ),
    }
    if neurostore_id:
        payload["neurostore_id"] = neurostore_id
        payload["url"] = "/".join([get_ns_base(), "annotations", neurostore_id])
    return payload


def _serialize_meta_analysis_result_summary(record):
    return getattr(record, "id", None)


def _serialize_snapshots_from_results(results):
    if not results:
        return []
    entries = []
    for result in results:
        ss_id = getattr(result, "studyset_snapshot_id", None)
        ann_id = getattr(result, "annotation_snapshot_id", None)
        if ss_id is None and ann_id is None:
            continue
        entries.append(
            {
                "result_id": getattr(result, "id", None),
                "snapshot_studyset_id": ss_id,
                "snapshot_annotation_id": ann_id,
            }
        )
    return entries


def serialize_meta_analysis(record, *, nested: bool, settings):
    tags = getattr(record, "tags", None)
    results = getattr(record, "results", None)
    specification = getattr(record, "specification", None) if nested else None
    neurostore_studyset_id = getattr(record, "neurostore_studyset_id", None)
    neurostore_annotation_id = getattr(record, "neurostore_annotation_id", None)
    neurostore_analysis = getattr(record, "neurostore_analysis", None)
    neurostore_id = getattr(neurostore_analysis, "neurostore_id", None)

    output = {
        **_serialize_base_record(record),
        "name": getattr(record, "name", None),
        "description": getattr(record, "description", None),
        "public": getattr(record, "public", None),
        "provenance": getattr(record, "provenance", None),
        "tags": (
            None
            if tags is None
            else [
                _serialize_tag(tag) if nested else getattr(tag, "name", None)
                for tag in tags
            ]
        ),
        "specification": (
            _serialize_specification(specification)
            if nested
            else getattr(record, "specification_id", None)
        ),
        "neurostore_analysis": (
            None
            if neurostore_analysis is None
            else _serialize_neurostore_analysis(neurostore_analysis)
        ),
        "project": getattr(record, "project_id", None),
        "run_key": getattr(record, "run_key", None),
        "snapshots": _serialize_snapshots_from_results(results),
        "results": [
            _serialize_meta_analysis_result_summary(result)
            for result in (results or ())
        ],
        "neurostore_url": (
            None
            if not neurostore_id
            else "/".join([get_ns_base(settings), "analyses", neurostore_id])
        ),
    }

    if hasattr(record, "neurostore_studyset_id"):
        output["neurostore_studyset"] = (
            NeurostoreStudysetSchema().dump(
                db.session.get(NeurostoreStudyset, neurostore_studyset_id)
            )
            if nested and neurostore_studyset_id
            else neurostore_studyset_id
        )

    if hasattr(record, "neurostore_annotation_id"):
        output["neurostore_annotation"] = (
            NeurostoreAnnotationSchema().dump(
                db.session.get(NeurostoreAnnotation, neurostore_annotation_id)
            )
            if nested and neurostore_annotation_id
            else neurostore_annotation_id
        )

    return output


def _resolve_meta_neurostore_studyset_id(meta):
    if meta is None:
        return None
    return getattr(meta, "neurostore_studyset_id", None) or getattr(
        getattr(meta, "project", None), "neurostore_studyset_id", None
    )


def _resolve_meta_neurostore_annotation_id(meta):
    if meta is None:
        return None
    return getattr(meta, "neurostore_annotation_id", None) or getattr(
        getattr(meta, "project", None), "neurostore_annotation_id", None
    )


def serialize_meta_analyses(records, *, nested: bool, settings):
    return [
        serialize_meta_analysis(record, nested=nested, settings=settings)
        for record in records
    ]


def _listed_meta_analysis_ids():
    """Ids of the meta-analyses a list shows the current user, or None for all of them."""
    clauses = listed_clauses(MetaAnalysis)
    if not clauses:
        return None
    return select(MetaAnalysis.id).where(*clauses)


def _listed_results(query, result_meta_analysis_id):
    """Keep a list of results to those of listed meta-analyses.

    A result carries its meta-analysis's NeuroVault link, which for an unlisted
    meta-analysis is the only key to its maps, so the lists of results, collections and
    files are as unlisted as the meta-analysis. A result with no meta-analysis has
    nothing to be unlisted by.
    """
    listed = _listed_meta_analysis_ids()
    if listed is None:
        return query
    return query.where(
        result_meta_analysis_id.is_(None) | result_meta_analysis_id.in_(listed)
    )


def serialize_meta_analysis_result(record):
    return MetaAnalysisResultSchema().dump(record)


@view_maker
class MetaAnalysesView(ObjectView, ListView):
    _search_fields = ("name", "description")
    _nested = {
        "neurostore_studyset": "NeurostoreStudysetsView",
        "neurostore_annotation": "NeurostoreAnnotationsView",
        "tags": "TagsView",
        "results": "MetaAnalysisResultsView",
    }

    def load_query(self, args=None):
        args = args or {}
        return select(MetaAnalysis).options(
            *_meta_analysis_list_query_options(bool(args.get("nested")))
        )

    def load_object_query(self, id, args=None):
        args = args or {}
        return (
            select(MetaAnalysis)
            .options(*_meta_analysis_detail_query_options(bool(args.get("nested"))))
            .where(MetaAnalysis.id == id)
        )

    def serialize_record(self, record, args):
        return serialize_meta_analysis(
            record,
            nested=bool(args.get("nested")),
            settings=request.state.settings,
        )

    def serialize_records(self, records, args):
        return serialize_meta_analyses(
            records,
            nested=bool(args.get("nested")),
            settings=request.state.settings,
        )

    @classmethod
    def update_or_create(
        cls,
        data,
        id=None,
        *,
        commit=True,
        user=None,
        record=None,
        flush=True,
    ):
        tags = data.get("tags")
        if isinstance(tags, list):
            current_user = get_current_user()
            data["tags"] = cls._normalize_tags(tags, current_user)
        if id is None:
            project_id = data.get("project_id")
            if project_id:
                project = db.session.execute(
                    select(Project).where(Project.id == project_id)
                ).scalar_one_or_none()
                if project is not None:
                    if "public" not in data:
                        data["public"] = project.public
                    if "neurostore_studyset_id" not in data:
                        data["neurostore_studyset_id"] = project.neurostore_studyset_id
                    if "neurostore_annotation_id" not in data:
                        data["neurostore_annotation_id"] = (
                            project.neurostore_annotation_id
                        )
        record = super().update_or_create(
            data,
            id=id,
            commit=commit,
            user=user,
            record=record,
            flush=flush,
        )
        if id is not None and data.get("public") is True and commit:
            # Published on its own: its unlisted NeuroVault collections follow.
            queue_neurovault_publication([record.id])
        return record

    @staticmethod
    def _normalize_tags(tags, current_user):
        normalized = []
        for tag in tags:
            if isinstance(tag, dict):
                tag_id = tag.get("id")
                tag_name = tag.get("name")
            else:
                tag_id = tag
                tag_name = tag

            tag_record = None
            if tag_id:
                tag_record = (
                    db.session.execute(select(Tag).where(Tag.id == tag_id))
                    .scalars()
                    .first()
                )
                if tag_record and not _tag_accessible(tag_record, current_user):
                    raise_http_error(403, "tag is not accessible to this user")
                if tag_record is None and not tag_name:
                    raise_http_error(404, "tag not found")

            if tag_record is None and tag_name:
                tag_record = _find_tag_by_name(tag_name, current_user)

            if tag_record is not None:
                normalized.append({"id": tag_record.id})
            elif tag_name:
                normalized.append({"name": tag_name})
        return normalized

    def db_validation(self, data):
        meta_analysis = db.session.execute(
            select(MetaAnalysis)
            .options(selectinload(MetaAnalysis.results))
            .where(MetaAnalysis.id == data["id"])
        ).scalar_one_or_none()
        if meta_analysis and meta_analysis.results:
            raise_http_error(
                409, "this meta-analysis already has results and cannot be deleted."
            )

    def post(self):
        try:
            data = parse_request_data(self.__class__._schema, request)
        except ValidationError as exc:
            raise_http_error(
                422, f"input does not conform to specification: {str(exc)}"
            )

        with db.session.no_autoflush:
            record = self.__class__.update_or_create(data, commit=True)
            ns_analysis = NeurostoreAnalysis(
                meta_analysis=record,
                neurostore_study=record.project.neurostore_study,
            )
            db.session.add(ns_analysis)
            commit_session()
        return make_json_response(
            serialize_meta_analysis(
                record,
                nested=False,
                settings=request.state.settings,
            )
        )


@view_maker
class MetaAnalysisResultsView(ObjectView, ListView):
    _nested = {
        "neurovault_collection": "NeurovaultCollectionsView",
        "specification_snapshot": "SpecificationsView",
        "studyset_snapshot_id": "SnapshotStudysetsView",
        "annotation_snapshot_id": "SnapshotAnnotationsView",
    }

    def __init__(self):
        super().__init__()
        self._user_args["meta_analysis_id"] = fields.String(load_default=None)

    def apply_filters(self, query, args):
        query = super().apply_filters(query, args)
        if args.get("meta_analysis_id"):
            query = query.where(
                MetaAnalysisResult.meta_analysis_id == args["meta_analysis_id"]
            )
        return _listed_results(query, MetaAnalysisResult.meta_analysis_id)

    def load_query(self, args=None):
        return select(MetaAnalysisResult).options(
            *_meta_analysis_result_query_options()
        )

    def serialize_record(self, record, args):
        return serialize_meta_analysis_result(record)

    def serialize_records(self, records, args):
        return MetaAnalysisResultSchema(many=True).dump(records)

    def post(self):
        try:
            data = parse_request_data(self.__class__._schema, request)
        except ValidationError as exc:
            raise_http_error(
                422, f"input does not conform to specification: {str(exc)}"
            )

        token_info = connexion.context.request.context.get("token_info", {})
        upload_meta_id = token_info.get("meta_analysis_id")

        with db.session.no_autoflush:
            meta = db.session.execute(
                select(MetaAnalysis).where(MetaAnalysis.id == data["meta_analysis_id"])
            ).scalar_one_or_none()
            if upload_meta_id is not None and meta and meta.id != upload_meta_id:
                raise_http_error(
                    401, "Upload key does not match the target meta-analysis."
                )
            # Extract snapshot payloads/IDs before mutation logic so that
            # downstream `update_or_create` does not create transient
            # Studyset/Annotation objects which would be flushed by the ORM
            # and could violate the unique md5 constraint.
            ss_payload = data.pop("studyset_snapshot", None)
            ann_payload = data.pop("annotation_snapshot", None)
            ss_id_input = data.pop("studyset_snapshot_id_input", None)
            ann_id_input = data.pop("annotation_snapshot_id_input", None)

            canonical_ss = None
            canonical_ann = None

            if meta:
                meta_neurostore_studyset_id = _resolve_meta_neurostore_studyset_id(meta)
                meta_neurostore_annotation_id = _resolve_meta_neurostore_annotation_id(
                    meta
                )
                # If a snapshot ID was provided directly, look up the existing
                # canonical row rather than creating a new one.
                if ss_id_input is not None:
                    canonical_ss = db.session.get(SnapshotStudyset, ss_id_input)
                    if (
                        canonical_ss is not None
                        and getattr(canonical_ss, "neurostore_id", None) is None
                        and meta_neurostore_studyset_id is not None
                    ):
                        canonical_ss = ensure_canonical_studyset(
                            db.session,
                            canonical_ss.snapshot,
                            user_id=meta.user_id,
                            neurostore_id=meta_neurostore_studyset_id,
                            version=getattr(canonical_ss, "version", None),
                        )

                # Unwrap possible Pluck-wrapped payloads produced by
                # Marshmallow `Pluck` fields which may nest the payload
                # under a `snapshot` key.
                if ss_payload is not None and canonical_ss is None:
                    if (
                        isinstance(ss_payload, dict)
                        and "snapshot" in ss_payload
                        and isinstance(ss_payload.get("snapshot"), dict)
                    ):
                        ss_payload = ss_payload.get("snapshot")

                    canonical_ss = ensure_canonical_studyset(
                        db.session,
                        ss_payload,
                        user_id=meta.user_id,
                        neurostore_id=meta_neurostore_studyset_id,
                    )

                if ann_id_input is not None:
                    canonical_ann = db.session.get(SnapshotAnnotation, ann_id_input)
                    if canonical_ann is not None and (
                        (
                            getattr(canonical_ann, "neurostore_id", None) is None
                            and meta_neurostore_annotation_id is not None
                        )
                        or (
                            getattr(canonical_ann, "snapshot_studyset_id", None) is None
                            and canonical_ss is not None
                        )
                    ):
                        canonical_ann = ensure_canonical_annotation(
                            db.session,
                            canonical_ann.snapshot,
                            user_id=meta.user_id,
                            neurostore_id=meta_neurostore_annotation_id,
                            snapshot_studyset_id=(
                                canonical_ss.id if canonical_ss is not None else None
                            ),
                        )

                if ann_payload is not None and canonical_ann is None:
                    if (
                        isinstance(ann_payload, dict)
                        and "snapshot" in ann_payload
                        and isinstance(ann_payload.get("snapshot"), dict)
                    ):
                        ann_payload = ann_payload.get("snapshot")

                    canonical_ann = ensure_canonical_annotation(
                        db.session,
                        ann_payload,
                        user_id=meta.user_id,
                        neurostore_id=meta_neurostore_annotation_id,
                        snapshot_studyset_id=(
                            canonical_ss.id if canonical_ss is not None else None
                        ),
                    )

            # Resolve a current_user for mutation context. Prefer the
            # Connexion-provided token_info (upload-key flow), falling back
            # to the standard current user resolution.
            current_user = None
            try:
                sub = token_info.get("sub")
                if sub:
                    current_user = db.session.execute(
                        select(User).where(User.external_id == sub)
                    ).scalar_one_or_none()
            except Exception:
                current_user = get_current_user()

            record = self.__class__.update_or_create(
                data, commit=True, user=current_user
            )

            # Persist snapshot FKs on the result so the MetaAnalysis can surface
            # an ordered `snapshots` history derived from its results.
            if canonical_ss is not None:
                record.studyset_snapshot_id = canonical_ss.id
            if canonical_ann is not None:
                record.annotation_snapshot_id = canonical_ann.id
            if canonical_ss is not None or canonical_ann is not None:
                db.session.add(record)

            if meta and getattr(meta, "project", None):
                meta.project.draft = False
                db.session.add(meta)
            commit_session()
        return make_json_response(serialize_meta_analysis_result(record))

    async def put(self, id):
        # Read all async request data at the ASGI boundary before dispatching
        # to the synchronous worker thread.  connexion.request proxies are
        # not safe to call from a worker thread without anyio portals; reading
        # everything here avoids that complexity entirely.
        cached_form = connexion.request.scope.get("extensions", {}).get(
            "compose_multipart_form_data"
        )
        if cached_form is not None:
            raw_files = defaultdict(list)
            raw_form = defaultdict(list)
            for key, value in cached_form.multi_items():
                if hasattr(value, "filename"):
                    raw_files[key].append(value)
                else:
                    raw_form[key].append(value)
            form_data = {
                key: values[0] if len(values) == 1 else values
                for key, values in raw_form.items()
            }
        else:
            raw_files = await connexion.request.files()
            form_data = await connexion.request.form()

        preloaded: dict[str, list[_PreloadedFile]] = {}
        for key, file_list in raw_files.items():
            preloaded[key] = []
            for upload_file in file_list:
                content = await upload_file.read()
                preloaded[key].append(_PreloadedFile(upload_file.filename, content))

        if str(connexion.request.content_type).startswith("application/json"):
            try:
                json_body = await connexion.request.json() or {}
            except Exception:
                json_body = {}
        else:
            json_body = {}
        authorization = connexion.request.headers.get("Authorization")
        token_info = connexion.context.request.context.get("token_info", {})
        settings = connexion.request.state.settings
        logger = connexion.request.state.logger
        public_base_url = str(connexion.request.base_url)

        return await anyio.to_thread.run_sync(
            self._put,
            id,
            preloaded,
            form_data,
            json_body,
            authorization,
            token_info,
            settings,
            logger,
            public_base_url,
        )

    def _put(
        self,
        id,
        uploaded_files,
        form_data,
        json_body,
        authorization,
        token_info,
        settings,
        logger,
        public_base_url,
    ):
        upload_meta_id = token_info.get("meta_analysis_id")

        # Lock the result row so concurrent/retried uploads cannot both see no
        # NeuroVault collection and each create a remote one.
        result = db.session.execute(
            select(self._model)
            .where(self._model.id == id)
            .with_for_update(of=self._model)
        ).scalar_one()
        if (
            upload_meta_id is not None
            and result.meta_analysis
            and result.meta_analysis.id != upload_meta_id
        ):
            raise_http_error(401, "Upload key does not match the target meta-analysis.")

        if uploaded_files:
            stat_maps = uploaded_files.get("statistical_maps", [])
            cluster_tables = uploaded_files.get("cluster_tables", [])
            diagnostic_tables = uploaded_files.get("diagnostic_tables", [])
            (
                records,
                stat_map_fnames,
                cluster_table_fnames,
                diagnostic_table_fnames,
            ) = parse_upload_files(
                result,
                stat_maps,
                cluster_tables,
                diagnostic_tables,
                settings=settings,
                logger=logger,
                public_base_url=public_base_url,
            )

            if diagnostic_table_fnames:
                with open(diagnostic_table_fnames[0], "r") as handle:
                    result.diagnostic_table = handle.read()
                records.append(result)

            db.session.add_all(records)
            commit_session()

            if result.meta_analysis.neurostore_analysis:
                ns_analysis = result.meta_analysis.neurostore_analysis
            else:
                ns_analysis = NeurostoreAnalysis(
                    neurostore_study=result.meta_analysis.project.neurostore_study,
                    meta_analysis=result.meta_analysis,
                )
                db.session.add(ns_analysis)
                commit_session()

            upload_tasks = [
                file_upload_neurovault.s(
                    str(path),
                    record.id,
                    settings["NEUROVAULT_ACCESS_TOKEN"],
                )
                for path, record in stat_map_fnames.items()
            ]
            nv_upload_group = group(upload_tasks)
            selected_cluster_table = select_cluster_table_for_specification(
                cluster_table_fnames,
                result.meta_analysis.specification if result.meta_analysis else None,
            )
            neurostore_analysis_upload = create_or_update_neurostore_analysis.si(
                ns_analysis_id=ns_analysis.id,
                cluster_table=(
                    str(selected_cluster_table) if selected_cluster_table else None
                ),
                nv_collection_id=result.neurovault_collection.id,
                access_token=authorization,
                service_settings={
                    key: settings[key]
                    for key in (
                        "AUTH0_BASE_URL",
                        "AUTH0_CLIENT_ID",
                        "AUTH0_CLIENT_SECRET",
                        "AUTH0_API_AUDIENCE",
                        "NEUROSTORE_API_KEY",
                        "NEUROSTORE_API_URL",
                    )
                },
            )
            _ = (nv_upload_group | neurostore_analysis_upload).delay()

            # Eager Celery execution may release this synchronous session before
            # the request continues. Reload the result before accessing relations.
            result = db.session.get(self._model, id)

        # Also allow updating meta-analysis snapshots via PUT body or form fields.
        # json_body and form_data were pre-read at the async boundary in put().
        ss_payload = None
        ann_payload = None
        ss_id_input = None
        ann_id_input = None
        if isinstance(json_body, dict):
            ss_payload = json_body.get("studyset_snapshot")
            ann_payload = json_body.get("annotation_snapshot")
            ss_id_input = json_body.get("studyset_snapshot_id")
            ann_id_input = json_body.get("annotation_snapshot_id")

        def _parse_form_field(key):
            val = form_data.get(key) if form_data else None
            if not val:
                return None
            try:
                return json.loads(val)
            except Exception:
                return None

        if ss_payload is None:
            ss_payload = _parse_form_field("studyset_snapshot")
        if ann_payload is None:
            ann_payload = _parse_form_field("annotation_snapshot")
        if ss_id_input is None:
            ss_id_input = form_data.get("studyset_snapshot_id") if form_data else None
        if ann_id_input is None:
            ann_id_input = (
                form_data.get("annotation_snapshot_id") if form_data else None
            )

        # compose-runner sends these as multipart form fields alongside the
        # files. Multipart cannot express "clear this", so an empty value is
        # treated as absent rather than overwriting what is already stored.
        for attr in ("method_description", "method_references"):
            value = json_body.get(attr) if isinstance(json_body, dict) else None
            if not value and form_data:
                value = form_data.get(attr)
            if value:
                setattr(result, attr, value)

        meta = getattr(result, "meta_analysis", None)
        if meta:
            meta_neurostore_studyset_id = _resolve_meta_neurostore_studyset_id(meta)
            meta_neurostore_annotation_id = _resolve_meta_neurostore_annotation_id(meta)
            canonical_ss = None
            canonical_ann = None

            # ID-reference path: link to an existing snapshot by ID.
            if ss_id_input is not None:
                canonical_ss = db.session.get(SnapshotStudyset, ss_id_input)
                if canonical_ss is not None:
                    if (
                        getattr(canonical_ss, "neurostore_id", None) is None
                        and meta_neurostore_studyset_id is not None
                    ):
                        canonical_ss = ensure_canonical_studyset(
                            db.session,
                            canonical_ss.snapshot,
                            user_id=meta.user_id,
                            neurostore_id=meta_neurostore_studyset_id,
                            version=getattr(canonical_ss, "version", None),
                        )
                    result.studyset_snapshot_id = canonical_ss.id

            # JSON-payload path: create/deduplicate a new snapshot.
            if ss_payload is not None and canonical_ss is None:
                if (
                    isinstance(ss_payload, dict)
                    and "snapshot" in ss_payload
                    and isinstance(ss_payload.get("snapshot"), dict)
                ):
                    ss_payload = ss_payload.get("snapshot")
                canonical_ss = ensure_canonical_studyset(
                    db.session,
                    ss_payload,
                    user_id=meta.user_id,
                    neurostore_id=meta_neurostore_studyset_id,
                )
                if canonical_ss is not None:
                    result.studyset_snapshot_id = canonical_ss.id

            if ann_id_input is not None:
                canonical_ann = db.session.get(SnapshotAnnotation, ann_id_input)
                if canonical_ann is not None:
                    if (
                        getattr(canonical_ann, "neurostore_id", None) is None
                        and meta_neurostore_annotation_id is not None
                    ) or (
                        getattr(canonical_ann, "snapshot_studyset_id", None) is None
                        and canonical_ss is not None
                    ):
                        canonical_ann = ensure_canonical_annotation(
                            db.session,
                            canonical_ann.snapshot,
                            user_id=meta.user_id,
                            neurostore_id=meta_neurostore_annotation_id,
                            snapshot_studyset_id=(
                                canonical_ss.id if canonical_ss is not None else None
                            ),
                        )
                    result.annotation_snapshot_id = canonical_ann.id

            if ann_payload is not None and canonical_ann is None:
                if (
                    isinstance(ann_payload, dict)
                    and "snapshot" in ann_payload
                    and isinstance(ann_payload.get("snapshot"), dict)
                ):
                    ann_payload = ann_payload.get("snapshot")
                canonical_ann = ensure_canonical_annotation(
                    db.session,
                    ann_payload,
                    user_id=meta.user_id,
                    neurostore_id=meta_neurostore_annotation_id,
                    snapshot_studyset_id=(
                        canonical_ss.id if canonical_ss is not None else None
                    ),
                )
                if canonical_ann is not None:
                    result.annotation_snapshot_id = canonical_ann.id

        db.session.add(result)
        commit_session()

        return make_json_response(serialize_meta_analysis_result(result))


def _upload_key_meta_analysis_id():
    """The meta-analysis an upload key is bound to, or None for a user's own token."""
    try:
        token_info = connexion.context.request.context.get("token_info") or {}
    except Exception:  # noqa: BLE001 - outside a request there is no upload key
        return None
    return token_info.get("meta_analysis_id")


def _ensure_can_write_neurovault_collection(collection, user):
    """Refuse a change to a NeuroVault collection, or to its files, unless it is the
    caller's.

    NeurovaultCollection and NeurovaultFile have no owner of their own: they belong to
    the meta-analysis of the result the collection holds. Every collection is made under
    Compose's one NeuroVault account, so an unlisted collection's private token is the
    only key to its maps, and a file in it is served with that token. Whoever may attach
    a file to a collection, or move one into it, would get the token back.
    """
    if collection is None:
        return
    result = collection.result
    meta_analysis = result.meta_analysis if result is not None else None
    if meta_analysis is None:
        # Nothing owns it. A private one is reachable only through its meta-analysis, so
        # an orphaned private collection is left to admins.
        if collection.private_token and not is_user_admin(user):
            raise_http_error(
                403, "Only an admin can change this NeuroVault collection."
            )
        return
    upload_meta_id = _upload_key_meta_analysis_id()
    if upload_meta_id is not None and upload_meta_id != meta_analysis.id:
        raise_http_error(401, "Upload key does not match the target meta-analysis.")
    if user is None:
        raise_http_error(401, "user authentication required")
    if meta_analysis.user_id == user.external_id or is_user_admin(user):
        return
    raise_http_error(
        403,
        (
            "You do not have permission to modify this NeuroVault record. "
            "You must own its meta-analysis or be an admin."
        ),
    )


def _collection_by_neurovault_id(collection_id):
    try:
        collection_id = int(collection_id)
    except (TypeError, ValueError):
        return None
    return db.session.execute(
        select(NeurovaultCollection).where(
            NeurovaultCollection.collection_id == collection_id
        )
    ).scalar_one_or_none()


def _existing_record(model, data, id, record):
    if record is not None:
        return record
    record_id = id or (data.get("id") if isinstance(data, dict) else data)
    return db.session.get(model, record_id) if record_id else None


def _without_orphaned_private_collections(query):
    """A private collection with no meta-analysis has nothing to be listed by."""
    return query.where(
        MetaAnalysisResult.meta_analysis_id.isnot(None)
        | NeurovaultCollection.private_token.is_(None)
    )


@view_maker
class NeurovaultCollectionsView(ObjectView, ListView):
    _nested = {"files": "NeurovaultFilesView"}

    @classmethod
    def update_or_create(cls, data, id=None, *, user=None, record=None, **kwargs):
        caller = user or get_current_user()
        _ensure_can_write_neurovault_collection(
            _existing_record(NeurovaultCollection, data, id, record), caller
        )
        return super().update_or_create(data, id, user=user, record=record, **kwargs)

    def apply_filters(self, query, args):
        query = super().apply_filters(query, args)
        if _listed_meta_analysis_ids() is None:
            return query
        return _without_orphaned_private_collections(
            _listed_results(
                query.outerjoin(
                    MetaAnalysisResult,
                    MetaAnalysisResult.id == NeurovaultCollection.result_id,
                ),
                MetaAnalysisResult.meta_analysis_id,
            )
        )


@view_maker
class NeurovaultFilesView(ObjectView, ListView):
    @classmethod
    def update_or_create(cls, data, id=None, *, user=None, record=None, **kwargs):
        # Check both the collection a file is in and the one it is being put in, before
        # anything is saved: the response would carry the target's private token.
        caller = user or get_current_user()
        existing = _existing_record(NeurovaultFile, data, id, record)
        if existing is not None:
            _ensure_can_write_neurovault_collection(
                existing.neurovault_collection, caller
            )
        target_id = data.get("collection_id") if isinstance(data, dict) else None
        if target_id is not None:
            target = _collection_by_neurovault_id(target_id)
            if existing is None or target is not existing.neurovault_collection:
                _ensure_can_write_neurovault_collection(target, caller)
        return super().update_or_create(data, id, user=user, record=record, **kwargs)

    def apply_filters(self, query, args):
        query = super().apply_filters(query, args)
        if _listed_meta_analysis_ids() is None:
            return query
        return _without_orphaned_private_collections(
            _listed_results(
                query.outerjoin(
                    NeurovaultCollection,
                    NeurovaultCollection.collection_id == NeurovaultFile.collection_id,
                ).outerjoin(
                    MetaAnalysisResult,
                    MetaAnalysisResult.id == NeurovaultCollection.result_id,
                ),
                MetaAnalysisResult.meta_analysis_id,
            )
        )

    def _with_private_links(self, files):
        """An unlisted collection's images are served at /images/<token>-<image id>."""
        ids = {f.get("collection_id") for f in files if f.get("collection_id")}
        if not ids:
            return files
        tokens = dict(
            db.session.execute(
                select(
                    NeurovaultCollection.collection_id,
                    NeurovaultCollection.private_token,
                ).where(
                    NeurovaultCollection.collection_id.in_([int(i) for i in ids]),
                    NeurovaultCollection.private_token.isnot(None),
                    NeurovaultCollection.private.is_(True),
                )
            ).all()
        )
        for file in files:
            token = tokens.get(int(file["collection_id"])) if file.get("collection_id") else None
            if token and file.get("image_id"):
                file["url"] = "/".join(
                    [NV_BASE, "images", f"{token}-{file['image_id']}"]
                )
        return files

    def serialize_record(self, record, args):
        return self._with_private_links([super().serialize_record(record, args)])[0]

    def serialize_records(self, records, args):
        return self._with_private_links(super().serialize_records(records, args))


@view_maker
class NeurostoreStudiesView(ObjectView, ListView):
    pass
