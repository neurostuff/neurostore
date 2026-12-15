"""Fit a JSON result into a size limit by giving less of it, never by cutting the text.

`shrink` shortens lists (the largest first) and then drops the largest remaining fields,
until the result fits. What it took out is listed in a `truncated` object added to the
result, so the result stays valid JSON and says how much is missing.
"""

from __future__ import annotations

import copy
import json
from typing import Any, Callable

MARKER = "truncated"


def dumps(value: Any) -> str:
    """Compact JSON, as FastMCP sends a result; non-ASCII kept, so length is characters."""
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def _path(parts: tuple) -> str:
    out = ""
    for part in parts:
        out += f"[{part}]" if isinstance(part, int) else (f".{part}" if out else str(part))
    return out


def _opens(value: Any) -> bool:
    """A record (or a list holding one record) is opened up and trimmed, not dropped whole."""
    if isinstance(value, list) and len(value) == 1:
        return _opens(value[0])
    return isinstance(value, dict) and bool(value)


def _sizes(node: Any, parts: tuple, lists: list, fields: list) -> int:
    """`node`'s compact JSON length. Collects every list and every droppable field."""
    if isinstance(node, dict):
        size = 2 + max(len(node) - 1, 0)
        for key, value in node.items():
            if not parts and key == MARKER:
                size += len(dumps(key)) + 1 + len(dumps(value))
                continue
            inner = _sizes(value, parts + (key,), lists, fields)
            size += len(dumps(key)) + 1 + inner
            if not _opens(value):
                fields.append((inner, parts + (key,), node, key))
        return size
    if isinstance(node, list):
        size = 2 + max(len(node) - 1, 0)
        for i, value in enumerate(node):
            size += _sizes(value, parts + (i,), lists, fields)
        lists.append((size, parts, node))
        return size
    return len(dumps(node))


def _parent(doc: dict, parts: tuple):
    node = doc
    for part in parts[:-1]:
        node = node[part]
    return node


def shrink(
    value: Any,
    limit: int,
    describe: Callable[[dict, dict], None] | None = None,
) -> tuple[Any, dict | None]:
    """`value` cut down to at most `limit` characters of JSON, with what was cut.

    Returns (result, marker); the marker is None when nothing had to go. Lists keep their
    first items: each cut list is in `marker["lists"]` as {path, total, returned}, each
    dropped field in `marker["omitted"]` as {path, chars}. `describe(doc, marker)` runs
    before every measurement, so what it adds (a hint, the next call) counts too.
    """
    full = len(dumps(value))
    if full <= limit:
        return value, None
    doc = copy.deepcopy(value)
    if not isinstance(doc, dict):
        doc = {"items": doc}
    marker: dict[str, Any] = {"limit_chars": limit, "full_chars": full, "lists": [], "omitted": []}
    cut: dict[tuple, dict] = {}  # path -> its entry in marker["lists"]
    list_chars: dict[tuple, int] = {}  # path -> original size before shortening

    def size() -> int:
        if describe:
            describe(doc, marker)
        doc[MARKER] = marker
        return len(dumps(doc))

    while size() > limit:
        lists: list = []
        fields: list = []
        _sizes(doc, (), lists, fields)
        longer = [entry for entry in lists if len(entry[2]) > 1]
        longest = max(longer, key=lambda entry: entry[0], default=None)
        # A long text or a closed record bigger than every list goes first.
        others = [entry for entry in fields if not isinstance(entry[2][entry[3]], list)]
        biggest = max(others, key=lambda entry: entry[0], default=None)
        if longest and not (biggest and biggest[0] > longest[0]):
            list_size, parts, items = longest
            entry = cut.get(parts)
            if entry is None:
                entry = cut[parts] = {"path": _path(parts), "total": len(items)}
                list_chars[parts] = list_size
                marker["lists"].append(entry)
            parent = _parent(doc, parts)  # never the root: that is always a dict
            full_items = list(items)

            def keep(k: int) -> None:
                parent[parts[-1]] = full_items[:k]
                entry["returned"] = k

            # The most items that fit, but at least one: a record whose own fields are
            # then trimmed says more than none.
            low, high = 1, len(full_items) - 1
            while low < high:
                mid = (low + high + 1) // 2
                keep(mid)
                if size() <= limit:
                    low = mid
                else:
                    high = mid - 1
            keep(low)
            continue
        if not fields:
            break  # nothing left to take out; the marker alone is over the limit
        chars, parts, parent, key = biggest if longest else max(fields, key=lambda e: e[0])
        del parent[key]
        removed = {id(cut.pop(p)) for p in list(cut) if p[: len(parts)] == parts}
        if removed:
            marker["lists"][:] = [e for e in marker["lists"] if id(e) not in removed]
        chars = list_chars.pop(parts, chars)
        marker["omitted"].append({"path": _path(parts), "chars": chars})
    if not marker["omitted"]:
        del marker["omitted"]
    if not marker["lists"]:
        del marker["lists"]
    size()
    return doc, marker
