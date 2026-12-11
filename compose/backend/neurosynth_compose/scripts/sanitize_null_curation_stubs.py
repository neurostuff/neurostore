import copy
from dataclasses import dataclass

from sqlalchemy import select, update

from neurosynth_compose.database import db
from neurosynth_compose.models.analysis import Project

CLEANED = "cleaned"
UNCHANGED = "unchanged"
MISSING = "missing"
REFUSED = "refused"
FAILED = "failed"

# https://github.com/neurostuff/neurostore/issues/2029
TARGET_PROJECT_IDS = (
    "LKE365EqpCTV",
    "QzbJS5ZemKbE",
    "46sNxhXPxaMv",
    "4r6UhrNzbUa5",
    "awUvTZYkyGth",
    "tRWT6py8nNAz",
)


@dataclass(frozen=True)
class ColumnRemoval:
    column_id: str
    column_name: str
    count: int


@dataclass(frozen=True)
class ProjectOutcome:
    project_id: str
    status: str
    removed: tuple[ColumnRemoval, ...] = ()
    reason: str | None = None


class _Refusal(Exception):
    pass


def _shown(value):
    text = repr(value)
    return text if len(text) <= 60 else text[:57] + "..."


def _strip_null_stubs(provenance):
    curation = provenance.get("curationMetadata") if isinstance(provenance, dict) else None
    columns = curation.get("columns") if isinstance(curation, dict) else None
    if not isinstance(columns, list):
        return provenance, ()
    if not any(
        isinstance(column, dict)
        and isinstance(column.get("stubStudies"), list)
        and any(stub is None for stub in column["stubStudies"])
        for column in columns
    ):
        return provenance, ()

    cleaned = copy.deepcopy(provenance)
    removals = []
    for index, column in enumerate(cleaned["curationMetadata"]["columns"]):
        if not isinstance(column, dict):
            raise _Refusal(
                f"column {index} is {_shown(column)}, not an object; "
                "removing it could change which column holds the included studies"
            )
        stubs = column.get("stubStudies")
        if not isinstance(stubs, list):
            continue
        for stub in stubs:
            if stub is not None and not isinstance(stub, dict):
                raise _Refusal(
                    f"column {index} ({column.get('name')}) holds {_shown(stub)}, "
                    "which is neither null nor a stub object"
                )
        kept = [stub for stub in stubs if stub is not None]
        if len(kept) != len(stubs):
            column["stubStudies"] = kept
            removals.append(
                ColumnRemoval(column.get("id"), column.get("name"), len(stubs) - len(kept))
            )
    return cleaned, tuple(removals)


def _sanitize_project(project_id, dry_run):
    project = db.session.execute(
        select(Project).where(Project.id == project_id).with_for_update()
    ).scalar_one_or_none()
    if project is None:
        db.session.rollback()
        return ProjectOutcome(project_id, MISSING)

    try:
        cleaned, removed = _strip_null_stubs(project.provenance)
    except _Refusal as refusal:
        db.session.rollback()
        return ProjectOutcome(project_id, REFUSED, reason=str(refusal))

    if not removed:
        db.session.rollback()
        return ProjectOutcome(project_id, UNCHANGED)

    try:
        db.session.execute(
            update(Project)
            .where(Project.id == project_id)
            .values(provenance=cleaned, updated_at=Project.updated_at)
        )
        if dry_run:
            db.session.rollback()
        else:
            db.session.commit()
    except Exception as error:
        db.session.rollback()
        return ProjectOutcome(
            project_id, FAILED, reason=f"{type(error).__name__}: {error}"
        )
    return ProjectOutcome(project_id, CLEANED, removed=removed)


def sanitize_null_curation_stubs(project_ids=None, *, dry_run=True):
    """Return an iterator of each project's outcome, run in its own transaction as it is
    reached and rolled back on a dry run.

    ``project_ids`` defaults to ``TARGET_PROJECT_IDS`` and may only narrow it: an id outside
    that list raises ``ValueError`` from this call, before any project is read.
    """
    requested = tuple(
        dict.fromkeys(TARGET_PROJECT_IDS if project_ids is None else project_ids)
    )
    outside = [project_id for project_id in requested if project_id not in TARGET_PROJECT_IDS]
    if outside:
        raise ValueError(
            "project id(s) outside the target list: " + ", ".join(outside)
        )
    return (_sanitize_project(project_id, dry_run) for project_id in requested)
