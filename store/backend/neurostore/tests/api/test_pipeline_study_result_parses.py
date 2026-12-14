"""A paper's study_schema records on /pipeline-study-results, each with the parse it read."""

import copy

import pytest

from neurostore.ingest.analysis_features import current_record_results
from neurostore.ingest.study_schema import ingest_upload
from neurostore.models import FieldClaim, PipelineStudyResult, StudyEntity
from neurostore.models.data import PARSE_PIPELINE, study_entity_hash
from neurostore.study_schema_tools import record_analysis_keys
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
    extra = fx.record(
        [fx.record_analysis("extra", EXTRA["key"], EXTRA["name"])], local_id="extra"
    )
    newer["analyses"] += extra["analyses"]
    newer.setdefault("coordinate_sets", []).extend(extra["coordinate_sets"])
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


# A paper ns-pond re-parsed: its new parse sent as a revision of the one the record read,
# with a verdict per old analysis, and the record not sent again.
GAIN = fx.table_analysis(
    "tbl1",
    [0, 1, 2, 3],
    "Gain > Neutral",
    [
        fx.point((10, 20, 30)),
        fx.point((12, 22, 32)),
        fx.point((-10, 20, 30), sign="negative"),
        fx.point((-12, 22, 32), sign="negative"),
    ],
)
LOSS = fx.table_analysis("tbl1", [4, 5], "Loss > Neutral", [fx.point((1, 2, 3))])
RISK = fx.table_analysis("tbl1", [6, 7], "Risk > Neutral", [fx.point((4, 5, 6))])
SEED = fx.table_analysis("tbl2", [0], "Seed", [fx.point((0, 0, 0))], role="reference")
TONE = fx.table_analysis("tbl3", [0], "Tone > Rest", [fx.point((7, 8, 9))])
PMID = "76543210"


def _revision_of(parse):
    """``parse`` revised: Gain split by sign, Loss and Risk merged, Seed kept, Tone's point
    corrected. Returns the revision and each old key's replacements."""
    original = fx.table_analysis(
        "tbl1",
        [0, 1],
        "Gain > Neutral",
        GAIN["points"][:2],
        split={"half": "original", "rule": "sign_of_directional_statistic"},
    )
    inverse = fx.table_analysis(
        "tbl1",
        [2, 3],
        "Neutral > Gain",
        [fx.point((-10, 20, 30)), fx.point((-12, 22, 32))],
        split={
            "half": "inverse",
            "original_analysis": original["key"],
            "rule": "sign_of_directional_statistic",
        },
    )
    merged = fx.table_analysis(
        "tbl1", [4, 5, 6, 7], "Loss or Risk > Neutral", LOSS["points"] + RISK["points"]
    )
    corrected = fx.table_analysis("tbl3", [0], "Tone > Rest", [fx.point((7, 8, 10))])
    replaced_by = {
        GAIN["key"]: ("split", [original["key"], inverse["key"]]),
        LOSS["key"]: ("merge", [merged["key"]]),
        RISK["key"]: ("merge", [merged["key"]]),
        SEED["key"]: ("accept", [SEED["key"]]),
        TONE["key"]: ("edit", [corrected["key"]]),
    }
    revision = fx.parse(
        [original, inverse, merged, SEED, corrected],
        pmid=PMID,
        revision_of=parse["parse_id"],
        verdicts=[fx.verdict(key, kind, keys) for key, (kind, keys) in replaced_by.items()],
    )
    return revision, {key: keys for key, (_, keys) in replaced_by.items()}


def _claims_on(base_study_id, key):
    entity = StudyEntity.query.filter_by(
        entity_hash=study_entity_hash(base_study_id, "Analysis", key)
    ).one()
    return FieldClaim.query.filter_by(entity_id=entity.id).all()


async def test_a_revision_reaches_the_record_of_the_parse_it_revises(auth_client, session):
    parse = fx.parse([GAIN, LOSS, RISK, SEED, TONE], pmid=PMID)
    record = fx.record(
        [fx.record_analysis(f"a{i}", a["key"], a["name"]) for i, a in enumerate(parse["analyses"])]
    )
    first = ingest_upload({"coordinate_parse": parse, "record": record})
    base_study_id, record_id = first["base_study_id"], first["provenance"]["record"]["result_id"]
    old_claims = {key: {c.id for c in _claims_on(base_study_id, key)} for key in (
        a["key"] for a in parse["analyses"]
    )}
    revision, replaced_by = _revision_of(parse)

    revised = ingest_upload({"coordinate_parse": revision})
    session.commit()

    # The record stays stored, unchanged, against the parse it read, and is still current.
    assert revised["kind"] == "revision"
    [stored] = PipelineStudyResult.query.filter(
        PipelineStudyResult.base_study_id == base_study_id,
        PipelineStudyResult.config_id == first["record"]["config_id"],
    ).all()
    assert (stored.id, stored.parse_id, stored.result_data) == (
        record_id, parse["parse_id"], record
    )
    assert current_record_results([base_study_id]) == {base_study_id: record_id}
    # Its claims are carried to the revision's analyses: each copy names a claim on an
    # analysis it replaced, and a kept analysis keeps its own.
    assert revised["skeleton"]["orphaned_claims"] == []
    origins = {}
    for old, new_keys in replaced_by.items():
        for new in new_keys:
            origins.setdefault(new, set()).update(old_claims[old])
    for new, claims in origins.items():
        carried = _claims_on(base_study_id, new)
        assert carried
        if new == SEED["key"]:
            assert {c.id for c in carried} == old_claims[SEED["key"]]
        else:
            assert {c.carried_from for c in carried} <= claims

    # Over the API: parse B names the parse it revises; that parse_id finds the record.
    def results(**params):
        query = "&".join(f"{k}={v}" for k, v in {"study_id": base_study_id, **params}.items())
        return auth_client.get(f"/api/pipeline-study-results/?{query}")

    [served_revision] = (
        await results(parse_id=revision["parse_id"], feature_display=PARSE_PIPELINE)
    ).json()["results"]
    read = served_revision["result_data"]["revision_of"]
    assert read == parse["parse_id"]
    [served_record] = (await results(parse_id=read, feature_display="pondie")).json()["results"]
    assert (served_record["id"], served_record["parse_id"]) == (record_id, parse["parse_id"])
    [served_parse] = (
        await results(parse_id=served_record["parse_id"], feature_display=PARSE_PIPELINE)
    ).json()["results"]
    assert served_parse["result_data"] == parse
    # The revision's verdicts map each record analysis to analyses of the paper's study.
    verdicts = {
        v["key"]: v["replaced_by"] for v in served_revision["result_data"]["verdicts"]
    }
    mapped = {
        new
        for _, keys in record_analysis_keys(served_record["result_data"])
        for key in keys
        for new in verdicts[key]
    }
    study = (await auth_client.get(f"/api/studies/{revised['study_id']}?nested=true")).json()
    assert mapped == {a["source_id"] for a in study["analyses"]}
