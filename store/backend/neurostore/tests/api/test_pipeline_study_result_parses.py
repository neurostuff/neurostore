"""A paper's study_schema records on /pipeline-study-results, each with the parse it read."""

import copy

import pytest

from neurostore.ingest.study_schema import ingest_upload
from neurostore.models.data import PARSE_PIPELINE
from neurostore.tests import analysis_fixtures as af
from neurostore.tests import study_schema_fixtures as fx

pytestmark = pytest.mark.anyio

EXTRA = fx.table_analysis("tbl9", [0], "Extra > Baseline", [fx.point((9, 9, 9))])


def _two_records(session):
    """A real record of one parse, then a newer one of a re-parse; the bodies and ids."""
    body = af.upload_body("6SKTGteXbbBs")
    first = ingest_upload(body)
    old_parse = body["coordinate_parse"]
    new_parse = fx.parse(
        [*old_parse["analyses"], EXTRA], pmid=af.PMIDS["6SKTGteXbbBs"]
    )
    ingest_upload({"coordinate_parse": new_parse})
    newer = copy.deepcopy(body["record"])
    newer["analyses"].append(fx.record_analysis("extra", EXTRA["key"], EXTRA["name"]))
    second = ingest_upload(
        {
            "record": newer,
            "parse_id": new_parse["parse_id"],
            "base_study_id": first["base_study_id"],
        }
    )
    session.commit()
    return {
        "base_study_id": first["base_study_id"],
        "old_parse": old_parse,
        "new_parse": new_parse,
        "records": {
            first["provenance"]["record"]["result_id"]: (old_parse, body["record"]),
            second["provenance"]["record"]["result_id"]: (new_parse, newer),
        },
    }


async def test_a_papers_records_list_with_the_parse_each_one_read(auth_client, session):
    paper = _two_records(session)

    resp = await auth_client.get(
        f"/api/pipeline-study-results/?study_id={paper['base_study_id']}"
        "&feature_display=pondie&page_size=10"
    )

    assert resp.status_code == 200
    listed = {r["id"]: r for r in resp.json()["results"]}
    assert set(listed) == set(paper["records"])
    for result_id, (parse, record) in paper["records"].items():
        assert listed[result_id]["parse_id"] == parse["parse_id"]
        assert listed[result_id]["result_data"] == record
        assert {"artifact_kind": "coordinate_parse", "fingerprint": parse["parse_id"]} in (
            listed[result_id]["file_inputs"]
        )


async def test_a_parse_id_fetches_the_parse_and_the_records_read_from_it(auth_client, session):
    paper = _two_records(session)
    parse = paper["old_parse"]

    resp = await auth_client.get(
        f"/api/pipeline-study-results/?study_id={paper['base_study_id']}"
        f"&parse_id={parse['parse_id']}&page_size=10"
    )
    stored = await auth_client.get(
        f"/api/pipeline-study-results/?study_id={paper['base_study_id']}"
        f"&parse_id={parse['parse_id']}&feature_display={PARSE_PIPELINE}"
    )

    assert resp.status_code == 200
    results = resp.json()["results"]
    assert {r["parse_id"] for r in results} == {parse["parse_id"]}
    [old_record] = [r for r in results if r["result_data"].get("parse_id") is None]
    assert old_record["result_data"] == paper["records"][old_record["id"]][1]
    [parse_result] = stored.json()["results"]
    assert parse_result["result_data"] == parse
