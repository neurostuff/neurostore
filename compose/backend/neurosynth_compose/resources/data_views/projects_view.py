from __future__ import annotations

from functools import lru_cache

from connexion import request
from marshmallow.exceptions import ValidationError
from sqlalchemy import func, select, update
from sqlalchemy.orm import joinedload, load_only, selectinload
from webargs import fields

from neurosynth_compose.asgi_requests import (
    parse_request_data,
    raise_http_error,
    read_json,
)
from neurosynth_compose.curation import store as curation_store
from neurosynth_compose.database import commit_session, db
from neurosynth_compose.owners import owner_id
from neurosynth_compose.models.analysis import (
    MetaAnalysis,
    NeurostoreAnnotation,
    NeurostoreStudy,
    NeurostoreStudyset,
    Project,
    Tag,
    project_tags,
)
from neurosynth_compose.models.auth import User
from neurosynth_compose.resources.common import get_current_user, make_json_response
from neurosynth_compose.resources.data_views.common import _serialize_datetime
from neurosynth_compose.resources.data_views.tags_view import (
    _find_tag_by_name,
    _tag_accessible,
)
from neurosynth_compose.resources.project_cloning import ProjectCloneService
from neurosynth_compose.resources.resource_services import (
    create_or_update_neurostore_study,
)
from neurosynth_compose.resources.view_core import ListView, ObjectView, view_maker

# Imported for dynamic resolution by `view_maker` on `ProjectsView`.
from neurosynth_compose.schemas import ProjectSchema  # noqa: F401
from neurosynth_compose.schemas.analysis import get_ns_base

_TAG_NAMES_UNSET = object()
#: The project's fields its Neurostore meta study copies.
_STUDY_FIELDS = ("name", "description", "public")


def _sync_neurostore_study(record):
    """Copy a project's name, description and privacy to its Neurostore meta study."""
    ns_study = record.neurostore_study
    if ns_study is None or not ns_study.neurostore_id:
        return
    create_or_update_neurostore_study(
        ns_study,
        settings=request.state.settings,
        access_token=request.headers.get("Authorization"),
    )
    db.session.add(ns_study)
    commit_session()


#: The provenance sections the frontend reads without checking they exist.
_PROVENANCE_SECTIONS = ("curationMetadata", "extractionMetadata", "metaAnalysisMetadata")


def default_provenance(record):
    """The provenance of a project that has not been curated: the document the
    frontend gives a new project, with the studyset and annotation the project
    was created over. Such a project is ready for meta-analyses."""
    studyset_id = record.neurostore_studyset_id
    annotation_id = record.neurostore_annotation_id
    return {
        "type": record.type or "CBMA",
        "curationMetadata": {
            "columns": [],
            "prismaConfig": {
                "isPrisma": False,
                "identification": {"exclusionTags": []},
                "screening": {"exclusionTags": []},
                "eligibility": {"exclusionTags": []},
            },
            "infoTags": [],
            "exclusionTags": [],
            "identificationSources": [],
            "imports": [],
        },
        "extractionMetadata": {
            "studysetId": studyset_id,
            "annotationId": annotation_id,
            "studyStatusList": [],
        },
        "metaAnalysisMetadata": {
            "canEditMetaAnalyses": bool(studyset_id and annotation_id),
        },
    }


def _with_default_sections(provenance, record):
    """``provenance`` with a default for each section that is missing, or the
    whole default document in place of ``null``. Projects created through the
    API without provenance stored ``null``, and the projects page failed on it."""
    if not isinstance(provenance, dict):
        return default_provenance(record)
    missing = [k for k in _PROVENANCE_SECTIONS if not isinstance(provenance.get(k), dict)]
    if not missing:
        return provenance
    defaults = default_provenance(record)
    return {**provenance, **{k: defaults[k] for k in missing}}


def _include_provenance(args):
    if args is None:
        return True
    return bool(args.get("include_provenance", True))


def _detail_provenance(record, args):
    if not _include_provenance(args):
        return None
    return _with_default_sections(
        curation_store.document(
            record, include_stubs=bool((args or {}).get("include_stubs", True))
        ),
        record,
    )


def _list_provenance(record, args):
    if not _include_provenance(args):
        return None
    return _filter_project_list_provenance(
        _with_default_sections(curation_store.placement_document(record), record)
    )


@lru_cache(maxsize=None)
def _project_list_query_options(info: bool):
    meta_analysis_loader = selectinload(Project.meta_analyses)
    if info:
        meta_analysis_loader = meta_analysis_loader.load_only(
            MetaAnalysis.id,
            MetaAnalysis.name,
            MetaAnalysis.description,
            MetaAnalysis.user_id,
        ).options(joinedload(MetaAnalysis.user).load_only(User.name))
    else:
        meta_analysis_loader = meta_analysis_loader.load_only(MetaAnalysis.id)

    return (
        load_only(
            Project.id,
            Project.created_at,
            Project.updated_at,
            Project.user_id,
            Project.name,
            Project.description,
            Project.type,
            Project.public,
            Project.draft,
            Project.neurostore_studyset_id,
            Project.neurostore_annotation_id,
        ),
        joinedload(Project.user).load_only(User.name),
        meta_analysis_loader,
        selectinload(Project.neurostore_study).load_only(
            NeurostoreStudy.created_at,
            NeurostoreStudy.updated_at,
            NeurostoreStudy.neurostore_id,
            NeurostoreStudy.exception,
            NeurostoreStudy.traceback,
            NeurostoreStudy.status,
        ),
    )


@lru_cache(maxsize=None)
def _project_detail_query_options(info: bool):
    meta_analysis_loader = selectinload(Project.meta_analyses)
    if info:
        meta_analysis_loader = meta_analysis_loader.load_only(
            MetaAnalysis.id,
            MetaAnalysis.name,
            MetaAnalysis.description,
            MetaAnalysis.user_id,
        ).options(joinedload(MetaAnalysis.user).load_only(User.name))
    else:
        meta_analysis_loader = meta_analysis_loader.load_only(MetaAnalysis.id)

    return (
        load_only(
            Project.id,
            Project.created_at,
            Project.updated_at,
            Project.user_id,
            Project.name,
            Project.description,
            Project.type,
            Project.public,
            Project.draft,
            Project.neurostore_studyset_id,
            Project.neurostore_annotation_id,
        ),
        joinedload(Project.user).load_only(User.name),
        joinedload(Project.neurostore_study).load_only(
            NeurostoreStudy.created_at,
            NeurostoreStudy.updated_at,
            NeurostoreStudy.neurostore_id,
            NeurostoreStudy.exception,
            NeurostoreStudy.traceback,
            NeurostoreStudy.status,
        ),
        meta_analysis_loader,
        selectinload(Project.tags).load_only(
            Tag.id,
            Tag.created_at,
            Tag.updated_at,
            Tag.name,
            Tag.group,
            Tag.description,
            Tag.official,
        ),
    )


def _serialize_info_reference(value):
    if value is None:
        return None
    return {"id": value, "url": None}


def _serialize_neurostore_analysis(record):
    return {
        "created_at": _serialize_datetime(getattr(record, "created_at", None)),
        "updated_at": _serialize_datetime(getattr(record, "updated_at", None)),
        "neurostore_id": getattr(record, "neurostore_id", None),
        "exception": getattr(record, "exception", None),
        "traceback": getattr(record, "traceback", None),
        "status": getattr(record, "status", None),
    }


def _serialize_neurostore_study(record):
    if record is None:
        return None

    payload = {
        "created_at": _serialize_datetime(getattr(record, "created_at", None)),
        "updated_at": _serialize_datetime(getattr(record, "updated_at", None)),
        "neurostore_id": getattr(record, "neurostore_id", None),
        "exception": getattr(record, "exception", None),
        "traceback": getattr(record, "traceback", None),
        "status": getattr(record, "status", None),
    }
    analyses = getattr(record, "analyses", None)
    if analyses is not None:
        payload["analyses"] = [
            _serialize_neurostore_analysis(analysis) for analysis in analyses
        ]
    return payload


def _serialize_project_meta_analysis_info(record):
    return {
        "id": record.id,
        "username": getattr(getattr(record, "user", None), "name", None),
        "name": getattr(record, "name", None),
        "description": getattr(record, "description", None),
        "neurostore_url": None,
    }


def _filter_project_list_tags(tags):
    if not isinstance(tags, list):
        return []

    filtered_tags = []
    for tag in tags:
        if isinstance(tag, dict) and "id" in tag:
            filtered_tags.append({"id": tag.get("id")})

    return filtered_tags


def _filter_project_list_stub_studies(stub_studies):
    if not isinstance(stub_studies, list):
        return []

    filtered_stubs = []
    for study in stub_studies:
        if not isinstance(study, dict):
            continue
        filtered_stubs.append(
            {
                "exclusionTag": study.get("exclusionTag"),
                "tags": _filter_project_list_tags(study.get("tags")),
            }
        )

    return filtered_stubs


def _filter_project_list_columns(columns):
    if not isinstance(columns, list):
        return []

    return [
        {
            "stubStudies": _filter_project_list_stub_studies(
                column.get("stubStudies") if isinstance(column, dict) else None
            )
        }
        for column in columns
    ]


def _filter_project_list_study_statuses(study_statuses):
    if not isinstance(study_statuses, list):
        return []

    filtered_statuses = []
    for status in study_statuses:
        if not isinstance(status, dict):
            continue

        filtered_status = {}
        if "id" in status:
            filtered_status["id"] = status.get("id")
        if "status" in status:
            filtered_status["status"] = status.get("status")
        if filtered_status:
            filtered_statuses.append(filtered_status)

    return filtered_statuses


def _filter_project_list_provenance(provenance):
    if provenance is None or not isinstance(provenance, dict):
        return provenance

    filtered = {}

    curation_metadata = provenance.get("curationMetadata")
    if isinstance(curation_metadata, dict):
        filtered_curation_metadata = {}

        if "columns" in curation_metadata:
            filtered_curation_metadata["columns"] = _filter_project_list_columns(
                curation_metadata.get("columns")
            )

        prisma_config = curation_metadata.get("prismaConfig")
        if isinstance(prisma_config, dict) and "isPrisma" in prisma_config:
            filtered_curation_metadata["prismaConfig"] = {
                "isPrisma": prisma_config.get("isPrisma")
            }

        filtered["curationMetadata"] = filtered_curation_metadata

    extraction_metadata = provenance.get("extractionMetadata")
    if isinstance(extraction_metadata, dict):
        filtered_extraction_metadata = {}

        if "studysetId" in extraction_metadata:
            filtered_extraction_metadata["studysetId"] = extraction_metadata.get(
                "studysetId"
            )

        if "studyStatusList" in extraction_metadata:
            filtered_extraction_metadata["studyStatusList"] = (
                _filter_project_list_study_statuses(
                    extraction_metadata.get("studyStatusList")
                )
            )

        filtered["extractionMetadata"] = filtered_extraction_metadata

    meta_analysis_metadata = provenance.get("metaAnalysisMetadata")
    if isinstance(meta_analysis_metadata, dict):
        filtered_meta_analysis_metadata = {}
        if "canEditMetaAnalyses" in meta_analysis_metadata:
            filtered_meta_analysis_metadata["canEditMetaAnalyses"] = (
                meta_analysis_metadata.get("canEditMetaAnalyses")
            )
        filtered["metaAnalysisMetadata"] = filtered_meta_analysis_metadata

    return filtered


def project_tag_names(project_ids):
    """Tag names per project, as flat rows.

    The list endpoint only ever renders `tag.name`, so hydrating `Tag` objects
    for a whole page costs ~7k function calls per request to build objects that
    are read once and discarded. One flat query keyed by project id avoids them.
    """
    project_ids = [pid for pid in project_ids if pid]
    if not project_ids:
        return {}

    rows = db.session.execute(
        select(project_tags.c.project_id, Tag.name)
        .join(Tag, Tag.id == project_tags.c.tag_id)
        .where(project_tags.c.project_id.in_(project_ids))
        .order_by(project_tags.c.project_id, Tag.name)
    ).all()

    names = {}
    for project_id, name in rows:
        names.setdefault(project_id, []).append(name)
    return names


def serialize_project(
    record,
    *,
    info: bool,
    settings,
    provenance=None,
    tag_names=_TAG_NAMES_UNSET,
):
    neurostore_study = _serialize_neurostore_study(
        getattr(record, "neurostore_study", None)
    )
    neurostore_id = (
        None if neurostore_study is None else neurostore_study.get("neurostore_id")
    )
    meta_analyses = getattr(record, "meta_analyses", None) or ()
    if tag_names is _TAG_NAMES_UNSET:
        tags = getattr(record, "tags", None)
        tag_names = None if tags is None else [getattr(t, "name", None) for t in tags]

    output = {
        "id": record.id,
        "created_at": _serialize_datetime(getattr(record, "created_at", None)),
        "updated_at": _serialize_datetime(getattr(record, "updated_at", None)),
        "user": owner_id(getattr(record, "user_id", None)),
        "username": getattr(getattr(record, "user", None), "name", None),
        "name": getattr(record, "name", None),
        "description": getattr(record, "description", None),
        "type": getattr(record, "type", None),
        "provenance": provenance,
        "public": getattr(record, "public", None),
        "draft": getattr(record, "draft", None),
        "meta_analyses": [
            (
                _serialize_project_meta_analysis_info(meta_analysis)
                if info
                else meta_analysis.id
            )
            for meta_analysis in meta_analyses
        ],
        # ProjectSchema dumps tag names, and under `info` restricts TagSchema to
        # its info_field members -- which is `name` alone.
        "tags": (
            []
            if tag_names is None
            else [{"name": name} if info else name for name in tag_names]
        ),
        "neurostore_study": neurostore_study,
        "neurostore_url": (
            None
            if not neurostore_id
            else "/".join([get_ns_base(settings), "studies", neurostore_id])
        ),
    }

    if hasattr(record, "neurostore_studyset_id"):
        output["neurostore_studyset_id"] = getattr(record, "neurostore_studyset_id")

    if hasattr(record, "neurostore_annotation_id"):
        output["neurostore_annotation_id"] = getattr(record, "neurostore_annotation_id")

    return output


def serialize_projects(
    records, *, info: bool, settings, provenance_map=None, tag_map=None
):
    provenance_map = provenance_map or {}
    return [
        serialize_project(
            record,
            info=info,
            settings=settings,
            provenance=provenance_map.get(record.id),
            tag_names=(
                _TAG_NAMES_UNSET
                if tag_map is None
                else tag_map.get(record.id, [])
            ),
        )
        for record in records
    ]


@view_maker
class ProjectsView(ObjectView, ListView):
    _search_fields = ("name", "description")
    _nested = {
        "neurostore_studysets": "NeurostoreStudysetsView",
        "neurostore_annotations": "NeurostoreAnnotationsView",
        "meta_analyses": "MetaAnalysesView",
        "tags": "TagsView",
    }
    _project_put_args = {
        "sync_meta_analyses_public": fields.Boolean(load_default=False),
        "keep_stubs": fields.Boolean(load_default=False),
    }

    def __init__(self):
        super().__init__()
        self._user_args["include_provenance"] = fields.Boolean(load_default=True)
        self._user_args["include_stubs"] = fields.Boolean(load_default=True)
        # `tag` selects projects carrying every named tag; `exclude_tag` drops
        # projects carrying any of them, which is what hiding a project needs.
        self._user_args["tag"] = fields.DelimitedList(
            fields.String(), load_default=None
        )
        self._user_args["exclude_tag"] = fields.DelimitedList(
            fields.String(), load_default=None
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
            data["tags"] = cls._normalize_tags(tags, get_current_user())

        neurostore_studyset_id = data.get("neurostore_studyset_id")
        if (
            neurostore_studyset_id
            and db.session.get(NeurostoreStudyset, neurostore_studyset_id) is None
        ):
            db.session.add(NeurostoreStudyset(id=neurostore_studyset_id))

        neurostore_annotation_id = data.get("neurostore_annotation_id")
        if (
            neurostore_annotation_id
            and db.session.get(NeurostoreAnnotation, neurostore_annotation_id) is None
        ):
            db.session.add(NeurostoreAnnotation(id=neurostore_annotation_id))

        return super().update_or_create(
            data,
            id=id,
            commit=commit,
            user=user,
            record=record,
            flush=flush,
        )

    @classmethod
    def _write(cls, data, id, *, keep_stubs):
        """Create or update the project, then store its provenance in the
        curation tables, in one transaction.

        Returns the record and the response's provenance: the document sent,
        which the tables now hold exactly (the codec is lossless), so a large
        project is not read back. Without a document it is read from the tables.
        """
        has_provenance = "provenance" in data
        provenance = data.pop("provenance", None)
        record = cls.update_or_create(data, id, commit=False)
        if provenance is None and (has_provenance or id is None):
            # A new project without provenance, or a null one sent: store the
            # default document, never null.
            provenance = default_provenance(record)
            has_provenance = True
        if has_provenance:
            curation_store.save(record, provenance, keep_stubs=bool(keep_stubs))
        commit_session()
        db.session.refresh(record)
        if not has_provenance:
            provenance = curation_store.document(record)
        return record, _with_default_sections(provenance, record)

    def _written(self, record, provenance):
        return make_json_response(
            serialize_project(
                record, info=False, settings=request.state.settings, provenance=provenance
            )
        )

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

    def apply_filters(self, query, args):
        query = super().apply_filters(query, args)

        for name in args.get("tag") or ():
            query = query.where(
                Project.tags.any(func.lower(Tag.name) == func.lower(name))
            )

        excluded = [name for name in (args.get("exclude_tag") or ()) if name]
        if excluded:
            query = query.where(
                ~Project.tags.any(
                    func.lower(Tag.name).in_([name.lower() for name in excluded])
                )
            )

        return query

    def load_query(self, args=None):
        args = args or {}
        return select(Project).options(
            *_project_list_query_options(bool(args.get("info")))
        )

    def load_object_query(self, id, args=None):
        args = args or {}
        return (
            select(Project)
            .options(*_project_detail_query_options(bool(args.get("info"))))
            .where(Project.id == id)
        )

    def serialize_record(self, record, args):
        return serialize_project(
            record,
            info=bool(args.get("info")),
            settings=request.state.settings,
            provenance=_detail_provenance(record, args),
        )

    def serialize_records(self, records, args):
        return serialize_projects(
            records,
            info=bool(args.get("info")),
            settings=request.state.settings,
            provenance_map={r.id: _list_provenance(r, args) for r in records},
            tag_map=project_tag_names([record.id for record in records]),
        )

    def finalize_search(self, query, args, *, count_query=None):
        if count_query is None:
            count_query = query
        total = db.session.execute(
            count_query.order_by(None).with_only_columns(
                func.count(),
                maintain_column_froms=True,
            )
        ).scalar_one()
        page = args["page"]
        page_size = args["page_size"]
        records = (
            db.session.execute(query.offset((page - 1) * page_size).limit(page_size))
            .scalars()
            .all()
        )
        tag_map = project_tag_names([record.id for record in records])
        return make_json_response(
            {
                "metadata": {"total_count": total},
                "results": [
                    serialize_project(
                        record,
                        info=bool(args.get("info")),
                        settings=request.state.settings,
                        provenance=_list_provenance(record, args),
                        tag_names=tag_map.get(record.id, []),
                    )
                    for record in records
                ],
            }
        )

    def get(self, id):
        id = id.replace("\x00", "\ufffd")
        args = parse_request_data(
            getattr(self, "_user_args", {}), request, location="query"
        )
        record = db.session.execute(
            self.load_object_query(id, args=args)
        ).scalar_one_or_none()
        if record is None:
            raise_http_error(404)
        return make_json_response(self.serialize_record(record, args))

    def db_validation(self, data):
        project = db.session.execute(
            select(Project)
            .options(
                selectinload(Project.meta_analyses).options(
                    selectinload(MetaAnalysis.results)
                )
            )
            .where(Project.id == data["id"])
        ).scalar_one_or_none()
        if project:
            for meta_analysis in project.meta_analyses:
                if meta_analysis.results:
                    raise_http_error(
                        409, "this project already has results and cannot be deleted."
                    )

    def post(self):
        clone_args = parse_request_data(
            {
                "source_id": fields.String(load_default=None),
                "copy_annotations": fields.Boolean(load_default=True),
            },
            request,
            location="query",
        )
        source_id = clone_args.get("source_id")
        if source_id:
            cloned_project = ProjectCloneService(request.state.settings).clone(
                source_id,
                copy_annotations=clone_args.get("copy_annotations", True),
            )
            return make_json_response(self.serialize_record(cloned_project, {}))

        try:
            data = parse_request_data(self.__class__._schema, request)
        except ValidationError as exc:
            raise_http_error(
                422, f"input does not conform to specification: {str(exc)}"
            )

        with db.session.no_autoflush:
            record, provenance = self._write(data, None, keep_stubs=False)
            ns_study = NeurostoreStudy(project=record)
            db.session.add(ns_study)
            commit_session()
            create_or_update_neurostore_study(
                ns_study,
                settings=request.state.settings,
                access_token=request.headers.get("Authorization"),
            )
            db.session.add(ns_study)
            commit_session()
        return self._written(record, provenance)

    def put(self, id):
        id = id.replace("\x00", "\ufffd")
        query_args = parse_request_data(
            self._project_put_args, request, location="query"
        )
        request_data = self.insert_data(id, read_json(request))
        try:
            data = self.__class__._schema().load(request_data)
        except ValidationError as exc:
            raise_http_error(
                422, f"input does not conform to specification: {str(exc)}"
            )

        before = db.session.get(Project, id)
        study_fields = {
            field: getattr(before, field, None) for field in _STUDY_FIELDS
        }

        with db.session.no_autoflush:
            record, provenance = self._write(
                data, id, keep_stubs=query_args.get("keep_stubs")
            )
            if any(getattr(record, f) != v for f, v in study_fields.items()):
                _sync_neurostore_study(record)
            if query_args.get("sync_meta_analyses_public") and "public" in data:
                db.session.execute(
                    update(MetaAnalysis)
                    .where(MetaAnalysis.project_id == record.id)
                    .values(public=record.public)
                    .execution_options(synchronize_session=False)
                )
                commit_session()

        return self._written(record, provenance)
