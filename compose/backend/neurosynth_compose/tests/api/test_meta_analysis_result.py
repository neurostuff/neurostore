from sqlalchemy import select

from neurosynth_compose.models import (
    MetaAnalysis,
    MetaAnalysisResult,
    NeurostoreAnalysis,
    NeurovaultCollection,
    SnapshotAnnotation,
    SnapshotStudyset,
)


def _create_meta_analysis_result(auth_client, meta_analysis):
    headers = {"Compose-Upload-Key": meta_analysis.run_key}
    data = {
        "snapshot_studyset": {"name": "my studyset"},
        "snapshot_annotation": {"name": "my_annotation"},
        "meta_analysis_id": meta_analysis.id,
    }
    auth_client.token = None
    return auth_client.post("/api/meta-analysis-results", data=data, headers=headers)


def test_create_meta_analysis_result(session, db, app, auth_client, user_data):
    meta_analysis = db.session.execute(select(MetaAnalysis)).scalars().first()
    # project should be a draft before running
    assert meta_analysis.project.draft is True
    resp = _create_meta_analysis_result(auth_client, meta_analysis)
    assert resp.status_code == 200
    session.refresh(meta_analysis.project)
    # project should be not be a draft after running
    assert meta_analysis.project.draft is False

    # view the meta_analysis
    meta_resp = auth_client.get(f"/api/meta-analyses/{meta_analysis.id}")

    assert meta_resp.status_code == 200


def test_create_meta_analysis_result_does_not_call_neurovault(
    session, db, auth_client, user_data, monkeypatch
):
    """Regression for COMPOSE-RUNNER-3H.

    Creating a result must not block on NeuroVault: when NeuroVault is down,
    the synchronous collection-create retries pushed the request past the
    nginx proxy timeout and compose-runner received a 504.
    """
    import sys
    import types

    import requests

    calls = []

    class UnreachableNeurovaultClient:
        def __init__(self, access_token=None, **kwargs):
            del access_token, kwargs

        def create_collection(self, name, description=None, full_dataset_url=None):
            calls.append(name)
            raise requests.ConnectionError("neurovault unreachable")

    monkeypatch.setitem(
        sys.modules,
        "pynv",
        types.SimpleNamespace(Client=UnreachableNeurovaultClient),
    )

    meta_analysis = db.session.execute(select(MetaAnalysis)).scalars().first()
    resp = _create_meta_analysis_result(auth_client, meta_analysis)

    assert resp.status_code == 200
    assert calls == []
    record = db.session.get(MetaAnalysisResult, resp.json["id"])
    assert record.neurovault_collection is None


def test_create_meta_analysis_result_records_cli_version(
    session, db, auth_client, user_data
):
    """compose-runner names itself on upload; that version pins NiMARE's."""
    meta_analysis = db.session.execute(select(MetaAnalysis)).scalars().first()
    headers = {"Compose-Upload-Key": meta_analysis.run_key}
    data = {
        "snapshot_studyset": {"name": "my studyset"},
        "snapshot_annotation": {"name": "my_annotation"},
        "meta_analysis_id": meta_analysis.id,
        "cli_version": "0.12.2.dev14+g618cdcef8",
    }
    auth_client.token = None
    resp = auth_client.post("/api/meta-analysis-results", data=data, headers=headers)

    assert resp.status_code == 200
    assert resp.json["cli_version"] == "0.12.2.dev14+g618cdcef8"

    record = db.session.get(MetaAnalysisResult, resp.json["id"])
    assert record.cli_version == "0.12.2.dev14+g618cdcef8"


def test_create_meta_analysis_result_requires_upload_key(
    session, db, auth_client, user_data
):
    meta_analysis = db.session.execute(select(MetaAnalysis)).scalars().first()
    data = {
        "snapshot_studyset": {"name": "my studyset"},
        "snapshot_annotation": {"name": "my_annotation"},
        "meta_analysis_id": meta_analysis.id,
    }

    auth_client.token = None
    resp = auth_client.post("/api/meta-analysis-results", data=data)

    assert resp.status_code == 401


def test_create_meta_analysis_result_no_snapshots(session, db, auth_client, user_data):
    meta_analyses = db.session.execute(select(MetaAnalysis)).scalars().all()
    for meta_analysis in meta_analyses:
        meta_analysis.neurostore_studyset_id = None
        meta_analysis.neurostore_annotation_id = None
        headers = {"Compose-Upload-Key": meta_analysis.run_key}
        data = {
            "snapshot_studyset": {"name": "my studyset"},
            "snapshot_annotation": {"name": "my annotation"},
            "meta_analysis_id": meta_analysis.id,
        }
        auth_client.token = None
        resp = auth_client.post(
            "/api/meta-analysis-results", data=data, headers=headers
        )

        assert resp.status_code == 200


def test_get_meta_analysis_result_detail(session, db, auth_client, user_data):
    meta_analysis = db.session.execute(select(MetaAnalysis)).scalars().first()
    create_resp = _create_meta_analysis_result(auth_client, meta_analysis)
    assert create_resp.status_code == 200
    result_id = create_resp.json["id"]

    get_resp = auth_client.get(f"/api/meta-analysis-results/{result_id}")
    assert get_resp.status_code == 200
    assert get_resp.json["id"] == result_id
    assert get_resp.json["meta_analysis_id"] == meta_analysis.id
    assert get_resp.json["snapshot_studyset_id"] is not None
    assert get_resp.json["snapshot_annotation_id"] is not None


def test_get_meta_analysis_results_list(session, db, auth_client, user_data):
    meta_analysis = db.session.execute(select(MetaAnalysis)).scalars().first()
    create_resp = _create_meta_analysis_result(auth_client, meta_analysis)
    assert create_resp.status_code == 200
    result_id = create_resp.json["id"]

    list_resp = auth_client.get("/api/meta-analysis-results")
    assert list_resp.status_code == 200
    assert list_resp.json["metadata"]["total_count"] >= 1
    assert any(row["id"] == result_id for row in list_resp.json["results"])


def test_get_meta_analysis_results_list_filters_by_meta_analysis(
    session, db, auth_client, user_data
):
    meta_analyses = db.session.execute(select(MetaAnalysis)).scalars().all()
    assert len(meta_analyses) >= 2
    wanted, other = meta_analyses[:2]
    owner_token = auth_client.token
    wanted_ids = {
        _create_meta_analysis_result(auth_client, wanted).json["id"] for _ in range(2)
    }
    other_id = _create_meta_analysis_result(auth_client, other).json["id"]
    # Uploads go by upload key and drop the token; list as the owner, who also
    # sees the results of their unlisted meta-analyses.
    auth_client.token = owner_token

    resp = auth_client.get(f"/api/meta-analysis-results?meta_analysis_id={wanted.id}")
    assert resp.status_code == 200
    assert resp.json["metadata"]["total_count"] == 2
    assert {row["id"] for row in resp.json["results"]} == wanted_ids
    assert {row["meta_analysis_id"] for row in resp.json["results"]} == {wanted.id}

    resp = auth_client.get(f"/api/meta-analysis-results?meta_analysis_id={other.id}")
    assert [row["id"] for row in resp.json["results"]] == [other_id]

    resp = auth_client.get("/api/meta-analysis-results?meta_analysis_id=nonexistent")
    assert resp.status_code == 200
    assert resp.json["metadata"]["total_count"] == 0
    assert resp.json["results"] == []

    unfiltered = auth_client.get("/api/meta-analysis-results")
    assert unfiltered.json["metadata"]["total_count"] >= 3


def test_create_meta_analysis_result_links_snapshot_rows_to_meta_neurostore_refs(
    session, db, auth_client, user_data
):
    meta_analysis = db.session.execute(select(MetaAnalysis)).scalars().first()
    create_resp = _create_meta_analysis_result(auth_client, meta_analysis)
    assert create_resp.status_code == 200

    result = db.session.execute(
        select(MetaAnalysisResult).where(
            MetaAnalysisResult.id == create_resp.json["id"]
        )
    ).scalar_one()

    assert result.studyset_snapshot is not None
    assert result.annotation_snapshot is not None
    assert (
        result.studyset_snapshot.neurostore_id == meta_analysis.neurostore_studyset_id
    )
    assert (
        result.annotation_snapshot.neurostore_id
        == meta_analysis.neurostore_annotation_id
    )
    assert (
        result.annotation_snapshot.snapshot_studyset_id == result.studyset_snapshot_id
    )


def test_create_meta_analysis_result_backfills_existing_canonical_snapshot_refs(
    session, db, auth_client, user_data
):
    meta_analysis = db.session.execute(select(MetaAnalysis)).scalars().first()
    studyset_payload = {"name": "existing canonical studyset"}
    annotation_payload = {"name": "existing canonical annotation"}

    existing_studyset = SnapshotStudyset(
        snapshot=studyset_payload, user=meta_analysis.user
    )
    session.add(existing_studyset)
    session.flush()

    existing_annotation = SnapshotAnnotation(
        snapshot=annotation_payload,
        user=meta_analysis.user,
    )
    session.add(existing_annotation)
    session.flush()

    assert existing_studyset.neurostore_id is None
    assert existing_annotation.neurostore_id is None
    assert existing_annotation.snapshot_studyset_id is None
    session.commit()

    headers = {"Compose-Upload-Key": meta_analysis.run_key}
    auth_client.token = None
    create_resp = auth_client.post(
        "/api/meta-analysis-results",
        data={
            "snapshot_studyset": studyset_payload,
            "snapshot_annotation": annotation_payload,
            "meta_analysis_id": meta_analysis.id,
        },
        headers=headers,
    )
    assert create_resp.status_code == 200

    session.expire(existing_studyset)
    session.expire(existing_annotation)

    assert existing_studyset.neurostore_id == meta_analysis.neurostore_studyset_id
    assert existing_annotation.neurostore_id == meta_analysis.neurostore_annotation_id
    assert existing_annotation.snapshot_studyset_id == existing_studyset.id


def test_put_meta_analysis_result_with_celery(
    session,
    app,
    db,
    auth_client,
    meta_analysis_cached_result_files,
    celery_app,
    mock_pynv,
    mock_ns,
):
    # Celery eager mode is set in the fixture for test isolation and reliability
    """
    Comprehensive test for MetaAnalysisResultsView.put that triggers actual Celery task execution.
    Ensures files are processed and tasks executed as in production.
    """
    # Recommend: Ensure CELERY_TASK_ALWAYS_EAGER is set for synchronous Celery execution
    app.config["CELERY_TASK_ALWAYS_EAGER"] = True

    meta_analysis_id = meta_analysis_cached_result_files["meta_analysis_id"]
    maps = meta_analysis_cached_result_files["maps"]
    tables = meta_analysis_cached_result_files["tables"]

    # Step 1: Create the meta analysis result (POST)
    from neurosynth_compose.models import MetaAnalysis

    meta_analysis = db.session.execute(
        select(MetaAnalysis).where(MetaAnalysis.id == meta_analysis_id)
    ).scalar_one_or_none()
    headers = {"Compose-Upload-Key": meta_analysis.run_key}
    post_data = {
        "snapshot_studyset": {"name": "my studyset"},
        "snapshot_annotation": {"name": "my_annotation"},
        "meta_analysis_id": meta_analysis_id,
    }
    resp_post = auth_client.post(
        "/api/meta-analysis-results", data=post_data, headers=headers
    )
    assert resp_post.status_code == 200
    meta_analysis_result_id = resp_post.json["id"]

    # Step 2: Parse tables into cluster_tables and diagnostic_tables
    cluster_tables = []
    diagnostic_tables = []
    for table_path in tables:
        fname = str(table_path).lower()
        # Simple heuristic: filename contains 'cluster' or 'diagnostic'
        if "clust" in fname:
            cluster_tables.append(table_path)
        elif "diag" in fname:
            diagnostic_tables.append(table_path)

    # Prepare data dict for upload (single or multiple files per key)
    def build_files_payload():
        payload = []
        handles = []

        def add_files(field, paths):
            for path in paths:
                fobj = open(path, "rb")
                payload.append((field, (path.name, fobj, "application/octet-stream")))
                handles.append(fobj)

        add_files("statistical_maps", maps)
        add_files("cluster_tables", cluster_tables)
        add_files("diagnostic_tables", diagnostic_tables)
        payload.append(("method_description", (None, "An ALE meta-analysis.")))
        return payload, handles

    files_payload, file_handles = build_files_payload()

    try:
        # PUT request to update meta analysis result
        resp = auth_client.put(
            f"/api/meta-analysis-results/{meta_analysis_result_id}",
            data=files_payload,
            headers=headers,
            content_type="multipart/form-data",
            json_dump=False,
        )

        # Validate response
        assert resp.status_code == 200, resp.json
    finally:
        for fobj in file_handles:
            fobj.close()
    # Optionally, check database changes and Celery task effects
    updated_result = db.session.execute(
        select(MetaAnalysis).where(MetaAnalysis.id == meta_analysis_id)
    ).scalar_one_or_none()
    assert updated_result is not None

    # Assign meta_analysis_result before use
    meta_analysis_result = db.session.execute(
        select(MetaAnalysisResult).where(
            MetaAnalysisResult.id == meta_analysis_result_id
        )
    ).scalar_one()
    assert meta_analysis_result is not None, "MetaAnalysisResult object not found"
    assert meta_analysis_result.method_description == "An ALE meta-analysis."

    # Inspect NeurovaultCollection and NeurovaultFile statuses
    nv_collection = db.session.execute(
        select(NeurovaultCollection).where(
            NeurovaultCollection.result_id == meta_analysis_result.id
        )
    ).scalar_one_or_none()
    assert nv_collection is not None, "NeurovaultCollection object not found"

    # Inspect NeurostoreAnalysis execution status
    neurostore_analysis = db.session.execute(
        select(NeurostoreAnalysis).where(
            NeurostoreAnalysis.meta_analysis_id == meta_analysis_id
        )
    ).scalar_one_or_none()
    assert neurostore_analysis is not None, "NeurostoreAnalysis object not found"
    assert neurostore_analysis.status == "OK", (
        f"NeurostoreAnalysis.status is '{neurostore_analysis.status}', expected 'OK'; "
        f"exception: {neurostore_analysis.exception}"
    )
    # Further assertions can be added to validate Neurovault/Neurostore integration

    # PREP Files again
    files_payload, second_handles = build_files_payload()

    try:
        # RUN the put request again to see how it handles repeats
        resp2 = auth_client.put(
            f"/api/meta-analysis-results/{meta_analysis_result_id}",
            data=files_payload,
            headers=headers,
            content_type="multipart/form-data",
            json_dump=False,
        )

        assert resp2.status_code == 200, resp2.json
        assert neurostore_analysis.status == "OK"
    finally:
        for fobj in second_handles:
            fobj.close()


def test_put_meta_analysis_result_requires_upload_key(
    session, db, auth_client, user_data
):
    meta_analysis = db.session.execute(select(MetaAnalysis)).scalars().first()
    headers = {"Compose-Upload-Key": meta_analysis.run_key}
    post_data = {
        "snapshot_studyset": {"name": "my studyset"},
        "snapshot_annotation": {"name": "my_annotation"},
        "meta_analysis_id": meta_analysis.id,
    }

    auth_client.token = None
    create_resp = auth_client.post(
        "/api/meta-analysis-results", data=post_data, headers=headers
    )
    assert create_resp.status_code == 200
    result_id = create_resp.json["id"]

    # Attempt to update without providing the upload key should fail auth
    update_resp = auth_client.put(
        f"/api/meta-analysis-results/{result_id}",
        data={"meta_analysis_id": meta_analysis.id},
    )

    assert update_resp.status_code == 401


def test_put_meta_analysis_result_stores_method_description(
    session, db, auth_client, user_data
):
    """compose-runner reports NiMARE's method description and its BibTeX."""
    meta_analysis = db.session.execute(select(MetaAnalysis)).scalars().first()
    headers = {"Compose-Upload-Key": meta_analysis.run_key}
    create_resp = _create_meta_analysis_result(auth_client, meta_analysis)
    assert create_resp.status_code == 200
    result_id = create_resp.json["id"]

    description = "An ALE meta-analysis was performed with NiMARE \\citep{Salo2023}."
    references = "@article{Salo2023,\n  title = {NiMARE},\n}\n"

    update_resp = auth_client.put(
        f"/api/meta-analysis-results/{result_id}",
        data=[
            # (None, value) makes httpx emit a plain multipart field rather
            # than a file part, matching how compose-runner posts them.
            ("method_description", (None, description)),
            ("method_references", (None, references)),
        ],
        headers=headers,
        content_type="multipart/form-data",
        json_dump=False,
    )

    assert update_resp.status_code == 200, update_resp.json
    assert update_resp.json["method_description"] == description
    assert update_resp.json["method_references"] == references

    record = db.session.get(MetaAnalysisResult, result_id)
    session.refresh(record)
    assert record.method_description == description
    assert record.method_references == references

    get_resp = auth_client.get(f"/api/meta-analysis-results/{result_id}")
    assert get_resp.status_code == 200
    assert get_resp.json["method_description"] == description
    assert get_resp.json["method_references"] == references

    # Multipart has no way to say "leave this alone", so a later upload that
    # sends empty values must not blank out what is already stored.
    repeat_resp = auth_client.put(
        f"/api/meta-analysis-results/{result_id}",
        data=[
            ("method_description", (None, "")),
            ("method_references", (None, "")),
        ],
        headers=headers,
        content_type="multipart/form-data",
        json_dump=False,
    )

    assert repeat_resp.status_code == 200, repeat_resp.json
    assert repeat_resp.json["method_description"] == description
    assert repeat_resp.json["method_references"] == references
