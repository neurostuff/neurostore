"""Results too large for the client are shrunk to valid JSON; annotation notes page and merge."""

import json

import pytest
from fastmcp import Client

from neurostore_mcp import server as server_module
from neurostore_mcp.notes import PAGE_ARGUMENTS
from neurostore_mcp.shrink import MARKER, dumps, shrink
from tests.conftest import rpc, serve, token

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
    describe = server_module._describe("search_studies", arguments, {"page", "page_size"})
    marker = {"lists": [{"path": "results", "total": 20, "returned": returned}]}
    describe({}, marker)
    if page is None:
        assert "next" not in marker
        assert "Ask for less: a smaller page_size" in marker["hint"]
    else:
        assert marker["next"]["arguments"] == {"page": page, "page_size": returned}


async def test_get_annotation_lists_its_paging_arguments(anonymous_server):
    async with Client(anonymous_server) as client:
        tools = {t.name: t for t in await client.list_tools()}
    properties = tools["get_annotation"].input_schema["properties"]
    assert set(PAGE_ARGUMENTS) <= set(properties)
    assert "export" in properties and "id" in properties


async def test_a_large_annotation_comes_a_page_at_a_time(anonymous_server, apis, small_limit):
    apis.body = annotation(60)
    text, first = await call(anonymous_server, "get_annotation", {"id": "ann1"})
    assert len(text) <= small_limit
    page = first["notes_page"]
    returned = len(first["notes"])
    assert page == {
        "all_notes": 60,
        "matched": 60,
        "offset": 0,
        "returned": returned,
        "next_offset": returned,
    }
    assert first["note_keys"] == apis.body["note_keys"]
    nxt = first["truncated"]["next"]
    assert nxt == {"tool": "get_annotation", "arguments": {"id": "ann1", "notes_offset": returned}}
    # The paging arguments stay here: the API gets none of them.
    assert dict(apis.requests[-1].url.params) == {}

    seen = list(first["notes"])
    arguments = nxt["arguments"]
    while arguments is not None:
        _, out = await call(anonymous_server, "get_annotation", arguments)
        assert out["notes_page"]["offset"] == len(seen)
        seen += out["notes"]
        offset = out["notes_page"]["next_offset"]
        arguments = None if offset is None else {"id": "ann1", "notes_offset": offset}
    assert [n["analysis"] for n in seen] == [f"a{i}" for i in range(60)]
    assert "truncated" not in out  # the last page fit


async def test_annotation_notes_filter_and_limit(anonymous_server, apis):
    apis.body = annotation(30)
    _, out = await call(
        anonymous_server, "get_annotation", {"id": "ann1", "where": {"included": True}}
    )
    assert [n["analysis"] for n in out["notes"]] == [f"a{i}" for i in range(0, 30, 3)]
    assert out["notes_page"]["matched"] == 10 and out["notes_page"]["all_notes"] == 30

    _, out = await call(
        anonymous_server, "get_annotation", {"id": "ann1", "analysis_ids": ["a4", "a7", "zz"]}
    )
    assert [n["analysis"] for n in out["notes"]] == ["a4", "a7"]

    _, out = await call(anonymous_server, "get_annotation", {"id": "ann1", "study_ids": ["s2"]})
    assert [n["analysis"] for n in out["notes"]] == ["a4", "a5"]

    _, out = await call(
        anonymous_server, "get_annotation", {"id": "ann1", "notes_offset": 5, "notes_limit": 4}
    )
    assert [n["analysis"] for n in out["notes"]] == ["a5", "a6", "a7", "a8"]
    assert out["notes_page"]["next_offset"] == 9

    _, out = await call(anonymous_server, "get_annotation", {"id": "ann1", "where": {"x": None}})
    assert out["notes_page"]["matched"] == 30  # null matches a column the notes lack


async def test_a_large_annotation_write_points_to_get_annotation(server, apis, keys, small_limit):
    apis.body = annotation(60)
    async with serve(server) as http:
        response = await rpc(
            http,
            "tools/call",
            {
                "name": "create_annotation",
                "arguments": {"annotation_request": {"studyset": "ss1"}},
            },
            token(keys),
        )
    text = response.json()["result"]["content"][0]["text"]
    assert len(text) <= small_limit
    out = json.loads(text)
    returned = out["truncated"]["lists"][0]["returned"]
    assert out["truncated"]["next"] == {
        "tool": "get_annotation",
        "arguments": {"id": "ann1", "notes_offset": returned},
    }


async def update(server, keys, arguments):
    async with serve(server) as http:
        response = await rpc(
            http,
            "tools/call",
            {"name": "update_annotation", "arguments": arguments},
            token(keys),
        )
    assert response.status_code == 200
    return response.json()["result"]


async def test_update_annotation_merges_the_notes_it_is_given(server, apis, keys):
    apis.body = annotation(4)
    changes = [
        {"analysis": "a1", "note": {"included": True}},
        {"analysis": {"id": "a2"}, "note": {"label": "new"}},
    ]
    result = await update(server, keys, {"id": "ann1", "annotation_request": {"notes": changes}})
    assert not result.get("isError")
    read, write = apis.requests
    assert (read.method, read.url.path) == ("GET", "/api/annotations/ann1")
    assert read.headers["authorization"] == write.headers["authorization"]  # as the user
    assert (write.method, write.url.path) == ("PUT", "/api/annotations/ann1")
    assert json.loads(write.content)["notes"] == [
        {"analysis": "a0", "study": "s0", "note": {"included": True, "label": "L0"}},
        {"analysis": "a1", "study": "s0", "note": {"included": True, "label": "L1"}},
        {"analysis": "a2", "study": "s1", "note": {"included": False, "label": "new"}},
        {"analysis": "a3", "study": "s1", "note": {"included": True, "label": "L3"}},
    ]


async def test_update_annotation_with_new_columns_drops_the_old_ones(server, apis, keys):
    apis.body = annotation(2)
    request = {
        "note_keys": {"included": {"type": "boolean", "default": False}},
        "notes": [{"analysis": "a1", "note": {"included": True}}],
    }
    await update(server, keys, {"id": "ann1", "annotation_request": request})
    body = json.loads(apis.requests[-1].content)
    assert [n["note"] for n in body["notes"]] == [{"included": True}, {"included": True}]
    assert body["note_keys"] == request["note_keys"]


async def test_update_annotation_refuses_an_analysis_it_does_not_have(server, apis, keys):
    apis.body = annotation(2)
    request = {"notes": [{"analysis": "nope", "note": {"included": True}}]}
    result = await update(server, keys, {"id": "ann1", "annotation_request": request})
    assert result["isError"]
    assert "nope" in result["content"][0]["text"]
    assert [r.method for r in apis.requests] == ["GET"]  # nothing written


async def test_update_annotation_without_notes_is_passed_through(server, apis, keys):
    apis.body = annotation(2)
    await update(server, keys, {"id": "ann1", "annotation_request": {"name": "renamed"}})
    (write,) = apis.requests
    assert write.method == "PUT"
    assert json.loads(write.content) == {"name": "renamed"}
