from __future__ import annotations

import functools
import pathlib
import re
import time
from datetime import datetime, timezone
from operator import itemgetter

import requests
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from starlette.exceptions import HTTPException

from neurosynth_compose.asgi_requests import raise_http_error
from neurosynth_compose.database import db
from neurosynth_compose.models.analysis import (
    NeurostoreAnnotation,
    NeurostoreStudyset,
    NeurovaultCollection,
    NeurovaultFile,
    SnapshotAnnotation,
    SnapshotStudyset,
    generate_id,
)
from neurosynth_compose.utils.snapshots import md5_of_snapshot

# NiMARE 0.9.0 emits table files from MetaResult.save_tables using:
# <table_key>.tsv where table_key comes from Diagnostics.transform.
NIMARE_TABLE_FILENAME_PATTERNS = {
    "cluster": "<target_image>_tab-clust.tsv",
    "diagnostic": (
        "<target_image>_diag-<FocusCounter|Jackknife>_tab-counts.tsv",
        "<target_image>_diag-<FocusCounter|Jackknife>_tab-counts_tail-"
        "<positive|negative>.tsv",
    ),
}

NIMARE_CLUSTER_TABLE_TARGET_NAME = {
    "uncorrected": {
        "single": ["z"],
        "pairwise": [
            "z_desc-group1MinusGroup2",
            "z_desc-association",
            "z_desc-uniformity",
            "z",
        ],
    },
    "fwe_montecarlo": {
        "pairwise_mass": [
            "z_desc-group1MinusGroup2Mass_level-cluster_corr-FWE_method-montecarlo",
            "z_desc-associationMass_level-cluster_corr-FWE_method-montecarlo",
        ],
        "pairwise_size": [
            "z_desc-group1MinusGroup2Size_level-cluster_corr-FWE_method-montecarlo",
            "z_desc-associationSize_level-cluster_corr-FWE_method-montecarlo",
        ],
        "single_mass": ["z_desc-mass_level-cluster_corr-FWE_method-montecarlo"],
        "single_size": ["z_desc-size_level-cluster_corr-FWE_method-montecarlo"],
        "pairwise_voxel": [
            "z_desc-group1MinusGroup2_level-voxel_corr-FWE_method-montecarlo",
            "z_desc-association_level-voxel_corr-FWE_method-montecarlo",
        ],
        "single_voxel": ["z_level-voxel_corr-FWE_method-montecarlo"],
    },
    "pairwise_corrected_prefixes": [
        "z_desc-group1MinusGroup2",
        "z_desc-association",
        "z_desc-uniformity",
    ],
    "single_corrected_prefixes": ["z"],
}


def _as_specification_dict(specification):
    if specification is None:
        return {}
    if isinstance(specification, dict):
        return specification
    return {
        "corrector": getattr(specification, "corrector", None),
        "estimator": getattr(specification, "estimator", None),
    }


def _canonical_corrector_type(corrector):
    if not isinstance(corrector, dict):
        return None
    corr_type = str(corrector.get("type") or "").strip()
    if not corr_type:
        return None
    corr_type_lower = corr_type.lower()
    if corr_type_lower.endswith("corrector"):
        corr_type_lower = corr_type_lower[: -len("corrector")]
    if corr_type_lower in {"fdr", "fwe"}:
        return corr_type_lower.upper()
    return corr_type.upper()


def _corrector_method(corrector, corr_type):
    if not isinstance(corrector, dict):
        return None
    args = corrector.get("args")
    if isinstance(args, dict) and args.get("method"):
        return str(args["method"])
    if corr_type == "FDR":
        return "indep"
    if corr_type == "FWE":
        return "bonferroni"
    return None


def _is_pairwise_estimator(specification_dict):
    estimator = specification_dict.get("estimator")
    if not isinstance(estimator, dict):
        return False
    est_type = str(estimator.get("type") or "").lower()
    return any(hint in est_type for hint in ("subtraction", "chi2", "pairwise"))


def _expected_cluster_table_targets(specification):
    specification_provided = specification is not None
    specification_dict = _as_specification_dict(specification)
    corrector = specification_dict.get("corrector")
    corr_type = _canonical_corrector_type(corrector)
    corr_method = _corrector_method(corrector, corr_type)
    is_pairwise = _is_pairwise_estimator(specification_dict)

    if not corr_type:
        if specification_provided:
            if is_pairwise:
                return list(NIMARE_CLUSTER_TABLE_TARGET_NAME["uncorrected"]["pairwise"])
            return list(NIMARE_CLUSTER_TABLE_TARGET_NAME["uncorrected"]["single"])
        return []
    if not corr_method:
        return []

    if corr_type == "FWE" and corr_method == "montecarlo":
        if is_pairwise:
            return list(
                NIMARE_CLUSTER_TABLE_TARGET_NAME["fwe_montecarlo"]["pairwise_mass"]
            ) + list(
                NIMARE_CLUSTER_TABLE_TARGET_NAME["fwe_montecarlo"]["pairwise_voxel"]
            )
        return (
            list(NIMARE_CLUSTER_TABLE_TARGET_NAME["fwe_montecarlo"]["single_mass"])
            + list(NIMARE_CLUSTER_TABLE_TARGET_NAME["fwe_montecarlo"]["single_size"])
            + list(NIMARE_CLUSTER_TABLE_TARGET_NAME["fwe_montecarlo"]["single_voxel"])
        )

    suffix = f"_corr-{corr_type}_method-{corr_method}"
    if is_pairwise:
        return [
            f"{prefix}{suffix}"
            for prefix in NIMARE_CLUSTER_TABLE_TARGET_NAME[
                "pairwise_corrected_prefixes"
            ]
        ]
    return [
        f"{prefix}{suffix}"
        for prefix in NIMARE_CLUSTER_TABLE_TARGET_NAME["single_corrected_prefixes"]
    ]


def select_cluster_table_for_specification(cluster_table_fnames, specification):
    if not cluster_table_fnames:
        return None

    named_paths = sorted(
        [
            (pathlib.Path(path).name.lower(), pathlib.Path(path))
            for path in cluster_table_fnames
        ],
        key=itemgetter(0),
    )

    def _select_by_suffixes(expected_suffixes):
        for expected_suffix in expected_suffixes:
            for name, path in named_paths:
                if name == expected_suffix or name.endswith(expected_suffix):
                    return path
        return None

    expected_targets = _expected_cluster_table_targets(specification)
    expected_suffixes = [
        f"{target}_tab-clust.tsv".lower() for target in expected_targets
    ]
    selected = _select_by_suffixes(expected_suffixes)
    if expected_targets:
        return selected
    if selected is not None:
        return selected

    preferred_corrected_targets = [
        f"{target}_tab-clust.tsv".lower()
        for target in (
            list(NIMARE_CLUSTER_TABLE_TARGET_NAME["fwe_montecarlo"]["pairwise_mass"])
            + list(NIMARE_CLUSTER_TABLE_TARGET_NAME["fwe_montecarlo"]["single_mass"])
            + list(NIMARE_CLUSTER_TABLE_TARGET_NAME["fwe_montecarlo"]["pairwise_size"])
            + list(NIMARE_CLUSTER_TABLE_TARGET_NAME["fwe_montecarlo"]["single_size"])
        )
    ]
    selected = _select_by_suffixes(preferred_corrected_targets)
    if selected is not None:
        return selected

    corrected_tables = [
        path
        for name, path in named_paths
        if "_corr-" in name and name.endswith("_tab-clust.tsv")
    ]
    if corrected_tables:
        return corrected_tables[0]
    return None


def _setting(settings, key, default):
    try:
        value = settings[key]
    except (KeyError, TypeError):
        return default
    return default if value is None else value


def _apply_default_timeout(client, get_timeout):
    """Cap every NeuroVault HTTP call to ``get_timeout()`` seconds in total.

    ``requests`` applies a scalar timeout to the connect and the read phase
    separately, so a single budget would allow twice that long on the wire and
    let a request outlive the overall deadline. Split the budget across both
    phases so ``get_timeout()`` stays a wall-clock bound.
    """
    for attr in ("session", "_session", "s"):
        session = getattr(client, attr, None)
        if isinstance(session, requests.Session):
            original_request = session.request

            @functools.wraps(original_request)
            def request_with_timeout(method, url, _orig=original_request, **kwargs):
                budget = get_timeout()
                requested = kwargs.get("timeout")
                if isinstance(requested, (int, float)):
                    budget = min(budget, requested)
                elif isinstance(requested, tuple):
                    budget = min(budget, sum(requested))
                if budget <= 0:
                    raise requests.Timeout(
                        "Neurovault collection create deadline exceeded"
                    )
                kwargs["timeout"] = (budget / 2, budget / 2)
                return _orig(method, url, **kwargs)

            session.request = request_with_timeout


# Responses where a different collection name might succeed.
_NAME_RETRYABLE_STATUSES = {400, 409, 422}


def _is_transient_upstream_error(exception):
    """Return True for errors where retrying with a different name is futile."""
    if isinstance(exception, (requests.Timeout, requests.ConnectionError)):
        return True
    response = getattr(exception, "response", None)
    status = getattr(response, "status_code", None)
    return isinstance(status, int) and status not in _NAME_RETRYABLE_STATUSES


_NEUROVAULT_PRIVATE_URL = re.compile(r"/collections/([A-Z]{8})/?$")


def result_is_private(meta_analysis):
    """A result is as unlisted as its meta-analysis, which starts as its project is."""
    public = getattr(meta_analysis, "public", None)
    if public is None:
        public = getattr(getattr(meta_analysis, "project", None), "public", None)
    return public is False


def neurovault_private_token(collection):
    """The private token of a collection NeuroVault has just made, from its `url`.

    NeuroVault's API never returns `private_token` itself; an unlisted collection's `url`
    is `/collections/<token>/` where a public one's is `/collections/<id>/`.
    """
    match = _NEUROVAULT_PRIVATE_URL.search(str((collection or {}).get("url") or ""))
    return match.group(1) if match else None


def queue_neurovault_publication(meta_analysis_ids):
    """Publish the unlisted NeuroVault collections of meta-analyses that are now listed.

    A collection made unlisted for an unlisted meta-analysis would otherwise stay hidden on
    NeuroVault after the user publishes the project. Each one is made public by a task, which
    checks again that its meta-analysis is still listed when it runs. Returns the collection
    ids queued. The other way, unlisting later, is not done: links already shared stay open.
    """
    from neurosynth_compose.models import MetaAnalysis, MetaAnalysisResult, NeurovaultCollection
    from neurosynth_compose.resources.tasks import publish_neurovault_collection

    ids = [i for i in meta_analysis_ids or [] if i]
    if not ids:
        return []
    rows = db.session.execute(
        select(NeurovaultCollection.id, MetaAnalysis)
        .join(MetaAnalysisResult, NeurovaultCollection.result_id == MetaAnalysisResult.id)
        .join(MetaAnalysis, MetaAnalysisResult.meta_analysis_id == MetaAnalysis.id)
        .where(MetaAnalysis.id.in_(ids), NeurovaultCollection.private.is_(True))
    ).all()
    queued = [cid for cid, meta in rows if not result_is_private(meta)]
    for cid in queued:
        publish_neurovault_collection.delay(cid)
    return queued


def create_neurovault_collection(nv_collection, *, settings, logger, public_base_url):
    from pynv import Client

    meta_analysis = nv_collection.result.meta_analysis
    # An unlisted meta-analysis gets an unlisted collection: not in NeuroVault's index,
    # and open only at its private link.
    private = bool(
        _setting(settings, "NEUROVAULT_UNLISTED_COLLECTIONS", False)
    ) and result_is_private(meta_analysis)
    privacy = {"private": True} if private else {}

    def build_collection_name(base_name, created_at, suffix_number, max_length):
        suffix = "" if suffix_number is None else f" ({suffix_number})"
        tail = f" : {created_at}{suffix}"
        if max_length <= 0:
            return (base_name or "") + tail
        base_name = base_name or "Untitled"
        remaining = max_length - len(tail)
        if remaining <= 0:
            return tail[-max_length:]
        if len(base_name) > remaining:
            base_name = base_name[:remaining].rstrip() or "Untitled"
        return base_name + tail

    created_at = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
    base_name = getattr(meta_analysis, "name", None) or "Untitled"
    max_length = int(settings["NEUROVAULT_COLLECTION_NAME_MAX_LEN"])
    max_suffix = int(settings["NEUROVAULT_COLLECTION_CREATE_MAX_SUFFIX"])
    name_length_candidates = [max_length] + [
        fallback for fallback in (200, 150, 120, 100, 80) if fallback < max_length
    ]

    url = f"{public_base_url.rstrip('/')}/meta-analyses/{meta_analysis.id}"
    request_timeout = float(_setting(settings, "NEUROVAULT_REQUEST_TIMEOUT_SECONDS", 20))
    deadline = time.monotonic() + float(
        _setting(settings, "NEUROVAULT_COLLECTION_CREATE_DEADLINE_SECONDS", 60)
    )
    last_exception = None
    last_attempted_name = None
    try:
        api = Client(access_token=settings["NEUROVAULT_ACCESS_TOKEN"])
        _apply_default_timeout(
            api, lambda: min(request_timeout, deadline - time.monotonic())
        )
        tried_names = set()
        for name_length in name_length_candidates:
            for suffix_number in [None, *range(1, max_suffix + 1)]:
                if time.monotonic() >= deadline:
                    raise_http_error(
                        503,
                        (
                            "Timed out creating Neurovault collection. "
                            f"Last attempted name: {last_attempted_name}. "
                            f"Last error: {last_exception}"
                        ),
                    )
                collection_name = build_collection_name(
                    base_name=base_name,
                    created_at=created_at,
                    suffix_number=suffix_number,
                    max_length=name_length,
                )
                if collection_name in tried_names:
                    continue
                tried_names.add(collection_name)
                last_attempted_name = collection_name
                created_without_token = False
                try:
                    collection = api.create_collection(
                        collection_name,
                        description=meta_analysis.description,
                        full_dataset_url=url,
                        **privacy,
                    )
                    nv_collection.collection_id = collection["id"]
                    if not private:
                        return nv_collection
                    token = neurovault_private_token(collection)
                    if token:
                        nv_collection.private = True
                        nv_collection.private_token = token
                        return nv_collection
                    created_without_token = True
                except Exception as exception:  # noqa: BLE001
                    last_exception = exception
                    logger.warning(
                        "Neurovault collection create failed for name=%r: %s",
                        collection_name,
                        str(exception),
                    )
                    if _is_transient_upstream_error(exception):
                        # NeuroVault is unreachable/unhealthy; trying more
                        # names will not help and only delays the response.
                        raise_http_error(
                            503,
                            (
                                "Neurovault is unavailable; could not create "
                                f"collection. Last error: {exception}"
                            ),
                        )
                    continue
                if created_without_token:
                    # Uploads to an unlisted collection go to its token, so without it the
                    # collection is unusable. Another name would only make another.
                    raise_http_error(
                        502,
                        (
                            "Neurovault created an unlisted collection "
                            f"({nv_collection.collection_id}) without returning its "
                            "private link; no maps were uploaded."
                        ),
                    )
    except HTTPException:
        raise
    except Exception as exception:  # noqa: BLE001
        last_exception = exception

    raise_http_error(
        422,
        (
            "Error creating Neurovault collection after retries. "
            f"Last attempted name: {last_attempted_name}. "
            f"Last error: {last_exception}"
        ),
    )


def compose_client_token(settings):
    """An Authorization header value for Compose's own client: its Neurostore API key
    when one is configured, else an Auth0 client-credentials token."""
    api_key = settings.get("NEUROSTORE_API_KEY")
    if api_key:
        return f"Bearer {api_key}"

    from auth0.authentication.get_token import GetToken

    domain = settings["AUTH0_BASE_URL"].lstrip("https://")
    g_token = GetToken(
        domain,
        settings["AUTH0_CLIENT_ID"],
        client_secret=settings["AUTH0_CLIENT_SECRET"],
    )
    token_resp = g_token.client_credentials(
        audience=settings["AUTH0_API_AUDIENCE"],
    )
    return " ".join([token_resp["token_type"], token_resp["access_token"]])


def create_or_update_neurostore_study(ns_study, *, settings, access_token=None):
    from neurosynth_compose.resources.neurostore import neurostore_session

    if not access_token:
        access_token = compose_client_token(settings)

    ns_ses = neurostore_session(access_token, settings["NEUROSTORE_API_URL"])
    study_data = {
        "name": getattr(ns_study.project, "name", "Untitled"),
        "description": getattr(ns_study.project, "description", None),
        "level": "meta",
        "public": getattr(ns_study.project, "public", True) is not False,
    }

    try:
        if ns_study.neurostore_id:
            ns_ses.put(f"/api/studies/{ns_study.neurostore_id}", json=study_data)
        else:
            ns_study_res = ns_ses.post("/api/studies/", json=study_data)
            ns_study.neurostore_id = ns_study_res.json()["id"]
        ns_study.status = "OK"
        ns_study.exception = None
        ns_study.traceback = None
    except Exception as exception:  # noqa: BLE001
        import traceback

        ns_study.exception = str(exception)
        ns_study.traceback = traceback.format_exc()
        ns_study.status = "FAILED"

    return ns_study


def parse_upload_files(
    result,
    stat_maps,
    cluster_tables,
    diagnostic_tables,
    *,
    settings,
    logger,
    public_base_url,
):
    records = []
    file_dir = pathlib.Path(settings["FILE_DIR"], result.id)
    file_dir.mkdir(parents=True, exist_ok=True)

    stat_map_fnames = {}
    for stat_map in stat_maps:
        map_path = file_dir / stat_map.filename
        stat_map.save(map_path)
        stat_map_fnames[map_path] = NeurovaultFile()

    cluster_table_fnames = []
    for cluster_table in cluster_tables:
        cluster_path = file_dir / cluster_table.filename
        cluster_table.save(cluster_path)
        cluster_table_fnames.append(cluster_path)

    diagnostic_table_fnames = []
    for diagnostic_table in diagnostic_tables:
        diagnostic_path = file_dir / diagnostic_table.filename
        diagnostic_table.save(diagnostic_path)
        diagnostic_table_fnames.append(diagnostic_path)

    if result.neurovault_collection:
        nv_collection = result.neurovault_collection
    else:
        nv_collection = NeurovaultCollection(result=result)
        create_neurovault_collection(
            nv_collection,
            settings=settings,
            logger=logger,
            public_base_url=public_base_url,
        )
        existing = db.session.execute(
            select(NeurovaultCollection).where(
                NeurovaultCollection.collection_id == nv_collection.collection_id
            )
        ).scalar_one_or_none()
        if existing is not None:
            nv_collection = existing
            nv_collection.result = result
        else:
            records.append(nv_collection)

    for record in stat_map_fnames.values():
        record.neurovault_collection = nv_collection
        records.append(record)

    return records, stat_map_fnames, cluster_table_fnames, diagnostic_table_fnames


def ensure_canonical_studyset(
    session, snapshot, user_id=None, neurostore_id=None, version=None
):
    """Return the canonical Studyset for *snapshot*, inserting one if needed.

    Uses INSERT … ON CONFLICT DO NOTHING so concurrent callers with identical
    snapshots always converge on the same row.  Returns None when snapshot is falsy.
    """
    if not snapshot:
        return None

    ss_md5 = md5_of_snapshot(snapshot)

    canonical = session.execute(
        select(SnapshotStudyset).where(SnapshotStudyset.md5 == ss_md5)
    ).scalar_one_or_none()

    if neurostore_id and session.get(NeurostoreStudyset, neurostore_id) is None:
        session.add(NeurostoreStudyset(id=neurostore_id))
        session.flush()

    if canonical is None:
        stmt = (
            pg_insert(SnapshotStudyset.__table__)
            .values(
                id=generate_id(),
                snapshot=snapshot,
                md5=ss_md5,
                user_id=user_id,
                neurostore_id=neurostore_id,
                version=version,
            )
            .on_conflict_do_nothing(index_elements=["md5"])
        )
        session.execute(stmt)
        session.flush()
        # After ON CONFLICT DO NOTHING + flush the row is guaranteed to exist,
        # whether this insert won or a concurrent one did.
        canonical = session.execute(
            select(SnapshotStudyset).where(SnapshotStudyset.md5 == ss_md5)
        ).scalar_one()

    changed = False
    if neurostore_id and getattr(canonical, "neurostore_id", None) is None:
        canonical.neurostore_id = neurostore_id
        changed = True
    if version is not None and getattr(canonical, "version", None) is None:
        canonical.version = version
        changed = True
    if changed:
        session.add(canonical)
        session.flush()

    return canonical


def ensure_canonical_annotation(
    session, snapshot, user_id=None, neurostore_id=None, snapshot_studyset_id=None
):
    """Return the canonical Annotation for *snapshot*, inserting one if needed.

    Works identically to ensure_canonical_studyset but for Annotation rows.
    Returns None when snapshot is falsy.
    """
    if not snapshot:
        return None

    ann_md5 = md5_of_snapshot(snapshot)

    canonical = session.execute(
        select(SnapshotAnnotation).where(SnapshotAnnotation.md5 == ann_md5)
    ).scalar_one_or_none()

    if neurostore_id and session.get(NeurostoreAnnotation, neurostore_id) is None:
        session.add(NeurostoreAnnotation(id=neurostore_id))
        session.flush()

    if canonical is None:
        stmt = (
            pg_insert(SnapshotAnnotation.__table__)
            .values(
                id=generate_id(),
                snapshot=snapshot,
                md5=ann_md5,
                user_id=user_id,
                neurostore_id=neurostore_id,
                snapshot_studyset_id=snapshot_studyset_id,
            )
            .on_conflict_do_nothing(index_elements=["md5"])
        )
        session.execute(stmt)
        session.flush()
        # After ON CONFLICT DO NOTHING + flush the row is guaranteed to exist,
        # whether this insert won or a concurrent one did.
        canonical = session.execute(
            select(SnapshotAnnotation).where(SnapshotAnnotation.md5 == ann_md5)
        ).scalar_one()

    changed = False
    if neurostore_id and getattr(canonical, "neurostore_id", None) is None:
        canonical.neurostore_id = neurostore_id
        changed = True
    if (
        snapshot_studyset_id is not None
        and getattr(canonical, "snapshot_studyset_id", None) is None
    ):
        canonical.snapshot_studyset_id = snapshot_studyset_id
        changed = True
    if changed:
        session.add(canonical)
        session.flush()

    return canonical
