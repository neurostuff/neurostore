"""Agent activity (ADR 0024): a row for every write, with the verified channel (an agent's
token, an API key or the browser) and what the client declared in its headers."""

import pytest

from neurosynth_compose.agent_activity import (
    forwarded_headers,
    parse_product,
    record_target,
)
from neurosynth_compose.models import AgentActivity
from neurosynth_compose.resources import auth
from neurosynth_compose.resources.neurostore import neurostore_session
from neurosynth_compose.settings import load_settings
from neurosynth_compose.tests.api.test_agent_tokens import SPEC, Signer
from neurosynth_compose.tests.request_utils import Client

DECLARED = {
    "Neurostore-Agent": "claude-code/2.1.4",
    "Neurostore-Tool": "synthesizer/0.4.0; commit=F5907B4",
    "Neurostore-Push": "7d1c3f0e-2a4b-4c55-9e1f-0b1d2c3e4f50",
}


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


def _rows(session):
    return session.query(AgentActivity).order_by(AgentActivity.id).all()


def test_an_agent_write_is_recorded_with_its_channel_and_declared_headers(
    agent_client, mock_add_users, session
):
    resp = agent_client("user1-id").post(
        "/api/specifications", data=SPEC, headers=dict(DECLARED)
    )

    assert resp.status_code == 200, resp.json()
    [row] = _rows(session)
    assert (row.user_id, row.method, row.path, row.status) == (
        "user1-id",
        "POST",
        "/api/specifications",
        200,
    )
    assert (row.record_type, row.record_id) == ("specifications", resp.json()["id"])
    assert (row.channel, row.client_id, row.actor) == ("agent-app", "agent-app-id", None)
    assert (row.agent_name, row.agent_version) == ("claude-code", "2.1.4")
    assert (row.tool_name, row.tool_version, row.tool_commit) == (
        "synthesizer",
        "0.4.0",
        "f5907b4",
    )
    assert row.push_id == DECLARED["Neurostore-Push"]


def test_an_on_behalf_of_write_names_its_actor(agent_client, signer, mock_add_users, session):
    client = agent_client(
        "user1-id",
        aud=signer.settings["AUTH0_API_AUDIENCE"],
        act={"sub": "mcp-server-id"},
        azp="mcp-client-id",
    )

    resp = client.post(
        "/api/specifications", data=SPEC, headers={"Neurostore-Agent": "Claude-Code"}
    )

    assert resp.status_code == 200, resp.json()
    [row] = _rows(session)
    assert (row.channel, row.client_id, row.actor) == (
        "on-behalf-of",
        "mcp-client-id",
        "mcp-server-id",
    )
    assert (row.agent_name, row.agent_version, row.tool_name) == ("claude-code", None, None)


def test_malformed_headers_are_dropped_and_the_write_still_recorded(
    agent_client, mock_add_users, session
):
    resp = agent_client("user1-id").post(
        "/api/specifications",
        data=SPEC,
        headers={
            "Neurostore-Agent": "<script>/1",
            "Neurostore-Tool": "synthesizer/" + "9" * 200,
            "Neurostore-Push": "short",
        },
    )

    assert resp.status_code == 200
    [row] = _rows(session)
    assert row.agent_name is None
    assert (row.tool_name, row.tool_version) == ("synthesizer", None)
    assert row.push_id is None


def test_an_update_is_recorded_against_the_id_in_its_path(
    agent_client, mock_add_users, session
):
    client = agent_client("user1-id")
    spec_id = client.post("/api/specifications", data=SPEC).json()["id"]

    resp = client.put(f"/api/specifications/{spec_id}", data={**SPEC, "filter": "ears"})

    assert resp.status_code == 200, resp.json()
    assert [(r.method, r.record_id) for r in _rows(session)] == [
        ("POST", spec_id),
        ("PUT", spec_id),
    ]


def _browser(agent_client, signer, sub="user1-id"):
    """A client with the user's own sign-in, as the website has."""
    return agent_client(sub, aud=signer.settings["AUTH0_API_AUDIENCE"], azp="frontend-id")


def test_a_browser_write_is_recorded_under_the_browser_channel(
    agent_client, signer, mock_add_users, session
):
    resp = _browser(agent_client, signer).post(
        "/api/specifications", data=SPEC, headers={"Neurostore-Agent": "claude-code"}
    )

    assert resp.status_code == 200, resp.json()
    [row] = _rows(session)
    assert (row.channel, row.client_id, row.actor, row.api_key_id) == (
        "browser",
        "frontend-id",
        None,
        None,
    )
    assert (row.user_id, row.record_id) == ("user1-id", resp.json()["id"])
    # what a client declares is kept, as for any other channel
    assert row.agent_name == "claude-code"


def test_reads_and_refused_writes_are_not_recorded(agent_client, session):
    agent = agent_client("user1-id")
    assert agent.get("/api/specifications").status_code == 200
    reader = agent_client("user1-id", "openid read")
    assert reader.post("/api/specifications", data=SPEC).status_code == 403

    assert _rows(session) == []


def test_the_list_shows_agent_channels_unless_asked_and_summaries_skip_the_browser(
    agent_client, signer, mock_add_users, app, session
):
    agent = agent_client("user1-id")
    browser = _browser(agent_client, signer)
    spec_id = agent.post("/api/specifications", data=SPEC, headers=dict(DECLARED)).json()["id"]
    resp = browser.put(f"/api/specifications/{spec_id}", data={**SPEC, "filter": "ears"})
    assert resp.status_code == 200, resp.json()

    def channels(**params):
        resp = agent.get("/api/agent-activity", params=params)
        assert resp.status_code == 200, resp.json()
        return [r["channel"] for r in resp.json()["results"]]

    assert channels() == ["agent-app"]
    assert channels(channel="browser") == ["browser"]
    assert channels(channel=["browser", "agent-app"]) == ["browser", "agent-app"]
    bad = agent.get("/api/agent-activity", params={"channel": "telepathy"})
    assert bad.status_code == 400

    [summary] = Client(token=None, asgi_app=app.asgi_app).get(
        "/api/agent-activity-summaries",
        params={"record_type": "specifications", "record_id": spec_id},
    ).json()["results"]
    assert (summary["writes"], summary["pushes"]) == (1, 1)
    assert summary["last"]["channel"] == "agent-app"


def test_an_api_key_write_is_recorded_with_the_key_id(app, mock_add_users, session, monkeypatch):
    body = {"user": "user1-id", "name": "user1", "scopes": ["write"], "id": "key-123"}
    monkeypatch.setattr(auth, "_fetch_introspection", lambda key, settings: (200, body))
    monkeypatch.setattr(auth, "_introspected", {})

    resp = Client(token="nsk_test", asgi_app=app.asgi_app).post(
        "/api/specifications", data=SPEC, headers={"Neurostore-Tool": "my-script/1"}
    )

    assert resp.status_code == 200, resp.json()
    [row] = _rows(session)
    assert (row.channel, row.api_key_id, row.client_id) == ("api-key", "key-123", None)
    assert (row.tool_name, row.tool_version) == ("my-script", "1")


def test_the_activity_list_shows_only_the_callers_own_writes(
    agent_client, auth_clients, app, session
):
    mine = agent_client("user1-id")
    theirs = agent_client("user2-id")
    first = mine.post("/api/specifications", data=SPEC, headers=dict(DECLARED)).json()["id"]
    mine.post("/api/specifications", data=SPEC)
    theirs.post("/api/specifications", data=SPEC)

    resp = mine.get("/api/agent-activity")
    assert resp.status_code == 200, resp.json()
    body = resp.json()
    assert body["metadata"]["total_count"] == 2
    assert {r["user_id"] for r in body["results"]} == {"user1-id"}

    pushed = mine.get(
        "/api/agent-activity", params={"push_id": DECLARED["Neurostore-Push"]}
    ).json()["results"]
    assert [r["record_id"] for r in pushed] == [first]
    assert pushed[0]["tool"] == {"name": "synthesizer", "version": "0.4.0", "commit": "f5907b4"}
    assert pushed[0]["agent"] == {"name": "claude-code", "version": "2.1.4"}

    assert Client(token=None, asgi_app=app.asgi_app).get("/api/agent-activity").status_code == 401


def test_summaries_give_the_first_and_last_write_and_are_public(
    agent_client, mock_add_users, app, session
):
    client = agent_client("user1-id")
    spec_id = client.post("/api/specifications", data=SPEC, headers=dict(DECLARED)).json()["id"]
    client.put(
        f"/api/specifications/{spec_id}",
        data={**SPEC, "filter": "ears"},
        headers={"Neurostore-Agent": "codex/0.9", "Neurostore-Push": "second-push-0001"},
    )
    anonymous = Client(token=None, asgi_app=app.asgi_app)

    resp = anonymous.get(
        "/api/agent-activity-summaries",
        params={"record_type": "specifications", "record_id": [spec_id, "never-written"]},
    )

    assert resp.status_code == 200, resp.json()
    [summary] = resp.json()["results"]
    assert (summary["record_id"], summary["writes"], summary["pushes"]) == (spec_id, 2, 2)
    assert summary["first"]["tool"]["name"] == "synthesizer"
    assert summary["first"]["channel"] == "agent-app"
    assert summary["last"]["agent"] == {"name": "codex", "version": "0.9"}
    assert summary["last"]["tool"] is None
    assert "user_id" not in summary["first"] and "path" not in summary["first"]


def test_compose_passes_the_declared_headers_on_to_store():
    headers = {"neurostore-agent": "codex/1", "neurostore-push": "p-12345678", "x-other": "1"}
    assert forwarded_headers(headers) == {
        "neurostore-agent": "codex/1",
        "neurostore-push": "p-12345678",
    }
    # outside a request (a Celery task) there is nothing to pass on
    session = neurostore_session("Bearer x", "http://store/api/")
    assert "neurostore-agent" not in {k.lower() for k in session.headers}


@pytest.mark.parametrize(
    "value, parsed",
    [
        ("synthesizer/0.4.0; commit=abc1234", ("synthesizer", "0.4.0", "abc1234")),
        ("Claude-Code/2.1.4", ("claude-code", "2.1.4", None)),
        ("opencode", ("opencode", None, None)),
        ("codex/1.0; commit=not-hex", ("codex", "1.0", None)),
        ("bad name/1", (None, None, None)),
        ("", (None, None, None)),
    ],
)
def test_parse_product(value, parsed):
    assert parse_product(value) == parsed


def test_record_target_reads_the_path_then_the_response():
    assert record_target("/api/projects/abc", "PUT", b"") == ("projects", "abc")
    assert record_target("/api/projects", "POST", b'{"id": "new1"}') == ("projects", "new1")
    assert record_target("/api/projects", "POST", b"not json") == ("projects", None)
