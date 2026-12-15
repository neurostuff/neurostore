import pytest
from sqlalchemy import select

from neurosynth_compose.models import (
    MetaAnalysisResult,
    NeurostoreAnnotation,
    NeurostoreStudyset,
    Project,
    User,
)
from neurosynth_compose.schemas import MetaAnalysisSchema
from neurosynth_compose.tests.conftest import MockNeurostoreSession


def test_project_type_is_an_enum():
    assert Project.__table__.c.type.type.enums == ["CBMA", "IBMA"]


@pytest.mark.parametrize("project_type", ["CBMA", "IBMA"])
def test_create_project_with_type(project_type, auth_client):
    response = auth_client.post(
        "/api/projects",
        data={"name": f"{project_type} project", "type": project_type},
    )

    assert response.status_code == 200
    assert response.json["type"] == project_type


def test_create_project_defaults_to_cbma(auth_client):
    response = auth_client.post("/api/projects", data={"name": "default project"})

    assert response.status_code == 200
    assert response.json["type"] == "CBMA"


def test_create_project_rejects_invalid_type(auth_client):
    response = auth_client.post(
        "/api/projects", data={"name": "invalid project", "type": "invalid"}
    )

    assert response.status_code == 422


def test_get_all_projects(session, app, auth_client, user_data):
    projects = session.execute(select(Project)).scalars().all()

    project_ids = set(
        [
            m.id
            for m in projects
            if (m.public and not m.draft)
            or getattr(m.user, "external_id", None) == auth_client.username
        ]
    )

    returned_projects = auth_client.get("/api/projects")
    assert returned_projects.status_code == 200
    returned_ids = set([p["id"] for p in returned_projects.json["results"]])

    assert project_ids == returned_ids


def test_project_info(session, app, auth_client, user_data):
    proj = session.execute(select(Project)).scalars().first()

    info_resp = auth_client.get(f"/api/projects/{proj.id}?info=true")
    assert info_resp.status_code == 200

    info_fields = [
        f
        for f, v in MetaAnalysisSchema._declared_fields.items()
        if v.metadata.get("info_field")
    ]

    meta_analysis = info_resp.json["meta_analyses"][0]

    for f in info_fields:
        assert f in meta_analysis


def test_project_neurostore_reference_attributes(session, app, auth_client, user_data):
    """Project responses should expose only the explicit neurostore reference IDs."""
    proj = session.execute(select(Project)).scalars().first()

    resp = auth_client.get(f"/api/projects/{proj.id}")
    assert resp.status_code == 200

    project_data = resp.json

    assert "studyset" not in project_data
    assert "annotation" not in project_data
    assert "neurostore_studyset_id" in project_data
    assert "neurostore_annotation_id" in project_data
    assert isinstance(project_data["neurostore_studyset_id"], str)
    assert isinstance(project_data["neurostore_annotation_id"], str)


def test_get_all_projects_include_provenance_defaults_true(
    session, app, auth_client, user_data
):
    response = auth_client.get("/api/projects")
    assert response.status_code == 200
    assert response.json["results"]
    assert "provenance" in response.json["results"][0]


def test_get_all_projects_filters_provenance_for_project_cards(
    session, app, auth_client, user_data
):
    response = auth_client.get("/api/projects")
    assert response.status_code == 200
    assert response.json["results"]

    allowed_top_level = {
        "curationMetadata",
        "extractionMetadata",
        "metaAnalysisMetadata",
        "origin",
        "synthesizerReview",
    }

    for project in response.json["results"]:
        provenance = project["provenance"] or {}
        assert set(provenance).issubset(allowed_top_level)

        curation_metadata = provenance.get("curationMetadata") or {}
        assert set(curation_metadata).issubset({"columns", "prismaConfig"})
        for column in curation_metadata.get("columns", []):
            assert set(column) == {"stubStudies"}
            for stub in column["stubStudies"]:
                assert set(stub) == {"exclusionTag", "tags"}
                for tag in stub["tags"]:
                    assert set(tag) == {"id"}

        prisma_config = curation_metadata.get("prismaConfig") or {}
        assert set(prisma_config).issubset({"isPrisma"})

        extraction_metadata = provenance.get("extractionMetadata") or {}
        assert set(extraction_metadata).issubset({"studysetId", "studyStatusList"})
        for status in extraction_metadata.get("studyStatusList", []):
            assert set(status).issubset({"id", "status"})

        meta_analysis_metadata = provenance.get("metaAnalysisMetadata") or {}
        assert set(meta_analysis_metadata).issubset({"canEditMetaAnalyses"})


def test_a_pushed_projects_card_carries_its_origin_and_a_review_marker(
    session, app, auth_client, user_data
):
    """The card's chip reads origin, and a project pushed with its review opens
    on the Review tab: the list keeps both, but not the review document."""
    card_origin = {
        "schema": 2,
        "source": "synthesizer",
        "agent": "claude-code",
        "pushed_at": "2026-12-15T12:00:00+00:00",
        "judges": {"harness": "claude-code", "model": "claude-sonnet-5-5"},
    }
    origin = {
        **card_origin,
        "protocol": {"version": 2, "versions": [{"version": 1}, {"version": 2}]},
        "counts": {"records": 120, "included": 15},
    }
    review = {"schema": 1, "stages": [{"stage": "abstract", "studies": ["x"] * 50}]}
    created = auth_client.post(
        "/api/projects",
        data={
            "name": "a pushed review's project",
            "provenance": {
                "origin": origin,
                "synthesizerReview": review,
                "metaAnalysisMetadata": {"canEditMetaAnalyses": True},
            },
        },
    )
    assert created.status_code == 200

    listed = auth_client.get("/api/projects?name=a pushed review's project")
    assert listed.status_code == 200
    card = next(p for p in listed.json["results"] if p["id"] == created.json["id"])
    assert card["provenance"]["origin"] == card_origin
    assert card["provenance"]["synthesizerReview"] == {"schema": 1}

    detail = auth_client.get(f"/api/projects/{created.json['id']}")
    assert detail.json["provenance"]["origin"] == origin
    assert detail.json["provenance"]["synthesizerReview"] == review


def test_get_all_projects_can_exclude_provenance(session, app, auth_client, user_data):
    response = auth_client.get("/api/projects?include_provenance=false")
    assert response.status_code == 200
    assert response.json["results"]
    assert all(project["provenance"] is None for project in response.json["results"])


def test_get_project_detail_can_exclude_provenance(
    session, app, auth_client, user_data
):
    proj = session.execute(select(Project)).scalars().first()

    response = auth_client.get(f"/api/projects/{proj.id}?include_provenance=false")
    assert response.status_code == 200
    assert response.json["provenance"] is None


def test_delete_project(session, app, auth_client, user_data):
    # select a project owned by the authenticated client to ensure ownership checks pass
    project = (
        session.execute(
            select(Project)
            .join(Project.user)
            .where(User.external_id == auth_client.username)
        )
        .scalars()
        .first()
    )

    # add a meta-analysis result
    project.meta_analyses[0].results.append(MetaAnalysisResult())

    session.add(project)
    # ASGI handlers use independent request-scoped sessions, so commit setup
    # rows that the endpoint must see.
    session.commit()

    bad_delete = auth_client.delete(f"/api/projects/{project.id}")

    assert bad_delete.status_code == 409

    for result in list(project.meta_analyses[0].results):
        session.delete(result)
    session.commit()

    good_delete = auth_client.delete(f"/api/projects/{project.id}")

    assert good_delete.status_code == 204


def test_total_count(session, app, auth_client, user_data):
    response = auth_client.get("/api/projects")
    assert response.status_code == 200
    assert "total_count" in response.json["metadata"]


def test_projects_list_allows_missing_neurostore_study(
    session, app, auth_client, user_data
):
    user = session.execute(
        select(User).where(User.external_id == auth_client.username)
    ).scalar_one()
    project = Project(
        name="legacy project without neurostore study",
        user=user,
        public=True,
        draft=False,
    )
    session.add(project)
    session.commit()
    project_id = project.id

    response = auth_client.get("/api/projects")
    assert response.status_code == 200

    returned_project = next(
        p for p in response.json["results"] if p["id"] == project_id
    )
    assert returned_project["neurostore_study"] is None
    assert returned_project["neurostore_url"] is None


def test_filter_by_user_id(session, app, auth_client, user_data):
    # Add some projects to the database
    # ...

    user_id = auth_client.username
    response = auth_client.get(f"/api/projects?user_id={user_id}")
    assert response.status_code == 200
    for project in response.json["results"]:
        assert project["user"] == user_id


def test_search_capabilities(session, app, auth_client, user_data):
    # Add some projects to the database
    # ...

    search_term = "test"
    response = auth_client.get(f"/api/projects?search={search_term}")
    assert response.status_code == 200


def test_update_project_creates_missing_neurostore_reference_rows(
    session, app, auth_client, user_data
):
    project = (
        session.execute(
            select(Project)
            .join(Project.user)
            .where(User.external_id == auth_client.username)
        )
        .scalars()
        .first()
    )
    assert project is not None

    studyset_ref_id = "ie8dzf2iSf63"
    annotation_ref_id = "D6HhzHy73VGN"

    assert session.get(NeurostoreStudyset, studyset_ref_id) is None
    assert session.get(NeurostoreAnnotation, annotation_ref_id) is None

    response = auth_client.put(
        f"/api/projects/{project.id}",
        data={
            "neurostore_studyset_id": studyset_ref_id,
            "neurostore_annotation_id": annotation_ref_id,
            "provenance": {
                "extractionMetadata": {
                    "studysetId": studyset_ref_id,
                    "annotationId": annotation_ref_id,
                    "studyStatusList": [],
                }
            },
        },
    )

    assert response.status_code == 200
    assert response.json["neurostore_studyset_id"] == studyset_ref_id
    assert response.json["neurostore_annotation_id"] == annotation_ref_id
    assert session.get(NeurostoreStudyset, studyset_ref_id) is not None
    assert session.get(NeurostoreAnnotation, annotation_ref_id) is not None


def test_clone_public_project_creates_new_project(
    session, auth_client, user_data, reset_ns_session, mock_ns
):
    source_project = (
        session.execute(
            select(Project)
            .join(Project.user)
            .where(User.external_id != auth_client.username)
            .where(Project.public == True)  # noqa: E712
        )
        .scalars()
        .first()
    )
    assert source_project is not None

    source_meta_ids = [ma.id for ma in source_project.meta_analyses]
    response = auth_client.post(f"/api/projects?source_id={source_project.id}", data={})

    assert response.status_code == 200
    payload = response.json

    assert payload["id"] != source_project.id
    assert payload["user"] == auth_client.username
    assert len(payload["meta_analyses"]) == len(source_meta_ids)
    assert set(payload["meta_analyses"]) != set(source_meta_ids)

    cloned_project = (
        session.execute(select(Project).where(Project.id == payload["id"]))
        .scalars()
        .one()
    )
    assert cloned_project.user.external_id == auth_client.username
    assert (
        cloned_project.neurostore_studyset_id
        and cloned_project.neurostore_studyset_id
        != source_project.neurostore_studyset_id
    )
    if source_project.neurostore_annotation_id is not None:
        assert (
            cloned_project.neurostore_annotation_id
            != source_project.neurostore_annotation_id
        )
    else:
        assert cloned_project.neurostore_annotation_id is None

    expected_auth = f"Bearer {auth_client.token}"
    auth_headers = {
        call["headers"].get("Authorization")
        for call in MockNeurostoreSession.call_log
        if call["method"] == "POST"
    }
    assert expected_auth in auth_headers


def test_clone_private_project_forbidden(
    session, auth_client, user_data, reset_ns_session, mock_ns
):
    private_project = (
        session.execute(
            select(Project)
            .join(Project.user)
            .where(User.external_id != auth_client.username)
            .where(Project.public == False)  # noqa: E712
        )
        .scalars()
        .first()
    )
    assert private_project is not None

    resp = auth_client.post(f"/api/projects?source_id={private_project.id}", data={})

    assert resp.status_code == 403


def test_clone_public_project_without_annotations(
    session, auth_client, user_data, reset_ns_session, mock_ns
):
    source_project = (
        session.execute(
            select(Project)
            .join(Project.user)
            .where(User.external_id != auth_client.username)
            .where(Project.public == True)  # noqa: E712
        )
        .scalars()
        .first()
    )
    assert source_project is not None
    assert source_project.neurostore_annotation_id is not None

    response = auth_client.post(
        f"/api/projects?source_id={source_project.id}&copy_annotations=false",
        data={},
    )

    assert response.status_code == 200
    payload = response.json
    assert payload["neurostore_annotation_id"] is None

    cloned_project = (
        session.execute(select(Project).where(Project.id == payload["id"]))
        .scalars()
        .one()
    )
    assert cloned_project.neurostore_annotation_id is None

    # ensure query parameter propagated
    assert any(
        call["path"].endswith("copy_annotations=false")
        for call in MockNeurostoreSession.call_log
        if call["method"] == "POST" and call["path"].startswith("/api/studysets")
    )


def test_a_clone_of_a_tool_managed_project_is_neither_locked_nor_kept(
    session, auth_client, user_data, reset_ns_session, mock_ns
):
    """No push reaches a copy, so it drops the tool's provenance.managed (the edit lock, or
    the promise that edits are kept, ADR 0026) and keeps where it came from."""
    source_project = (
        session.execute(
            select(Project)
            .join(Project.user)
            .where(User.external_id != auth_client.username)
            .where(Project.public == True)  # noqa: E712
        )
        .scalars()
        .first()
    )
    origin = {"schema": 2, "source": "synthesizer"}
    added = {
        "origin": origin,
        "managed": {"by": "synthesizer", "parts": ["curation"], "keeps": "edits"},
    }
    try:  # with curation in tables (#1977), a project's provenance is assembled by its store
        from neurosynth_compose.curation import store as curation_store
    except ImportError:
        source_project.provenance = dict(source_project.provenance or {}, **added)
    else:
        curation_store.save(
            source_project, dict(curation_store.document(source_project) or {}, **added)
        )
    session.commit()

    response = auth_client.post(
        f"/api/projects?source_id={source_project.id}&copy_annotations=false",
        data={},
    )

    assert response.status_code == 200
    cloned = auth_client.get(f"/api/projects/{response.json['id']}").json["provenance"]
    assert "managed" not in cloned
    assert cloned["origin"] == origin
    source = auth_client.get(f"/api/projects/{source_project.id}").json["provenance"]
    assert source["managed"]["keeps"] == "edits"


def test_update_project_public_without_meta_cascade(
    session, auth_client, user_data, reset_ns_session, mock_ns
):
    project = (
        session.execute(
            select(Project)
            .join(Project.user)
            .where(User.external_id == auth_client.username)
            .where(Project.meta_analyses.any())
        )
        .scalars()
        .first()
    )
    assert project is not None

    project.public = False
    for meta in project.meta_analyses:
        meta.public = False
    session.add(project)
    session.commit()

    response = auth_client.put(f"/api/projects/{project.id}", data={"public": True})
    assert response.status_code == 200
    assert response.json["public"] is True

    session.expire_all()
    updated_project = (
        session.execute(select(Project).where(Project.id == project.id)).scalars().one()
    )
    assert updated_project.public is True
    assert all(meta.public is False for meta in updated_project.meta_analyses)


def test_update_project_public_with_meta_cascade(
    session, auth_client, user_data, reset_ns_session, mock_ns
):
    project = (
        session.execute(
            select(Project)
            .join(Project.user)
            .where(User.external_id == auth_client.username)
            .where(Project.meta_analyses.any())
        )
        .scalars()
        .first()
    )
    assert project is not None

    project.public = False
    for meta in project.meta_analyses:
        meta.public = False
    session.add(project)
    session.commit()

    update_public = auth_client.put(
        f"/api/projects/{project.id}?sync_meta_analyses_public=true",
        data={"public": True},
    )
    assert update_public.status_code == 200
    assert update_public.json["public"] is True

    session.expire_all()
    updated_project = (
        session.execute(select(Project).where(Project.id == project.id)).scalars().one()
    )
    assert updated_project.public is True
    assert all(meta.public is True for meta in updated_project.meta_analyses)
    session.rollback()

    update_private = auth_client.put(
        f"/api/projects/{project.id}?sync_meta_analyses_public=true",
        data={"public": False},
    )
    assert update_private.status_code == 200
    assert update_private.json["public"] is False

    session.expire_all()
    private_project = (
        session.execute(select(Project).where(Project.id == project.id)).scalars().one()
    )
    assert private_project.public is False
    assert all(meta.public is False for meta in private_project.meta_analyses)
