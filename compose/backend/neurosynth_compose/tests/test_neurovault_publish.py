"""Publishing a project, or one of its meta-analyses, publishes its unlisted collections."""

import sys
import types

import pytest
from sqlalchemy import select

from neurosynth_compose.models import NeurovaultCollection
from neurosynth_compose.schemas import MetaAnalysisResultSchema
from neurosynth_compose.tests.test_neurovault_unlisted import TOKEN, _stored_result


@pytest.fixture
def neurovault(monkeypatch):
    """pynv as NeuroVault answers it; the publication task runs at once instead of on Celery."""
    from neurosynth_compose.resources import tasks

    fake = types.SimpleNamespace(updated=[])

    class FakeClient:
        def __init__(self, access_token=None):
            del access_token

        def request(self, method, endpoint, json=None, **kwargs):
            fake.updated.append((method, endpoint, json))
            return types.SimpleNamespace(json=lambda: {"id": 77, "private": False})

    monkeypatch.setitem(sys.modules, "pynv", types.SimpleNamespace(Client=FakeClient))
    monkeypatch.setattr(
        tasks.publish_neurovault_collection,
        "delay",
        lambda *args: tasks.publish_neurovault_collection.run(*args),
    )
    return fake


def _owner(auth_clients, user_id):
    return next(c for c in auth_clients if c.username == user_id)


def _collection(session, collection_id):
    session.expire_all()
    return session.execute(
        select(NeurovaultCollection).where(NeurovaultCollection.id == collection_id)
    ).scalar_one()


def test_publishing_the_project_publishes_its_unlisted_collections(
    session, auth_clients, user_data, neurovault
):
    meta, result, collection, _ = _stored_result(session, public=False, token=TOKEN)
    project = meta.project
    project.public = False
    session.commit()

    resp = _owner(auth_clients, project.user_id).put(
        f"/api/projects/{project.id}?sync_meta_analyses_public=true", data={"public": True}
    )

    assert resp.status_code == 200
    # NeuroVault changes a private collection only through my_collections, by its id.
    assert neurovault.updated == [("patch", "my_collections/77", {"private": False})]
    assert _collection(session, collection.id).private is False
    links = MetaAnalysisResultSchema().dump(result)["neurovault_collection"]
    assert links["url"] == "https://neurovault.org/api/collections/77"


def test_publishing_one_meta_analysis_publishes_its_collection(
    session, auth_clients, user_data, neurovault
):
    meta, _, collection, _ = _stored_result(session, public=False, token=TOKEN)

    resp = _owner(auth_clients, meta.user_id).put(
        f"/api/meta-analyses/{meta.id}", data={"public": True}
    )

    assert resp.status_code == 200
    assert neurovault.updated == [("patch", "my_collections/77", {"private": False})]
    assert _collection(session, collection.id).private is False


def test_a_project_kept_unlisted_leaves_its_collections_unlisted(
    session, auth_clients, user_data, neurovault
):
    meta, _, collection, _ = _stored_result(session, public=False, token=TOKEN)

    resp = _owner(auth_clients, meta.project.user_id).put(
        f"/api/projects/{meta.project.id}", data={"name": "renamed"}
    )

    assert resp.status_code == 200
    assert neurovault.updated == []
    assert _collection(session, collection.id).private is True


def test_the_task_does_nothing_once_the_meta_analysis_is_unlisted_again(
    session, user_data, neurovault
):
    from neurosynth_compose.resources.tasks import publish_neurovault_collection

    _, _, collection, _ = _stored_result(session, public=False, token=TOKEN)

    out = publish_neurovault_collection(collection.id)

    assert out["published"] is False and neurovault.updated == []
    assert _collection(session, collection.id).private is True
