from types import SimpleNamespace

import pytest

from neurosynth_compose.resources.resource_services import (
    compose_client_token,
    create_or_update_neurostore_study,
)
from neurosynth_compose.tests.conftest import MockNeurostoreSession


class _NoAuth0:
    def __init__(self, *args, **kwargs):
        raise AssertionError("Auth0 was asked for a client-credentials token")


def test_an_api_key_is_sent_without_asking_auth0(app, monkeypatch):
    monkeypatch.setattr("auth0.authentication.get_token.GetToken", _NoAuth0)
    settings = {**app.config, "NEUROSTORE_API_KEY": "nsk_test"}
    assert compose_client_token(settings) == "Bearer nsk_test"


@pytest.mark.parametrize("unset", [None, ""])
def test_without_a_key_compose_asks_auth0(app, unset):
    settings = {**app.config, "NEUROSTORE_API_KEY": unset}
    assert compose_client_token(settings) == "Bearer mock-client-token"


def test_study_sync_writes_to_neurostore_with_the_key(
    app, monkeypatch, reset_ns_session, mock_ns
):
    monkeypatch.setattr("auth0.authentication.get_token.GetToken", _NoAuth0)
    ns_study = SimpleNamespace(
        neurostore_id=None,
        project=SimpleNamespace(name="atlas", description=None, public=True),
    )
    settings = {**app.config, "NEUROSTORE_API_KEY": "nsk_test"}

    create_or_update_neurostore_study(ns_study, settings=settings)

    assert ns_study.status == "OK"
    assert MockNeurostoreSession.instances[-1].headers["Authorization"] == (
        "Bearer nsk_test"
    )
