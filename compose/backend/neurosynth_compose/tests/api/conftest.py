import pytest

from neurosynth_compose.resources import auth
from neurosynth_compose.settings import load_settings
from neurosynth_compose.tests.api.test_agent_tokens import Signer
from neurosynth_compose.tests.request_utils import Client


@pytest.fixture
def signer(monkeypatch):
    signer = Signer(load_settings())
    monkeypatch.setattr(auth, "_fetch_jwks", lambda base_url: signer.jwks)
    monkeypatch.setattr(auth, "_jwks_cache", {})
    return signer


@pytest.fixture
def agent_client(app, signer):
    def make(sub, scope="openid write", **claims):
        return Client(
            token=signer.token(sub, scope, **claims), asgi_app=app.asgi_app, username=sub
        )

    return make
