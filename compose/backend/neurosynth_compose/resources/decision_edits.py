"""A person's edits to the decisions a tool made on a project (ADR 0026).

``/projects/{id}/decision-edits`` records them and lists them. The website records one
whenever its owner changes a decision a tool made, if the tool declares that it keeps
edits (``provenance.managed.keeps``). The tool reads them before its next push: it keeps
the edits and can learn from them. Only the project's owner and admins can read or record
them. Records are never changed or deleted; withdrawing an edit is a later edit back to the
tool's value.

Each record carries the verified channel of the request that made it (``browser`` for the
website), so a tool learns only from a person's edits while an agent reviewer can still
record its own decisions, and the editor's username, never another user's Auth0 id.
"""

from datetime import datetime

import connexion
import orjson
from connexion import request
from sqlalchemy import func, select

from neurosynth_compose.agent_activity import channel_for
from neurosynth_compose.asgi_requests import raise_http_error, read_json
from neurosynth_compose.database import commit_session, db
from neurosynth_compose.models import DecisionEdit, Project, User
from neurosynth_compose.owners import owner_id
from neurosynth_compose.resources.common import get_current_user, is_user_admin

KINDS = ("study", "analysis")
MAX_EDITS = 500
MAX_PAGE_SIZE = 1000
MAX_OBJECT_BYTES = 2048
MAX_NOTE = 2000
MAX_DECIDED_BY = 64


def _owned_project(project_id):
    project = db.session.execute(
        select(Project).where(Project.id == project_id)
    ).scalar_one_or_none()
    if project is None:
        raise_http_error(404, "No such project.")
    user = get_current_user()
    if user is None:
        raise_http_error(401, "Sign in to read or record decision edits.")
    if project.user_id != user.external_id and not is_user_admin(user):
        raise_http_error(
            403, "Only the project's owner can read or record its decision edits."
        )
    return project, user


def _request_channel():
    """The verified channel of this request (``browser`` for the website), or None."""
    try:
        token_info = connexion.context.request.context.get("token_info") or {}
    except Exception:
        return None
    return channel_for(token_info)["channel"] if token_info.get("sub") else None


def _usernames(rows):
    ids = {row.user_id for row in rows if row.user_id}
    if not ids:
        return {}
    found = db.session.execute(
        select(User.external_id, User.name).where(User.external_id.in_(ids))
    ).all()
    return {external_id: name for external_id, name in found}


def _dump(row, names):
    return {
        "id": row.id,
        "project_id": row.project_id,
        "user_id": owner_id(row.user_id),
        "username": names.get(row.user_id),
        "channel": row.channel,
        "created_at": row.created_at.isoformat() if row.created_at else None,
        "kind": row.kind,
        "item": row.item,
        "before": row.before,
        "after": row.after,
        "decided_by": row.decided_by,
        "note": row.note,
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


def _kinds():
    asked = []
    for value in request.query_params.getlist("kind"):
        asked.extend(v for v in value.split(",") if v)
    unknown = sorted(set(asked) - set(KINDS))
    if unknown:
        raise_http_error(
            400, f"Unknown kind {', '.join(unknown)}: one of {', '.join(KINDS)}."
        )
    return tuple(dict.fromkeys(asked))


def _since():
    raw = request.query_params.get("since")
    if not raw:
        return None
    try:
        return datetime.fromisoformat(raw.replace("Z", "+00:00"))
    except ValueError:
        raise_http_error(400, f"since is not an ISO 8601 time: {raw}")


def _object(edit, key, number, required):
    value = edit.get(key)
    if value is None and not required:
        return None
    if not isinstance(value, dict):
        raise_http_error(422, f"edit {number}: {key} must be an object")
    if len(orjson.dumps(value)) > MAX_OBJECT_BYTES:
        raise_http_error(
            422, f"edit {number}: {key} is over {MAX_OBJECT_BYTES} bytes as JSON"
        )
    return value


def _text(edit, key, number, limit):
    value = edit.get(key)
    if value is None:
        return None
    if not isinstance(value, str) or len(value) > limit:
        raise_http_error(
            422, f"edit {number}: {key} must be text of at most {limit} characters"
        )
    return value or None


def _row(edit, number, project, user, channel):
    if not isinstance(edit, dict):
        raise_http_error(422, f"edit {number} must be an object")
    if edit.get("kind") not in KINDS:
        raise_http_error(422, f"edit {number}: kind must be one of {', '.join(KINDS)}")
    return DecisionEdit(
        project_id=project.id,
        user_id=user.external_id,
        channel=channel,
        kind=edit["kind"],
        item=_object(edit, "item", number, True),
        before=_object(edit, "before", number, False),
        after=_object(edit, "after", number, True),
        decided_by=_text(edit, "decided_by", number, MAX_DECIDED_BY),
        note=_text(edit, "note", number, MAX_NOTE),
    )


class DecisionEditsView:
    def search(self, id):
        project, _ = _owned_project(id)
        query = select(DecisionEdit).where(DecisionEdit.project_id == project.id)
        kinds = _kinds()
        if kinds:
            query = query.where(DecisionEdit.kind.in_(kinds))
        since = _since()
        if since is not None:
            query = query.where(DecisionEdit.created_at > since)

        page_size = _int_arg("page_size", 500, 1, MAX_PAGE_SIZE)
        page = _int_arg("page", 1, 1, 10**6)
        total = db.session.execute(
            select(func.count()).select_from(query.subquery())
        ).scalar_one()
        rows = (
            db.session.execute(
                query.order_by(DecisionEdit.created_at, DecisionEdit.id)
                .limit(page_size)
                .offset((page - 1) * page_size)
            )
            .scalars()
            .all()
        )
        names = _usernames(rows)
        return {
            "results": [_dump(r, names) for r in rows],
            "metadata": {"total_count": total},
        }

    def post(self, id):
        project, user = _owned_project(id)
        body = read_json(request)
        edits = body.get("edits") if isinstance(body, dict) else None
        if not isinstance(edits, list) or not edits:
            raise_http_error(422, "Send {\"edits\": [...]} with at least one edit.")
        if len(edits) > MAX_EDITS:
            raise_http_error(413, f"At most {MAX_EDITS} edits at once.")
        channel = _request_channel()
        rows = [
            _row(edit, n, project, user, channel) for n, edit in enumerate(edits, 1)
        ]
        db.session.add_all(rows)
        commit_session()
        names = {user.external_id: user.name}
        return {
            "results": [_dump(r, names) for r in rows],
            "metadata": {"total_count": len(rows)},
        }
