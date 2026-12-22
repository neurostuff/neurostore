from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import update

from neurosynth_compose.models import MetaAnalysis, Project


@pytest.mark.parametrize(
    "endpoint,model",
    [
        ("meta-analyses", MetaAnalysis),
        ("projects", Project),
    ],
)
def test_page_and_page_size(session, app, auth_client, user_data, db, endpoint, model):
    first_page = auth_client.get(f"/api/{endpoint}?page=1&page_size=100")
    assert first_page.status_code == 200
    object_ids = set([m["id"] for m in first_page.json["results"]])
    total_count = first_page.json["metadata"]["total_count"]
    returned_ids = []
    for num in range(1, total_count + 1):
        page = auth_client.get(f"/api/{endpoint}?page={num}&page_size=1")
        assert page.status_code == 200
        assert len(page.json["results"]) == 1
        returned_ids.append(page.json["results"][0]["id"])

    assert object_ids == set(returned_ids)


@pytest.mark.parametrize(
    "endpoint",
    [
        "meta-analyses",
        "projects",
    ],
)
@pytest.mark.parametrize(
    "sort_col",
    [
        "created_at",
        "updated_at",
        "name",
        "description",
    ],
)
def test_desc_and_sort_col(session, app, auth_client, user_data, endpoint, sort_col):
    descend = auth_client.get(f"/api/{endpoint}?desc=true&sort={sort_col}")
    ascend = auth_client.get(f"/api/{endpoint}?desc=false&sort={sort_col}")
    assert descend.status_code == ascend.status_code == 200

    descend_ids = [o["id"] for o in descend.json["results"]]
    ascend_ids = [o["id"] for o in ascend.json["results"]]

    ascend_ids.reverse()
    assert descend_ids == ascend_ids


def test_updated_at_sort_orders_never_edited_projects_by_creation(
    session, app, auth_client, user_data
):
    """A project never edited has no updated_at: it sorts by when it was made."""
    listed = auth_client.get("/api/projects?page_size=100").json["results"]
    never_edited_id, edited_id = listed[0]["id"], listed[1]["id"]
    made = datetime(2025, 1, 1, tzinfo=timezone.utc)
    # Explicit values, so the column's onupdate can't stamp updated_at.
    session.execute(
        update(Project)
        .where(Project.id == never_edited_id)
        .values(created_at=made, updated_at=None)
    )
    session.execute(
        update(Project)
        .where(Project.id == edited_id)
        .values(created_at=made, updated_at=made + timedelta(days=1))
    )
    session.commit()

    for desc, first, last in [
        ("true", edited_id, never_edited_id),
        ("false", never_edited_id, edited_id),
    ]:
        results = auth_client.get(
            f"/api/projects?sort=updated_at&desc={desc}&page_size=100"
        ).json["results"]
        ids = [project["id"] for project in results]
        assert ids.index(first) < ids.index(last)


@pytest.mark.parametrize(
    "endpoint,search_term",
    [
        ("meta-analyses", "meta analysis"),
        ("projects", "project"),
    ],
)
def test_search_name_description(
    session, app, auth_client, user_data, endpoint, search_term
):
    search = auth_client.get(f"/api/{endpoint}?search={search_term}")
    name = auth_client.get(f"/api/{endpoint}?name={search_term}")
    description = auth_client.get(f"/api/{endpoint}?description={search_term}")

    assert search.status_code == name.status_code == description.status_code == 200
    assert len(search.json["results"]) > 0
    assert (
        len(search.json["results"])
        == len(name.json["results"])
        == len(description.json["results"])
    )
