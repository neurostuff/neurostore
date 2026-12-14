"""Annotation notes a page at a time, and note updates that name only the notes they change.

An annotation has one note per analysis in its studyset, so a large studyset's annotation
does not fit in one tool result. `get_annotation` takes paging and filter arguments that
this server applies to the API's response. The API takes a notes update only with every
note (`annotation request must contain all analyses from the studyset`), so
`update_annotation` reads the annotation and merges the notes it is given into the rest.
"""

from __future__ import annotations

import json
from typing import Any

import httpx2
from fastmcp.exceptions import ToolError
from fastmcp.server.middleware import Middleware, MiddlewareContext
from fastmcp.tools import ToolResult
from mcp.types import TextContent

from neurostore_mcp.shrink import dumps

# get_annotation's own arguments, handled here; the API never sees them.
PAGE_ARGUMENTS: dict[str, dict[str, Any]] = {
    "notes_offset": {
        "type": "integer",
        "minimum": 0,
        "description": "Skip this many notes (after the filters). `notes_page.next_offset` "
        "gives the value for the next page.",
    },
    "notes_limit": {
        "type": "integer",
        "minimum": 1,
        "description": "Return at most this many notes. Without it, as many as fit.",
    },
    "analysis_ids": {
        "type": "array",
        "items": {"type": "string"},
        "description": "Only the notes of these analyses.",
    },
    "study_ids": {
        "type": "array",
        "items": {"type": "string"},
        "description": "Only the notes of these studies' analyses.",
    },
    "where": {
        "type": "object",
        "additionalProperties": True,
        "description": 'Only notes whose columns have these values, e.g. {"included": true}. '
        "null matches a column with no value.",
    },
}


def with_page_arguments(parameters: dict[str, Any]) -> dict[str, Any]:
    """get_annotation's input schema, with the paging and filter arguments added."""
    properties = {**parameters.get("properties", {}), **PAGE_ARGUMENTS}
    return {**parameters, "properties": properties}


def page(annotation: dict[str, Any], arguments: dict[str, Any]) -> dict[str, Any]:
    """The annotation with only the notes `arguments` select, and a `notes_page` that says
    which those are."""
    notes = annotation.get("notes") or []
    analyses = set(arguments.get("analysis_ids") or ())
    studies = set(arguments.get("study_ids") or ())
    where = arguments.get("where") or {}
    matched = [
        n
        for n in notes
        if (not analyses or n.get("analysis") in analyses)
        and (not studies or n.get("study") in studies)
        and all((n.get("note") or {}).get(k) == v for k, v in where.items())
    ]
    offset = arguments.get("notes_offset") or 0
    limit = arguments.get("notes_limit")
    selected = matched[offset : offset + limit if limit else None]
    end = offset + len(selected)
    return {
        **annotation,
        "notes": selected,
        "notes_page": {
            "all_notes": len(notes),
            "matched": len(matched),
            "offset": offset,
            "returned": len(selected),
            "next_offset": end if end < len(matched) else None,
        },
    }


def _analysis_id(note: dict[str, Any]) -> Any:
    analysis = note.get("analysis")
    return analysis.get("id") if isinstance(analysis, dict) else analysis


def merge(
    current: list[dict[str, Any]],
    given: list[dict[str, Any]],
    note_keys: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    """Every note of the annotation, with `given` merged in by analysis id.

    A given note's columns replace the current note's; columns it leaves out keep their
    values. With new `note_keys`, columns not among them are dropped.
    """
    known = {_analysis_id(n): n for n in current}
    changes: dict[Any, dict[str, Any]] = {}
    unknown = []
    for note in given:
        analysis = _analysis_id(note)
        if analysis in known:
            changes.setdefault(analysis, {}).update(note.get("note") or {})
        else:
            unknown.append(str(analysis))
    if unknown:
        raise ToolError(
            "These analyses are not in the annotation's studyset: "
            f"{', '.join(unknown)}. get_annotation lists each analysis it has a note for."
        )
    merged = []
    for analysis, note in known.items():
        values = {**(note.get("note") or {}), **changes.get(analysis, {})}
        if note_keys is not None:
            values = {k: v for k, v in values.items() if k in note_keys}
        merged.append({"analysis": analysis, "study": note.get("study"), "note": values})
    return merged


class AnnotationNotes(Middleware):
    """Pages get_annotation's notes, and merges update_annotation's into the full set."""

    def __init__(self, store: httpx2.AsyncClient):
        self.store = store

    async def on_call_tool(self, context: MiddlewareContext, call_next) -> ToolResult:
        name = context.message.name
        arguments = dict(context.message.arguments or {})
        if name == "get_annotation":
            paging = {k: arguments.pop(k) for k in list(arguments) if k in PAGE_ARGUMENTS}
            result = await call_next(_with_arguments(context, arguments))
            if result.is_error:
                return result
            try:
                annotation = json.loads(_text(result))
            except ValueError:
                return result
            if not isinstance(annotation, dict) or not isinstance(annotation.get("notes"), list):
                return result
            text = dumps(page(annotation, paging))
            return ToolResult(content=[TextContent(type="text", text=text)])
        if name == "update_annotation":
            request = arguments.get("annotation_request")
            if isinstance(request, dict) and request.get("notes"):
                current = await self._annotation(arguments.get("id"))
                notes = merge(
                    current.get("notes") or [], request["notes"], request.get("note_keys")
                )
                arguments["annotation_request"] = {**request, "notes": notes}
                context = _with_arguments(context, arguments)
        return await call_next(context)

    async def _annotation(self, annotation_id: Any) -> dict[str, Any]:
        if not annotation_id:
            raise ToolError("Missing required argument: id")
        response = await self.store.get(f"/annotations/{annotation_id}")
        if response.status_code != 200:
            raise ToolError(
                f"Could not read annotation {annotation_id} to merge the notes into: HTTP "
                f"{response.status_code}: {response.text[:500]}"
            )
        return response.json()


def _with_arguments(context: MiddlewareContext, arguments: dict[str, Any]) -> MiddlewareContext:
    return context.copy(message=context.message.model_copy(update={"arguments": arguments}))


def _text(result: ToolResult) -> str:
    return "".join(c.text for c in result.content if isinstance(c, TextContent))
