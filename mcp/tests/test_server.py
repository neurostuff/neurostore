"""The generated tools, the sign-in gate and the token the APIs see."""

import json
import logging
import re

import pytest
from fastmcp import Client
from mcp.types import Implementation

from neurostore_mcp import __version__
from neurostore_mcp import server as server_module
from neurostore_mcp.auth import Settings
from neurostore_mcp.operations import OPERATIONS
from neurostore_mcp.schema import PROPERTY_NAME
from tests.conftest import RESOURCE, rpc, serve, token

METADATA = "https://neurostore.org/.well-known/oauth-protected-resource/mcp"

ALL_TOOLS = {name for name, _ in OPERATIONS.values()}
SIGN_IN_READS = {"list_meta_analysis_jobs", "get_meta_analysis_job"}
WRITES = {
    name
    for (service, method, path), (name, _) in OPERATIONS.items()
    if method != "GET" and name != "query_analyses"
}


async def tools(server):
    async with Client(server) as client:
        return {t.name: t for t in await client.list_tools()}


async def test_anonymous_server_lists_only_reads(anonymous_server):
    listed = await tools(anonymous_server)
    assert set(listed) == ALL_TOOLS - WRITES - SIGN_IN_READS
    assert all(t.annotations.read_only_hint for t in listed.values())


async def test_signed_in_server_lists_every_operation(server):
    listed = await tools(server)
    assert set(listed) == ALL_TOOLS
    assert server.write_tools == WRITES
    assert server.sign_in_tools == WRITES | SIGN_IN_READS
    hints = {n: listed[n].annotations for n in ("create_study", "update_study", "delete_study")}
    assert not hints["create_study"].destructive_hint and not hints["create_study"].idempotent_hint
    assert hints["update_study"].destructive_hint and hints["update_study"].idempotent_hint
    assert hints["delete_study"].destructive_hint and hints["delete_study"].idempotent_hint
    assert listed["query_analyses"].annotations.read_only_hint


async def test_descriptions_lead_with_ours_then_the_spec(server, specs):
    listed = await tools(server)
    ours = OPERATIONS[("store", "GET", "/studies/{id}")][1]
    theirs = specs["store"]["paths"]["/studies/{id}"]["get"]["description"].strip()
    assert listed["get_study"].description == f"{ours}\n\n{theirs}"


async def test_schemas_are_compact(server):
    listed = await tools(server)
    text = json.dumps({n: t.input_schema for n, t in listed.items()})
    assert '"example"' not in text
    assert len(text) < 150_000
    study = listed["create_study"].input_schema["properties"]
    assert "name" in study and "analyses" in study
    assert "created_at" not in study  # read-only in the spec
    assert "\\u2026" in text  # long field descriptions are cut ("…", escaped by json.dumps)


async def test_unlisted_fields_stay_accepted(server):
    """Where a schema stops listing fields, a closed record must open up, not reject all."""

    def closed(node, path=""):
        if isinstance(node, dict):
            if node.get("additionalProperties") is False and not node.get("properties"):
                yield path
            for key, value in node.items():
                yield from closed(value, f"{path}/{key}")
        elif isinstance(node, list):
            for i, value in enumerate(node):
                yield from closed(value, f"{path}[{i}]")

    listed = await tools(server)
    assert [p for t in listed.values() for p in closed(t.input_schema, t.name)] == []
    request = listed["update_annotation"].input_schema["properties"]["annotation_request"]
    assert "analysis_query" in json.dumps(request)


async def test_query_analyses_lists_its_nested_criteria(anonymous_server):
    query = (await tools(anonymous_server))["query_analyses"].input_schema["properties"]["query"]
    criteria = query["properties"]
    assert {"task", "medical_condition", "groups", "acquisitions", "or"} <= set(criteria)
    assert "modality" in criteria["acquisitions"]["properties"]
    assert "age_mean" in criteria["groups"]["properties"]


async def test_every_property_name_is_one_claude_accepts(server):
    """Claude clients drop a tool whose input schema names a property, at any depth, outside
    ^[a-zA-Z0-9_.-]{1,64}$ (as run_public_query's `$select` once did)."""

    def names(node, path=""):
        if isinstance(node, dict):
            for key, value in node.items():
                if key in ("properties", "patternProperties") and isinstance(value, dict):
                    for name, sub in value.items():
                        yield f"{path}/{name}", name
                        yield from names(sub, f"{path}/{name}")
                else:
                    yield from names(value, f"{path}/{key}")
        elif isinstance(node, list):
            for i, value in enumerate(node):
                yield from names(value, f"{path}[{i}]")

    listed = await tools(server)
    assert "run_public_query" in listed
    refused = [
        path
        for t in listed.values()
        for path, name in names(t.input_schema, t.name)
        if not PROPERTY_NAME.match(name)
    ]
    assert refused == []


async def test_run_public_query_sends_soql_names(anonymous_server, apis):
    listed = await tools(anonymous_server)
    schema = listed["run_public_query"].input_schema["properties"]
    assert {"select", "where", "group", "having", "order", "limit", "offset", "q"} <= set(schema)
    assert "`select` aliases" in schema["group"]["description"]
    async with Client(anonymous_server) as client:
        await client.call_tool(
            "run_public_query",
            {
                "dataset": "base-studies",
                "select": "year, count(*) AS n",
                "group": "year",
                "order": "year",
                "limit": 50,
            },
        )
    (request,) = apis.requests
    assert request.url.path == "/api/query/base-studies"
    assert dict(request.url.params) == {
        "$select": "year, count(*) AS n",
        "$group": "year",
        "$order": "year",
        "$limit": "50",
    }


async def test_run_public_query_still_takes_the_soql_names(anonymous_server, apis):
    async with Client(anonymous_server) as client:
        await client.call_tool(
            "run_public_query", {"dataset": "base-studies", "$select": "count(*)", "$q": "HCP"}
        )
    (request,) = apis.requests
    assert dict(request.url.params) == {"$select": "count(*)", "$q": "HCP"}


async def test_a_read_calls_its_operation_with_the_arguments(anonymous_server, apis):
    async with Client(anonymous_server) as client:
        await client.call_tool("search_base_studies", {"search": "stroop", "page_size": 2})
    (request,) = apis.requests
    assert request.method == "GET"
    assert request.url.path == "/api/base-studies/"
    assert request.url.params["search"] == "stroop"
    assert request.url.params["page_size"] == "2"
    assert "authorization" not in request.headers


async def test_calls_name_the_mcp_client_and_this_server(anonymous_server, apis):
    info = Implementation(name="Claude Code", version="2.1.4")
    async with Client(anonymous_server, client_info=info) as client:
        await client.call_tool("search_base_studies", {"search": "stroop"})
    (request,) = apis.requests
    assert request.headers["neurostore-agent"] == "claude-code/2.1.4"
    assert request.headers["neurostore-tool"] == f"neurostore-mcp/{__version__}"


async def test_meta_analysis_results_are_listed_for_one_meta_analysis(anonymous_server, apis):
    listed = await tools(anonymous_server)
    schema = listed["list_meta_analysis_results"].input_schema
    assert "meta_analysis_id" in schema["properties"]
    async with Client(anonymous_server) as client:
        await client.call_tool("list_meta_analysis_results", {"meta_analysis_id": "QVatzHEjJkG7"})
    (request,) = apis.requests
    assert request.url.host == "compose.neurosynth.org"
    assert request.url.path == "/api/meta-analysis-results"
    assert request.url.params["meta_analysis_id"] == "QVatzHEjJkG7"


async def test_a_result_is_sent_once(anonymous_server):
    async with Client(anonymous_server) as client:
        result = await client.call_tool("search_studies", {})
    assert result.structured_content is None
    assert json.loads(result.content[0].text)["results"] == []


async def test_a_large_result_is_cut_with_a_hint(anonymous_server, apis, monkeypatch):
    monkeypatch.setattr(server_module, "MAX_RESULT_CHARS", 500)
    apis.body = {"results": [{"name": "x" * 1000}]}
    async with Client(anonymous_server) as client:
        result = await client.call_tool("search_studies", {})
    text = result.content[0].text
    assert len(text) < 800
    assert "smaller page_size" in text


async def test_protected_resource_metadata(server):
    async with serve(server) as http:
        response = await http.get("/.well-known/oauth-protected-resource/mcp")
        assert response.status_code == 200
        body = response.json()
        assert body["resource"] == RESOURCE
        assert body["authorization_servers"] == ["https://neurosynth.us.auth0.com/"]
        assert "write" in body["scopes_supported"]


async def test_reads_need_no_sign_in(server, apis):
    async with serve(server) as http:
        listed = await rpc(http, "tools/list")
        assert listed.status_code == 200
        assert "create_studyset" in {t["name"] for t in listed.json()["result"]["tools"]}
        called = await rpc(http, "tools/call", {"name": "get_study", "arguments": {"id": "abc"}})
        assert called.status_code == 200
        assert apis.requests[-1].url.path == "/api/studies/abc"
        assert "authorization" not in apis.requests[-1].headers


@pytest.mark.parametrize("tool", ["create_studyset", "list_meta_analysis_jobs"])
async def test_a_tool_that_needs_a_user_asks_for_a_sign_in(server, apis, tool):
    async with serve(server) as http:
        response = await rpc(http, "tools/call", {"name": tool, "arguments": {}})
        assert response.status_code == 401
        challenge = response.headers["www-authenticate"]
        assert f'resource_metadata="{METADATA}"' in challenge
        assert apis.requests == []


async def test_a_bad_token_is_refused_even_for_reads(server, keys):
    async with serve(server) as http:
        foreign = token(keys, audience="https://neurostore.org/api/")
        call = {"name": "get_study", "arguments": {"id": "a"}}
        response = await rpc(http, "tools/call", call, foreign)
        assert response.status_code == 401
        assert 'error="invalid_token"' in response.headers["www-authenticate"]


async def test_a_read_only_sign_in_cannot_write(server, keys, apis):
    async with serve(server) as http:
        response = await rpc(
            http,
            "tools/call",
            {"name": "create_studyset", "arguments": {"name": "x"}},
            token(keys, scopes=("read",)),
        )
        assert response.status_code == 403
        challenge = response.headers["www-authenticate"]
        assert 'error="insufficient_scope", scope="write"' in challenge
        assert f'resource_metadata="{METADATA}"' in challenge
        assert apis.requests == []


async def test_a_write_carries_the_exchanged_agents_token(server, keys, apis, auth0):
    async with serve(server) as http:
        signed_in = token(keys)
        for name in ("study one", "study two"):
            response = await rpc(
                http,
                "tools/call",
                {"name": "create_studyset", "arguments": {"name": name}},
                signed_in,
            )
            assert response.status_code == 200
            assert not response.json()["result"].get("isError")
        first, second = apis.requests
        assert first.method == "POST" and first.url.path == "/api/studysets/"
        assert json.loads(first.content)["name"] == "study one"
        assert first.headers["authorization"] == "Bearer agents-token-1"
        assert second.headers["authorization"] == "Bearer agents-token-1"  # cached
        (exchange,) = auth0.bodies
        assert exchange == {
            "grant_type": "urn:ietf:params:oauth:grant-type:token-exchange",
            "client_id": "mcp-client",
            "client_secret": "not-a-secret",
            "subject_token": signed_in,
            "subject_token_type": "urn:ietf:params:oauth:token-type:access_token",
            "requested_token_type": "urn:ietf:params:oauth:token-type:access_token",
            "audience": "https://neurostore.org/agents/",
            "scope": "read write",
        }


async def test_a_signed_in_read_acts_as_the_user(server, keys, apis, auth0):
    async with serve(server) as http:
        response = await rpc(
            http,
            "tools/call",
            {"name": "list_meta_analysis_jobs", "arguments": {}},
            token(keys, scopes=("read",)),
        )
        assert response.status_code == 200
        assert apis.requests[-1].url.host == "compose.neurosynth.org"
        assert apis.requests[-1].headers["authorization"] == "Bearer agents-token-1"
        assert auth0.bodies[-1]["scope"] == "read"  # never more than the user granted


async def test_an_expiring_agents_token_is_exchanged_again(server, keys, apis, auth0):
    auth0.expires_in = 10  # inside the 30 s margin: never reused
    async with serve(server) as http:
        signed_in = token(keys)
        for _ in range(2):
            call = {"name": "create_studyset", "arguments": {"name": "x"}}
            assert (await rpc(http, "tools/call", call, signed_in)).status_code == 200
    assert len(auth0.bodies) == 2
    assert [r.headers["authorization"] for r in apis.requests] == [
        "Bearer agents-token-1",
        "Bearer agents-token-2",
    ]


async def test_a_refused_exchange_is_a_tool_error(server, keys, apis, auth0):
    async with serve(server) as http:
        auth0.status = 403
        response = await rpc(
            http,
            "tools/call",
            {"name": "create_studyset", "arguments": {"name": "x"}},
            token(keys),
        )
        assert response.status_code == 200
        result = response.json()["result"]
        assert result["isError"]
        assert "Auth0 refused to act as you (403): no grant" in result["content"][0]["text"]
        assert apis.requests == []


ANNOTATION = "AbC123xyZ789"
NOTE_TOOLS = ("get_annotation", "update_annotation", "get_annotation_analysis")


async def test_one_note_is_read_by_its_id(anonymous_server, apis):
    apis.body = {"id": f"{ANNOTATION}_an1", "note": {"included": False}, "analysis": "an1"}
    async with Client(anonymous_server) as client:
        result = await client.call_tool(
            "get_annotation_analysis", {"id": f"{ANNOTATION}_an1"}
        )
    (request,) = apis.requests
    assert request.method == "GET"
    assert request.url.path == f"/api/annotation-analyses/{ANNOTATION}_an1"
    assert json.loads(result.content[0].text)["note"] == {"included": False}


async def test_a_partial_annotation_update_sends_only_the_chosen_notes(server, keys, apis):
    chosen = [
        {"id": f"{ANNOTATION}_an1", "note": {"included": True}},
        {"id": f"{ANNOTATION}_an7", "note": {"included": True}},
    ]
    apis.body = [{**n, "analysis": n["id"].split("_")[1]} for n in chosen]
    async with serve(server) as http:
        response = await rpc(
            http,
            "tools/call",
            {"name": "update_annotation_analyses", "arguments": {"body": chosen}},
            token(keys),
        )
    assert response.status_code == 200
    assert not response.json()["result"].get("isError")
    (request,) = apis.requests
    assert request.method == "POST"
    assert request.url.path == "/api/annotation-analyses/"
    assert json.loads(request.content) == chosen  # these two notes, nothing else
    assert request.headers["authorization"] == "Bearer agents-token-1"


async def test_the_note_tools_say_how_to_update_part_of_an_annotation(server):
    listed = await tools(server)
    partial = listed["update_annotation_analyses"]
    assert partial.annotations.destructive_hint and partial.annotations.idempotent_hint
    assert "<annotation id>_<analysis id>" in partial.description
    assert "replaced whole" in partial.description
    assert partial.input_schema["properties"]["body"]["type"] == "array"
    for name in ("get_annotation", "update_annotation"):
        assert "update_annotation_analyses" in listed[name].description, name
    assert "get_annotation_analysis" in listed["get_annotation"].description
    instructions = " ".join(server.instructions.split())
    assert "update_annotation_analyses to set it true on just the analyses" in instructions
    assert "update_annotation to set it per analysis" not in instructions


async def test_annotation_tool_property_names_are_ones_claude_accepts(server):
    """Claude clients drop a tool whose input has a property name outside this pattern."""
    allowed = re.compile(r"^[a-zA-Z0-9_.-]{1,64}$")

    def names(node):
        if isinstance(node, dict):
            for key, value in node.items():
                if key == "properties" and isinstance(value, dict):
                    yield from value
                yield from names(value)
        elif isinstance(node, list):
            for value in node:
                yield from names(value)

    listed = await tools(server)
    for name in (*NOTE_TOOLS, "update_annotation_analyses"):
        bad = [n for n in names(listed[name].input_schema) if not allowed.match(n)]
        assert bad == [], name


SIGN_IN_ENV = {
    "NEUROSTORE_MCP_PUBLIC_URL": "https://neurostore.org/",
    "NEUROSTORE_MCP_AUTH0_DOMAIN": "neurosynth.us.auth0.com",
    "NEUROSTORE_MCP_AGENT_AUDIENCE": "https://neurostore.org/agents/",
    "NEUROSTORE_MCP_CLIENT_ID": "mcp-client",
    "NEUROSTORE_MCP_CLIENT_SECRET": "not-a-secret",
}


def test_sign_in_settings_come_from_the_environment(monkeypatch):
    for name, value in SIGN_IN_ENV.items():
        monkeypatch.setenv(name, value)
    assert Settings.from_env() == Settings(
        public_url="https://neurostore.org",
        issuer="https://neurosynth.us.auth0.com/",
        agent_audience="https://neurostore.org/agents/",
        client_id="mcp-client",
        client_secret="not-a-secret",
    )


def test_a_partial_sign_in_config_says_what_is_missing(monkeypatch, caplog):
    for name, value in SIGN_IN_ENV.items():
        monkeypatch.setenv(name, value)
    monkeypatch.delenv("NEUROSTORE_MCP_CLIENT_SECRET")
    with caplog.at_level(logging.WARNING):
        assert Settings.from_env() is None
    assert "NEUROSTORE_MCP_CLIENT_SECRET" in caplog.text
    assert "not-a-secret" not in caplog.text


CHATGPT = {"openai/userAgent": "ChatGPT/1.0", "openai/locale": "en-US"}


async def test_tools_declare_their_security_schemes(server):
    async with serve(server) as http:
        listed = (await rpc(http, "tools/list")).json()["result"]["tools"]
    schemes = {t["name"]: t["_meta"]["securitySchemes"] for t in listed}
    assert schemes["get_study"] == [{"type": "noauth"}]
    assert schemes["create_studyset"] == [{"type": "oauth2", "scopes": ["read", "write"]}]
    assert schemes["list_meta_analysis_jobs"] == [{"type": "oauth2", "scopes": ["read"]}]


async def test_chatgpt_is_asked_to_sign_in_with_a_tool_result(server, apis):
    async with serve(server) as http:
        call = {"name": "create_studyset", "arguments": {"name": "x"}, "_meta": CHATGPT}
        response = await rpc(http, "tools/call", call)
        assert response.status_code == 200  # ChatGPT reads the result, not the status
        body = response.json()
        assert body["id"] == 1
        result = body["result"]
        assert result["isError"]
        [challenge] = result["_meta"]["mcp/www_authenticate"]
        assert f'resource_metadata="{METADATA}"' in challenge
        assert 'error="insufficient_scope"' in challenge and "error_description=" in challenge
        assert 'scope="read write"' in challenge
        assert apis.requests == []


async def test_chatgpt_with_a_read_only_sign_in_is_asked_for_write(server, keys, apis):
    async with serve(server) as http:
        call = {"name": "create_studyset", "arguments": {"name": "x"}, "_meta": CHATGPT}
        response = await rpc(http, "tools/call", call, token(keys, scopes=("read",)))
        assert response.status_code == 200
        [challenge] = response.json()["result"]["_meta"]["mcp/www_authenticate"]
        assert 'scope="read write"' in challenge
        assert apis.requests == []


async def test_chatgpt_reads_need_no_sign_in(server, apis):
    async with serve(server) as http:
        call = {"name": "get_study", "arguments": {"id": "abc"}, "_meta": CHATGPT}
        response = await rpc(http, "tools/call", call)
        assert response.status_code == 200
        assert not response.json()["result"].get("isError")
        assert apis.requests[-1].url.path == "/api/studies/abc"
