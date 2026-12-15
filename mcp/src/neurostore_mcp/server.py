"""MCP server over the Neurostore and Neurosynth Compose REST APIs.

Each tool is one REST operation from `operations.OPERATIONS`, built by FastMCP from the
API's own OpenAPI spec, so its arguments and the response are the API's. Reads work
anonymously; writes need a sign-in (`auth.py`) and act as that user.
"""

from __future__ import annotations

import argparse
import copy
import json
import logging
import os
import re
import time
from typing import Any

import httpx2
from fastmcp import FastMCP
from fastmcp.server.dependencies import get_context
from fastmcp.server.middleware import Middleware, MiddlewareContext
from fastmcp.server.providers.openapi import MCPType, OpenAPIProvider
from fastmcp.tools import ToolResult
from mcp.types import TextContent

from neurostore_mcp import __version__, shrink
from neurostore_mcp.auth import (
    LazyAuth,
    Settings,
    TokenExchange,
    as_user,
    provider,
    security_schemes,
)
from neurostore_mcp.operations import OPERATIONS, SCHEMA_DEPTH, annotations, reads
from neurostore_mcp.schema import argument_names, compact

logger = logging.getLogger(__name__)

# An empty variable (as docker compose passes an unset one) means the default.
API_URLS = {
    "store": os.environ.get("NEUROSTORE_API_URL") or "https://neurostore.org/api",
    "compose": os.environ.get("COMPOSE_API_URL") or "https://compose.neurosynth.org/api",
}
TIMEOUT = httpx2.Timeout(float(os.environ.get("NEUROSTORE_MCP_TIMEOUT", "60")), connect=10.0)
HEADERS = {"User-Agent": f"neurostore-mcp/{__version__}", "Accept": "application/json"}
# The default fits every client we know of. Codex passes the model about 40,000 characters
# of a tool result and cuts the middle out of a longer one; in code mode it escapes the JSON
# first, so 35,000 is the most that reached the model whole (measured, codex-cli 0.160.0).
# Claude Code moves a text result over 50,000 characters (or 25,000 tokens) out of the
# conversation into a file; claude.ai and Claude Desktop take about 150,000 characters.
# https://code.claude.com/docs/en/mcp#mcp-output-limits-and-warnings
# https://claude.com/docs/connectors/building
MAX_RESULT_CHARS = int(os.environ.get("NEUROSTORE_MCP_MAX_RESULT_CHARS", "30000"))
# A call can ask for another size with this argument, from 1,000 characters up to the
# ceiling. Claude Code takes up to 500,000 characters, reading a large result from a file.
LIMIT_ARGUMENT = "max_result_chars"
MIN_RESULT_CHARS = 1_000
MAX_RESULT_CHARS_CEILING = max(500_000, MAX_RESULT_CHARS)

INSTRUCTIONS = """\
Neurostore (neurostore.org) is a database of neuroimaging papers with their reported
coordinates, analyses and extracted study features. Neurosynth Compose
(compose.neurosynth.org) runs meta-analyses over Neurostore studysets.

Vocabulary: a base study is one paper; it has study versions (the neurostore copy, imports,
user clones). A study has analyses (contrasts), each with points (peak coordinates) and/or
images. A studyset is a list of studies; an annotation labels each analysis in a studyset. A
Compose project holds meta-analyses, each a specification run over a studyset and
annotation, producing results (maps on NeuroVault).

Each tool is one REST call and returns the API's JSON. Lists take page and page_size; keep
page_size small, and pass nested=true only when you need the children. Start with
search_base_studies or query_analyses, then get_study for coordinates. Reads need no
sign-in. Tools that change records sign you in and act as you: you can change only your own
records.

To build and run a meta-analysis: create_studyset with the studies; create_annotation over
it with a boolean column (e.g. "included", default false); update_annotation_analyses to
set it true on just the analyses you choose, each note's id being
"<annotation id>_<analysis id>" (a note is replaced whole, so send all its columns);
create_project with the Neurostore studyset and annotation ids; create_specification with
that column as its filter; create_meta_analysis with the project and specification;
run_meta_analysis; poll get_meta_analysis_job; then list_meta_analysis_results. Compose reads
the studyset and annotation from Neurostore when the job runs: no snapshots are needed, and at
least one analysis must have the filter column true.
"""


def fetch_spec(service: str, attempts: int = 20) -> dict[str, Any]:
    """The API's spec, waiting for an API that is still starting."""
    url = f"{API_URLS[service]}/openapi.json"
    for attempt in range(attempts):
        try:
            response = httpx2.get(url, headers=HEADERS, timeout=TIMEOUT)
            response.raise_for_status()
            return response.json()
        except httpx2.HTTPError as exc:
            if attempt == attempts - 1:
                raise
            logger.warning("Waiting for %s: %s", url, exc)
            time.sleep(3)
    raise AssertionError("unreachable")


def needs_sign_in(spec: dict[str, Any], operation: dict[str, Any]) -> bool:
    """The spec's own word: a JWT is required unless an empty requirement is allowed."""
    security = operation.get("security", spec.get("security"))
    return bool(security) and {} not in security


def _client_product() -> str | None:
    """The calling MCP client as `name/version` (e.g. `claude-code/2.1.4`), from the
    clientInfo it declared; None when it declared none."""
    try:
        params = get_context().session.client_params
    except Exception:  # noqa: BLE001 - no tool call in progress
        return None
    info = getattr(params, "client_info", None)
    if info is None or not info.name:
        return None
    name = re.sub(r"[^a-z0-9._-]+", "-", info.name.lower()).strip("-._")[:40]
    version = re.sub(r"[^A-Za-z0-9.+_-]+", "", info.version or "")[:64]
    if not name:
        return None
    return f"{name}/{version}" if version else name


async def declare_agent(request: httpx2.Request) -> None:
    """An httpx request hook: say which agent and tool make the call, which the APIs
    record beside the verified on-behalf-of channel (ADR 0025)."""
    request.headers["Neurostore-Tool"] = f"neurostore-mcp/{__version__}"
    agent = _client_product()
    if agent:
        request.headers["Neurostore-Agent"] = agent


class CapResults(Middleware):
    """Fit a result too large for the client by giving less of it, and say what was left out.

    The result stays valid JSON: lists are shortened and large fields dropped (`shrink`),
    and a `truncated` object lists them, with the call that gets the rest when there is one.
    """

    async def on_call_tool(self, context: MiddlewareContext, call_next) -> ToolResult:
        arguments = dict(context.message.arguments or {})
        if LIMIT_ARGUMENT in arguments:  # ours, not the API's
            asked = arguments.pop(LIMIT_ARGUMENT)
            update = {"arguments": arguments}
            context = context.copy(message=context.message.model_copy(update=update))
        else:
            asked = None
        limit = _limit(asked)
        result = await call_next(context)
        text = "".join(c.text for c in result.content if isinstance(c, TextContent))
        if len(text) <= limit:
            # The text is the JSON; the structured copy would send it twice.
            return ToolResult(content=result.content)
        try:
            value = json.loads(text)
        except ValueError:
            note = f"\n\n[Cut at {limit} of {len(text)} characters.]"
            text = text[: max(limit - len(note), 0)] + note
            return ToolResult(content=[TextContent(type="text", text=text)])
        name = context.message.name
        if asked is not None:  # the rest comes at the size asked for
            arguments[LIMIT_ARGUMENT] = limit
        accepted = await _argument_names(context, name)
        value, _ = shrink.shrink(value, limit, _describe(name, arguments, accepted, limit))
        return ToolResult(content=[TextContent(type="text", text=shrink.dumps(value))])


def _limit(asked: Any) -> int:
    """The size a call asked for, kept between the floor and the ceiling."""
    if asked is None:
        return MAX_RESULT_CHARS
    try:
        asked = int(asked)
    except (TypeError, ValueError):
        return MAX_RESULT_CHARS
    return min(max(asked, MIN_RESULT_CHARS), MAX_RESULT_CHARS_CEILING)


def with_limit_argument(parameters: dict[str, Any]) -> dict[str, Any]:
    """A tool's input schema, with the argument that sets its result size."""
    argument = {
        "type": "integer",
        "minimum": MIN_RESULT_CHARS,
        "maximum": MAX_RESULT_CHARS_CEILING,
        "description": f"Largest result, in characters (default {MAX_RESULT_CHARS}). A "
        "larger result is shrunk, with a `truncated` note. Ask for more only if your "
        "client takes it.",
    }
    properties = {**parameters.get("properties", {}), LIMIT_ARGUMENT: argument}
    return {**parameters, "properties": properties}


async def _argument_names(context: MiddlewareContext, name: str) -> set[str]:
    server = context.fastmcp_context.fastmcp if context.fastmcp_context else None
    tool = await server.get_tool(name) if server else None
    return set((tool.parameters or {}).get("properties", {})) if tool else set()


def _describe(name: str, arguments: dict[str, Any], accepted: set[str], limit: int):
    """What a shrunk result's `truncated` object says about getting the rest."""

    def describe(doc: dict[str, Any], marker: dict[str, Any]) -> None:
        cut = {entry["path"]: entry for entry in marker.get("lists", [])}
        call = None
        if "results" in cut and "page_size" in accepted:
            returned = cut["results"]["returned"]
            page = arguments.get("page") or 1
            size = arguments.get("page_size")
            start = (page - 1) * (size or 0) + returned
            if (page == 1 or size) and start % returned == 0:
                more = {"page_size": returned, "page": start // returned + 1}
                call = {"tool": name, "arguments": {**arguments, **more}}
        said = []
        if marker.get("lists"):
            said.append("each list in `lists` keeps its first `returned` items")
        if marker.get("omitted"):
            said.append("the fields in `omitted` are left out")
        hint = f"Shortened to fit: {' and '.join(said)}." if said else "Too large to shorten."
        if call:
            marker["next"] = call
            hint += " `next` gets the rest."
        else:
            marker.pop("next", None)
        # Anything cut but the list `next` pages through: say how to ask for less.
        if not call or len(cut) > 1 or marker.get("omitted"):
            ways = ["a smaller page_size"] if "page_size" in accepted else []
            if arguments.get("nested") and "nested" in accepted:
                ways.append("nested=false")
            ways.append("one record at a time")
            hint += f" Ask for less: {', '.join(ways)}."
        if limit < MAX_RESULT_CHARS_CEILING:
            hint += f" Or ask for more: {LIMIT_ARGUMENT} up to {MAX_RESULT_CHARS_CEILING}."
        marker["hint"] = hint

    return describe


def _provider(
    service: str,
    spec: dict[str, Any],
    exchange: TokenExchange | None,
    sign_in: set[str],
    write: set[str],
    transport: httpx2.AsyncBaseTransport | None,
) -> OpenAPIProvider:
    spec = copy.deepcopy(spec)
    keep: dict[tuple[str, str], str] = {}
    for (svc, method, path), (name, description) in OPERATIONS.items():
        if svc != service:
            continue
        operation = spec.get("paths", {}).get(path, {}).get(method.lower())
        if operation is None:
            logger.warning("%s %s %s is not in its spec; %s left out", service, method, path, name)
            continue
        if needs_sign_in(spec, operation) or not reads(svc, method, path):
            if exchange is None:
                continue  # no sign-in configured: read-only
            sign_in.add(name)
        if not reads(svc, method, path):
            write.add(name)
        operation["operationId"] = name
        operation["x-mcp-description"] = description
        keep[(method, path)] = name

    def route_map(route, mcp_type):
        return MCPType.TOOL if (route.method, route.path) in keep else MCPType.EXCLUDE

    def customize(route, tool):
        lead = route.extensions.get("x-mcp-description", "")
        rest = route.description or ""
        tool.description = f"{lead}\n\n{rest}".strip() if rest and rest != lead else lead
        tool.annotations = annotations(service, route.method, route.path)
        tool.parameters = compact(tool.parameters, max_depth=SCHEMA_DEPTH.get(tool.name, 2))
        # Claude drops a tool with a `$select` argument: list it as `select`, send it as
        # `$select`. The old name stays in the map, so a caller sending it still works.
        tool.parameters, renames = argument_names(tool.parameters)
        if renames:
            route.parameter_map = {
                **route.parameter_map,
                **{new: route.parameter_map[old] for new, old in renames.items()},
            }
        tool.output_schema = None  # results are the API's JSON, possibly cut by CapResults
        schemes = security_schemes(tool.name in sign_in, tool.name in write)
        tool.meta = {**(tool.meta or {}), "securitySchemes": schemes}
        tool.parameters = with_limit_argument(tool.parameters)  # taken by CapResults

    client = httpx2.AsyncClient(
        base_url=API_URLS[service],
        headers=HEADERS,
        timeout=TIMEOUT,
        event_hooks={"request": [declare_agent, *([as_user(exchange)] if exchange else [])]},
        transport=transport,
    )
    return OpenAPIProvider(
        openapi_spec=spec,
        client=client,
        route_map_fn=route_map,
        mcp_component_fn=customize,
    )


def build(
    specs: dict[str, dict[str, Any]] | None = None,
    settings: Settings | None = None,
    exchange: TokenExchange | None = None,
    verifier=None,
    mcp_path: str = "/mcp",
    transport: httpx2.AsyncBaseTransport | None = None,
) -> FastMCP:
    """The server. Without `settings` it only reads, anonymously.

    `exchange`, `verifier` and `transport` (for the API calls) are for tests.
    """
    specs = specs or {service: fetch_spec(service) for service in API_URLS}
    if settings is not None and exchange is None:
        exchange = TokenExchange(settings)
    sign_in: set[str] = set()
    write: set[str] = set()
    providers = [
        _provider(service, specs[service], exchange, sign_in, write, transport)
        for service in API_URLS
    ]
    mcp = FastMCP(
        "neurostore",
        instructions=INSTRUCTIONS,
        version=__version__,
        providers=providers,
        middleware=[CapResults()],
        auth=provider(settings, mcp_path, verifier) if settings else None,
    )
    mcp.sign_in_tools = sign_in
    mcp.write_tools = write
    mcp.settings_ = settings
    mcp.mcp_path = mcp_path  # the token audience is the public URL plus this path
    return mcp


def http_app(mcp: FastMCP):
    """Streamable HTTP at the server's path, asking for a sign-in only on tools that need one."""
    path = mcp.mcp_path
    app = mcp.http_app(path=path, stateless_http=True, json_response=True)
    if mcp.settings_ is None:
        return app
    for route in app.routes:
        if getattr(route, "path", None) == path:
            route.app = LazyAuth(route.app, mcp.sign_in_tools, mcp.write_tools)
            return app
    raise RuntimeError(f"No route at {path} to guard")


def main() -> None:
    parser = argparse.ArgumentParser(prog="neurostore-mcp", description=__doc__)
    parser.add_argument("--transport", choices=["stdio", "http"], default="stdio")
    parser.add_argument("--host", default="127.0.0.1", help="HTTP bind address.")
    parser.add_argument("--port", type=int, default=8000, help="HTTP port.")
    parser.add_argument("--path", default="/mcp", help="HTTP endpoint path.")
    args = parser.parse_args()
    if args.transport == "stdio":
        build().run("stdio", show_banner=False)
        return
    import uvicorn

    mcp = build(settings=Settings.from_env(), mcp_path=args.path)
    uvicorn.run(
        http_app(mcp),
        host=args.host,
        port=args.port,
        proxy_headers=True,
        forwarded_allow_ips="*",
    )


if __name__ == "__main__":
    main()
