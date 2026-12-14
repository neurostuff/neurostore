"""Reading the agent-activity record (ADR 0024).

- ``/agent-activity`` lists the caller's own rows: every field, filterable by record, by
  push and by channel. Only a signed-in caller sees anything, and only their own writes.
  Without ``channel`` it lists the agent channels; ``channel=browser`` adds or picks the
  writes made in the browser.
- ``/agent-activity-summaries`` says, for given records, when an agent first and last
  wrote each one and what it declared. Browser writes are left out of it. Anyone may read
  it, as anyone may read a record by its id; it holds no paths, users or tokens' client
  ids.
"""

from connexion import request
from sqlalchemy import func, select

from neurosynth_compose.agent_activity import AGENT_CHANNELS, CHANNELS
from neurosynth_compose.asgi_requests import raise_http_error
from neurosynth_compose.database import db
from neurosynth_compose.models import AgentActivity
from neurosynth_compose.resources.common import get_current_user

MAX_PAGE_SIZE = 500
MAX_SUMMARY_IDS = 100


def _declared(row):
    agent = (
        {"name": row.agent_name, "version": row.agent_version}
        if row.agent_name
        else None
    )
    tool = (
        {"name": row.tool_name, "version": row.tool_version, "commit": row.tool_commit}
        if row.tool_name
        else None
    )
    return agent, tool


def _entry(row):
    """What a summary shows of one write."""
    agent, tool = _declared(row)
    return {
        "at": row.created_at.isoformat() if row.created_at else None,
        "channel": row.channel,
        "agent": agent,
        "tool": tool,
        "push_id": row.push_id,
    }


def _dump(row):
    agent, tool = _declared(row)
    return {
        "id": row.id,
        "at": row.created_at.isoformat() if row.created_at else None,
        "user_id": row.user_id,
        "method": row.method,
        "path": row.path,
        "status": row.status,
        "record_type": row.record_type,
        "record_id": row.record_id,
        "channel": row.channel,
        "client_id": row.client_id,
        "actor": row.actor,
        "api_key_id": row.api_key_id,
        "agent": agent,
        "tool": tool,
        "push_id": row.push_id,
    }


def _int_arg(name, default, lowest, highest):
    raw = request.query_params.get(name)
    if raw is None:
        return default
    try:
        value = int(raw)
    except ValueError:
        raise_http_error(400, f"{name} must be an integer")
    return max(lowest, min(highest, value))


def _ids():
    ids = []
    for value in request.query_params.getlist("record_id"):
        ids.extend(v for v in value.split(",") if v)
    return ids


def _channels():
    """The channels asked for, or the agent channels when none are."""
    asked = []
    for value in request.query_params.getlist("channel"):
        asked.extend(v for v in value.split(",") if v)
    unknown = sorted(set(asked) - set(CHANNELS))
    if unknown:
        raise_http_error(
            400, f"Unknown channel {', '.join(unknown)}: one of {', '.join(CHANNELS)}."
        )
    return tuple(dict.fromkeys(asked)) or AGENT_CHANNELS


class AgentActivityView:
    def search(self):
        user = get_current_user()
        if user is None:
            raise_http_error(401, "Sign in to read your agent activity.")
        query = select(AgentActivity).where(
            AgentActivity.user_id == user.external_id,
            AgentActivity.channel.in_(_channels()),
        )
        params = request.query_params
        if params.get("record_type"):
            query = query.where(AgentActivity.record_type == params["record_type"])
        ids = _ids()
        if ids:
            query = query.where(AgentActivity.record_id.in_(ids))
        if params.get("push_id"):
            query = query.where(AgentActivity.push_id == params["push_id"])

        page_size = _int_arg("page_size", 100, 1, MAX_PAGE_SIZE)
        page = _int_arg("page", 1, 1, 10**6)
        total = db.session.execute(
            select(func.count()).select_from(query.subquery())
        ).scalar_one()
        rows = (
            db.session.execute(
                query.order_by(AgentActivity.created_at.desc(), AgentActivity.id.desc())
                .limit(page_size)
                .offset((page - 1) * page_size)
            )
            .scalars()
            .all()
        )
        return {"results": [_dump(r) for r in rows], "metadata": {"total_count": total}}


class AgentActivitySummariesView:
    def search(self):
        record_type = request.query_params.get("record_type")
        ids = list(dict.fromkeys(_ids()))
        if not record_type or not ids:
            raise_http_error(400, "Give record_type and at least one record_id.")
        if len(ids) > MAX_SUMMARY_IDS:
            raise_http_error(400, f"At most {MAX_SUMMARY_IDS} record ids at once.")

        rows = (
            db.session.execute(
                select(AgentActivity)
                .where(
                    AgentActivity.record_type == record_type,
                    AgentActivity.record_id.in_(ids),
                    AgentActivity.channel.in_(AGENT_CHANNELS),
                )
                .order_by(AgentActivity.created_at, AgentActivity.id)
            )
            .scalars()
            .all()
        )
        by_record = {}
        for row in rows:
            by_record.setdefault(row.record_id, []).append(row)

        results = []
        for record_id in ids:
            writes = by_record.get(record_id)
            if not writes:
                continue
            pushes = {w.push_id for w in writes if w.push_id}
            results.append(
                {
                    "record_type": record_type,
                    "record_id": record_id,
                    "writes": len(writes),
                    "pushes": len(pushes),
                    "first": _entry(writes[0]),
                    "last": _entry(writes[-1]),
                }
            )
        return {"results": results}
