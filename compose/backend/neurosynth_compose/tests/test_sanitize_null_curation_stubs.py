import copy
import json
from datetime import datetime, timezone
from pathlib import Path

import pytest
from click.testing import CliRunner

from neurosynth_compose import cli
from neurosynth_compose.models.analysis import Project
from neurosynth_compose.scripts.sanitize_null_curation_stubs import (
    CLEANED,
    MISSING,
    REFUSED,
    TARGET_PROJECT_IDS,
    UNCHANGED,
    sanitize_null_curation_stubs,
)

PROVENANCE = json.loads(
    (Path(__file__).parent / "data" / "project_provenance_curated.json").read_text()
)
TARGET = TARGET_PROJECT_IDS[0]
DECOY = "decoyNullStub"
EDITED_AT = datetime(2026, 1, 2, 3, 4, 5, tzinfo=timezone.utc)


def _with_nulls():
    provenance = copy.deepcopy(PROVENANCE)
    first, second = provenance["curationMetadata"]["columns"]
    first["stubStudies"] = [None, *first["stubStudies"]]
    a, b, c = second["stubStudies"]
    second["stubStudies"] = [a, None, b, c, None]
    return provenance


def _add(session, project_id, provenance, **kwargs):
    session.add(Project(id=project_id, name=project_id, provenance=provenance, **kwargs))
    session.commit()


def _read(session, project_id):
    session.expire_all()
    return session.get(Project, project_id)


def _run(project_ids=None, dry_run=True):
    return {
        outcome.project_id: outcome
        for outcome in sanitize_null_curation_stubs(project_ids, dry_run=dry_run)
    }


def test_dry_run_reports_the_nulls_and_changes_nothing(session):
    provenance = _with_nulls()
    _add(session, TARGET, provenance)

    outcome = _run([TARGET])[TARGET]

    assert outcome.status == CLEANED
    assert [(r.column_name, r.count) for r in outcome.removed] == [
        ("not included", 1),
        ("included", 2),
    ]
    assert _read(session, TARGET).provenance == provenance


def test_execute_removes_only_the_nulls(session):
    _add(session, TARGET, _with_nulls())

    outcome = _run([TARGET], dry_run=False)[TARGET]

    assert outcome.status == CLEANED
    assert _read(session, TARGET).provenance == PROVENANCE


def test_execute_leaves_other_projects_alone_even_if_they_hold_nulls(session):
    _add(session, TARGET, _with_nulls())
    decoy_provenance = _with_nulls()
    _add(session, DECOY, decoy_provenance)

    _run([TARGET], dry_run=False)
    _run(dry_run=False)

    assert _read(session, DECOY).provenance == decoy_provenance


def test_execute_does_not_bump_updated_at(session):
    _add(session, TARGET, _with_nulls(), updated_at=EDITED_AT)

    _run([TARGET], dry_run=False)

    assert _read(session, TARGET).updated_at == EDITED_AT


def test_a_clean_project_is_unchanged(session):
    _add(session, TARGET, PROVENANCE, updated_at=EDITED_AT)

    outcome = _run([TARGET], dry_run=False)[TARGET]

    assert (outcome.status, outcome.removed) == (UNCHANGED, ())
    assert _read(session, TARGET).provenance == PROVENANCE
    assert _read(session, TARGET).updated_at == EDITED_AT


def test_a_second_execute_finds_nothing_to_do(session):
    _add(session, TARGET, _with_nulls())

    _run([TARGET], dry_run=False)
    outcome = _run([TARGET], dry_run=False)[TARGET]

    assert outcome.status == UNCHANGED


@pytest.mark.parametrize("project_provenance", [None, {}, {"curationMetadata": None}])
def test_a_project_without_curation_columns_is_unchanged(session, project_provenance):
    _add(session, TARGET, project_provenance)

    outcome = _run([TARGET], dry_run=False)[TARGET]

    assert outcome.status == UNCHANGED
    assert _read(session, TARGET).provenance == project_provenance


def test_a_stub_that_is_neither_null_nor_an_object_is_refused(session):
    provenance = _with_nulls()
    provenance["curationMetadata"]["columns"][1]["stubStudies"].append("not a stub")
    _add(session, TARGET, provenance)

    outcome = _run([TARGET], dry_run=False)[TARGET]

    assert outcome.status == REFUSED
    assert "not a stub" in outcome.refusal
    assert _read(session, TARGET).provenance == provenance


def test_a_null_column_is_refused_because_dropping_it_moves_the_included_column(session):
    provenance = _with_nulls()
    provenance["curationMetadata"]["columns"].append(None)
    _add(session, TARGET, provenance)

    outcome = _run([TARGET], dry_run=False)[TARGET]

    assert outcome.status == REFUSED
    assert "column" in outcome.refusal
    assert _read(session, TARGET).provenance == provenance


def test_a_refused_project_does_not_stop_the_others(session):
    refused_id, cleaned_id = TARGET_PROJECT_IDS[:2]
    refused = _with_nulls()
    refused["curationMetadata"]["columns"][0]["stubStudies"].append(7)
    _add(session, refused_id, refused)
    _add(session, cleaned_id, _with_nulls())

    outcomes = _run([refused_id, cleaned_id], dry_run=False)

    assert outcomes[refused_id].status == REFUSED
    assert outcomes[cleaned_id].status == CLEANED
    assert _read(session, refused_id).provenance == refused
    assert _read(session, cleaned_id).provenance == PROVENANCE


def test_a_project_id_that_does_not_exist_is_reported_missing(session):
    assert _run([TARGET])[TARGET].status == MISSING


def test_an_id_outside_the_target_list_raises_before_touching_anything(session):
    decoy_provenance = _with_nulls()
    _add(session, DECOY, decoy_provenance)
    _add(session, TARGET, _with_nulls())

    with pytest.raises(ValueError, match=DECOY):
        _run([TARGET, DECOY], dry_run=False)

    assert _read(session, DECOY).provenance == decoy_provenance
    assert _read(session, TARGET).provenance == _with_nulls()


def test_the_target_list_is_the_six_reported_projects():
    assert set(TARGET_PROJECT_IDS) == {
        "LKE365EqpCTV",
        "QzbJS5ZemKbE",
        "46sNxhXPxaMv",
        "4r6UhrNzbUa5",
        "awUvTZYkyGth",
        "tRWT6py8nNAz",
    }


@pytest.fixture
def in_process(monkeypatch):
    monkeypatch.setattr(cli, "_run_with_runtime", lambda callback: callback(None, None))


def test_cli_dry_run_prints_the_plan_and_changes_nothing(session, in_process):
    provenance = _with_nulls()
    _add(session, TARGET, provenance)

    result = CliRunner().invoke(cli.main, ["sanitize-null-curation-stubs"])

    assert f"would clean {TARGET}: removed 3 null stub(s)" in result.output
    assert f"missing {TARGET_PROJECT_IDS[1]}" in result.output
    assert _read(session, TARGET).provenance == provenance


def test_cli_execute_cleans_and_reports_missing_projects_with_a_failing_exit(
    session, in_process
):
    _add(session, TARGET, _with_nulls())

    result = CliRunner().invoke(cli.main, ["sanitize-null-curation-stubs", "--execute"])

    assert f"cleaned {TARGET}: removed 3 null stub(s)" in result.output
    assert _read(session, TARGET).provenance == PROVENANCE
    assert result.exit_code == 1


def test_cli_exits_zero_when_every_target_is_cleaned(session, in_process):
    for project_id in TARGET_PROJECT_IDS:
        _add(session, project_id, _with_nulls())

    result = CliRunner().invoke(cli.main, ["sanitize-null-curation-stubs", "--execute"])

    assert result.exit_code == 0, result.output
