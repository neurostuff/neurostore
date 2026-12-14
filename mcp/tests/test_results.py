"""Results too large for the client are shrunk to valid JSON, saying what was cut."""

import json

import pytest
from fastmcp import Client
from fastmcp.server.middleware import Middleware
from fastmcp.tools import ToolResult
from mcp.types import TextContent

from neurostore_mcp import server as server_module
from neurostore_mcp.shrink import MARKER, dumps, shrink

# shrink on its own


def records(n, filler=50):
    return [{"id": f"r{i}", "name": "x" * filler} for i in range(n)]


def test_a_result_that_fits_is_left_alone():
    value = {"results": records(3)}
    assert shrink(value, 10_000) == (value, None)


def test_a_long_list_keeps_as_many_first_items_as_fit():
    value = {"metadata": {"total_count": 200}, "results": records(200)}
    out, marker = shrink(value, 2_000)
    text = dumps(out)
    assert len(text) <= 2_000
    assert json.loads(text) == out
    (entry,) = marker["lists"]
    kept = out["results"]
    assert entry == {"path": "results", "total": 200, "returned": len(kept)}
    assert kept == value["results"][: len(kept)]  # the first ones, in order
    assert out["metadata"] == value["metadata"]
    assert out[MARKER] is marker and marker["limit_chars"] == 2_000
    assert marker["full_chars"] == len(dumps(value))
    # One more item would not have fit.
    bigger = {**out, "results": value["results"][: len(kept) + 1]}
    assert len(dumps(bigger)) > 2_000


def test_a_record_too_big_alone_loses_its_largest_fields():
    value = {"results": [{"id": "a", "snapshot": {"blob": "x" * 5_000}, "name": "n"}] * 3}
    out, marker = shrink(value, 1_000)
    assert len(dumps(out)) <= 1_000
    assert marker["lists"] == [{"path": "results", "total": 3, "returned": 1}]
    assert marker["omitted"] == [{"path": "results[0].snapshot.blob", "chars": 5_002}]
    assert out["results"] == [{"id": "a", "snapshot": {}, "name": "n"}]


def test_a_long_text_bigger_than_any_list_goes_before_the_lists_are_cut():
    value = {"methods": "m" * 5_000, "maps": records(5, filler=10)}
    out, marker = shrink(value, 1_000)
    assert out["maps"] == value["maps"]
    assert marker["omitted"] == [{"path": "methods", "chars": 5_002}]
    assert "lists" not in marker


def test_nested_lists_are_cut_inside_the_one_record_left():
    value = {"results": [{"id": "s", "studies": records(100)} for _ in range(4)]}
    out, marker = shrink(value, 1_500)
    assert len(dumps(out)) <= 1_500
    paths = [entry["path"] for entry in marker["lists"]]
    assert paths == ["results", "results[0].studies"]
    assert marker["lists"][1]["total"] == 100
    assert len(out["results"][0]["studies"]) == marker["lists"][1]["returned"]


def test_a_top_level_list_is_wrapped_so_the_marker_has_a_place():
    out, marker = shrink(records(100), 1_000)
    assert set(out) == {"items", MARKER}
    assert marker["lists"][0]["path"] == "items"
    assert len(dumps(out)) <= 1_000


def test_a_shortened_list_that_is_later_omitted_is_not_also_listed():
    tags = ["a" * 2_000, "b" * 2_000]
    value = {"id": "x", "tags": tags}
    out, marker = shrink(value, 1_000)
    assert "tags" not in out
    assert "lists" not in marker
    assert marker["omitted"] == [{"path": "tags", "chars": len(dumps(tags))}]


# Through the server


@pytest.fixture
def small_limit(monkeypatch):
    monkeypatch.setattr(server_module, "MAX_RESULT_CHARS", 3_000)
    return 3_000


def annotation(n=60, included=lambda i: i % 3 == 0):
    return {
        "id": "ann1",
        "studyset": "ss1",
        "note_keys": {"included": {"type": "boolean", "default": False}, "label": "string"},
        "notes": [
            {
                "id": f"ann1_a{i}",
                "analysis": f"a{i}",
                "study": f"s{i // 2}",
                "note": {"included": included(i), "label": f"L{i}"},
                "study_name": "A study with a long enough name to take some room",
            }
            for i in range(n)
        ],
    }


async def call(server, tool, arguments):
    async with Client(server) as client:
        result = await client.call_tool(tool, arguments, raise_on_error=False)
    text = result.content[0].text
    return text, json.loads(text)


async def test_a_large_list_result_is_valid_json_with_the_next_page(
    anonymous_server, apis, small_limit
):
    apis.body = {"metadata": {"total_count": 500}, "results": records(100)}
    text, out = await call(anonymous_server, "search_studies", {"page_size": 100})
    assert len(text) <= small_limit
    returned = len(out["results"])
    assert 0 < returned < 100
    marker = out["truncated"]
    assert marker["lists"] == [{"path": "results", "total": 100, "returned": returned}]
    assert marker["next"] == {
        "tool": "search_studies",
        "arguments": {"page_size": returned, "page": 2},
    }
    assert "`next` gets the rest" in marker["hint"]


@pytest.mark.parametrize("returned, page", [(10, 6), (7, None)])
def test_the_next_page_follows_on_from_a_later_page(returned, page):
    """Page 3 of 20 holds items 41-60. With 10 kept, items 51.. are page 6 of 10; with 7
    kept no page of 7 starts at item 48, so the hint says how to ask for less instead."""
    arguments = {"page": 3, "page_size": 20}
    accepted = {"page", "page_size"}
    describe = server_module._describe("search_studies", arguments, accepted, 50_000)
    marker = {"lists": [{"path": "results", "total": 20, "returned": returned}]}
    describe({}, marker)
    if page is None:
        assert "next" not in marker
        assert "Ask for less: a smaller page_size" in marker["hint"]
        assert "Or ask for more: max_result_chars up to 500000." in marker["hint"]
    else:
        assert marker["next"]["arguments"] == {"page": page, "page_size": returned}


def test_binary_search_clears_a_stale_next_when_the_final_count_does_not_align():
    """Page 3 of 20: binary search probes mid=10 (aligns, sets next) before settling on 7
    (does not align), so `next` must not linger in the final marker."""
    value = {"results": records(20, filler=100)}
    arguments = {"page": 3, "page_size": 20}
    describe = server_module._describe("search_studies", arguments, {"page", "page_size"}, 50_000)
    # Pick a limit where 7 records + marker fit, 8 do not (and mid=10 is probed first).
    out, marker = shrink(value, 1_300, describe)
    assert len(out["results"]) == 7
    assert "next" not in marker
    assert "`next` gets the rest" not in marker["hint"]
    assert "Ask for less: a smaller page_size" in marker["hint"]


async def test_a_large_record_without_paging_is_valid_json_and_says_how_to_ask_for_less(
    anonymous_server, apis, small_limit
):
    apis.body = annotation(60)
    text, out = await call(anonymous_server, "get_annotation", {"id": "ann1"})
    assert len(text) <= small_limit
    assert out["note_keys"] == apis.body["note_keys"]
    returned = len(out["notes"])
    assert out["notes"] == apis.body["notes"][:returned]
    marker = out["truncated"]
    assert marker["lists"] == [{"path": "notes", "total": 60, "returned": returned}]
    assert "next" not in marker  # get_annotation has no paging of its own
    assert "Ask for less: one record at a time." in marker["hint"]


async def test_a_result_that_is_not_json_is_cut_as_text(anonymous_server, monkeypatch):
    monkeypatch.setattr(server_module, "MAX_RESULT_CHARS", 100)

    class Text(Middleware):  # an API answering with plain text
        async def on_call_tool(self, context, call_next):
            return ToolResult(content=[TextContent(type="text", text="not json " * 50)])

    anonymous_server.add_middleware(Text())
    async with Client(anonymous_server) as client:
        result = await client.call_tool("search_studies", {})
    text = result.content[0].text
    assert len(text) <= 100
    assert text.endswith(f"[Cut at 100 of {len('not json ' * 50)} characters.]")


async def test_a_non_json_result_with_tiny_limit_does_not_negative_slice(
    anonymous_server, monkeypatch
):
    monkeypatch.setattr(server_module, "MAX_RESULT_CHARS", 10)

    class Text(Middleware):
        async def on_call_tool(self, context, call_next):
            return ToolResult(content=[TextContent(type="text", text="not json " * 50)])

    anonymous_server.add_middleware(Text())
    async with Client(anonymous_server) as client:
        result = await client.call_tool("search_studies", {})
    text = result.content[0].text
    assert text == f"\n\n[Cut at 10 of {len('not json ' * 50)} characters.]"


# Asking for another size


async def test_every_tool_takes_a_result_size(server):
    async with Client(server) as client:
        listed = await client.list_tools()
    for tool in listed:
        argument = tool.input_schema["properties"]["max_result_chars"]
        assert argument["type"] == "integer", tool.name
        assert (argument["minimum"], argument["maximum"]) == (1_000, 500_000)
        assert "max_result_chars" not in tool.input_schema.get("required", [])


async def test_a_call_can_ask_for_a_larger_result(anonymous_server, apis, small_limit):
    apis.body = {"results": records(100)}
    _, default = await call(anonymous_server, "search_studies", {"page_size": 100})
    arguments = {"page_size": 100, "max_result_chars": 6_000}
    text, larger = await call(anonymous_server, "search_studies", arguments)
    assert small_limit < len(text) <= 6_000
    assert len(larger["results"]) > len(default["results"])
    assert larger["truncated"]["limit_chars"] == 6_000
    returned = len(larger["results"])
    assert larger["truncated"]["next"]["arguments"] == {
        "page_size": returned,
        "page": 2,
        "max_result_chars": 6_000,  # the rest comes at the same size
    }
    # The size is ours: the API never sees it.
    assert "max_result_chars" not in apis.requests[-1].url.params


async def test_next_keeps_the_clamped_result_size(anonymous_server, apis, small_limit):
    apis.body = {"results": records(100)}
    arguments = {"page_size": 100, "max_result_chars": 10}
    text, out = await call(anonymous_server, "search_studies", arguments)
    assert len(text) <= 1_000
    assert out["truncated"]["limit_chars"] == 1_000
    assert out["truncated"]["next"]["arguments"]["max_result_chars"] == 1_000


async def test_a_result_asked_for_large_enough_comes_whole(anonymous_server, apis, small_limit):
    apis.body = {"results": records(100)}
    arguments = {"page_size": 100, "max_result_chars": 500_000}
    _, out = await call(anonymous_server, "search_studies", arguments)
    assert out == apis.body


@pytest.mark.parametrize(
    "asked, limit",
    [(None, 50_000), (20_000, 20_000), (10, 1_000), (10**9, 500_000), ("abc", 50_000)],
)
def test_the_size_asked_for_is_kept_between_floor_and_ceiling(asked, limit):
    assert server_module._limit(asked) == limit
