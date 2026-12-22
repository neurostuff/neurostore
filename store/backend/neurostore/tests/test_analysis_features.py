"""Resolving extraction records into analysis_features rows, at ingest."""

import pytest
import sqlalchemy as sa
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext

from neurostore import service_migrations
from neurostore.database import db
from neurostore.ingest.analysis_features import (
    DIRECTIONS,
    backfill_analysis_features,
    record_features,
)
from neurostore.ingest.study_schema import STUDY_SOURCE, ingest_upload
from neurostore.models import Analysis, AnalysisFeature, AnalysisTerm, BaseStudy, Study
from neurostore.models.data import NORMALIZED_FEATURES
from neurostore.services.base_study_metadata_enrichment import merge_base_study
from neurostore.study_schema_tools import record_analysis_keys, schema_errors
from neurostore.tests import analysis_fixtures as af
from neurostore.tests import study_schema_fixtures as fx


FEATURE_TABLES = (
    "analysis_features",
    "analysis_terms",
    "concept_releases",
    "concepts",
    "concept_ancestors",
)
#: The head before the normalized-search migration.
PUBLICATION_REVISION = "c3e5a7b9d1f2"
#: The head before the contrast-sides migration.
PUBLIC_QUERY_REVISION = "e5b7d9f1a3c4"
#: The head before the record-details migration.
PUBLIC_QUERY_DATA_SOURCES_REVISION = "b8d0f2a4c6e9"


def _by_name(name):
    return {row["display"]["name"]: row for row in record_features(af.record(name)).values()}


def test_the_fixture_records_are_valid_extraction_records():
    for name in [*af.RECORDS, *af.NS_POND_RECORDS]:
        assert [e.message for e in schema_errors("extraction-record", af.record(name))] == []


def test_groups_resolve_to_medical_conditions_species_and_health():
    rows = _by_name("ya2RC6UYbibC")
    versus_controls = rows["schizophrenia > control"]
    versus_bipolar = rows["schizophrenia > BDp"]

    assert versus_controls["medical_condition_ids"] == ["MONDO:0005090"]
    assert versus_controls["has_patients"] is True and versus_controls["has_healthy"] is True
    # The healthy controls' condition is silent.
    assert versus_controls["medical_condition_text"] == "schizophrenia"
    assert versus_bipolar["medical_condition_ids"] == ["MONDO:0005090", "MONDO:0004985"]
    assert versus_bipolar["medical_condition_text"] == "schizophrenia | bipolar disorder | " + (
        "bipolar disorder with psychotic features"
    )
    assert versus_bipolar["has_healthy"] is False
    assert versus_bipolar["species"] == ["human"]
    assert versus_bipolar["n"] == 22


def test_a_healthy_group_or_an_absence_is_silent_not_unmapped():
    document = af.record("ya2RC6UYbibC")
    controls = next(g for g in document["groups"] if g["is_healthy"]["value"] is True)
    controls["medical_condition"]["normalized"] = []
    healthy_only = af.record("ya2RC6UYbibC")
    for analysis in healthy_only["analyses"]:
        analysis["groups"] = [
            link
            for link in analysis["groups"]
            if link["group"] == controls["local_id"]
        ]
    rows = {
        row["display"]["name"]: row for row in record_features(document).values()
    }
    alone = next(iter(record_features(healthy_only).values()))

    # Without its absence entry, the controls' "Healthy controls" is still not wording.
    assert rows["schizophrenia > control"]["medical_condition_text"] == "schizophrenia"
    assert alone["medical_condition_unmapped"] is None
    assert alone["medical_condition_text"] is None


def test_an_unmapped_condition_is_text_without_ids():
    rows = _by_name("6SKTGteXbbBs")
    row = rows["Immediate–delayed"]

    assert row["medical_condition_ids"] is None
    assert row["medical_condition_text"] == "nicotine dependence"
    assert row["display"]["medical_condition"] == ["Nicotine dependence"]


def test_measure_task_and_contrast_resolve_through_their_ids():
    row = _by_name("ya2RC6UYbibC")["schizophrenia > control"]

    assert (row["measure_type"], row["measure_family"]) == ("bold_response", "functional_bold")
    assert row["task_ids"] == ["hedtsk_n_back"]
    assert row["task_family_ids"] == ["working_memory_span"]
    assert "n-back task" in row["task_text"] and "working memory span" in row["task_text"]
    # Cells name their level; the level's conditions add their own names.
    assert row["contrast_positive"] == "schizophrenia | 2-back"
    assert row["contrast_negative"] == "control | 0-back"
    assert row["contrast_key_ids"] == [
        "v3|group_by_condition|activation|hedtsk_n_back|active_condition|patients>controls"
    ]
    assert row["display"]["contrast_key"] == row["contrast_key_ids"]


def test_ancestors_add_a_task_s_family_and_a_contrast_key_has_none():
    row = _by_name("ya2RC6UYbibC")["schizophrenia > control"]

    assert row["task_ancestor_ids"] == ["hedtsk_n_back", "working_memory_span"]
    assert "contrast_key_ancestor_ids" not in row


def test_roles_qualify_the_medical_condition_ids():
    document = af.with_roles(
        af.record("ya2RC6UYbibC"), {"MONDO:0005090": "primary", "MONDO:0004985": "comorbid"}
    )
    rows = {row["display"]["name"]: row for row in record_features(document).values()}

    assert rows["schizophrenia > BDp"]["medical_condition_role_ids"] == [
        "primary|MONDO:0005090",
        "comorbid|MONDO:0004985",
    ]
    assert rows["schizophrenia > BDp"]["medical_condition_ids"] == [
        "MONDO:0005090",
        "MONDO:0004985",
    ]


def test_a_role_given_to_one_head_stays_with_that_head():
    document = af.record("ya2RC6UYbibC")
    group = next(
        g for g in document["groups"] if g["medical_condition"]["value"] == ["schizophrenia"]
    )
    group["medical_condition"]["normalized"] = [
        {"vocabulary": "mondo", "status": "mapped", "value": "MONDO:1", "item": 0,
         "head": "schizophrenia", "mapping_tool": "fixture"},
        {"vocabulary": "mondo", "status": "mapped", "value": "MONDO:2", "item": 0,
         "head": "depression", "mapping_tool": "fixture"},
        {"vocabulary": "medical_role", "status": "mapped", "value": "primary",
         "item": 0, "head": "schizophrenia", "mapping_tool": "fixture"},
        {"vocabulary": "medical_role", "status": "mapped", "value": "comorbid",
         "item": 0, "mapping_tool": "fixture"},
    ]
    rows = {row["display"]["name"]: row for row in record_features(document).values()}

    assert rows["schizophrenia > control"]["medical_condition_role_ids"] == [
        "primary|MONDO:1",
        "comorbid|MONDO:2",
    ]


def test_an_item_is_silent_only_when_every_reading_of_it_is_an_absence():
    document = af.record("6SKTGteXbbBs")
    smokers = next(g for g in document["groups"] if g["is_healthy"]["value"] is False)
    smokers["medical_condition"]["normalized"] = [
        {"vocabulary": "mondo", "status": "unmapped", "item": 0, "head": "nicotine",
         "mapping_tool": "fixture"},
        {"vocabulary": "mondo", "status": "absent", "item": 0, "head": "no history",
         "mapping_tool": "fixture"},
    ]
    task = document["tasks"][0]
    task["name"]["normalized"] = [
        {"vocabulary": "canonical_task", "status": "absent", "mapping_tool": "fixture"}
    ]
    row = next(iter(record_features(document).values()))

    assert row["medical_condition_unmapped"] is True
    assert row["medical_condition_text"] == "nicotine dependence"
    # A task name read only as an absence is silent, not unmapped.
    assert row["task_unmapped"] is None


def test_a_record_that_does_not_name_a_term_s_parent_keeps_the_known_one(session):
    af.upload("ya2RC6UYbibC")
    document = af.record("6SKTGteXbbBs")
    document["tasks"][0]["name"]["normalized"] = [
        {"vocabulary": "canonical_task", "status": "mapped", "value": "hedtsk_n_back",
         "label": "N-Back Task", "mapping_tool": "fixture"}
    ]
    af.upload("6SKTGteXbbBs", document)

    term = AnalysisTerm.query.filter_by(field="task", term="hedtsk_n_back").one()
    assert term.parent == "working_memory_span"


def _sides(row, *columns):
    """``row``'s ``contrast_<side>_<column>`` values, as {column: (positive, negative)}."""
    return {c: (row[f"contrast_positive_{c}"], row[f"contrast_negative_{c}"]) for c in columns}


def test_each_side_has_its_cells_groups_health_and_medical_conditions():
    rows = _by_name("ya2RC6UYbibC")
    columns = ("has_patients", "has_healthy", "medical_condition_ids", "medical_condition_text")

    assert _sides(rows["schizophrenia > control"], *columns) == {
        "has_patients": (True, False),
        "has_healthy": (False, True),
        # The controls' condition is silent.
        "medical_condition_ids": (["MONDO:0005090"], None),
        "medical_condition_text": ("schizophrenia", None),
    }
    assert _sides(rows["schizophrenia > BDp"], "has_healthy", "medical_condition_ids") == {
        "has_healthy": (False, False),
        "medical_condition_ids": (["MONDO:0005090"], ["MONDO:0004985"]),
    }
    assert _sides(rows["schizophrenia > control"], "medical_condition_unmapped") == {
        "medical_condition_unmapped": (False, None)
    }


def test_a_side_whose_levels_carry_no_groups_is_silent_on_them():
    rows = _by_name("y6qgUVcjRYtn")
    over_time = rows["Time differences between follow-up and baseline"]

    # The analysis ran on both cohorts; its sides are occasions, not cohorts.
    assert (over_time["has_patients"], over_time["has_healthy"]) == (True, True)
    assert _sides(over_time, "has_patients", "medical_condition_ids", "timepoints") == {
        "has_patients": (None, None),
        "medical_condition_ids": (None, None),
        "timepoints": (["post_intervention"], ["pre_intervention"]),
    }


def test_each_side_has_its_levels_arms_and_timepoints():
    patients = _by_name("y6qgUVcjRYtn")["Group differences between MDD and HCs"]
    rows = _by_name("myhy8yAbQrAV")

    assert _sides(patients, "has_patients", "has_healthy", "medical_condition_ids") == {
        "has_patients": (True, False),
        "has_healthy": (False, True),
        "medical_condition_ids": (["MONDO:0002009", "ONVOC:0000207"], None),
    }
    assert _sides(patients, "arm_kinds", "timepoints") == {
        "arm_kinds": (["pharmacological"], ["no_intervention"]),
        "timepoints": (None, None),
    }
    # CBT x post x reappraise against waitlist x baseline x react, and the inverse: the
    # cohort term swaps sides, the occasion and condition terms do not.
    assert _sides(rows["Positive FC"], "arm_kinds", "timepoints") == {
        "arm_kinds": (["behavioural_intervention"], ["no_intervention"]),
        "timepoints": (["post_intervention"], ["pre_intervention"]),
    }
    assert _sides(rows["Inverse FC"], "arm_kinds", "timepoints") == {
        "arm_kinds": (["no_intervention"], ["behavioural_intervention"]),
        "timepoints": (["post_intervention"], ["pre_intervention"]),
    }


DRUG_CUES, FACE_TASKS, FACE_NAMES = "f44v5izko2g7", "iqk25uuf2n4q", "rt6fpkkljjzk"
IMMEDIATE = "Subliminal drug cue > neutral cue (amphetamine users)"


def _condition(name, kind, atoms):
    return {"name": name, "kind": kind, "atoms": atoms}


def _cell(sign, term, level, label=None, **carried):
    return {
        "sign": sign,
        "term": term,
        "term_type": "categorical",
        "level": level,
        "label": label,
        "conditions": [],
        "groups": [],
        "timepoints": [],
        "arms": [],
        "regions": [],
        "covariate": None,
        **carried,
    }


def test_a_comparison_keeps_its_cells_and_puts_each_atom_on_the_side_that_differs():
    row = _by_name(DRUG_CUES)[IMMEDIATE]

    assert row["display"]["contrast_cells"] == [
        _cell(
            "positive",
            "cue condition",
            "active with immediate mask",
            "Subliminal drug cue",
            conditions=[
                _condition(
                    "active with immediate mask",
                    "task_state",
                    ["stimulus:drug_cue", "delay:immediate"],
                )
            ],
        ),
        _cell(
            "negative",
            "cue condition",
            "neutral with immediate mask",
            "neutral cue",
            conditions=[
                _condition(
                    "neutral with immediate mask",
                    "control_state",
                    ["stimulus:nonfood", "delay:immediate"],
                )
            ],
        ),
    ]
    # The delay is on both sides: held, not a difference. The task holds the modality and the
    # engagement across its conditions.
    assert row["contrast_positive_facets"] == ["stimulus:drug_cue", "kind:task_state"]
    assert row["contrast_negative_facets"] == ["stimulus:nonfood", "kind:control_state"]
    assert row["contrast_held_facets"] == [
        "delay:immediate",
        "modality:visual",
        "engagement:passive",
    ]
    assert (row["contrast_kind"], row["contrast_direction"]) == (
        "condition_vs_condition",
        "none",
    )
    assert row["contrast_baseline_type"] == "low_level_control"
    assert row["contrast_key_ids"] == [
        "v3|condition_vs_condition|activation|tct_cue_reactivity|low_level_control|none"
    ]


def test_an_interaction_keeps_which_term_each_side_pairs_with():
    row = _by_name(DRUG_CUES)["Naltrexone > placebo (amphetamine users)"]
    cells = row["display"]["contrast_cells"]

    assert [(c["sign"], c["term"], c["level"]) for c in cells] == [
        ("positive", "treatment", "naltrexone"),
        ("negative", "treatment", "placebo"),
        ("positive", "cue condition", "active with immediate mask"),
        ("negative", "cue condition", "neutral with immediate mask"),
    ]
    # The arms are carried by the treatment levels, the conditions by the cue levels.
    assert [(c["arms"], [x["name"] for x in c["conditions"]]) for c in cells] == [
        (["pharmacological"], []),
        (["placebo"], []),
        ([], ["active with immediate mask"]),
        ([], ["neutral with immediate mask"]),
    ]
    assert row["contrast_kind"] == "condition_interaction"
    assert row["contrast_positive_facets"] == ["stimulus:drug_cue", "kind:task_state"]
    assert _sides(row, "arm_kinds") == {"arm_kinds": (["pharmacological"], ["placebo"])}


def test_a_group_s_cell_carries_its_health_and_medical_condition():
    document = af.record(DRUG_CUES)
    patients, controls = document["groups"]
    term = {
        "local_id": "trm_cohort",
        "name": fx.extracted("cohort"),
        "type": fx.extracted("categorical"),
        "levels": [
            {"level": fx.extracted("users"), "groups": [patients["local_id"]]},
            {"level": fx.extracted("controls"), "groups": [controls["local_id"]]},
        ],
    }
    document["model_estimations"][0]["terms"].append(term)
    analysis = next(a for a in document["analyses"] if a["name"]["value"] == IMMEDIATE)
    analysis["effect"]["cells"] += [
        {"term": "trm_cohort", "level": fx.extracted(level), "direction": fx.extracted(sign)}
        for level, sign in (("users", "positive"), ("controls", "negative"))
    ]
    row = {r["display"]["name"]: r for r in record_features(document).values()}[IMMEDIATE]
    users, healthy = row["display"]["contrast_cells"][2:]

    assert users["groups"] == [
        {
            "name": "Amphetamine users",
            "healthy": False,
            # The labels of the terms mapped; the wording of the unmapped items is not shown
            # beside them.
            "medical_condition": [
                "viral hepatitis",
                "Liver Disease",
                "nicotine dependence",
                "Tobacco Use Disorder",
            ],
        }
    ]
    assert healthy["groups"] == [
        {"name": "Healthy controls", "healthy": True, "medical_condition": []}
    ]
    assert _sides(row, "has_patients", "has_healthy") == {
        "has_patients": (True, False),
        "has_healthy": (False, True),
    }


def test_a_baseline_above_a_task_has_the_baseline_on_the_positive_side():
    document = af.record(FACE_TASKS)
    document["analyses"] = [
        a for a in document["analyses"] if a["name"]["value"] == "sgACC (GC)"
    ]
    (row,) = record_features(document).values()

    assert [(c["sign"], c["level"]) for c in row["display"]["contrast_cells"]] == [
        ("negative", "Faces"),
        ("positive", "fixation"),
    ]
    assert row["contrast_positive_facets"] == ["kind:fixation"]
    assert row["contrast_negative_facets"] == ["kind:task_state"]
    assert row["contrast_held_facets"] == ["stimulus:faces", "judgment:gender", "modality:visual"]
    assert (row["contrast_kind"], row["contrast_direction"], row["contrast_baseline_type"]) == (
        "condition_vs_baseline",
        "baseline>task",
        "fixation",
    )


def test_a_correlation_has_a_covariate_and_no_facets():
    rows = _by_name(FACE_NAMES)
    row = rows[
        "positive relation between GLx/NAA difference score and mPFC\u2013thalamic connectivity "
        "(ventral anterior nuclei)"
    ]

    assert row["display"]["contrast_cells"] == [
        _cell(
            "positive",
            "GLx/NAA difference scores",
            None,
            term_type="continuous",
            covariate="GLx/NAA difference scores",
        )
    ]
    assert (row["contrast_kind"], row["contrast_direction"]) == ("correlation", "positive")
    assert row["contrast_positive_facets"] is None
    assert row["contrast_held_facets"] == ["stimulus:faces", "stimulus:words", "modality:visual"]


def test_a_cell_held_fixed_is_in_the_cells_and_its_conditions_are_held_not_compared():
    document = af.record(DRUG_CUES)
    analysis = next(a for a in document["analyses"] if a["name"]["value"] == IMMEDIATE)
    held = analysis["effect"]["cells"][1]
    held["direction"]["value"] = "held"
    row = {r["display"]["name"]: r for r in record_features(document).values()}[IMMEDIATE]

    assert [c["sign"] for c in row["display"]["contrast_cells"]] == ["positive", None]
    assert row["contrast_negative_facets"] is None
    assert row["contrast_positive_facets"] == [
        "stimulus:drug_cue",
        "delay:immediate",
        "kind:task_state",
    ]
    # The held cell's condition has stimulus:nonfood, delay:immediate and kind:control_state;
    # the delay is also on the positive side alone, so it stays compared and not held, and a
    # kind is never held. The task's modality and engagement follow.
    assert row["contrast_held_facets"] == [
        "stimulus:nonfood",
        "modality:visual",
        "engagement:passive",
    ]


def test_a_kind_is_never_held_though_it_stays_on_the_side_that_differs():
    mean_effect = _by_name(FACE_NAMES)["mean group effect"]
    shapes_against_faces = _by_name(FACE_TASKS)["sgACC (EM)"]

    # Both sides of "high > low confidence" are task states, so only the atoms are held.
    assert mean_effect["contrast_positive_facets"] == ["confidence:high"]
    assert mean_effect["contrast_negative_facets"] == ["confidence:low"]
    assert mean_effect["contrast_held_facets"] == [
        "judgment:association",
        "stimulus:faces",
        "stimulus:words",
        "modality:visual",
    ]
    # A kind one side alone carries is a difference, and stays on that side.
    assert shapes_against_faces["contrast_positive_facets"] == [
        "stimulus:shapes",
        "kind:control_state",
    ]
    assert shapes_against_faces["contrast_negative_facets"] == [
        "stimulus:faces",
        "kind:task_state",
    ]
    assert shapes_against_faces["contrast_held_facets"] == ["modality:visual", "judgment:match"]


def test_the_connectivity_method_is_the_connectivity_details_lower_cased():
    document = af.record(FACE_NAMES)
    ppi = next(a for a in document["analyses"] if a["name"]["value"] == "PPI with mPFC seed")
    ppi["details"]["connectivity_method"]["value"] = "PPI"
    rows = {row["display"]["name"]: row for row in record_features(document).values()}

    assert rows["PPI with mPFC seed"]["connectivity_method"] == "ppi"
    assert rows["PPI with mPFC seed"]["connectivity_inference_target"] == "connectivity_parameter"
    assert rows["mean group effect"]["connectivity_method"] is None
    assert rows["mean group effect"]["details_type"] == "MassUnivariateDetails"


def test_a_row_is_kept_for_each_record_analysis_a_coordinate_set_lists():
    # One set lists three analyses: the glimpse, emotion and match versions of one region.
    assert list(record_features(af.record(FACE_TASKS))) == [
        ("analysis#23542d72ca4030a9", "a_analysis_23542d72ca4030a9"),
        ("analysis#23542d72ca4030a9", "a_analysis_23542d72ca4030a9_2"),
        ("analysis#23542d72ca4030a9", "a_analysis_23542d72ca4030a9_3"),
        ("analysis#5041805b1781b1de", "a_analysis_5041805b1781b1de"),
    ]
    # The mean group effect is listed by two sets, and one of them is the PPI's too.
    assert list(record_features(af.record(FACE_NAMES)))[:3] == [
        ("analysis#45701f25e19e6725", "a_analysis_45701f25e19e6725"),
        ("analysis#d117690bd2c4e9a0", "a_analysis_45701f25e19e6725"),
        ("analysis#d117690bd2c4e9a0", "a_analysis_d117690bd2c4e9a0"),
    ]


def test_every_contrast_direction_has_an_inverse_that_inverts_back():
    from study_schema.vocabularies import vocabulary

    assert set(DIRECTIONS) == set(vocabulary("contrast_direction").values)
    assert all(DIRECTIONS[DIRECTIONS[direction]] == direction for direction in DIRECTIONS)


def test_an_analysis_no_coordinate_set_lists_has_no_key_and_no_row():
    document = af.record(FACE_TASKS)
    features = record_features(document)
    listed = {a["name"]["value"] for a, keys in record_analysis_keys(document) if keys}

    assert "Control region (GC)" not in listed
    assert {row["display"]["name"] for row in features.values()} <= listed


def test_rows_list_their_terms_with_labels_and_parents():
    row = _by_name("ya2RC6UYbibC")["schizophrenia > control"]

    assert sorted(row["terms"]) == [
        ("medical_condition", "MONDO:0005090", "schizophrenia", None),
        ("task", "hedtsk_n_back", "N-Back Task", "working_memory_span"),
        ("task_family", "working_memory_span", "working_memory_span", None),
    ]
    assert row["name_text"] == "schizophrenia > control"


def test_unmapped_is_a_stated_feature_nothing_in_which_mapped():
    mapped = _by_name("ya2RC6UYbibC")["schizophrenia > control"]
    unmapped = _by_name("6SKTGteXbbBs")["Immediate–delayed"]
    no_key = next(iter(record_features(af.unmap_names(af.record("6SKTGteXbbBs"))).values()))

    assert mapped["medical_condition_unmapped"] is False
    assert unmapped["medical_condition_unmapped"] is True
    assert unmapped["task_unmapped"] is False
    assert unmapped["contrast_key_unmapped"] is False
    assert no_key["contrast_key_unmapped"] is True and no_key["contrast_key_ids"] is None
    # A contrast the normalizer did not read has no kind or direction.
    assert (no_key["contrast_kind"], no_key["contrast_direction"]) == (None, None)


def test_rows_name_the_normalizers_their_ids_came_from():
    row = _by_name("ya2RC6UYbibC")["schizophrenia > control"]

    assert row["mapping_tools"] == [
        "fixture: hand-mapped",
        "fixture: ns-pond build rows (astra_records.json)",
        "ingestion_workflow.normalization.contrasts",
    ]


def test_design_and_scope_come_from_the_record():
    row = _by_name("6SKTGteXbbBs")["Group difference: immediate–delayed"]

    assert row["spatial_scope"] == "whole_brain"
    assert row["contrast_kind"] == "group_by_condition"
    assert row["assignment_structure"] == "observational_cohorts"
    assert row["allocation"] == "not_applicable"
    assert row["blinding"] is None
    assert row["is_meta_analysis"] is False
    assert row["group_count"] == 2


DEPRESSION, SOCIAL_ANXIETY = "y6qgUVcjRYtn", "myhy8yAbQrAV"


def test_the_sample_has_ages_in_years_sex_handedness_counts_and_diagnosis():
    patients = _by_name(DEPRESSION)["Group differences between MDD and HCs"]
    treated = _by_name(SOCIAL_ANXIETY)["Positive FC"]
    document = af.record(DEPRESSION)
    document["groups"][0]["age_unit"]["value"] = "months"
    in_months = record_features(document)

    assert patients["age_means"] == [27.09, 26.41]
    assert patients["age_sds"] == [4.73, 3.94]
    # 35 and 39 of 46 and 58.
    assert (patients["female_count"], patients["male_count"]) == (74, 30)
    assert patients["female_percent"] == pytest.approx(100 * 74 / 104)
    assert (patients["enrolled_count"], patients["excluded_count"]) == (124, 20)
    assert patients["diagnostic_instrument_text"].startswith("mini international")
    assert patients["display"]["groups.diagnostic_system"] == ["DSM-IV"]
    assert all(
        row["age_means"] == [pytest.approx(27.09 / 12), 26.41] for row in in_months.values()
    )
    assert treated["handedness"] == ["right-handed"]
    assert treated["age_means"] is None and treated["female_percent"] is None


def test_sex_is_read_from_percentages_and_from_gender_where_that_is_all():
    document = af.record(DEPRESSION)
    mdd, hc = document["groups"]
    # 11 male and 35 female of 46, as percentages of the denominator.
    for item in mdd["sex_distribution"]:
        count = item.pop("count")["value"]
        share = 100 * count / item["denominator"]["value"]
        item["percentage"] = {"value": share, "extraction_status": "extracted"}
    # The healthy group reports gender only.
    hc["gender_distribution"], hc["sex_distribution"] = hc["sex_distribution"], []
    rows = {
        row["display"]["name"]: row for row in record_features(document).values()
    }
    patients = rows["Group differences between MDD and HCs"]

    assert (patients["female_count"], patients["male_count"]) == (74, 30)
    assert patients["female_percent"] == pytest.approx(100 * 74 / 104)


def test_a_percentage_without_a_denominator_is_of_the_group_s_n():
    document = af.record(DEPRESSION)
    mdd = document["groups"][0]
    for item in mdd["sex_distribution"]:
        item.pop("count")
        item.pop("denominator", None)
        item["percentage"] = {"value": 50, "extraction_status": "extracted"}
    links = document["analyses"][0]["groups"]
    n = next(link for link in links if link["group"] == mdd["local_id"])["n"]["value"]
    features = next(iter(record_features(document).values()))

    # Half of the analysis's n of the group, and the healthy group's counts.
    assert features["female_count"] == round(n / 2) + 39


def test_an_instrument_whose_assessment_has_no_name_is_left_out():
    document = af.record(SOCIAL_ANXIETY)
    document["assessments"][0]["name"] = {"extraction_status": "not_reported"}
    features = next(iter(record_features(document).values()))

    assert features["diagnostic_instrument_text"] is None


def test_inference_acquisitions_and_preprocessing_are_the_analysis_s_own():
    treated = _by_name(SOCIAL_ANXIETY)["Positive FC"]
    patients = _by_name(DEPRESSION)["Group differences between MDD and HCs"]

    assert (treated["height_threshold"], treated["cluster_extent"]) == (0.005, 5)
    assert treated["correction_scope"] == "whole_brain"
    assert patients["correction_text"].startswith("bayesian model comparison")
    assert treated["tfce"] is None
    # The analysis's fMRI acquisition, not the structural scan beside it.
    assert treated["repetition_times"] == [1.5]
    assert treated["voxel_sizes"] == [4.5]
    assert treated["modalities"] == ["fmri"]
    assert patients["display"]["acquisitions.device"] == ["Siemens Prisma"]
    assert treated["smoothing_fwhms"] == [4.0]
    assert treated["preprocessing_software_text"] == "afni"


def test_a_count_too_large_for_a_bigint_is_silent():
    document = af.record(SOCIAL_ANXIETY)
    settings = document["inference_settings"][0]
    settings["permutation_count"] = {"value": 20_000_000_000, "extraction_status": "extracted"}
    large = record_features(document)
    settings["permutation_count"]["value"] = 2**64
    too_large = record_features(document)

    assert {row["permutations"] for row in large.values()} == {20_000_000_000}
    assert {row["permutations"] for row in too_large.values()} == {None}


def test_a_model_has_the_models_it_takes_inputs_from_nearest_first():
    treated = _by_name(SOCIAL_ANXIETY)["Positive FC"]

    # The group t-test names no software or HRF; its first level does.
    assert treated["model_family_text"] == "between-group t-test | glm"
    assert treated["model_software_text"] == "3ddeconvolve"
    assert treated["hrf_model_text"].startswith("gamma variate")
    assert treated["model_term_types"] == ["categorical", "continuous"]
    assert treated["statistic_family"] == "t"


def test_connectivity_regions_coordinate_sets_and_task_details():
    treated = _by_name(SOCIAL_ANXIETY)["Positive FC"]
    patients = _by_name(DEPRESSION)["Group differences between MDD and HCs"]

    assert (treated["connectivity_method"], treated["seed_region_text"]) == (
        "seed_based",
        "dmpfc",
    )
    assert patients["display"]["regions.name"] == ["DMN", "SN", "DAN"]
    assert patients["region_atlas_text"] == "shirer et al., 2012 network templates"
    assert patients["region_types"] == ["network"]
    # Coordinate sets that list the analysis. The depression paper's analyses were linked
    # to their sets by `source_table_analysis`, and those sets are anchors.
    assert (treated["coordinate_roles"], treated["result_kinds"]) == (
        ["result"],
        ["connectivity"],
    )
    assert patients["coordinate_roles"] == ["anchor"]
    assert treated["response_modalities"] == ["covert_response"]
    assert treated["design_types"] == ["event_related"]
    assert patients["stimulus_text"] is None
    assert patients["instructions_text"].startswith("lie still")


def test_silence_is_null():
    document = af.record("6SKTGteXbbBs")
    for group in document["groups"]:
        group["species"] = {
            "extraction_status": "not_reported",
            "evidence": {"status": "not_found"},
        }
    document["tasks"] = []
    row = next(iter(record_features(document).values()))

    assert row["species"] is None
    assert row["task_text"] is None and row["task_ids"] is None
    assert row["task_unmapped"] is None


def test_an_upload_writes_one_row_per_current_analysis(session):
    summary = af.upload("ya2RC6UYbibC")

    rows = AnalysisFeature.query.filter_by(base_study_id=summary["base_study_id"]).all()
    assert len(rows) == 2
    assert {row.study_id for row in rows} == {summary["study_id"]}
    assert {row.display_row.display["name"] for row in rows} == {
        "schizophrenia > control",
        "schizophrenia > BDp",
    }


def test_a_new_parse_version_drops_the_rows_of_the_analyses_it_moves_to_history(session):
    body = af.upload_body("6SKTGteXbbBs")
    summary = ingest_upload(body)
    kept, dropped = body["coordinate_parse"]["analyses"]
    names = {
        key: analysis["name"]["value"]
        for analysis, keys in record_analysis_keys(body["record"])
        for key in keys
    }

    ingest_upload({"coordinate_parse": fx.parse([kept], pmid=af.PMIDS["6SKTGteXbbBs"])})

    rows = AnalysisFeature.query.filter_by(base_study_id=summary["base_study_id"]).all()
    assert [row.display_row.display["name"] for row in rows] == [names[kept["key"]]]
    assert names[dropped["key"]] != names[kept["key"]]


def _rows_by_set(name):
    """Upload record ``name``: ``{coordinate set index: {record analysis id: row}}``."""
    body = af.upload_body(name)
    summary = ingest_upload(body)
    keys = [a["key"] for a in body["coordinate_parse"]["analyses"]]
    by_set = {}
    for row in AnalysisFeature.query.filter_by(study_id=summary["study_id"]):
        index = keys.index(db.session.get(Analysis, row.analysis_id).source_id)
        by_set.setdefault(index, {})[row.record_analysis_id] = row
    return by_set, summary


def test_an_upload_writes_a_row_for_each_record_analysis_of_each_analysis(session):
    by_set, summary = _rows_by_set(FACE_TASKS)

    glimpse, emotion, match = (
        "a_analysis_23542d72ca4030a9",
        "a_analysis_23542d72ca4030a9_2",
        "a_analysis_23542d72ca4030a9_3",
    )
    assert {i: sorted(rows) for i, rows in by_set.items()} == {
        0: [glimpse, emotion, match],
        1: ["a_analysis_5041805b1781b1de"],
    }
    # Each row is its own record analysis's, with its own display.
    assert {i: (r.n, r.contrast_kind) for i, r in by_set[0].items()} == {
        glimpse: (29, "condition_vs_baseline"),
        emotion: (27, "condition_vs_baseline"),
        match: (29, "condition_vs_condition"),
    }
    assert {i: r.display_row.display["name"] for i, r in by_set[0].items()} == {
        glimpse: "sgACC (GC)",
        emotion: "sgACC (EI)",
        match: "sgACC (EM)",
    }
    # Two Neurostore analyses; the analysis no coordinate set lists has none.
    assert len({row.analysis_id for rows in by_set.values() for row in rows.values()}) == 2
    assert db.session.query(AnalysisFeature).count() == 4


def test_an_analysis_two_sets_list_has_its_rows_under_each_and_a_shared_set_has_both(session):
    by_set, _ = _rows_by_set(FACE_NAMES)
    mean_effect, ppi = "a_analysis_45701f25e19e6725", "a_analysis_d117690bd2c4e9a0"

    # The set with no analysis has no row; the second lists the mean group effect alone, and
    # the third lists it with the PPI.
    assert sorted(by_set) == [1, 2, 3, 4, 5, 6]
    assert sorted(by_set[1]) == [mean_effect]
    assert sorted(by_set[2]) == [mean_effect, ppi]
    assert by_set[2][mean_effect].analysis_id != by_set[1][mean_effect].analysis_id
    assert (by_set[2][mean_effect].details_type, by_set[2][ppi].details_type) == (
        "MassUnivariateDetails",
        "ConnectivityDetails",
    )
    assert (by_set[2][mean_effect].connectivity_method, by_set[2][ppi].connectivity_method) == (
        None,
        "ppi",
    )
    assert db.session.query(AnalysisFeature).count() == 7


def test_the_inverse_half_of_a_sign_split_has_a_reversed_row_for_each_of_its_originals(session):
    original, inverse = _split_pair()
    document = af.record("ya2RC6UYbibC")
    listed = document["analyses"][:2]
    document["analyses"] = listed
    document["coordinate_sets"] = [
        {
            **document["coordinate_sets"][0],
            "local_id": original["key"],
            "analyses": [a["local_id"] for a in listed],
        }
    ]
    summary = ingest_upload(
        {"coordinate_parse": fx.parse([original, inverse], pmid="20000009"), "record": document}
    )

    rows = {}
    for row in AnalysisFeature.query.filter_by(base_study_id=summary["base_study_id"]):
        source = db.session.get(Analysis, row.analysis_id).source_id
        rows[source == inverse["key"], row.record_analysis_id] = row
    ids = [a["local_id"] for a in listed]

    assert sorted(rows) == [(half, i) for half in (False, True) for i in sorted(ids)]
    for local_id in ids:
        kept, reversed_ = rows[False, local_id], rows[True, local_id]
        assert (reversed_.contrast_positive, reversed_.contrast_negative) == (
            kept.contrast_negative,
            kept.contrast_positive,
        )
        assert reversed_.contrast_direction == DIRECTIONS[kept.contrast_direction]


def _dated(document, model, date):
    document["extraction_metadata"].update(extractor_model=model, extraction_date=date)
    return document


def test_rows_follow_the_latest_record_by_its_extraction_date(session):
    def upload(model, date, scope):
        document = _dated(af.record("6SKTGteXbbBs"), model, date)
        for analysis in document["analyses"]:
            analysis["spatial_scope"]["value"] = scope
        return af.upload("6SKTGteXbbBs", document)

    def scopes():
        return {row.spatial_scope for row in AnalysisFeature.query}

    base_study_id = upload("model-a", "2026-01-01T00:00:00Z", "whole_brain")["base_study_id"]

    upload("model-b", "2025-01-01T00:00:00Z", "roi")
    assert scopes() == {"whole_brain"}
    upload("model-c", "2027-01-01T00:00:00Z", "searchlight")
    assert scopes() == {"searchlight"}
    assert AnalysisFeature.query.filter_by(base_study_id=base_study_id).count() == 2


def _split_pair():
    original = fx.table_analysis(
        "tbl1",
        [0, 1],
        "Gain > Neutral",
        [fx.point((1, 2, 3))],
        split={"half": "original", "rule": "sign_of_directional_statistic"},
    )
    inverse = fx.table_analysis(
        "tbl1",
        [2, 3],
        "Neutral > Gain",
        [fx.point((-1, 2, 3))],
        split={
            "half": "inverse",
            "original_analysis": original["key"],
            "rule": "sign_of_directional_statistic",
        },
    )
    return original, inverse


def _upload_split(entries):
    original, inverse = _split_pair()
    document = af.record("ya2RC6UYbibC")
    keys = {"original": original["key"], "inverse": inverse["key"]}
    document["analyses"] = [document["analyses"][0]]
    document["coordinate_sets"] = [
        {**document["coordinate_sets"][0], "local_id": keys["original"]}
    ]
    if len(entries) == 2:
        document["analyses"].append(
            {
                **document["analyses"][0],
                "local_id": "a_inverse",
                "name": fx.extracted("control > schizophrenia, as extracted"),
            }
        )
        document["coordinate_sets"].append(
            {
                **document["coordinate_sets"][0],
                "local_id": keys["inverse"],
                "analyses": ["a_inverse"],
            }
        )
    summary = ingest_upload(
        {"coordinate_parse": fx.parse([original, inverse], pmid="20000009"), "record": document}
    )
    return {
        row.analysis_id: row
        for row in AnalysisFeature.query.filter_by(base_study_id=summary["base_study_id"])
    }


def test_the_inverse_half_of_a_sign_split_takes_its_original_reversed(session):
    rows = sorted(
        _upload_split(["original"]).values(), key=lambda r: r.display_row.display["contrast"]
    )

    assert [r.display_row.display["contrast"] for r in rows] == [
        "control + 0-back > schizophrenia + 2-back",
        "schizophrenia + 2-back > control + 0-back",
    ]
    inverse, original = rows
    assert (inverse.contrast_positive, inverse.contrast_negative) == (
        original.contrast_negative,
        original.contrast_positive,
    )
    assert (inverse.contrast_positive_has_healthy, inverse.contrast_negative_has_patients) == (
        True,
        True,
    )
    assert inverse.contrast_positive_medical_condition_ids is None
    assert inverse.contrast_negative_medical_condition_ids == ["MONDO:0005090"]
    assert (inverse.contrast_positive_facets, inverse.contrast_negative_facets) == (
        ["load:0"],
        ["load:2"],
    )
    # Both sides are task states, which is a kind and so not held.
    assert inverse.contrast_held_facets is None and original.contrast_held_facets is None
    # The direction, in the row and in its key, is the original's inverse; the rest of the key
    # and the kind are the same.
    assert (original.contrast_direction, inverse.contrast_direction) == (
        "patients>controls",
        "controls>patients",
    )
    assert original.contrast_key_ids == [
        "v3|group_by_condition|activation|hedtsk_n_back|active_condition|patients>controls"
    ]
    assert inverse.contrast_key_ids == [
        "v3|group_by_condition|activation|hedtsk_n_back|active_condition|controls>patients"
    ]
    assert inverse.contrast_kind == original.contrast_kind == "group_by_condition"
    # Its cells swap sides: a group's, then a condition's.
    swapped = lambda row: [  # noqa: E731
        (c["sign"], c["level"]) for c in row.display_row.display["contrast_cells"]
    ]
    assert swapped(original) == [
        ("positive", "SZ"),
        ("negative", "NC"),
        ("positive", "2-back"),
        ("negative", "0-back"),
    ]
    assert swapped(inverse) == [
        ("negative", "SZ"),
        ("positive", "NC"),
        ("negative", "2-back"),
        ("positive", "0-back"),
    ]


def test_an_inverse_half_the_record_describes_keeps_its_own_entry(session):
    rows = _upload_split(["original", "inverse"]).values()

    assert sorted(r.display_row.display["name"] for r in rows) == [
        "control > schizophrenia, as extracted",
        "schizophrenia > control",
    ]


def _rows(study_id):
    """``{key: (row name, outcome)}`` for the analyses of ``study_id``; a row name is None
    where the analysis has no row."""
    rows = {}
    for analysis in Analysis.query.filter_by(study_id=study_id):
        feature = AnalysisFeature.query.filter_by(analysis_id=analysis.id).one_or_none()
        name = feature.display_row.display["name"] if feature is not None else None
        rows[analysis.source_id] = (name, analysis.outcome)
    return rows


def test_a_revision_gives_its_replacing_analyses_the_replaced_ones_features_and_outcome(
    session,
):
    body = af.upload_body("y6qgUVcjRYtn")
    parse = body["coordinate_parse"]
    summary = ingest_upload(body)
    common, groups, times = parse["analyses"]
    halves = [
        fx.text_analysis([(0, 5)], "half", [fx.point(xyz)]) for xyz in ((1, 1, 1), (2, 2, 2))
    ]
    revision = fx.parse(
        [*halves, times],
        pmid=af.PMIDS["y6qgUVcjRYtn"],
        revision_of=parse["parse_id"],
        verdicts=[
            fx.verdict(common["key"], "split", [h["key"] for h in halves]),
            fx.verdict(groups["key"], "merge", [times["key"]]),
            fx.verdict(times["key"], "accept", [times["key"]]),
        ],
    )

    ingest_upload({"coordinate_parse": revision})

    common_row = ("Common effective connectivity across participants", "significant_effect")
    assert _rows(summary["study_id"]) == {
        halves[0]["key"]: common_row,
        halves[1]["key"]: common_row,
        # The kept analysis's own entry wins over the one merged into it.
        times["key"]: ("Time differences between follow-up and baseline", "significant_effect"),
    }


def test_a_merge_moves_the_rows_to_the_keeper(session):
    old = af.upload("6SKTGteXbbBs")["base_study_id"]
    moved = {row.analysis_id for row in AnalysisFeature.query.filter_by(base_study_id=old)}
    keeper = BaseStudy(name="the same paper, found again")
    db.session.add(keeper)
    db.session.flush()

    merge_base_study(keeper, db.session.get(BaseStudy, old))
    db.session.flush()

    assert AnalysisFeature.query.filter_by(base_study_id=old).count() == 0
    current = Study.query.filter_by(base_study_id=keeper.id, source=STUDY_SOURCE).one()
    rows = AnalysisFeature.query.filter_by(base_study_id=keeper.id).all()
    assert {row.analysis_id for row in rows} == moved
    assert {row.study_id for row in rows} == {current.id}


def test_the_backfill_rewrites_every_paper_from_its_stored_record(session):
    for name in af.RECORDS:
        af.upload(name)
    written = {row.analysis_id: row.display_row.display for row in AnalysisFeature.query}
    AnalysisFeature.query.delete()
    db.session.commit()

    summary = backfill_analysis_features(batch_size=2)

    assert summary == {"papers": 3, "analyses": 5}
    assert {row.analysis_id: row.display_row.display for row in AnalysisFeature.query} == written


def test_the_contrast_sides_migration_adds_the_side_columns_and_its_downgrade_drops_them(
    session,
):
    af.upload("ya2RC6UYbibC")
    session.commit()
    session.remove()

    def side_columns():
        return {
            c["name"]
            for c in sa.inspect(session.bind).get_columns("analysis_features")
            if c["name"].startswith(("contrast_positive_", "contrast_negative_"))
        }

    try:
        service_migrations.downgrade(PUBLIC_QUERY_REVISION)
        assert side_columns() == set()
        service_migrations.upgrade("heads")
        assert len(side_columns()) == 18
        # Rows written before it are silent on the sides until the backfill.
        assert {row.contrast_positive_has_patients for row in AnalysisFeature.query} == {None}
        session.remove()
    finally:
        service_migrations.upgrade("heads")


def test_the_record_details_migration_adds_their_columns_and_its_downgrade_drops_them(
    session,
):
    af.upload(SOCIAL_ANXIETY)
    session.commit()
    session.remove()

    def columns():
        found = {c["name"] for c in sa.inspect(session.bind).get_columns("analysis_features")}
        return found & {"age_means", "height_threshold", "scanner_text", "anchor_kinds"}

    try:
        service_migrations.downgrade(PUBLIC_QUERY_DATA_SOURCES_REVISION)
        assert columns() == set()
        service_migrations.upgrade("heads")
        assert len(columns()) == 4
        # Rows written before it are silent on them until the backfill.
        assert {row.height_threshold for row in AnalysisFeature.query} == {None}
        session.remove()
    finally:
        service_migrations.upgrade("heads")


#: The head before the contrast-cells migration.
BEFORE_CONTRAST_CELLS_REVISION = "a88cb14fb489"


def test_the_contrast_cells_migration_swaps_the_contrast_columns_and_clears_what_they_meant(
    session,
):
    af.upload("ya2RC6UYbibC")
    session.commit()
    session.remove()
    new = {"contrast_kind", "contrast_direction", "contrast_held_facets"}
    old = {"effect_kind", "contrast_set_ids", "contrast_key_ancestor_ids"}

    def columns():
        found = {c["name"] for c in sa.inspect(session.bind).get_columns("analysis_features")}
        return found & new, found & old

    try:
        service_migrations.downgrade(BEFORE_CONTRAST_CELLS_REVISION)
        assert columns() == (set(), old)
        session.execute(
            sa.text(
                "UPDATE analysis_features SET contrast_key_ids = ARRAY['fam|a|vs:b'],"
                " contrast_positive_facets = ARRAY['a'], effect_kind = 'contrast'"
            )
        )
        session.execute(
            sa.text(
                "INSERT INTO analysis_terms (field, term) VALUES ('contrast_set', 'x#1'),"
                " ('contrast_key', 'fam|a|vs:b'), ('task', 't')"
            )
        )
        session.commit()
        session.remove()
        service_migrations.upgrade("heads")
        assert columns() == (new, set())
        rows = AnalysisFeature.query.all()
        assert rows
        assert {row.contrast_key_ids for row in rows} == {None}
        assert {row.contrast_positive_facets for row in rows} == {None}
        kept = AnalysisTerm.query.filter(AnalysisTerm.term.in_(["t", "x#1"]))
        assert {t.field for t in kept} == {"task"}
        session.remove()
    finally:
        service_migrations.upgrade("heads")


def test_the_migrated_table_matches_the_model(db):
    def in_scope(obj, name, type_, reflected, compare_to):
        if type_ == "table":
            return name in FEATURE_TABLES
        return obj.table.name in FEATURE_TABLES

    with db.engine.connect() as conn:
        context = MigrationContext.configure(
            conn,
            opts={
                "compare_type": True,
                "compare_server_default": True,
                "include_object": in_scope,
            },
        )
        assert compare_metadata(context, db.metadata) == []


def test_the_normalized_search_migration_renames_and_adds_columns_and_its_downgrade_undoes_it(
    session,
):
    af.upload("ya2RC6UYbibC")
    session.commit()
    session.remove()

    def state():
        inspector = sa.inspect(session.bind)
        with session.bind.connect() as conn:
            displays = conn.execute(
                sa.text("SELECT display FROM analysis_feature_displays")
            ).scalars()
            keys = {key for display in displays for key in display} & {
                "diagnosis",
                "medical_condition",
            }
        return (
            {c["name"] for c in inspector.get_columns("analysis_features") if "_" in c["name"]},
            {i["name"] for i in inspector.get_indexes("analysis_features")},
            keys,
        )

    renamed = {f"medical_condition_{suffix}" for suffix in ("ids", "text")}
    added = {
        *(
            f"{field}_{suffix}"
            for field in NORMALIZED_FEATURES
            for suffix in ("ancestor_ids", "unmapped")
        ),
        "contrast_key_ids",
        "task_family_ids",
        "medical_condition_role_ids",
        "name_text",
        "mapping_tools",
    }
    try:
        service_migrations.downgrade(PUBLICATION_REVISION)
        columns, indexes, keys = state()
        assert {f"diagnosis_{suffix}" for suffix in ("ids", "labels", "text")} <= columns
        assert not renamed & columns and not added & columns
        assert "contrast_set_text" in columns
        assert "analysis_terms" not in sa.inspect(session.bind).get_table_names()
        assert {
            "ix_analysis_features__diagnosis_ids",
            "ix_analysis_features__diagnosis_text_trgm",
        } <= indexes
        assert keys == {"diagnosis"}

        service_migrations.upgrade("heads")
        columns, indexes, keys = state()
        assert renamed <= columns and added <= columns
        carried = [
            (row.medical_condition_ancestor_ids == row.medical_condition_ids, row.task_unmapped)
            for row in AnalysisFeature.query
        ]
        assert carried == [(True, False), (True, False)]
        session.remove()
        assert "contrast_set_text" not in columns
        assert "analysis_terms" in sa.inspect(session.bind).get_table_names()
        assert not any(column.startswith("diagnosis") for column in columns)
        assert {
            "ix_analysis_features__medical_condition_ids",
            "ix_analysis_features__medical_condition_text_trgm",
        } <= indexes
        assert keys == {"medical_condition"}
    finally:
        service_migrations.upgrade("heads")
    ids = {tuple(row.medical_condition_ids or ()) for row in AnalysisFeature.query}
    assert ids == {("MONDO:0005090",), ("MONDO:0005090", "MONDO:0004985")}


def test_the_rows_of_an_analysis_come_back_to_one_on_downgrade_and_to_the_empty_id_on_upgrade(
    session,
):
    af.upload(FACE_TASKS)
    session.commit()
    session.remove()

    try:
        service_migrations.downgrade(BEFORE_CONTRAST_CELLS_REVISION)
        columns = {c["name"] for c in sa.inspect(session.bind).get_columns("analysis_features")}
        assert "record_analysis_id" not in columns
        # The analysis three record analyses list is down to one row, and its display with it.
        assert session.execute(sa.text("SELECT count(*) FROM analysis_features")).scalar() == 2
        assert (
            session.execute(sa.text("SELECT count(*) FROM analysis_feature_displays")).scalar()
            == 2
        )
        session.remove()
        service_migrations.upgrade("heads")
        assert {row.record_analysis_id for row in AnalysisFeature.query} == {""}
        assert db.session.query(AnalysisFeature.analysis_id).count() == 2
        session.remove()
    finally:
        service_migrations.upgrade("heads")
