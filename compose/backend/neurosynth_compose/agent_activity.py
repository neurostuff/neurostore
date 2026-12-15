"""Agent activity: one row for every write, with the channel it came through.

The server knows who the user is and which channel the write came through (the agents
app, an on-behalf-of exchange such as the MCP server's, an API key, or the user's own
sign-in, as the website uses): ``decode_token`` puts that in the request state. The
activity list shows the agent channels unless asked for browser rows, and summaries count
agent writes only; browser rows are kept so that a person's edit after an agent's can be
told apart from it. The client may also say which agent and tool it is, in three optional
headers, which are recorded as declared and never verified:

    Neurostore-Agent: claude-code/2.1.4
    Neurostore-Tool: synthesizer/0.4.0; commit=f5907b4
    Neurostore-Push: 7d1c3f0e-...        (groups the requests of one push)

A malformed header is dropped, never refused. The decision is ADR 0025.
"""

from __future__ import annotations

import json
import logging
import re

import anyio
from sqlalchemy import insert

AGENT_HEADER = "neurostore-agent"
TOOL_HEADER = "neurostore-tool"
PUSH_HEADER = "neurostore-push"
FORWARDED_HEADERS = (AGENT_HEADER, TOOL_HEADER, PUSH_HEADER)

READ_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})
AGENT_CHANNELS = ("agent-app", "on-behalf-of", "api-key")
BROWSER = "browser"
CHANNELS = AGENT_CHANNELS + (BROWSER,)
# the request state key decode_token fills for a write it should record
STATE_KEY = "agent_channel"
# how much of a POST's response is read to find the new record's id
MAX_CAPTURE = 2 * 1024 * 1024

_NAME = re.compile(r"[a-z0-9][a-z0-9._-]{0,39}")
_VERSION = re.compile(r"[A-Za-z0-9][A-Za-z0-9.+_-]{0,63}")
_COMMIT = re.compile(r"[0-9a-f]{7,40}")
_PUSH = re.compile(r"[A-Za-z0-9_-]{8,64}")

logger = logging.getLogger("neurosynth_compose.agents")


def parse_product(value):
    """``name/version; commit=<sha>`` -> (name, version, commit); malformed parts are None.

    The name is lowercased; a value without a valid name gives (None, None, None)."""
    if not value:
        return None, None, None
    head, *params = [part.strip() for part in str(value).split(";")]
    name, _, version = head.partition("/")
    name = name.strip().lower()
    if not _NAME.fullmatch(name):
        return None, None, None
    version = version.strip()
    commit = None
    for param in params:
        key, _, val = param.partition("=")
        if key.strip().lower() == "commit" and _COMMIT.fullmatch(val.strip().lower()):
            commit = val.strip().lower()
    return name, version if _VERSION.fullmatch(version) else None, commit


def parse_push(value):
    value = str(value or "").strip()
    return value if _PUSH.fullmatch(value) else None


def declared(headers):
    """What the client says about itself, from a header mapping (case-insensitive)."""
    agent_name, agent_version, _ = parse_product(headers.get(AGENT_HEADER))
    tool_name, tool_version, tool_commit = parse_product(headers.get(TOOL_HEADER))
    return {
        "agent_name": agent_name,
        "agent_version": agent_version,
        "tool_name": tool_name,
        "tool_version": tool_version,
        "tool_commit": tool_commit,
        "push_id": parse_push(headers.get(PUSH_HEADER)),
    }


def forwarded_headers(headers):
    """The declared headers of a request, to pass on when Compose calls Store for it."""
    return {
        name: headers[name]
        for name in FORWARDED_HEADERS
        if headers.get(name) is not None
    }


def channel_for(payload):
    """The verified channel of a token payload: an agent's, an API key's or a browser's."""
    if payload.get("api_key") or payload.get("api_key_id"):
        return {
            "channel": "api-key",
            "client_id": None,
            "actor": None,
            "api_key_id": payload.get("api_key_id"),
        }
    if not payload.get("delegated"):
        # the user's own sign-in, as the website uses; azp names the application
        return {
            "channel": BROWSER,
            "client_id": payload.get("azp") or payload.get("client_id"),
            "actor": None,
            "api_key_id": None,
        }
    return {
        "channel": "on-behalf-of" if payload.get("actor") else "agent-app",
        "client_id": payload.get("agent"),
        "actor": payload.get("actor"),
        "api_key_id": None,
    }


def note_channel(request, payload):
    """Mark a write request for the activity record (called from decode_token)."""
    method = str(getattr(request, "method", "") or "").upper()
    if not method or method in READ_METHODS or not payload.get("sub"):
        return
    channel = channel_for(payload)
    setattr(request.state, STATE_KEY, {**channel, "user_id": payload.get("sub")})


def record_target(path, method, body):
    """(record_type, record_id) from the path ``/api/<type>/<id>/...`` or the POST response."""
    parts = [p for p in path.split("/") if p]
    if parts and parts[0] == "api":
        parts = parts[1:]
    if not parts:
        return None, None
    record_type = parts[0][:64]
    if len(parts) > 1:
        return record_type, parts[1][:64]
    if method == "POST" and body:
        try:
            created = json.loads(bytes(body))
        except ValueError:
            return record_type, None
        if isinstance(created, dict) and isinstance(created.get("id"), str):
            return record_type, created["id"][:64]
    return record_type, None


def _insert(row):
    from neurosynth_compose.database import db
    from neurosynth_compose.models import AgentActivity

    with db.engine.begin() as connection:
        connection.execute(insert(AgentActivity.__table__).values(**row))


class AgentActivityMiddleware:
    """After a successful write marked by decode_token, add its row. Recording never
    changes the response: a failure is logged and dropped."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["method"].upper() in READ_METHODS:
            await self.app(scope, receive, send)
            return

        method = scope["method"].upper()
        response = {"status": None}
        body = bytearray()

        async def capture(message):
            if message["type"] == "http.response.start":
                response["status"] = message["status"]
            elif (
                message["type"] == "http.response.body"
                and method == "POST"
                and len(body) < MAX_CAPTURE
            ):
                body.extend(message.get("body", b""))
            await send(message)

        await self.app(scope, receive, capture)

        channel = (scope.get("state") or {}).get(STATE_KEY)
        status = response["status"]
        if not channel or status is None or status >= 400:
            return
        try:
            headers = {
                k.decode("latin-1").lower(): v.decode("latin-1")
                for k, v in scope.get("headers") or []
            }
            path = scope.get("path", "")
            record_type, record_id = record_target(path, method, body)
            row = {
                **channel,
                **declared(headers),
                "method": method,
                "path": path[:512],
                "status": status,
                "record_type": record_type,
                "record_id": record_id,
            }
            await anyio.to_thread.run_sync(_insert, row)
        except Exception:  # noqa: BLE001 - the write already succeeded
            logger.exception(
                "could not record agent activity for %s %s", method, scope.get("path")
            )
