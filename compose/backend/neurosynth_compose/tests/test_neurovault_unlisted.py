"""An unlisted meta-analysis gets an unlisted NeuroVault collection, reached by its token."""

import logging
import sys
import types

import pytest
from sqlalchemy import select
from starlette.exceptions import HTTPException

from neurosynth_compose.models import (
    MetaAnalysis,
    MetaAnalysisResult,
    NeurovaultCollection,
    NeurovaultFile,
)
from neurosynth_compose.schemas import MetaAnalysisResultSchema

TOKEN = "QWERTYUI"


@pytest.fixture(autouse=True)
def mock_create_neurovault_collection():
    # Override the global autouse fixture: these tests run the real function.
    yield


@pytest.fixture
def neurovault(monkeypatch):
    """A stand-in for pynv: records what it is asked, and answers as NeuroVault does."""
    fake = types.SimpleNamespace(created=[], uploads=[], url=None)

    class FakeClient:
        def __init__(self, access_token=None):
            del access_token

        def create_collection(self, name, **data):
            fake.created.append(data)
            cid = TOKEN if data.get("private") else 77
            return {"id": 77, "url": fake.url or f"https://neurovault.org/collections/{cid}/"}

        def add_image(self, collection_id, file, **data):
            fake.uploads.append(collection_id)
            return {
                "id": 5,
                "url": f"https://neurovault.org/collections/{collection_id}/images/5/",
                "file": f"https://neurovault.org/media/images/{collection_id}/z.nii.gz",
                "target_template_image": "GenericMNI",
            }

    monkeypatch.setitem(sys.modules, "pynv", types.SimpleNamespace(Client=FakeClient))
    return fake


def _create(app, public, unlisted_collections=True):
    from neurosynth_compose.resources.analysis import create_neurovault_collection

    settings = dict(
        app.config,
        NEUROVAULT_ACCESS_TOKEN="token",
        NEUROVAULT_UNLISTED_COLLECTIONS=unlisted_collections,
    )
    meta = types.SimpleNamespace(name="m", description=None, id="meta1", public=public)
    nv_collection = types.SimpleNamespace(
        result=types.SimpleNamespace(meta_analysis=meta),
        collection_id=None,
        private=False,
        private_token=None,
    )
    create_neurovault_collection(
        nv_collection,
        public_base_url="http://example.com/",
        settings=settings,
        logger=logging.getLogger(__name__),
    )
    return nv_collection


def test_an_unlisted_meta_analysis_gets_an_unlisted_collection(app, neurovault):
    nv_collection = _create(app, public=False)

    assert neurovault.created[0]["private"] is True
    assert (nv_collection.collection_id, nv_collection.private) == (77, True)
    assert nv_collection.private_token == TOKEN


def test_a_public_meta_analysis_gets_a_public_collection(app, neurovault):
    nv_collection = _create(app, public=True)

    assert "private" not in neurovault.created[0]
    assert (nv_collection.private, nv_collection.private_token) == (False, None)


def test_collections_stay_public_until_the_setting_is_on(app, neurovault):
    nv_collection = _create(app, public=False, unlisted_collections=False)

    assert "private" not in neurovault.created[0]
    assert (nv_collection.private, nv_collection.private_token) == (False, None)


def test_a_private_link_neurovault_cannot_resolve_is_refused_at_once(app, neurovault):
    # NeuroVault's lookup takes only an eight-capital token. Without one, uploads to the
    # collection are refused, and another name would only make another collection.
    neurovault.url = "https://neurovault.org/collections/3f2a9c1e/"

    with pytest.raises(HTTPException) as refused:
        _create(app, public=False)

    assert refused.value.status_code == 502
    assert len(neurovault.created) == 1


def _stored_result(session, public, token):
    meta_analysis = session.execute(select(MetaAnalysis)).scalars().first()
    meta_analysis.public = public
    result = MetaAnalysisResult(meta_analysis=meta_analysis)
    collection = NeurovaultCollection(
        result=result, collection_id=77, private=bool(token), private_token=token
    )
    file = NeurovaultFile(neurovault_collection=collection, image_id=5, status="OK")
    session.add_all([meta_analysis, result, collection, file])
    session.commit()
    return meta_analysis, result, collection, file


def test_an_unlisted_collection_is_linked_by_its_token(session, user_data):
    _, result, _, _ = _stored_result(session, public=False, token=TOKEN)

    collection = MetaAnalysisResultSchema().dump(result)["neurovault_collection"]

    assert collection["private"] is True
    assert collection["url"] == f"https://neurovault.org/api/collections/{TOKEN}"
    assert collection["files"][0]["url"] == f"https://neurovault.org/api/images/{TOKEN}-5"


def test_a_public_collection_is_linked_by_its_id(session, user_data):
    _, result, _, _ = _stored_result(session, public=True, token=None)

    collection = MetaAnalysisResultSchema().dump(result)["neurovault_collection"]

    assert collection["private"] is False
    assert collection["url"] == "https://neurovault.org/api/collections/77"
    assert collection["files"][0]["url"] == "https://neurovault.org/api/images/5"


@pytest.mark.parametrize("token, sent_to", [(TOKEN, TOKEN), (None, 77)])
def test_maps_are_uploaded_to_the_token_of_an_unlisted_collection(
    session, user_data, neurovault, tmp_path, token, sent_to
):
    from neurosynth_compose.resources.tasks import file_upload_neurovault

    file_id = _stored_result(session, public=token is None, token=token)[3].id
    path = tmp_path / "z.nii.gz"
    path.write_bytes(b"")

    file_upload_neurovault(str(path), file_id, "token")

    assert neurovault.uploads == [sent_to]
    status = session.execute(
        select(NeurovaultFile.status).where(NeurovaultFile.id == file_id)
    ).scalar_one()
    assert status == "OK"


def _listed(client, path):
    resp = client.get(f"/api/{path}")
    assert resp.status_code == 200
    return {record["id"] for record in resp.json["results"]}


@pytest.mark.parametrize(
    "path, record",
    [("meta-analysis-results", 1), ("neurovault-collections", 2), ("neurovault-files", 3)],
)
def test_lists_leave_out_an_unlisted_meta_analysis(
    session, app, auth_clients, user_data, path, record
):
    from neurosynth_compose.tests.request_utils import Client

    stored = _stored_result(session, public=False, token=TOKEN)
    record_id = stored[record].id
    owner = next(c for c in auth_clients if c.username == stored[0].user_id)
    other = next(c for c in auth_clients if c.username != stored[0].user_id)
    anonymous = Client(token=None, asgi_app=app.asgi_app)

    assert record_id in _listed(owner, path)
    assert record_id not in _listed(other, path)
    assert record_id not in _listed(anonymous, path)
    # Unlisted, not locked: whoever has the id still reads it, as with the project.
    assert anonymous.get(f"/api/{path}/{record_id}").status_code == 200


@pytest.mark.parametrize(
    "path, record",
    [("meta-analysis-results", 1), ("neurovault-collections", 2), ("neurovault-files", 3)],
)
def test_lists_keep_a_public_meta_analysis(session, app, user_data, path, record):
    from neurosynth_compose.tests.request_utils import Client

    stored = _stored_result(session, public=True, token=None)

    assert stored[record].id in _listed(Client(token=None, asgi_app=app.asgi_app), path)


def test_a_file_of_an_unlisted_collection_is_linked_by_its_token(
    session, app, user_data
):
    from neurosynth_compose.tests.request_utils import Client

    file = _stored_result(session, public=False, token=TOKEN)[3]

    resp = Client(token=None, asgi_app=app.asgi_app).get(f"/api/neurovault-files/{file.id}")

    assert resp.json["url"] == f"https://neurovault.org/api/images/{TOKEN}-5"
