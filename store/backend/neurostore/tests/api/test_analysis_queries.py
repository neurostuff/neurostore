"""POST /analysis-queries/, GET /analysis-terms/, and the annotation's analysis_query."""

import anyio
import orjson
import pytest

from neurostore import analysis_query
from neurostore.database import db
from neurostore.tests import analysis_fixtures as af
from neurostore.tests.utils import ordered_note_keys

pytestmark = pytest.mark.anyio

SCHIZOPHRENIA, NICOTINE, CONDUCT = "ya2RC6UYbibC", "6SKTGteXbbBs", "AhxosLhYA5YG"


@pytest.fixture
def papers(session):
    """Base study id of each fixture record, uploaded."""
    ids = {name: af.upload(name)["base_study_id"] for name in af.RECORDS}
    db.session.commit()
    return ids


async def _query(client, query, status=200, **body):
    """The query's response; every selected study unless the body pages them."""
    body.setdefault("paginate", False)
    resp = await client.post("/api/analysis-queries/", data={"query": query, **body})
    assert resp.status_code == status, resp.json()
    return resp.json()


def _rows(result):
    """Each listed analysis beside its study and paper."""
    return [
        {
            "study": s["study"],
            "base_study": s["base_study"],
            "analysis": a["id"],
            **{k: v for k, v in a.items() if k != "id"},
        }
        for s in result["results"]
        for a in s["analyses"]
    ]


def _studies(result):
    return [s["study"] for s in result["results"]]


def _names(result):
    return sorted(r["name"] for r in _rows(result))


def _papers(result, papers):
    by_id = {v: k for k, v in papers.items()}
    return sorted({by_id[r["base_study"]] for r in _rows(result)})


def _matched_by(result, criterion):
    return sorted({r["matched_by"].get(criterion) for r in _rows(result)}, key=str)


async def test_medical_condition_matches_by_text_or_by_id(auth_client, papers):
    by_text = await _query(auth_client, {"medical_condition": "schizophrenia"}, funnel=True)
    by_id = await _query(auth_client, {"medical_condition": {"ids": ["MONDO:0004985"]}})
    # An id is not read as text: no record's wording says "MONDO".
    as_text = await _query(auth_client, {"medical_condition": "MONDO:0004985"})
    either = await _query(
        auth_client,
        {
            "medical_condition": {
                "ids": "MONDO:0004985",
                "text": "nicotine*",
                "when_unmapped": "text",
            }
        },
    )

    assert _names(by_text) == ["schizophrenia > BDp", "schizophrenia > control"]
    assert _names(by_id) == ["schizophrenia > BDp"]
    assert _rows(as_text) == []
    assert _papers(either, papers) == [NICOTINE, SCHIZOPHRENIA]
    assert _matched_by(by_text, "medical_condition") == ["text"]
    assert _matched_by(by_id, "medical_condition") == ["id"]
    assert _matched_by(either, "medical_condition") == ["id", "text"]
    assert by_text["metadata"] == {"total_count": 1, "analysis_count": 2}
    assert by_text["searched"] == {"analyses": 5, "base_studies": 3}
    assert "funnel" not in by_id and "searched" not in by_id


async def test_when_unmapped_decides_the_analyses_whose_wording_mapped_to_nothing(
    auth_client, papers
):
    # Nicotine dependence and conduct disorder are stated and map to no MONDO term.
    by_wording = await _query(
        auth_client, {"medical_condition": {"text": "nicotine*", "when_unmapped": "text"}}
    )
    mapped_only = await _query(auth_client, {"medical_condition": "nicotine*"})
    unmapped_in = await _query(
        auth_client,
        {"medical_condition": {"ids": ["MONDO:0005090"], "when_unmapped": "include"}},
        funnel=True,
    )

    assert _papers(by_wording, papers) == [NICOTINE]
    assert _rows(mapped_only) == []
    assert _papers(unmapped_in, papers) == [NICOTINE, CONDUCT, SCHIZOPHRENIA]
    assert _matched_by(unmapped_in, "medical_condition") == ["id", "unmapped"]
    assert unmapped_in["funnel"][0]["unmapped"] == 3


async def test_an_unmapped_analysis_needs_text_to_match_under_when_unmapped_text(
    auth_client, papers
):
    # Every schizophrenia analysis holds the id, and nothing judges the unmapped ones.
    not_schizophrenia = {"none": {"ids": ["MONDO:0005090"]}}
    by_ids = await _query(auth_client, {"medical_condition": not_schizophrenia})
    included = await _query(
        auth_client, {"medical_condition": {**not_schizophrenia, "when_unmapped": "include"}}
    )

    assert _rows(by_ids) == []
    assert _papers(included, papers) == [NICOTINE, CONDUCT]
    assert _matched_by(included, "medical_condition") == ["unmapped"]


WM_KEY = "v3|group_by_condition|activation|hedtsk_n_back|active_condition|"


async def test_an_unmapped_contrast_key_is_excluded_unless_included(auth_client, session):
    af.upload(SCHIZOPHRENIA, af.unmap_names(af.record(SCHIZOPHRENIA), "schizophrenia > BDp"))
    db.session.commit()

    bare = await _query(auth_client, {"contrast": {"key": WM_KEY + "patients>controls"}})
    included = await _query(
        auth_client,
        {"contrast": {"key": {"ids": WM_KEY + "patients>controls", "when_unmapped": "include"}}},
    )

    assert _names(bare) == ["schizophrenia > control"]
    assert bare["query"]["contrast"]["key"]["when_unmapped"] == "exclude"
    assert _names(included) == ["schizophrenia > BDp", "schizophrenia > control"]
    assert _matched_by(included, "contrast.key") == ["id", "unmapped"]


async def test_a_task_id_matches_its_family_unless_told_not_to_and_a_key_has_no_family(
    auth_client, papers
):
    task_family = await _query(auth_client, {"task": {"ids": ["working_memory_span"]}})
    task_exact = await _query(
        auth_client, {"task": {"ids": ["working_memory_span"], "descendants": False}}
    )
    # A contrast key is matched whole: its task is not a parent of it.
    key_part = await _query(auth_client, {"contrast": {"key": "hedtsk_n_back"}})

    assert _papers(task_family, papers) == [CONDUCT, SCHIZOPHRENIA]
    assert _rows(task_exact) == []
    assert _rows(key_part) == []


async def test_a_key_names_its_direction_and_the_other_direction_is_another_key(
    auth_client, papers
):
    as_stated = await _query(auth_client, {"contrast": {"key": WM_KEY + "patients>controls"}})
    other_way = await _query(auth_client, {"contrast": {"key": WM_KEY + "controls>patients"}})
    either = await _query(
        auth_client,
        {"contrast": {"key": [WM_KEY + "patients>controls", WM_KEY + "controls>patients"]}},
    )
    undirected = await _query(auth_client, {"contrast": {"key": WM_KEY + "none"}})

    assert _names(as_stated) == _names(either) == ["schizophrenia > control"]
    assert _rows(other_way) == []
    assert _names(undirected) == ["schizophrenia > BDp"]


async def test_the_analysis_name_is_text(auth_client, papers):
    assert _names(await _query(auth_client, {"name": "BDp"})) == ["schizophrenia > BDp"]


async def test_role_narrows_medical_condition_ids(auth_client, session):
    document = af.with_roles(
        af.record(SCHIZOPHRENIA), {"MONDO:0005090": "primary", "MONDO:0004985": "comorbid"}
    )
    af.upload(SCHIZOPHRENIA, document)
    db.session.commit()
    bipolar = {"ids": ["MONDO:0004985"]}

    any_role = await _query(auth_client, {"medical_condition": bipolar})
    primary = await _query(auth_client, {"medical_condition": {**bipolar, "role": "primary"}})
    comorbid = await _query(auth_client, {"medical_condition": {**bipolar, "role": "comorbid"}})
    worded = await _query(
        auth_client,
        {"medical_condition": {"text": "bipolar", "role": "primary"}},
        status=400,
    )

    assert _names(any_role) == _names(comorbid) == ["schizophrenia > BDp"]
    assert _rows(primary) == []
    assert _codes(worded) == ["ROLE_NEEDS_IDS_ONLY"]


async def test_whole_words_and_wildcards(auth_client, papers):
    assert _rows(await _query(auth_client, {"medical_condition": "nicot"})) == []
    nicotine = await _query(
        auth_client, {"medical_condition": {"text": "nicot*", "when_unmapped": "text"}}
    )
    assert _papers(nicotine, papers) == [NICOTINE]
    assert _papers(await _query(auth_client, {"task": "n?back"}), papers) == [SCHIZOPHRENIA]


async def test_text_is_case_insensitive_and_stays_within_one_item(auth_client, papers):
    assert _names(await _query(auth_client, {"medical_condition": "Schizophrenia"})) == _names(
        await _query(auth_client, {"medical_condition": "schizophrenia"})
    )
    assert _papers(await _query(auth_client, {"task": "N?BACK"}), papers) == [SCHIZOPHRENIA]
    # "schizophrenia | bipolar disorder" holds both, but no match crosses the separator.
    across_items = await _query(auth_client, {"medical_condition": "schizophrenia*bipolar"})
    assert _rows(across_items) == []


def _codes(body):
    return [e["code"] for e in body["errors"]]


async def test_a_pattern_needs_three_letters(auth_client, papers):
    assert _codes(await _query(auth_client, {"medical_condition": "s*z"}, status=400)) == [
        "PATTERN_TOO_BROAD"
    ]
    assert _codes(await _query(auth_client, {"medical_condition": "bi*"}, status=400)) == [
        "PATTERN_TOO_BROAD"
    ]
    bipolar = await _query(auth_client, {"medical_condition": "bip*"})
    assert _papers(bipolar, papers) == [SCHIZOPHRENIA]


async def test_invalid_queries_are_refused(auth_client, papers):
    # The spec refuses unknown fields; the server refuses unknown values.
    await _query(auth_client, {"medical_conditions": "schizophrenia"}, status=400)
    await _query(auth_client, {"contrast": {"polarity": "2-back"}}, status=400)
    assert _codes(await _query(auth_client, {"spatial_scope": "whole brain"}, status=400)) == [
        "INVALID_VALUE"
    ]
    assert _codes(await _query(auth_client, {"contrast": {"kind": "bogus"}}, status=400)) == [
        "INVALID_VALUE"
    ]
    await _query(auth_client, {"or": [{"medical_condition": "schizophrenia"}]}, status=400)
    # contrast.key has ids only, and a normalized criterion needs something to match.
    await _query(auth_client, {"contrast": {"key": {"text": "2-back"}}}, status=400)
    await _query(auth_client, {"contrast": {"set": "working_memory#1"}}, status=400)
    await _query(auth_client, {"task": {"when_unmapped": "text"}}, status=400)
    await _query(auth_client, {"task": {"text": "n-back", "when_unmapped": "x"}}, status=400)
    await _query(auth_client, {"contrast": {"positive": {"bogus": True}}}, status=400)
    await _query(auth_client, {"contrast": {"positive": {}}}, status=400)


async def test_criteria_combine_with_and_and_any_all_none(auth_client, papers):
    whole_brain_wm = await _query(
        auth_client, {"task": "working memory", "spatial_scope": "whole_brain"}
    )
    not_schizophrenia = await _query(
        auth_client,
        {"medical_condition": {"none": {"text": ["schizophrenia"]}, "when_unmapped": "text"}},
    )
    both = await _query(
        auth_client, {"medical_condition": {"all": {"text": ["schizophrenia", "bipolar"]}}}
    )
    both_ids = await _query(
        auth_client,
        {"medical_condition": {"all": {"ids": ["MONDO:0005090", "MONDO:0004985"]}}},
    )

    assert _papers(whole_brain_wm, papers) == [CONDUCT]
    assert _papers(not_schizophrenia, papers) == [NICOTINE, CONDUCT]
    assert _names(both) == _names(both_ids) == ["schizophrenia > BDp"]


async def test_contrast_sides_and_kind(auth_client, papers):
    load = await _query(auth_client, {"contrast": {"positive": "2-back", "negative": "0-back"}})
    reversed_ = await _query(auth_client, {"contrast": {"positive": "0-back"}})
    by_kind = await _query(auth_client, {"contrast": {"kind": "group_by_condition"}})
    by_direction = await _query(auth_client, {"contrast": {"direction": "patients>controls"}})
    between = await _query(auth_client, {"contrast": {"groups": "between"}})
    within = await _query(auth_client, {"contrast": {"groups": "within"}})

    assert _papers(load, papers) == [SCHIZOPHRENIA]
    assert _rows(reversed_) == []
    assert _names(by_kind) == ["Group difference: immediate–delayed", "schizophrenia > BDp",
                               "schizophrenia > control"]
    assert _names(by_direction) == ["Group difference: immediate–delayed",
                                    "schizophrenia > control"]
    assert _papers(between, papers) == [NICOTINE, SCHIZOPHRENIA]
    assert _papers(within, papers) == [CONDUCT]


DEPRESSION, SOCIAL_ANXIETY = "y6qgUVcjRYtn", "myhy8yAbQrAV"


@pytest.fixture
def side_papers(papers):
    """`papers`, and the ns-pond records whose levels carry arms and timepoints."""
    for name in af.NS_POND_RECORDS:
        papers[name] = af.upload(name)["base_study_id"]
    db.session.commit()
    return papers


async def test_a_side_s_groups_say_which_cohort_is_on_it(auth_client, side_papers):
    patients_over_controls = {
        "contrast": {
            "positive": {"has_patients": True, "has_healthy": False},
            "negative": {"has_healthy": True, "has_patients": False},
        }
    }
    patients_first = await _query(auth_client, patients_over_controls, funnel=True)
    controls_first = await _query(
        auth_client,
        {"contrast": {"positive": {"has_healthy": True}, "negative": {"has_patients": True}}},
    )

    assert _names(patients_first) == [
        "Group difference: immediate–delayed",
        "Group differences between MDD and HCs",
        "schizophrenia > control",
    ]
    assert _rows(controls_first) == []
    assert patients_first["query"]["contrast"]["positive"] == {
        "has_patients": {"is": True, "when_silent": "exclude"},
        "has_healthy": {"is": False, "when_silent": "exclude"},
    }
    assert [step["criterion"] for step in patients_first["funnel"]] == [
        "contrast.positive.has_patients",
        "contrast.positive.has_healthy",
        "contrast.negative.has_patients",
        "contrast.negative.has_healthy",
    ]
    (features,) = next(
        r["features"]
        for r in _rows(patients_first)
        if r["name"] == "Group differences between MDD and HCs"
    )
    assert features["contrast"]["positive"]["medical_condition"]["ids"] == [
        "MONDO:0002009",
        "ONVOC:0000207",
    ]
    assert features["contrast"]["negative"]["has_healthy"] is True


async def test_a_side_s_medical_condition_matches_that_side_s_groups_only(
    auth_client, side_papers
):
    versus_bipolar = await _query(
        auth_client,
        {
            "contrast": {
                "positive": {"medical_condition": {"ids": "MONDO:0005090"}},
                "negative": {"medical_condition": "bipolar"},
            }
        },
    )
    bipolar_first = await _query(
        auth_client, {"contrast": {"positive": {"medical_condition": "bipolar"}}}
    )
    # The whole analysis has bipolar disorder in it either way.
    either = await _query(auth_client, {"medical_condition": "bipolar"})

    assert _names(versus_bipolar) == ["schizophrenia > BDp"]
    assert _matched_by(versus_bipolar, "contrast.positive.medical_condition") == ["id"]
    assert _matched_by(versus_bipolar, "contrast.negative.medical_condition") == ["text"]
    assert _rows(bipolar_first) == []
    assert _names(either) == ["schizophrenia > BDp"]


async def test_a_side_s_timepoints_arms_and_facets(auth_client, side_papers):
    treated_after = await _query(
        auth_client,
        {
            "contrast": {
                "positive": {
                    "timepoint": "post_intervention",
                    "arm_kind": "behavioural_intervention",
                },
                "negative": {"timepoint": "pre_intervention"},
            }
        },
    )
    after = await _query(
        auth_client, {"contrast": {"positive": {"timepoint": "post_intervention"}}}
    )
    reappraisal = await _query(
        auth_client, {"contrast": {"positive": {"facet": "regulation:reappraise"}}}
    )
    high_load = await _query(
        auth_client,
        {"contrast": {"positive": {"facet": "load:2"}, "negative": {"facet": "load:0"}}},
    )
    # A kind is on a side or on neither: it is never held. The conduct-disorder paper's
    # "+/- SWM (+)" puts a task state against a control state, and its other analysis in the
    # same coordinate set does not; one matching row is enough.
    task_state_on_a_side = await _query(
        auth_client, {"contrast": {"positive": {"facet": "kind:task_state"}}}
    )
    both_task_states = await _query(
        auth_client, {"contrast": {"held": {"facet": "kind:task_state"}}}
    )

    assert _names(treated_after) == ["Positive FC"]
    assert _papers(after, side_papers) == sorted([DEPRESSION, SOCIAL_ANXIETY])
    assert _names(reappraisal) == ["Inverse FC", "Positive FC"]
    assert _papers(high_load, side_papers) == [SCHIZOPHRENIA]
    assert _papers(task_state_on_a_side, side_papers) == [CONDUCT]
    assert _rows(both_task_states) == []


async def test_what_an_analysis_links_to_is_queryable(auth_client, side_papers):
    ns_pond = [side_papers[DEPRESSION], side_papers[SOCIAL_ANXIETY]]
    depression, anxiety = [DEPRESSION], [SOCIAL_ANXIETY]
    both = sorted([DEPRESSION, SOCIAL_ANXIETY])
    expected = [
        ({"groups": {"age_mean": {"min": 27}}}, depression),
        # Any group in range: 26.41 is under 26.5 and 27.09 over 27.
        ({"groups": {"age_mean": {"min": 26.5, "max": 27}}}, []),
        ({"groups": {"female_percent": {"min": 70}}}, depression),
        ({"groups": {"handedness": "Right-Handed"}}, anxiety),
        ({"groups": {"diagnostic_instrument": "adis*"}}, anxiety),
        ({"inference_settings": {"height_threshold_value": {"max": 0.01}}}, anxiety),
        ({"inference_settings": {"multiple_comparison_method": "bayesian"}}, depression),
        ({"inference_settings": {"tfce_used": False}}, []),
        ({"inference_settings": {"tfce_used": {"is": False, "when_silent": "include"}}}, both),
        ({"acquisitions": {"repetition_time_seconds": {"min": 1.8}}}, depression),
        ({"acquisitions": {"modality": "fMRI"}}, both),
        ({"acquisitions": {"device": "siemens"}}, depression),
        ({"preprocessing": {"smoothing_fwhm_mm": {"max": 6}}}, both),
        ({"preprocessing": {"software": "afni"}}, anxiety),
        # A first-level model's software, through the group model's inputs.
        ({"model_estimation": {"software": "3ddeconvolve"}}, anxiety),
        ({"effect": {"statistic": {"family": "Posterior Probability"}}}, depression),
        ({"details": {"connectivity_method": "DCM"}}, depression),
        ({"regions": {"atlas": "shirer"}}, depression),
        ({"coordinate_sets": {"result_kind": "connectivity"}}, anxiety),
        ({"tasks": {"response_modality": "covert_response"}}, anxiety),
    ]

    for query, papers in expected:
        result = await _query(auth_client, query, base_study_ids=ns_pond)
        assert _papers(result, side_papers) == papers, query
    funnel = await _query(
        auth_client,
        {
            "acquisitions": {"magnetic_field_strength_tesla": {"min": 3}},
            "groups": {"age_standard_deviation": {"max": 4}},
        },
        funnel=True,
        base_study_ids=ns_pond,
    )
    assert [(s["criterion"], s["base_studies"]) for s in funnel["funnel"]] == [
        ("acquisitions.magnetic_field_strength_tesla", 2),
        ("groups.age_standard_deviation", 1),
    ]


async def test_a_side_s_text_is_shorthand_for_its_name(auth_client, papers):
    shorthand = await _query(auth_client, {"contrast": {"positive": "2-back"}})
    named = await _query(
        auth_client,
        {"contrast": {"positive": {"name": "2-back", "has_patients": True}}},
    )

    assert shorthand["query"] == {
        "contrast": {"positive": {"name": {"any": ["2-back"], "when_silent": "exclude"}}}
    }
    assert _names(named) == _names(shorthand) == [
        "schizophrenia > BDp",
        "schizophrenia > control",
    ]


async def test_terms_list_each_side_s_facets(auth_client, papers):
    negative = await auth_client.get("/api/analysis-terms/?field=contrast_negative_facet")
    held = await auth_client.get("/api/analysis-terms/?field=contrast_held_facet")

    assert negative.status_code == held.status_code == 200, negative.json()
    by_value = {row["value"]: row for row in negative.json()["results"]}
    assert (by_value["load:0"]["analyses"], by_value["load:0"]["base_studies"]) == (2, 1)
    # Only the conduct-disorder paper's analysis has a task state against a control state
    # (vigilance above SWM); in every other comparison both conditions are task states, so
    # the kind is on neither side alone, and is not held either.
    task_state = by_value["kind:task_state"]
    assert (task_state["analyses"], task_state["base_studies"]) == (1, 1)
    # These records state no atoms for a contrast to hold.
    assert held.json()["results"] == []


async def test_when_silent_decides_the_analyses_a_record_says_nothing_about(
    auth_client, papers
):
    # Only the conduct-disorder record states its timepoints (one, so not longitudinal).
    strict = await _query(auth_client, {"design": {"longitudinal": False}}, funnel=True)
    lenient = await _query(
        auth_client, {"design": {"longitudinal": {"is": False, "when_silent": "include"}}}
    )

    assert _papers(strict, papers) == [CONDUCT]
    assert strict["funnel"] == [
        {
            "criterion": "design.longitudinal",
            "analyses": 1,
            "base_studies": 1,
            "dropped": 4,
            "silent": 4,
            "unmapped": None,
        }
    ]
    assert lenient["metadata"]["analysis_count"] == 5


async def test_or_takes_sub_queries(auth_client, papers):
    result = await _query(
        auth_client,
        {"or": [{"medical_condition": "schizophrenia"}, {"task": "monetary incentive delay"}]},
    )

    assert _papers(result, papers) == [NICOTINE, SCHIZOPHRENIA]
    assert result["query"]["or"][0]["medical_condition"] == {
        "text": ["schizophrenia"],
        "descendants": True,
        "when_unmapped": "exclude",
        "when_silent": "exclude",
    }
    assert {how for r in _rows(result) for how in r["matched_by"].items()} == {
        ("or[0].medical_condition", "text"),
        ("or[1].task", "text"),
    }


async def test_the_funnel_counts_each_criterion_in_order(auth_client, papers):
    result = await _query(
        auth_client, {"spatial_scope": "whole_brain", "n": {"min": 72}}, funnel=True
    )
    timed = await _query(
        auth_client,
        {"spatial_scope": "whole_brain", "design": {"longitudinal": False}},
        funnel=True,
    )

    assert [(s["criterion"], s["analyses"], s["dropped"]) for s in result["funnel"]] == [
        ("spatial_scope", 3, 2),
        ("n", 1, 2),
    ]
    assert _papers(result, papers) == [CONDUCT]
    assert _names(await _query(auth_client, {"n": {"max": 22}})) == ["schizophrenia > BDp"]
    # Silent counts the analyses the earlier criteria left: the two whole-brain smokers.
    assert [s["silent"] for s in timed["funnel"]] == [0, 2]


async def test_analysis_columns_join_without_multiplying(auth_client, papers):
    result = await _query(auth_client, {"has_coordinates": True}, funnel=True)
    inside_or = await _query(
        auth_client, {"or": [{"has_coordinates": True}, {"role": "anchor"}]}
    )

    assert result["metadata"]["analysis_count"] == inside_or["metadata"]["analysis_count"] == 5
    assert result["searched"] == {"analyses": 5, "base_studies": 3}


async def test_none_excludes_a_silent_record_unless_it_says_include(auth_client, session):
    silent = af.record(CONDUCT)
    for group in silent["groups"]:
        group["medical_condition"] = {
            "extraction_status": "not_reported",
            "evidence": {"status": "not_found"},
        }
    af.upload(CONDUCT, silent)
    af.upload(SCHIZOPHRENIA)
    db.session.commit()

    none = {"none": {"text": ["schizophrenia"]}}
    strict = await _query(auth_client, {"medical_condition": none}, funnel=True)
    lenient = await _query(
        auth_client, {"medical_condition": {**none, "when_silent": "include"}}
    )

    assert _rows(strict) == []
    assert strict["funnel"][0]["silent"] == 1
    # The set's two record analyses are one analysis, named by the first of them.
    assert [r["name"] for r in _rows(lenient)] == ["+/- SWM (+)"]
    assert _rows(lenient)[0]["matched_by"] == {"medical_condition": "silent"}


async def test_results_are_studies_each_with_its_selected_analyses(auth_client, papers):
    every = await _query(auth_client, {"species": "human"})
    resp = await auth_client.post(
        "/api/analysis-queries/", data={"query": {"species": "human"}}
    )
    one = await _query(auth_client, {"species": "human"}, paginate=True, page_size=1)
    counts_only = await _query(auth_client, {"species": "human"}, paginate=True, page_size=0)

    assert every["metadata"] == {"total_count": 3, "analysis_count": 5}
    assert len(every["results"]) == 3 and len(_rows(every)) == 5
    assert len({s["base_study"] for s in every["results"]}) == 3
    # Paged by default, 20 studies a page: all three here.
    assert resp.json()["results"] == every["results"]
    # A page holds whole studies: the first study and every one of its analyses.
    assert one["results"] == every["results"][:1]
    assert counts_only["results"] == []
    for result in (one, counts_only):
        assert result["metadata"] == every["metadata"]


async def test_base_study_ids_restrict_the_selection_the_counts_and_the_funnel(
    auth_client, papers
):
    every = await _query(auth_client, {})
    per_paper = {}
    for r in _rows(every):
        per_paper.setdefault(r["base_study"], []).append(r["analysis"])
    smokers = papers[NICOTINE]

    theirs = await _query(auth_client, {}, base_study_ids=[smokers], funnel=True)
    whole_brain = await _query(
        auth_client,
        {"spatial_scope": "whole_brain"},
        base_study_ids=[smokers, papers[SCHIZOPHRENIA]],
        funnel=True,
    )
    everywhere = await _query(auth_client, {"spatial_scope": "whole_brain"})

    # An empty query lists every analysis the paper has features for, with them.
    assert sorted(r["analysis"] for r in _rows(theirs)) == sorted(per_paper[smokers])
    assert all(r["features"] for r in _rows(theirs))
    assert theirs["metadata"]["total_count"] == 1
    assert theirs["searched"] == {"analyses": len(per_paper[smokers]), "base_studies": 1}
    # The two whole-brain smokers, not the conduct paper's whole-brain analysis.
    assert _papers(whole_brain, papers) == [NICOTINE]
    assert (
        whole_brain["metadata"]["analysis_count"]
        == everywhere["metadata"]["analysis_count"] - 1
    )
    assert whole_brain["searched"]["base_studies"] == 2
    assert whole_brain["funnel"][0]["dropped"] == (
        len(per_paper[smokers]) + len(per_paper[papers[SCHIZOPHRENIA]])
        - whole_brain["metadata"]["analysis_count"]
    )


async def test_study_ids_restrict_too_and_combine_with_base_study_ids(auth_client, papers):
    theirs = await _query(auth_client, {}, base_study_ids=[papers[CONDUCT]])
    (study,) = _studies(theirs)

    by_study = await _query(auth_client, {}, study_ids=[study])
    both = await _query(auth_client, {}, study_ids=[study], base_study_ids=[papers[CONDUCT]])
    disjoint = await _query(
        auth_client, {}, study_ids=[study], base_study_ids=[papers[NICOTINE]]
    )
    unknown = await _query(auth_client, {}, base_study_ids=["noSuchPaper1"])

    assert _rows(by_study) == _rows(both) == _rows(theirs)
    assert _rows(disjoint) == [] and disjoint["metadata"]["analysis_count"] == 0
    assert unknown["results"] == []
    assert unknown["metadata"] == {"total_count": 0, "analysis_count": 0}


async def test_a_scope_takes_any_number_of_ids(auth_client, papers):
    filler = [f"noSuchPaper{i:06d}" for i in range(20000)]
    theirs = await _query(auth_client, {}, base_study_ids=[papers[CONDUCT]])

    wide = await _query(auth_client, {}, base_study_ids=[*filler, papers[CONDUCT]])

    assert _rows(wide) == _rows(theirs)


async def test_a_page_holds_twenty_studies_unless_told_otherwise(
    auth_client, papers, monkeypatch
):
    monkeypatch.setattr(analysis_query, "DEFAULT_PAGE_SIZE", 1)
    resp = await auth_client.post("/api/analysis-queries/", data={"query": {}})

    assert resp.status_code == 200
    assert len(resp.json()["results"]) == 1 < resp.json()["metadata"]["total_count"]


async def test_pages_walk_the_listing_in_order(auth_client, papers):
    every = await _query(auth_client, {})
    total = every["metadata"]["total_count"]
    pages = []
    for page in range(1, total + 2):
        listed = await _query(auth_client, {}, paginate=True, page=page, page_size=1)
        assert listed["metadata"] == every["metadata"]
        pages.append(listed["results"])

    assert [len(p) for p in pages] == [1] * total + [0]
    assert [s for p in pages for s in p] == every["results"]


async def test_detail_says_how_much_each_study_carries(auth_client, papers):
    full = await _query(auth_client, {"species": "human"}, funnel=True)
    slim = await _query(auth_client, {"species": "human"}, funnel=True, detail="analyses")
    bare = await _query(auth_client, {"species": "human"}, funnel=True, detail="studies")

    assert all("features" in r for r in _rows(full))
    # The features and the extraction they were read from.
    assert _rows(slim) == [
        {
            k: v
            for k, v in r.items()
            if k not in ("features", "role", "has_coordinates", "config_id", "updated_at")
        }
        for r in _rows(full)
    ]
    assert all(r["name"] for r in _rows(slim))
    assert bare["results"] == [
        {"study": s["study"], "base_study": s["base_study"]} for s in full["results"]
    ]
    for result in (slim, bare):
        assert {k: v for k, v in result.items() if k != "results"} == {
            k: v for k, v in full.items() if k != "results"
        }
    # Paged the same way.
    page = await _query(
        auth_client, {"species": "human"}, paginate=True, page=2, page_size=1, detail="studies"
    )
    assert page["results"] == bare["results"][1:2]


def _at(features, keys):
    for key in keys:
        features = features.get(key) if isinstance(features, dict) else None
    return features


async def test_features_have_the_query_s_shape_and_name_their_extraction(
    auth_client, side_papers
):
    from neurostore.models import Analysis, AnalysisFeature, AnalysisFeatureDisplay

    every = await _query(auth_client, {})
    rows = {}
    for row in AnalysisFeature.query.order_by(
        AnalysisFeature.analysis_id, AnalysisFeature.record_analysis_id
    ):
        rows.setdefault(row.analysis_id, []).append(row)
    analyses = {row.id: row for row in Analysis.query}
    displays = {
        (row.analysis_id, row.record_analysis_id): row.display
        for row in AnalysisFeatureDisplay.query
    }

    assert len(_rows(every)) == len(rows)
    for r in _rows(every):
        analysis = analyses[r["analysis"]]
        assert r["config_id"] == rows[r["analysis"]][0].config_id
        assert r["updated_at"] == max(row.updated_at for row in rows[r["analysis"]]).isoformat()
        assert (r["role"], r["has_coordinates"]) == (analysis.role, analysis.has_coordinates)
        # One item for each record analysis the analysis has a row for.
        assert len(r["features"]) == len(rows[r["analysis"]])
        for row, features in zip(rows[r["analysis"]], r["features"]):
            display = displays[row.analysis_id, row.record_analysis_id]
            for item in analysis_query.SHOWN:
                if item.display is not None:
                    expected = _at(display, [k for k in item.display if isinstance(k, str)])
                    index = [k for k in item.display if isinstance(k, int)]
                    if index and expected:
                        expected = expected[index[0]]
                elif item.groups:
                    n = row.group_count
                    expected = None if n is None else ("between" if n > 1 else "within")
                else:
                    expected = getattr(row, item.column.key)
                # Silent items are left out.
                assert _at(features, item.keys) == (
                    None if expected in (None, []) else expected
                ), item.keys
    (patients,) = next(
        r["features"] for r in _rows(every) if r["name"] == "Group differences between MDD and HCs"
    )
    assert patients["acquisitions"]["device"] == ["Siemens Prisma"]
    assert patients["groups"]["age_mean"] == [27.09, 26.41]
    assert patients["contrast"]["groups"] == "between"
    assert "name" not in patients


async def test_value_criteria_ignore_case_and_refuse_values_and_ranges_out_of_bounds(
    auth_client, side_papers
):
    refused = [
        {"inference_settings": {"correction_scope": "everywhere"}},
        {"n": {"min": 20, "max": 10}},
        {"groups": {"age_mean": {"min": 65, "max": 18}}},
    ]

    for query in refused:
        assert _codes(await _query(auth_client, query, status=400)) == ["INVALID_VALUE"]
    upper = await _query(auth_client, {"inference_settings": {"correction_scope": "WHOLE_BRAIN"}})
    lower = await _query(auth_client, {"inference_settings": {"correction_scope": "whole_brain"}})
    assert _rows(upper) == _rows(lower) != []


def _spec():
    import yaml
    from pathlib import Path

    path = Path(analysis_query.__file__).parent / "openapi" / "neurostore-openapi.yml"
    return yaml.safe_load(path.read_text())


def _paths(schema, schemas, prefix=()):
    """Every leaf property path of ``schema``, through refs, oneOf objects and nesting."""
    if "$ref" in schema:
        name = schema["$ref"].rsplit("/", 1)[-1]
        if name in (
            "analysis-query-contrast-side",
            "analysis-query-contrast-held",
            "analysis-features",
        ):
            return _paths(schemas[name], schemas, prefix)
        return {prefix}
    for option in schema.get("oneOf", []):
        if option.get("type") == "object":
            return _paths(option, schemas, prefix)
    if "properties" in schema:
        found = set()
        for key, value in schema["properties"].items():
            found |= _paths(value, schemas, (*prefix, key))
        return found
    return {prefix}


def test_the_spec_names_every_criterion_feature_and_term_field():
    spec = _spec()
    schemas = spec["components"]["schemas"]
    query = _paths(schemas["analysis-query"], schemas) - {("or",)}
    features = _paths(schemas["analysis-features"], schemas)
    terms = next(
        p for p in spec["paths"]["/analysis-terms/"]["get"]["parameters"] if p["name"] == "field"
    )["schema"]["enum"]

    assert query == {tuple(name.split(".")) for name in analysis_query.FIELDS}
    assert features == {item.keys for item in analysis_query.SHOWN}
    assert set(terms) == {*analysis_query.TERM_FIELDS, "task_family"}


async def test_the_response_streams_in_chunks_that_join_to_it(
    auth_client, papers, monkeypatch
):
    body = {"query": {}, "paginate": False, "funnel": True}
    whole = await _query(auth_client, {}, funnel=True)
    monkeypatch.setattr(analysis_query, "CHUNK_BYTES", 1)
    monkeypatch.setattr(analysis_query, "BATCH_ROWS", 2)

    chunks = list(analysis_query.run_query(body))

    # The head, one chunk a study, the close.
    assert len(chunks) == 2 + whole["metadata"]["total_count"]
    assert orjson.loads(b"".join(chunks)) == whole
    assert orjson.loads(b"".join(analysis_query.run_query({"query": {}, "page_size": 0}))) == {
        **{k: v for k, v in whole.items() if k not in ("searched", "funnel")},
        "results": [],
    }


async def test_a_stream_holds_one_connection_until_closed_read_or_not(papers, monkeypatch):
    monkeypatch.setattr(analysis_query, "CHUNK_BYTES", 1)
    pool = db.engine.pool
    before = pool.checkedout()
    unread = analysis_query.run_query({"query": {}, "paginate": False, "funnel": True})
    assert pool.checkedout() == before + 1  # the counts' connection, kept for the listing
    unread.close()
    assert pool.checkedout() == before

    stream = analysis_query.run_query({"query": {}, "paginate": False})
    next(stream)
    next(stream)  # the first study: the cursor is open
    assert pool.checkedout() == before + 1
    stream.close()
    assert pool.checkedout() == before

    list(analysis_query.run_query({"query": {}, "paginate": False}))
    assert pool.checkedout() == before


async def _post_query(app, receive, send, spec_version):
    """POST an analysis query straight to the ASGI app, with its own receive and send."""
    body = orjson.dumps({"query": {}, "paginate": False})
    scope = {
        "type": "http",
        "asgi": {"version": "3.0", "spec_version": spec_version},
        "http_version": "1.1",
        "method": "POST",
        "scheme": "http",
        "path": "/api/analysis-queries/",
        "raw_path": b"/api/analysis-queries/",
        "root_path": "",
        "query_string": b"",
        "headers": [
            (b"host", b"testserver"),
            (b"content-type", b"application/json"),
            (b"content-length", str(len(body)).encode()),
        ],
        "server": ("testserver", 80),
        "client": ("127.0.0.1", 1234),
    }
    request = [{"type": "http.request", "body": body, "more_body": False}]

    async def first_the_request():
        if request:
            return request.pop(0)
        return await receive()

    await app.asgi_app(scope, first_the_request, send)


@pytest.mark.parametrize("spec_version", ["2.3", "2.4"])
async def test_a_client_that_goes_away_mid_stream_gives_the_connection_back(
    app, papers, monkeypatch, spec_version
):
    """Under ASGI 2.3 the client's disconnect cancels the stream; under 2.4 the send fails."""
    monkeypatch.setattr(analysis_query, "CHUNK_BYTES", 1)
    pool = db.engine.pool
    before, during, bodies = pool.checkedout(), [], []

    async def receive():
        while not bodies:
            await anyio.sleep(0.01)
        return {"type": "http.disconnect"}

    async def send(message):
        if message["type"] != "http.response.body":
            return
        bodies.append(message["more_body"])
        during.append(pool.checkedout())
        if spec_version == "2.4":
            raise OSError("the client went away")
        await anyio.sleep(0.05)

    await _post_query(app, receive, send, spec_version)

    assert bodies and False not in bodies  # it ended before the last chunk
    # The stream's connection, and not the request session's beside it.
    assert during[0] == before + 1
    assert pool.checkedout() == before


async def test_the_spec_refuses_invalid_scopes_pages_and_flags(auth_client, papers):
    await _query(auth_client, {}, status=400, base_study_ids=papers[CONDUCT])
    await _query(auth_client, {}, status=400, page=0)
    await _query(auth_client, {}, status=400, page_size=-1)
    await _query(auth_client, {}, status=400, page_size=True)
    await _query(auth_client, {}, status=400, detail="everything")
    await _query(auth_client, {}, status=400, paginate="no")
    await _query(auth_client, {}, status=400, base_study_ids=[""])
    await _query(auth_client, {}, status=400, funnel="yes")


async def test_terms_list_values_with_counts(auth_client, papers):
    resp = await auth_client.get("/api/analysis-terms/?field=medical_condition")
    found = await auth_client.get("/api/analysis-terms/?field=task&search=n_back")

    assert resp.status_code == 200
    empty = {"parent": None, "children": [], "synonyms": []}
    assert resp.json()["results"] == [
        {
            "value": "MONDO:0005090",
            "label": "schizophrenia",
            **empty,
            "analyses": 2,
            "base_studies": 1,
        },
        {
            "value": "MONDO:0004985",
            "label": "bipolar disorder",
            **empty,
            "analyses": 1,
            "base_studies": 1,
        },
    ]
    assert [r["value"] for r in found.json()["results"]] == ["hedtsk_n_back"]
    sets = await auth_client.get("/api/analysis-terms/?field=contrast_set")
    assert sets.status_code == 400
    families = await auth_client.get("/api/analysis-terms/?field=task_family")
    under = await auth_client.get("/api/analysis-terms/?field=task&parent=working_memory_span")
    keys = await auth_client.get("/api/analysis-terms/?field=contrast_key&search=n_back")
    kinds = await auth_client.get("/api/analysis-terms/?field=contrast_kind")
    assert [(r["value"], r["children"]) for r in families.json()["results"]] == [
        ("working_memory_span", ["hedtsk_n_back", "tct_self_ordered_search"]),
        ("reward_and_value_choice", ["hedtsk_monetary_incentive_delay"]),
    ]
    assert sorted(r["value"] for r in under.json()["results"]) == [
        "hedtsk_n_back",
        "tct_self_ordered_search",
    ]
    # A key has no label, parent or children.
    found = keys.json()["results"]
    assert [(r["value"], r["label"], r["parent"], r["analyses"]) for r in found] == [
        (WM_KEY + "none", WM_KEY + "none", None, 1),
        (WM_KEY + "patients>controls", WM_KEY + "patients>controls", None, 1),
    ]
    assert [(r["value"], r["analyses"]) for r in kinds.json()["results"]] == [
        ("group_by_condition", 3),
        ("condition_vs_condition", 2),
    ]
    by_label = await auth_client.get("/api/analysis-terms/?field=medical_condition&search=bipolar")
    scopes = await auth_client.get("/api/analysis-terms/?field=spatial_scope")
    assert [r["value"] for r in by_label.json()["results"]] == ["MONDO:0004985"]
    assert [(r["value"], r["analyses"]) for r in scopes.json()["results"]] == [
        ("whole_brain", 3),
        ("roi", 2),
    ]


async def test_a_query_becomes_a_studyset_and_an_annotation_column(auth_client, papers):
    query = {"task": "working memory"}
    result = await _query(auth_client, query)
    studyset = await auth_client.post(
        "/api/studysets/", data={"name": "working memory", "studies": _studies(result)}
    )
    assert studyset.status_code == 200
    annotation = await auth_client.post(
        "/api/annotations/",
        data={
            "studyset": studyset.json()["id"],
            "note_keys": ordered_note_keys({"included": "boolean"}),
        },
    )
    assert annotation.status_code == 200

    resp = await auth_client.put(
        f"/api/annotations/{annotation.json()['id']}",
        data={
            "analysis_query": {
                "query": {**query, "spatial_scope": "whole_brain"},
                "feature_columns": [
                    "medical_condition",
                    "task",
                    "contrast",
                    "contrast_key",
                    "n",
                ],
            }
        },
    )

    assert resp.status_code == 200, resp.json()
    body = resp.json()
    notes = {n["analysis"]: n["note"] for n in body["notes"]}
    # Both working-memory papers are in the studyset (two schizophrenia ROI analyses, one
    # conduct-disorder analysis); only the whole-brain one is included.
    assert len(notes) == 3
    included = [note for note in notes.values() if note["included"]]
    assert included == [
        {
            "included": True,
            "medical_condition": "Conduct disorder in 12 participants: 7 mild and 5 moderate",
            "task": "Self-Ordered Spatial Search (CANTAB SWM)",
            # The set's two record analyses differ: their values are joined.
            "contrast": "SWM > vigilance, vigilance > SWM",
            "contrast_key": (
                "v3|condition_vs_condition|activation|tct_self_ordered_search|"
                "low_level_control|none, "
                "v3|condition_vs_condition|activation|tct_self_ordered_search|"
                "active_condition|none"
            ),
            "n": 72,
        }
    ]
    excluded = [note for note in notes.values() if not note["included"]]
    assert {note["task"] for note in excluded} == {"N-Back Task"}
    assert body["note_keys"]["included"]["type"] == "boolean"
    # Lists are joined into one string for Compose.
    assert {k: body["note_keys"][k]["type"] for k in ("medical_condition", "contrast_key")} == {
        "medical_condition": "string",
        "contrast_key": "string",
    }
    assert body["note_keys"]["n"]["type"] == "number"
    frozen = body["metadata"]["analysis_queries"]["included"]
    assert frozen["analysis_ids"] == sorted(a for a, note in notes.items() if note["included"])
    assert frozen["query"]["spatial_scope"] == {"any": ["whole_brain"], "when_silent": "exclude"}
    assert frozen["mapping_tools"] == [
        "fixture: ns-pond build rows (astra_records.json)",
        "ingestion_workflow.normalization.contrasts",
    ]
    assert "frozen_at" in frozen


async def test_the_annotation_column_is_rewritten_beside_pipeline_columns(
    auth_client, papers
):
    study_ids = _studies(await _query(auth_client, {"species": "human"}))
    # A study of the user's own, whose analysis no record describes.
    own = await auth_client.post(
        "/api/studies/", data={"name": "my study", "analyses": [{"name": "my analysis"}]}
    )
    studyset = await auth_client.post(
        "/api/studysets/", data={"name": "all", "studies": [*study_ids, own.json()["id"]]}
    )
    annotation = (
        await auth_client.post("/api/annotations/", data={"studyset": studyset.json()["id"]})
    ).json()
    url = f"/api/annotations/{annotation['id']}"

    def put(query, **extra):
        return auth_client.put(
            url,
            data={
                "analysis_query": {"query": query, "column": "picked", "feature_columns": ["n"]},
                **extra,
            },
        )

    first = (await put({"medical_condition": "schizophrenia"})).json()
    again = (
        await put(
            {"medical_condition": {"text": "nicotine", "when_unmapped": "text"}},
            pipelines=[{"name": "pondie", "columns": ["extractor_model"]}],
        )
    ).json()
    bad = await auth_client.put(
        url, data={"analysis_query": {"query": {}, "feature_columns": ["included"]}}
    )

    def picked(body):
        return sorted(n["note"]["n"] for n in body["notes"] if n["note"]["picked"])

    assert picked(first) == [22, 29]
    assert picked(again) == [71, 71]
    own_analysis = own.json()["analyses"][0]
    own_analysis = own_analysis if isinstance(own_analysis, str) else own_analysis["id"]
    mine = next(n["note"] for n in again["notes"] if n["analysis"] == own_analysis)
    assert mine["picked"] is False and mine["n"] is None
    assert {n["note"]["extractor_model"] for n in again["notes"]} == {
        "Qwen3.8-27B QLoRA (astra-distill r3-27b-final)",
        None,
    }
    assert again["note_keys"]["picked"]["type"] == "boolean"
    assert "extractor_model" in again["note_keys"]
    assert bad.status_code == 400


async def test_a_medical_condition_id_matches_its_descendants_in_the_loaded_release(
    auth_client, session, tmp_path
):
    af.load(tmp_path)
    for name in af.RECORDS:
        af.upload(name)
    db.session.commit()
    psychotic = {"ids": ["MONDO:0005487"]}

    below = await _query(auth_client, {"medical_condition": psychotic})
    exact = await _query(auth_client, {"medical_condition": {**psychotic, "descendants": False}})
    by_synonym = await _query(auth_client, {"medical_condition": "dementia praecox"})
    terms = await auth_client.get("/api/analysis-terms/?field=medical_condition&search=praecox")

    assert _names(below) == ["schizophrenia > BDp", "schizophrenia > control"]
    assert _matched_by(below, "medical_condition") == ["id"]
    assert _rows(exact) == []
    assert _names(by_synonym) == ["schizophrenia > BDp", "schizophrenia > control"]
    assert [
        (r["value"], r["label"], r["parent"], r["synonyms"]) for r in terms.json()["results"]
    ] == [("MONDO:0005090", "schizophrenia", "MONDO:0005487", ["dementia praecox"])]


FACE_TASKS, FACE_NAMES = "iqk25uuf2n4q", "rt6fpkkljjzk"


@pytest.fixture
def v4_papers(session):
    """The v4 records in which a coordinate set is listed by several analyses (the face tasks:
    one set lists the glimpse, emotion and match versions of a region) and an analysis by
    several sets (the face-name paper's mean group effect)."""
    ids = {name: af.upload(name)["base_study_id"] for name in (FACE_TASKS, FACE_NAMES)}
    db.session.commit()
    return ids


def _by_name(result):
    return {r["name"]: r for r in _rows(result)}


async def test_an_analysis_has_one_result_with_a_features_item_for_each_record_analysis(
    auth_client, v4_papers
):
    result = await _query(auth_client, {}, funnel=True)

    # Eleven rows, eight analyses: two in the face tasks (one listed by three analyses), six
    # in the face-name paper (one of them by two).
    assert result["metadata"] == {"total_count": 2, "analysis_count": 8}
    assert result["searched"] == {"analyses": 8, "base_studies": 2}
    assert len(_rows(result)) == 8
    tasks = {r["name"]: r for r in _rows(result) if r["base_study"] == v4_papers[FACE_TASKS]}
    names = [r for r in _rows(result) if r["base_study"] == v4_papers[FACE_NAMES]]
    # Named by the first record analysis in the order of their local ids.
    assert sorted((name, len(r["features"])) for name, r in tasks.items()) == [
        ("Left amygdala (GC)", 1),
        ("sgACC (GC)", 3),
    ]
    assert [f["n"] for f in tasks["sgACC (GC)"]["features"]] == [29, 27, 29]
    assert [f["contrast"]["kind"] for f in tasks["sgACC (GC)"]["features"]] == [
        "condition_vs_baseline",
        "condition_vs_baseline",
        "condition_vs_condition",
    ]
    # The mean group effect has an analysis of its own, and one it shares with the PPI.
    assert sorted(len(r["features"]) for r in names) == [1, 1, 1, 1, 1, 2]
    (shared,) = [r for r in names if len(r["features"]) == 2]
    assert [f["details_type"] for f in shared["features"]] == [
        "MassUnivariateDetails",
        "ConnectivityDetails",
    ]


async def test_an_analysis_matches_when_any_of_its_rows_does_and_counts_once(
    auth_client, v4_papers
):
    # The glimpse and emotion versions are baseline comparisons, the match version is not.
    baseline = await _query(
        auth_client, {"contrast": {"kind": "condition_vs_baseline"}}, funnel=True
    )
    comparison = await _query(auth_client, {"contrast": {"kind": "condition_vs_condition"}})
    # One row has to satisfy every criterion: the emotion version has 27 and is a baseline
    # comparison, the match version is a comparison and has 29.
    face_tasks = {"base_study_ids": [v4_papers[FACE_TASKS]]}
    no_row = await _query(
        auth_client,
        {"contrast": {"kind": "condition_vs_condition"}, "n": {"min": 27, "max": 27}},
        **face_tasks,
    )
    one_row = await _query(
        auth_client,
        {"contrast": {"kind": "condition_vs_baseline"}, "n": {"min": 27, "max": 27}},
        **face_tasks,
    )

    # A row that is not the last matches, and the analysis is one result with all its rows.
    assert baseline["metadata"] == {"total_count": 1, "analysis_count": 2}
    assert baseline["funnel"][0]["analyses"] == 2
    by_name = _by_name(baseline)
    assert sorted(by_name) == ["Left amygdala (GC)", "sgACC (GC)"]
    assert [f["n"] for f in by_name["sgACC (GC)"]["features"]] == [29, 27, 29]
    # The match version, the mean group effect, and both rows of the set it shares with the
    # PPI and of the set the high-confidence connectivity has: each analysis once.
    assert comparison["metadata"] == {"total_count": 2, "analysis_count": 4}
    assert sorted(len(r["features"]) for r in _rows(comparison)) == [1, 1, 2, 3]
    assert _rows(no_row) == []
    assert _names(one_row) == ["sgACC (GC)"]


async def test_terms_count_each_analysis_once_and_a_connectivity_method_is_a_term(
    auth_client, v4_papers
):
    details = await auth_client.get("/api/analysis-terms/?field=details_type")
    held = await auth_client.get("/api/analysis-terms/?field=contrast_held_facet")
    method = await auth_client.get("/api/analysis-terms/?field=details.connectivity_method")
    measure = await auth_client.get("/api/analysis-terms/?field=contrast_measure")

    def counts(response):
        return {
            row["value"]: (row["analyses"], row["base_studies"])
            for row in response.json()["results"]
        }

    # The analysis the PPI shares a set with has both kinds of details.
    assert counts(details) == {"MassUnivariateDetails": (4, 2), "ConnectivityDetails": (5, 1)}
    # Atoms only, each analysis once however many of its rows hold it.
    assert counts(held) == {
        "modality:visual": (8, 2),
        "stimulus:faces": (8, 2),
        "stimulus:words": (6, 1),
        "judgment:association": (3, 1),
        "judgment:gender": (2, 1),
        "judgment:emotion": (1, 1),
        "judgment:match": (1, 1),
    }
    assert counts(method) == {"ppi": (5, 1)}
    assert measure.status_code == 400


async def test_the_connectivity_method_is_a_criterion_silent_without_connectivity_details(
    auth_client, v4_papers
):
    ppi = await _query(auth_client, {"details": {"connectivity_method": "PPI"}}, funnel=True)
    not_ppi = await _query(
        auth_client,
        {"details": {"connectivity_method": {"none": ["ppi"], "when_silent": "include"}}},
    )
    await _query(auth_client, {"contrast": {"measure": "activation"}}, status=400)

    assert ppi["metadata"] == {"total_count": 1, "analysis_count": 5}
    assert {r["base_study"] for r in _rows(ppi)} == {v4_papers[FACE_NAMES]}
    # The method is the connectivity details' own; the analysis the PPI shares a set with
    # has a mass univariate row that is silent on it.
    assert sorted(
        f["details"]["connectivity_method"]
        for r in _rows(ppi)
        for f in r["features"]
        if "connectivity_method" in f.get("details", {})
    ) == ["ppi"] * 5
    # The two face tasks analyses and the face-name paper's two with a silent row.
    assert sorted(len(r["features"]) for r in _rows(not_ppi)) == [1, 1, 2, 3]
    assert sorted(r["base_study"] for r in _rows(not_ppi)) == sorted(
        [v4_papers[FACE_TASKS]] * 2 + [v4_papers[FACE_NAMES]] * 2
    )


async def test_an_annotation_column_has_one_value_for_an_analysis_whose_rows_differ(
    auth_client, v4_papers
):
    query = {"contrast": {"kind": "condition_vs_baseline"}}
    result = await _query(auth_client, query, base_study_ids=[v4_papers[FACE_TASKS]])
    studyset = await auth_client.post(
        "/api/studysets/", data={"name": "face tasks", "studies": _studies(result)}
    )
    annotation = await auth_client.post(
        "/api/annotations/",
        data={
            "studyset": studyset.json()["id"],
            "note_keys": ordered_note_keys({"included": "boolean"}),
        },
    )

    resp = await auth_client.put(
        f"/api/annotations/{annotation.json()['id']}",
        data={
            "analysis_query": {
                "query": query,
                "feature_columns": ["contrast", "n", "spatial_scope", "task"],
            }
        },
    )

    assert resp.status_code == 200, resp.json()
    # The analysis three record analyses list: what they agree on is one value, and what
    # differs is its distinct values joined (a list's items united); one record analysis
    # gives its own.
    by_n = {note["note"]["n"]: note["note"] for note in resp.json()["notes"]}
    assert sorted(by_n, key=str) == [29, "29, 27"]
    assert by_n["29, 27"]["contrast"] == "fixation > faces, fixation > Faces, shapes > Faces"
    assert by_n[29]["contrast"] == "Faces > fixation"
    assert by_n["29, 27"]["included"] and by_n[29]["included"]
    assert by_n["29, 27"]["spatial_scope"] == by_n[29]["spatial_scope"] == "whole_brain"
    assert by_n["29, 27"]["task"] == (
        "Unfamiliar Face Identity Matching, Facial Emotion Recognition Task, "
        "Emotional Face Matching Task"
    )
    assert by_n[29]["task"] == "Unfamiliar Face Identity Matching"
