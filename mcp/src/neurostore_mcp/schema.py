"""Smaller input schemas: the specs inline every nested record, which costs clients context."""

from __future__ import annotations

import re
from typing import Any

DROP = {"example", "examples", "title", "readOnly", "xml", "externalDocs"}


def compact(schema: Any, max_depth: int = 3, description_chars: int = 300) -> Any:
    """Drop examples and read-only fields, and stop listing fields below `max_depth`.

    A record nested deeper keeps its type and description and accepts any fields: the
    agent learns them from what the read tools return.
    """

    limit = description_chars

    def walk(node: Any, depth: int) -> Any:
        if isinstance(node, list):
            return [walk(n, depth) for n in node]
        if not isinstance(node, dict):
            return node
        out: dict[str, Any] = {}
        cut = depth >= max_depth and isinstance(node.get("properties"), dict)
        for key, value in node.items():
            if key in DROP or key.startswith("x-"):
                continue
            if cut and key == "additionalProperties":
                continue  # the unlisted fields must stay accepted
            if key == "properties" and isinstance(value, dict):
                if cut:
                    out["additionalProperties"] = True
                    continue
                out[key] = {
                    name: walk(sub, depth + 1)
                    for name, sub in value.items()
                    if not (isinstance(sub, dict) and sub.get("readOnly"))
                }
            elif key == "required" and isinstance(value, list) and depth >= max_depth:
                continue
            elif key == "description" and isinstance(value, str) and len(value) > limit:
                out[key] = value[:limit].rstrip() + "…"
            elif key in ("items", "anyOf", "oneOf", "allOf", "additionalProperties", "not"):
                out[key] = walk(value, depth)
            else:
                out[key] = value
        return out

    return walk(schema, 0)


# The property names Anthropic's API accepts in a tool's input schema; a tool with any other
# name, at any depth, is dropped by Claude clients. The MCP spec itself allows any name.
PROPERTY_NAME = re.compile(r"\A[a-zA-Z0-9_.-]{1,64}\Z")


def argument_names(schema: dict[str, Any]) -> tuple[dict[str, Any], dict[str, str]]:
    """Rename the top-level arguments Claude refuses, e.g. SoQL's `$select` to `select`.

    Returns the schema and {new name: API name}. Field descriptions that name an old
    argument in backticks name the new one. A name that cannot be renamed is left as it
    is (the tests refuse it).
    """
    properties = schema.get("properties")
    if not isinstance(properties, dict):
        return schema, {}
    renames: dict[str, str] = {}
    for name in properties:
        if PROPERTY_NAME.match(name):
            continue
        new = re.sub(r"[^a-zA-Z0-9_.-]", "", name)[:64]
        if new and new not in properties and new not in renames:
            renames[new] = name
    if not renames:
        return schema, {}
    old_to_new = {old: new for new, old in renames.items()}

    def describe(node: Any) -> Any:
        if not isinstance(node, dict) or not isinstance(node.get("description"), str):
            return node
        text = node["description"]
        for old, new in old_to_new.items():
            text = text.replace(f"`{old}`", f"`{new}`")
        return {**node, "description": text}

    schema = {
        **schema,
        "properties": {old_to_new.get(k, k): describe(v) for k, v in properties.items()},
    }
    if isinstance(schema.get("required"), list):
        schema["required"] = [old_to_new.get(k, k) for k in schema["required"]]
    return schema, renames
