"""Agent activity (ADR 0024): a row for every write, with the verified channel (an agent's
token, an API key or the browser) and what the client declared in its headers."""

import pytest

from neurostore.models import AgentActivity
from neurostore.resources import auth
from neurostore.settings import load_settings
from neurostore.tests.api.test_agent_tokens import Signer
from neurostore.tests.api.test_api_keys import _create_key
from neurostore.tests.request_utils import AsyncClient

pytestmark = pytest.mark.anyio

DECLARED = {
    "Neurostore-Agent": "claude-code/2.1.4",
    "Neurostore-Tool": "neurostore-mcp/0.3.0",
    "Neurostore-Push": "mcp-session-0123456789",
}


@pytest.fixture
def signer(monkeypatch):
    signer = Signer(load_settings())
    monkeypatch.setattr(auth, "_fetch_jwks", signer.fetch)
    monkeypatch.setattr(auth, "_jwks_cache", {})
    return signer


@pytest.fixture
async def clients(app):
    made = []

    def make(token, username=None):
        client = AsyncClient(token=token, asgi_app=app.asgi_app, username=username)
        made.append(client)
        return client

    yield make
    for client in made:
        await client.aclose()


@pytest.fixture
def agent_client(signer, clients):
    return lambda sub, scope, **claims: clients(signer.token(sub, scope, **claims), sub)


@pytest.fixture
def key_client(clients):
    return lambda key: clients(key)


def _rows(session):
    session.expire_all()
    return session.query(AgentActivity).order_by(AgentActivity.id).all()


async def test_an_mcp_study_is_recorded_as_on_behalf_of_with_the_agent_it_declared(
    agent_client, signer, mock_add_users, session
):
    client = agent_client(
        "user1-id",
        "openid write",
        aud=signer.settings["AUTH0_API_AUDIENCE"],
        act={"sub": "mcp-server-id"},
    )

    resp = await client.post(
        "/api/studies/", data={"name": "added through the MCP"}, headers=dict(DECLARED)
    )

    assert resp.status_code == 200, resp.json()
    [row] = _rows(session)
    assert (row.record_type, row.record_id) == ("studies", resp.json()["id"])
    assert (row.channel, row.actor, row.user_id) == (
        "on-behalf-of",
        "mcp-server-id",
        "user1-id",
    )
    assert (row.agent_name, row.agent_version) == ("claude-code", "2.1.4")
    assert (row.tool_name, row.tool_version) == ("neurostore-mcp", "0.3.0")
    assert row.push_id == DECLARED["Neurostore-Push"]


async def test_an_agent_app_update_is_recorded_against_its_path(
    agent_client, mock_add_users, session
):
    client = agent_client("user1-id", "openid write")
    study_id = (await client.post("/api/studies/", data={"name": "v1"})).json()["id"]

    resp = await client.put(f"/api/studies/{study_id}", data={"name": "v2"})

    assert resp.status_code == 200, resp.json()
    assert [(r.method, r.record_id, r.channel) for r in _rows(session)] == [
        ("POST", study_id, "agent-app"),
        ("PUT", study_id, "agent-app"),
    ]


async def test_an_api_key_write_is_recorded_with_its_key(auth_client, key_client, session):
    created = await _create_key(auth_client, ["read", "write"])

    resp = await key_client(created["key"]).post(
        "/api/studies/",
        data={"name": "made with a key"},
        headers={"Neurostore-Tool": "my-script/1"},
    )

    assert resp.status_code == 200, resp.json()
    # auth_client's stand-in token skips decode_token, so the key's creation left no row
    [row] = _rows(session)
    assert (row.channel, row.api_key_id) == ("api-key", created["id"])
    assert row.tool_name == "my-script"


async def test_a_browser_write_is_recorded_and_kept_out_of_the_default_list(
    agent_client, signer, clients, mock_add_users, session
):
    browser = agent_client(
        "user1-id", "openid", aud=signer.settings["AUTH0_API_AUDIENCE"], azp="frontend-id"
    )
    by_hand = await browser.post("/api/studies/", data={"name": "by hand"})
    assert by_hand.status_code == 200, by_hand.json()
    reader = agent_client("user1-id", "openid read")
    assert (await reader.post("/api/studies/", data={"name": "nope"})).status_code == 403

    [row] = _rows(session)
    assert (row.channel, row.client_id, row.record_id) == (
        "browser",
        "frontend-id",
        by_hand.json()["id"],
    )
    listed = await browser.get("/api/agent-activity/")
    assert listed.json()["metadata"]["total_count"] == 0
    picked = await browser.get("/api/agent-activity/", params={"channel": "browser"})
    assert [r["channel"] for r in picked.json()["results"]] == ["browser"]
    summaries = await clients(None).get(
        "/api/agent-activity-summaries/",
        params={"record_type": "studies", "record_id": [by_hand.json()["id"]]},
    )
    assert summaries.json()["results"] == []


async def test_activity_is_the_callers_own_and_summaries_are_public(
    agent_client, clients, mock_add_users, session
):
    mine = agent_client("user1-id", "openid write")
    theirs = agent_client("user2-id", "openid write")
    study_id = (
        await mine.post("/api/studies/", data={"name": "mine"}, headers=dict(DECLARED))
    ).json()["id"]
    await theirs.post("/api/studies/", data={"name": "theirs"})

    listed = (await mine.get("/api/agent-activity/")).json()
    assert listed["metadata"]["total_count"] == 1
    assert listed["results"][0]["record_id"] == study_id
    assert listed["results"][0]["agent"] == {"name": "claude-code", "version": "2.1.4"}

    anonymous = clients(None)
    assert (await anonymous.get("/api/agent-activity/")).status_code == 401
    resp = await anonymous.get(
        "/api/agent-activity-summaries/",
        params={"record_type": "studies", "record_id": [study_id]},
    )
    assert resp.status_code == 200, resp.json()
    [summary] = resp.json()["results"]
    assert (summary["writes"], summary["pushes"]) == (1, 1)
    assert summary["first"]["tool"] == {
        "name": "neurostore-mcp",
        "version": "0.3.0",
        "commit": None,
    }
