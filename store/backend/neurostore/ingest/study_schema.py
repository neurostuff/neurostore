"""Ingest study_schema artifacts: coordinate parses, their revisions, and extraction records.

One writer for what the pipeline hands neurostore, taking four kinds of upload:

    parse              a CoordinateParse alone: the skeleton, no record
    parse_and_record   a CoordinateParse and the extraction record read from it
    record             a record alone, attached to a parse stored earlier
    revision           pondie's revised CoordinateParse (``revision_of`` set), with or
                       without its record

The shapes are study_schema's (neuroimaging-paper-parse and neuroimaging-study-extraction),
validated against the JSON Schema that package ships. Analyses are keyed by the parse's
content keys (``ParsedAnalysis.key``: the analysis's name, space and points), stored as
``Analysis.source_id``, so the same analysis read from another table or sentence is the
same analysis, and a renamed one or one with a changed point is a new one.

Each base study has one pipeline-owned Study (``source = STUDY_SOURCE``) holding the
current parse version; ``Study.source_id`` is that parse's ``parse_id``. When a new
version drops a key, the analysis under it moves -- ids, points and payloads intact -- to a
non-public history Study for the version it came from (``source = HISTORY_SOURCE``,
``source_id`` = the old ``parse_id``), so it is kept but never selected for a studyset.
Every parse uploaded is also kept whole as a PipelineStudyResult of the PARSE_PIPELINE
pipeline.

Claims (field_claims) hang off StudyEntity rows identified by ``entity_hash``
(``study_entity_hash``); for an analysis or coordinate set the hash covers its content key,
once a stored parse holds that key. An analysis a new version extracts unchanged keeps its
key and its claims untouched; one it drops keeps its claims on its history analysis
(``orphaned_claims``). A revision's replacing verdicts copy the claims, evidence and
runs on the old entity to each replacement, each copy naming its origin in ``carried_from``.
Record keys that are positional rather than content keys, or that no stored parse holds,
are set aside (the record summary's ``parked`` and ``claims.parked_entities``), never made
entities. A positional key stays set aside until a record names it by content; a key no
parse held is resolved when a later parse holds it: each stored record naming it has its
claims re-ingested onto the new entity (the parse upload's ``set_aside_resolved``).

Every upload leaves its base study owned by no one and public (the summary's
``took_ownership_from`` names a previous owner), and one naming a base study merged since
lands on the one that superseded it (``merged_from``). A parsed paper sets the paper's
licence and replaces its pipeline links when it lists them; ``text``, whose sha256 must be
the parsed paper's ``text_sha256``, is kept as one of the paper's full texts with its
copy's licence (docs/adr/0017-paper-links-and-licences.md).

Every result an upload writes carries the caller's ``run_id``. Replaying a run (same
run_id, same documents) returns the same results and adds none; the same run_id with a
different document for the paper (for a record, the paper and the parse it read) is
refused (RUN_ID_REUSED).

A record's config is keyed on what made it. ``pipeline.runs`` names the runs behind the
record (its record run, and the evidence and normalize runs that filled it in); their
config holds them, so uploads made by the same runs share one config and a run of another
model, adapter, prompt or fit gets another (docs/adr/0018-record-config-names-its-runs.md).
A record result is one per config, paper and parse read (its ``parse_id``), with one
analysis result per entry: a newer record of another parse is stored beside it, and the
paper's current record (``current_record_results``) is the one that writes conditions
and outcomes (docs/adr/0023-a-record-is-kept-per-parse-it-read.md).

Only a new parse supersedes the current one: re-uploading a stored, non-current parse is
refused (NOT_CURRENT), and so is a revision of a parse that is not current, unless the
current parse descends from the one it revises and the revision's header inputs name the
current parse as one it read (a review of a pipeline's revision, exported as a revision of
the original). A record that read an older parse reports the keys that resolve to
history as ``superseded`` (a FAILURE row), and its claims are carried through the revisions
since. A revision uploaded after the record gives its replacements the record's conditions
and outcomes the same way (``record_applied``), and their feature rows follow the record's
entries through the revision too. The sign of a contrast lives on its condition weights:
the inverse half of a sign split gets its original half's conditions, negated.
"""

import hashlib
import logging
import re
from collections import Counter
from datetime import datetime, timezone
from urllib.parse import urlsplit

import sqlalchemy as sa
from sqlalchemy.exc import IntegrityError
from study_schema.jsonschema import load as load_json_schema
from study_schema.models.paper_parse import CorrectionKind
from study_schema.statistics import point_side

from neurostore.base_studies import (
    article_identifiers,
    attach_identifiers,
    held_by,
    lock_identifiers,
    resolve,
    settle_publication_status,
    supersession_chain,
)
from neurostore.coordinate_spaces import normalize_space
from neurostore.database import db
from neurostore.exceptions.factories import create_unprocessable_error, make_field_error
from neurostore.exceptions.utils.error_helpers import (
    abort_not_found,
    abort_unprocessable,
    abort_validation,
)
from neurostore.exceptions.utils.errors import ErrorDetail
from neurostore.ingest.analysis_features import (
    NO_RECORD,
    current_record_results,
    latest_records,
    sync_analysis_features,
)
from neurostore.ingest.study_entities import (
    CONTENT_KEYED_CLASSES,
    stable_id_problems,
    sync_record_entities,
)
from neurostore.models.data import (
    HISTORY_SOURCE,
    PARSE_PIPELINE,
    PIPELINE_STUDY_SOURCES,
    STUDY_SOURCE,
    generate_id,
    study_entity_hash,
)
from neurostore.models import (
    Analysis,
    AnalysisConditions,
    BaseStudy,
    BaseStudyLink,
    Condition,
    ExtractionEntityLink,
    FieldClaim,
    FieldClaimEvidence,
    FieldClaimRun,
    Pipeline,
    PipelineAnalysisResult,
    PipelineConfig,
    PipelineStudyResult,
    Point,
    PointValue,
    Study,
    StudyEntity,
    Table,
)
from neurostore import authors, corresponding_authors
from neurostore.models.fulltext import find_or_add_fulltext
from neurostore.services import journals
from neurostore.services.base_study_metadata_enrichment import (
    enqueue_base_study_metadata_updates,
)
from neurostore.services.has_media_flags import recompute_media_flags
from neurostore.stored_parses import (
    REPLACING,
    replaced_by as _replaced_by,
    revisions_between,
    stored_parse,
    stored_parse_result,
)
from neurostore.study_schema_tools import (
    CHILD_LISTS,
    DECLARED_KEYS,
    canonical,
    class_of,
    expected_key,
    extracted_value,
    is_extracted,
    record_analysis_keys,
    record_analysis_links,
    refs,
    reported_value,
    schema_errors,
    sha256_of,
    split_of,
    version_mismatch,
)

DEFAULT_RECORD_PIPELINE = "pondie"

# Every analysis of a parse is stored whatever its role (result, anchor, localization,
# reference, other), in Analysis.role; a studyset release exports only results.

# Roles whose analyses have an outcome: only a result was tested in the study. A pipeline
# analysis with no role is not one: role is required, so a missing one is an unclassified
# set, never a result.
OUTCOME_ROLES = {"result"}
OUTCOME_WITHHELD_REASON = (
    "the record reports an outcome for a coordinate set that is not a result; it is kept "
    "as a claim and applied if the set's role becomes result"
)

# Analysis fields the skeleton keeps as columns or points rather than in metadata.
_ANALYSIS_COLUMNS = {"key", "name", "description", "points", "role", "from_prior_study"}

SUPERSEDED_REASON = (
    "the record read an older parse; a revision since replaced this key, and its claims "
    "are carried to replaced_by"
)
DROPPED_REASON = "the record read an older parse that held this key; the current one does not"

# A content key is ``analysis#`` and 16 hex digits of its name, space and points' hash
# (study_schema.keys). pondie records still carry positional ``<table_id>#<ordinal>`` /
# ``text#<N>`` keys until pondie moves to content keys; those are held, never minted into
# entities, since an ordinal re-addresses claims.
_CONTENT_KEY = re.compile(r"analysis#[0-9a-f]{16}")
POSITIONAL_KEY_REASON = (
    "positional key: claims are keyed only by content keys (study_schema.keys), "
    "which pondie records carry once they are migrated"
)
UNKNOWN_KEY_REASON = "no stored parse of this paper holds the key, so no analysis has it"

# Why a superseded analysis's claims stayed on it (``skeleton.orphaned_claims[].reason``).
NO_SUCCESSOR = "no_successor"
NOT_CARRIED = "not_carried"
ORPHAN_REASONS = (NO_SUCCESSOR, NOT_CARRIED)

# Why a record analysis's cells set no conditions (``record.condition_conflicts``).
BOTH_DIRECTIONS = "both_directions"
SHARED_NAME = "shared_name"

_MAX_REPORTED_ERRORS = 20

# The stages a record's runs come from, in the order they ran; a record has a record run.
RUN_STAGES = ("record", "evidence", "normalize")
RUN_KINDS = ("model", "migration")
# Each run's fields: required ones, and the rest (a string or null). ``fit`` is the
# fingerprint of the fitted normalization model a normalize run assigned with.
RUN_REQUIRED = ("run_id", "stage", "source", "created_at")
RUN_OPTIONAL = (
    "kind",
    "pipeline",
    "version",
    "model",
    "adapter",
    "prompt_version",
    "schema_version",
    "code_commit",
    "machine",
    "fit",
)

logger = logging.getLogger(__name__)


def is_content_key(key):
    return bool(key) and _CONTENT_KEY.fullmatch(key) is not None


def ingest_upload(body, user=None, settings=None):
    """Store one upload; return a summary of what changed. Does not commit.

    ``settings`` reach OpenAlex and NLM the first time a journal is seen."""
    parse = body.get("coordinate_parse")
    record = body.get("record")
    parsed_paper = body.get("parsed_paper")
    if parse is None and record is None:
        abort_validation("An upload needs a coordinate_parse, a record, or both.")

    for name, document in (
        ("coordinate-parse", parse),
        ("extraction-record", record),
        ("parsed-paper", parsed_paper),
    ):
        if document is not None:
            _validate(name, document)
    if parse is not None:
        _check_keys(parse)
    if parsed_paper is not None:
        _check_links(parsed_paper)
    runs = (body.get("pipeline") or {}).get("runs")
    if runs is not None:
        runs = _check_runs(runs)
    text = body.get("text")
    if text is not None:
        _check_text(text, parsed_paper)

    if parse is not None and parse.get("revision_of"):
        kind = "revision"
    elif parse is not None:
        kind = "parse_and_record" if record is not None else "parse"
    else:
        kind = "record"

    parse_id = parse["parse_id"] if parse is not None else body.get("parse_id")
    if record is not None and not parse_id:
        abort_validation(
            "A record uploaded alone must name the parse it read.",
            [make_field_error("parse_id", None, code="MISSING")],
        )
    if parse is not None and body.get("parse_id") not in (None, parse_id):
        abort_validation(
            "parse_id names a different parse from the one uploaded.",
            [make_field_error("parse_id", body.get("parse_id"), code="MISMATCH")],
        )

    base_study, merged_from = _resolve_base_study(
        body, parse, parsed_paper, create=parse is not None
    )
    # Serialize uploads for one paper: version changes read, then move, its analyses.
    db.session.execute(
        sa.select(BaseStudy.id).where(BaseStudy.id == base_study.id).with_for_update()
    )
    _check_entity_hashes(base_study)
    if record is not None:
        _check_stable_ids(base_study, record)

    summary = {
        "kind": kind,
        "base_study_id": base_study.id,
        "parse_id": parse_id,
    }
    if merged_from:
        summary["merged_from"] = merged_from
    previous_owner = _take_ownership(base_study)
    if previous_owner is not None:
        summary["took_ownership_from"] = previous_owner
    _set_retraction(base_study, parsed_paper)
    _set_journal(base_study, parsed_paper, settings)
    listed = authors.store_authors(base_study.id, parsed_paper)
    corresponding_authors.add_emails(base_study.id, authors.correspondence(parsed_paper), listed)
    if parsed_paper is not None:
        base_study.license = parsed_paper["bibliography"]["license"]["license_id"]
        _store_links(base_study, parsed_paper)
    if text is not None:
        _store_text(base_study, parsed_paper, text)
    study = _current_study(base_study)
    current_parse_id = study.source_id if study is not None else None

    if (
        parse is not None
        and current_parse_id not in (None, parse_id)
        and _stored_parse(base_study, parse_id) is not None
    ):
        # Only a new parse supersedes the current one; replaying an older one would undo
        # the revisions made since.
        abort_unprocessable(
            "This parse is stored and is no longer the paper's current parse.",
            [
                make_field_error(
                    "coordinate_parse/parse_id",
                    {"parse_id": parse_id, "current": current_parse_id},
                    code="NOT_CURRENT",
                )
            ],
        )

    provenance = {}
    if parse is not None:
        study = study or _create_study(base_study, parsed_paper, user)
        held_before = _held_keys(base_study)
        provenance["parse"] = _store_parse(base_study, parse, body.get("run_id"))
        summary["skeleton"] = _apply_parse(study, parse, parsed_paper, user)
        if kind == "revision":
            summary["carried"] = _carry_claims(base_study, study, parse)
        db.session.flush()
        summary["set_aside_resolved"] = _resolve_set_aside(
            base_study, {a["key"] for a in parse["analyses"]} - held_before
        )
        if record is None:
            applied = _apply_current_record(base_study, study, user)
            if applied is not None:
                summary["record_applied"] = applied

    if record is not None:
        stored_parse = _stored_parse(base_study, parse_id)
        if stored_parse is None:
            abort_unprocessable(
                "A record attaches to a stored parse; this one is not stored for the paper.",
                [make_field_error("parse_id", parse_id, code="UNKNOWN_PARSE")],
            )
        summary["record"], provenance["record"] = _ingest_record(
            base_study,
            study,
            record,
            stored_parse,
            body.get("pipeline") or {},
            user,
            body.get("run_id"),
            runs,
        )

    if study is not None:
        summary["study_id"] = study.id
        db.session.flush()
        sync_analysis_features(base_study.id, study.id)
    db.session.flush()
    summary["provenance"] = {name: _provenance(result) for name, result in provenance.items()}
    recompute_media_flags([base_study.id])
    return summary


def _take_ownership(base_study):
    """Leave ``base_study`` owned by no one and public, as every base study the pipeline
    uploads is; return the user who owned it, or None. Its users' studies keep theirs."""
    previous_owner = base_study.user_id
    base_study.user_id = None
    base_study.public = True
    return previous_owner


def _store_text(base_study, parsed_paper, text):
    """Keep ``text`` as one of the paper's full texts, with the source, copy and copy
    licence of this upload's parsed paper."""
    fulltext = find_or_add_fulltext(db.session, base_study.id, parsed_paper, text)
    fulltext.source = parsed_paper["source"]
    fulltext.text_copy = parsed_paper["text_copy"]
    fulltext.license = parsed_paper["text_copy"]["license"]["license_id"]
    db.session.flush()


def _store_links(base_study, parsed_paper):
    """Replace the paper's pipeline links with the parsed paper's, when it lists them.

    A link a user gave stays theirs; the pipeline only says whether it holds NIfTI."""
    links = parsed_paper.get("links")
    if links is None:
        return
    db.session.execute(
        sa.delete(BaseStudyLink).where(
            BaseStudyLink.base_study_id == base_study.id, BaseStudyLink.source == "pipeline"
        )
    )
    user_links = {
        link.url: link
        for link in db.session.scalars(
            sa.select(BaseStudyLink).where(BaseStudyLink.base_study_id == base_study.id)
        )
    }
    seen = set()
    for link in links:
        url, has_nifti = link["url"], link.get("has_nifti")
        if url in seen:
            continue
        seen.add(url)
        if url in user_links:
            if has_nifti is not None:
                user_links[url].has_nifti = has_nifti
            continue
        db.session.add(BaseStudyLink.of(base_study.id, url, "pipeline", has_nifti))
    db.session.flush()


def _check_entity_hashes(base_study):
    """Refuse an upload while the paper's entities are hashed under an older
    ENTITY_HASH_VERSION: every lookup would miss, and each entity would get a second row.

    The Study entity's hash depends on nothing but the version, so it is the one checked
    (as `sync_record_entities` does). `rehash_entities` brings the paper current.
    """
    stale = StudyEntity.query.filter(
        StudyEntity.base_study_id == base_study.id,
        StudyEntity.entity_class == "Study",
        StudyEntity.entity_hash != study_entity_hash(base_study.id, "Study", ""),
    ).first()
    if stale is not None:
        abort_unprocessable(
            "This paper's entities are hashed under an older version; rehash them first.",
            [make_field_error("base_study_id", base_study.id, code="STALE_ENTITY_HASHES")],
        )


def _check_stable_ids(base_study, record):
    """Refuse a record whose stable_ids repeat or name an entity of another paper or class."""
    problems = stable_id_problems(base_study.id, record)
    if problems:
        abort_unprocessable(
            "Each stable_id names one entity of the paper, of the item's class.",
            [
                ErrorDetail(
                    field=f"record/{path}/stable_id" if path else "record/stable_id",
                    code=code,
                    message=message,
                )
                for path, code, message in problems
            ],
        )


# ---------------------------------------------------------------------------
# validation
# ---------------------------------------------------------------------------


def _validate(name, document):
    errors = schema_errors(name, document)
    if errors:
        abort_unprocessable(
            f"The {name} does not validate against study_schema.",
            [
                make_field_error(
                    f"{name}/" + "/".join(str(p) for p in error.path),
                    error.message,
                    code="SCHEMA",
                )
                for error in errors[:_MAX_REPORTED_ERRORS]
            ],
        )
    mismatch = version_mismatch(name, document)
    if mismatch:
        abort_unprocessable(
            f"The {name} is not at the schema version this server takes.",
            [
                make_field_error(
                    f"{name}/header/schema_version",
                    {"schema_version": mismatch[0], "pinned": mismatch[1]},
                    code="SCHEMA_VERSION",
                )
            ],
        )


def _check_text(text, parsed_paper):
    """A text comes with the parsed paper whose text_sha256 it hashes to."""
    if parsed_paper is None:
        abort_unprocessable(
            "A text needs the parsed paper it is the text of.",
            [make_field_error("text", None, code="TEXT_MISMATCH")],
        )
    digest = hashlib.sha256(text.encode("utf-8")).hexdigest()
    if digest != parsed_paper["text_sha256"]:
        abort_unprocessable(
            "The text is not the one the parsed paper read.",
            [
                make_field_error(
                    "text",
                    {"sha256": digest, "text_sha256": parsed_paper["text_sha256"]},
                    code="TEXT_MISMATCH",
                )
            ],
        )


def _check_links(parsed_paper):
    """Every link names an http(s) host."""
    errors = []
    for index, link in enumerate(parsed_paper.get("links") or []):
        parts = urlsplit(link["url"])
        if parts.scheme not in ("http", "https") or not parts.hostname:
            errors.append(
                make_field_error(f"parsed-paper/links/{index}/url", link["url"], code="SCHEMA")
            )
    if errors:
        abort_unprocessable(
            "A link is an http(s) URL with a host.", errors[:_MAX_REPORTED_ERRORS]
        )


def _check_runs(runs):
    """Return ``runs`` with every field present, in stage order; refuse a malformed one."""
    field = "pipeline/runs"
    if not isinstance(runs, list) or not runs:
        abort_unprocessable(
            "pipeline.runs is a non-empty list of runs.",
            [make_field_error(field, runs, code="SCHEMA")],
        )
    errors, seen, run_ids = [], {}, set()
    for index, run in enumerate(runs):
        at = f"{field}/{index}"
        if not isinstance(run, dict):
            errors.append(make_field_error(at, run, code="SCHEMA"))
            continue
        for name in sorted(set(run) - set(RUN_REQUIRED) - set(RUN_OPTIONAL)):
            errors.append(make_field_error(f"{at}/{name}", run[name], code="SCHEMA"))
        for name in RUN_REQUIRED:
            value = run.get(name)
            if not isinstance(value, str) or not value:
                errors.append(make_field_error(f"{at}/{name}", value, code="SCHEMA"))
        for name in RUN_OPTIONAL:
            value = run.get(name)
            if value is not None and not isinstance(value, str):
                errors.append(make_field_error(f"{at}/{name}", value, code="SCHEMA"))
        stage = run.get("stage")
        if isinstance(stage, str) and stage and stage not in RUN_STAGES:
            errors.append(
                make_field_error(f"{at}/stage", stage, list(RUN_STAGES), code="SCHEMA")
            )
        kind = run.get("kind")
        if isinstance(kind, str) and kind not in RUN_KINDS:
            errors.append(make_field_error(f"{at}/kind", kind, list(RUN_KINDS), code="SCHEMA"))
        created_at = run.get("created_at")
        if isinstance(created_at, str) and created_at and not _is_timestamp(created_at):
            errors.append(make_field_error(f"{at}/created_at", created_at, code="SCHEMA"))
        if stage in seen:
            errors.append(make_field_error(f"{at}/stage", stage, code="DUPLICATE_STAGE"))
        seen.setdefault(stage, index)
        if run.get("run_id") in run_ids:
            errors.append(
                make_field_error(f"{at}/run_id", run["run_id"], code="DUPLICATE_RUN_ID")
            )
        run_ids.add(run.get("run_id"))
    if not errors and "record" not in seen:
        errors.append(make_field_error(field, sorted(seen), ["record"], code="SCHEMA"))
    if errors:
        abort_unprocessable(
            "Each run names its run_id, stage, source and created_at; no stage or run_id "
            "is named twice, and a record has a record run.",
            errors[:_MAX_REPORTED_ERRORS],
        )
    return sorted(
        ({name: run.get(name) for name in RUN_REQUIRED + RUN_OPTIONAL} for run in runs),
        key=lambda run: RUN_STAGES.index(run["stage"]),
    )


def _is_timestamp(value):
    try:
        datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return False
    return True


def _check_run_ids(runs):
    """Refuse a run whose run_id a stored config holds with other fields."""
    for index, run in enumerate(runs):
        held = PipelineConfig.query.filter(
            PipelineConfig.config_args["runs"].contains([{"run_id": run["run_id"]}])
        )
        for config in held:
            stored = next(
                r for r in config.config_args["runs"] if r["run_id"] == run["run_id"]
            )
            if stored != run:
                abort_unprocessable(
                    "This run_id names a stored run with other fields.",
                    [
                        make_field_error(
                            f"pipeline/runs/{index}",
                            {"run": run, "stored": stored},
                            code="RUN_CONFLICT",
                        )
                    ],
                )


def _check_keys(parse):
    """Every key is the one its name, space and points give, and no two analyses share one."""
    errors, seen = [], set()
    for index, analysis in enumerate(parse["analyses"]):
        expected = expected_key(analysis)
        if analysis["key"] != expected:
            errors.append(
                make_field_error(
                    f"coordinate_parse/analyses/{index}/key",
                    {"key": analysis["key"], "expected": expected},
                    code="KEY_MISMATCH",
                )
            )
        if analysis["key"] in seen:
            errors.append(
                make_field_error(
                    f"coordinate_parse/analyses/{index}/key",
                    analysis["key"],
                    code="DUPLICATE_KEY",
                )
            )
        seen.add(analysis["key"])
    if errors:
        abort_unprocessable(
            "Analysis keys must be derived from their name, space and points.",
            errors[:_MAX_REPORTED_ERRORS],
        )


def _check_verdicts(revision, revised):
    """A revision gives every analysis of the parse it revises a verdict."""
    keys = {a["key"] for a in revision["analyses"]}
    verdicts = revision.get("verdicts") or []
    errors = []
    judged = {v["key"] for v in verdicts if v["verdict"] != "add"}
    missing = sorted({a["key"] for a in revised["analyses"]} - judged)
    if missing:
        errors.append(make_field_error("coordinate_parse/verdicts", missing, code="MISSING"))
    for index, verdict in enumerate(verdicts):
        replaced_by = verdict.get("replaced_by") or []
        unknown = [key for key in replaced_by if key not in keys]
        if verdict["verdict"] == "add" and verdict["key"] not in keys:
            unknown.append(verdict["key"])
        if verdict["verdict"] in ("accept", "relabel") and verdict["key"] not in keys:
            errors.append(
                make_field_error(
                    f"coordinate_parse/verdicts/{index}/key",
                    [verdict["key"]],
                    code="VERDICT_KEY_NOT_IN_REVISION",
                )
            )
        if verdict["verdict"] in REPLACING and not replaced_by:
            errors.append(
                make_field_error(
                    f"coordinate_parse/verdicts/{index}/replaced_by", None, code="MISSING"
                )
            )
        if unknown:
            errors.append(
                make_field_error(
                    f"coordinate_parse/verdicts/{index}/replaced_by",
                    unknown,
                    code="UNKNOWN_KEY",
                )
            )
    if errors:
        abort_unprocessable(
            "The revision's verdicts do not cover the parse it revises.", errors
        )


# ---------------------------------------------------------------------------
# base study, study, and the stored parse documents
# ---------------------------------------------------------------------------


def _resolve_base_study(body, parse, parsed_paper, create):
    header = {} if parse is None else parse["header"]
    header_identifiers = header.get("identifiers") or {}
    identifiers = article_identifiers(header_identifiers)
    # Serializes uploads of one paper until commit, so that two first uploads do not each
    # create a base study.
    lock_identifiers(db.session, identifiers)
    held = held_by(db.session, identifiers)

    base_study, merged_from, pruned = None, [], None
    base_study_id = body.get("base_study_id") or header.get("neurostore_base_study_id")
    if base_study_id:
        chain = supersession_chain(db.session, base_study_id)
        if not chain:
            abort_not_found("BaseStudy", base_study_id)
        base_study = chain[-1]
        merged_from = [followed.id for followed in chain[:-1]]
        # An inactive base study with no successor (a pruned import) is passed over for
        # the paper's identifiers.
        if not base_study.is_active:
            pruned, base_study, merged_from = base_study.id, None, []
    if base_study is None:
        found_id = resolve(identifiers, held)
        if found_id is not None:
            base_study = db.session.get(BaseStudy, found_id)

    if base_study is None and pruned is not None:
        # Creating one would undo the pruning: the paper would come back as a new base
        # study beside the one taken out.
        abort_validation(
            f"Base study {pruned} is inactive and no active base study holds the "
            "paper's identifiers.",
            [make_field_error("base_study_id", pruned, code="INACTIVE")],
        )
    if base_study is None:
        if not create:
            abort_validation(
                "A record uploaded alone must name its base study.",
                [make_field_error("base_study_id", None, code="MISSING")],
            )
        if not identifiers:
            abort_validation(
                "The parse names no identifier to create its base study from.",
                [make_field_error("coordinate_parse/header/identifiers", header_identifiers)],
            )
        # The pipeline decides whether the paper is a meta-analysis (PubMed's publication
        # types first, then its title); neurostore reads that verdict.
        meta = parsed_paper is not None and parsed_paper["is_meta_analysis"]
        base_study = BaseStudy(level="meta" if meta else "group", **_bibliography(parsed_paper))
        db.session.add(base_study)

    attach_identifiers(db.session, base_study, identifiers, held, source="ingest")
    settle_publication_status(base_study, header_identifiers.get("publication_status"))
    db.session.flush()
    return base_study, merged_from


def _bibliography(parsed_paper):
    """BaseStudy/Study fields copied from a parsed paper's bibliography."""
    if parsed_paper is None:
        return {}
    bib = parsed_paper["bibliography"]
    # NOTE (licensing, 2026-10-27): the paper's licence is stored
    # (base_studies.license, and each full text's in fulltexts.license; see
    # ingest_upload), but the abstract is stored and shown whatever it is. Open
    # question: should an abstract or a text whose licence does not permit
    # redistribution be hidden? That decides when licences are served. Tracked in
    # the pipeline work plan; do not open an issue for this.
    fields = {
        "name": bib.get("title"),
        "description": bib.get("abstract"),
        "publication": bib.get("journal"),
        "year": bib.get("publication_year"),
        "authors": authors.authors_string(a["name"] for a in bib.get("authors") or []),
    }
    return {k: v for k, v in fields.items() if v is not None}


def _set_journal(base_study, parsed_paper, settings):
    """Point the base study at the journal the parsed paper names. A journal neurostore
    has not seen is read from OpenAlex; when that fails the upload still stands, and the
    metadata outbox matches the paper by neurostore's own rules."""
    venue = ((parsed_paper or {}).get("bibliography") or {}).get("venue")
    if venue is None:
        return
    match = journals.Match(venue["openalex_id"], venue["match"], venue.get("score"))
    try:
        with db.session.begin_nested():
            journals.attach(base_study, match, settings=settings or {})
    except Exception as exc:  # noqa: BLE001 - the journal must not cost the upload
        logger.warning("journal %s for %s not read: %s", match.openalex_id, base_study.id, exc)
        enqueue_base_study_metadata_updates([base_study.id], reason="journal")


def _set_retraction(base_study, parsed_paper):
    """Mark the paper retracted from its corrections; unknown until they are looked up."""
    corrections = ((parsed_paper or {}).get("bibliography") or {}).get("corrections")
    if corrections is None:
        return
    notice = next(
        (c for c in corrections if c["kind"] == CorrectionKind.retraction.value), None
    )
    base_study.is_retracted = notice is not None
    base_study.retraction_notice = notice


def _current_study(base_study):
    return Study.query.filter_by(base_study_id=base_study.id, source=STUDY_SOURCE).first()


def _create_study(base_study, parsed_paper, user):
    fields = {
        "name": base_study.name,
        "description": base_study.description,
        "publication": base_study.publication,
        "authors": base_study.authors,
        "year": base_study.year,
    }
    fields.update(_bibliography(parsed_paper))
    study = Study(
        base_study=base_study,
        doi=base_study.doi,
        pmid=base_study.pmid,
        pmcid=base_study.pmcid,
        level=base_study.level,
        public=True,
        source=STUDY_SOURCE,
        user=user,
        **fields,
    )
    db.session.add(study)
    db.session.flush()
    return study


def _history_study(base_study, current, parse_id, superseded_by, user):
    study = Study.query.filter_by(
        base_study_id=base_study.id, source=HISTORY_SOURCE, source_id=parse_id
    ).first()
    if study is None:
        study = Study(
            base_study=base_study,
            name=current.name,
            doi=current.doi,
            pmid=current.pmid,
            pmcid=current.pmcid,
            level=current.level,
            public=False,
            source=HISTORY_SOURCE,
            source_id=parse_id,
            user=user,
        )
        db.session.add(study)
    study.metadata_ = {**(study.metadata_ or {}), "superseded_by": superseded_by}
    study.source_updated_at = _now()
    db.session.flush()
    return study


def _get_config(pipeline_name, version, config_args, schema=None):
    pipeline = Pipeline.query.filter_by(name=pipeline_name).first()
    if pipeline is None:
        pipeline = Pipeline(name=pipeline_name)
        db.session.add(pipeline)
        db.session.flush()
    config_hash = sha256_of(config_args)
    config = PipelineConfig.query.filter_by(
        pipeline_id=pipeline.id, version=version, config_hash=config_hash
    ).first()
    if config is None:
        config = PipelineConfig(
            pipeline_id=pipeline.id,
            version=version,
            config_args=config_args,
            config_hash=config_hash,
            schema=schema,
        )
        db.session.add(config)
        db.session.flush()
    return config


def _parse_version(header):
    """The producer half of a parse's header: what a record's config records it read."""
    producer = header["producer"]
    return {
        key: producer.get(key)
        for key in ("name", "version", "stage", "model", "prompt_version")
    }


def _store_parse(base_study, parse, run_id=None):
    """Keep ``parse`` whole as a PARSE_PIPELINE result; return that result."""
    stored = _stored_parse_result(base_study, parse["parse_id"])
    if stored is not None:
        return stored
    producer = _parse_version(parse["header"])
    config = _get_config(
        PARSE_PIPELINE,
        producer["version"],
        {"producer": producer},
        schema={
            "name": "neuroimaging-paper-parse",
            "version": parse["header"]["schema_version"],
        },
    )
    _check_run(config, base_study, run_id, parse)

    def write():
        result = PipelineStudyResult(
            config_id=config.id,
            base_study_id=base_study.id,
            run_id=run_id,
            parse_id=parse["parse_id"],
            result_data=parse,
            file_inputs=parse["header"].get("inputs"),
            status="SUCCESS",
            date_executed=parse["header"].get("created_at") or _now(),
        )
        db.session.add(result)
        return result

    return _write_run(write, config, base_study, run_id, parse)


def _check_run(config, base_study, run_id, document, read=None):
    """Refuse a run_id that already stored a different document for this config and paper.

    For a record, ``read`` is the parse_id it read, and the rule is per parse: one run's
    records of two parses of the paper are two records. The same document under the same
    run_id is a replay and goes through unchanged.
    """
    if run_id is None:
        return
    stored = _run_result(config, base_study, run_id, read)
    if stored is not None and stored.result_data != document:
        raise _run_id_reused(run_id)


def _run_result(config, base_study, run_id, read=None):
    """The result ``run_id`` stored for this config and paper (and parse read, for a record)."""
    query = PipelineStudyResult.query.filter_by(
        config_id=config.id, base_study_id=base_study.id, run_id=run_id
    )
    if read is not None:
        query = query.filter_by(parse_id=read)
    return query.first()


def _run_id_reused(run_id):
    """The 422 for a run_id that already stored a different document for this paper."""
    return create_unprocessable_error(
        detail="This run_id already stored a different document for the paper.",
        field_errors=[make_field_error("run_id", run_id, code="RUN_ID_REUSED")],
    )


def _write_run(write, config, base_study, run_id, document, read=None):
    """Run ``write``, which adds the result; a run_id a concurrent upload just took is refused.

    Returns ``write``'s result, or the stored one when that upload stored this same document.
    """
    try:
        with db.session.begin_nested():
            result = write()
            db.session.flush()
        return result
    except IntegrityError:
        stored = _run_result(config, base_study, run_id, read)
        if run_id is None or stored is None:
            raise
        if stored.result_data == document:
            return stored
        raise _run_id_reused(run_id)


def _stored_parse_results(base_study):
    return (
        PipelineStudyResult.query.join(PipelineConfig)
        .join(Pipeline)
        .filter(
            Pipeline.name == PARSE_PIPELINE,
            PipelineStudyResult.base_study_id == base_study.id,
        )
        .all()
    )


def _held_keys(base_study):
    """Every analysis key a stored parse of the paper holds."""
    return {
        analysis["key"]
        for result in _stored_parse_results(base_study)
        for analysis in (result.result_data or {}).get("analyses") or []
    }


def _record_keys(record):
    """The content keys a record names for its content-keyed entities."""
    keys = {key for _, analysis_keys in record_analysis_keys(record) for key in analysis_keys}
    for value in record.values():
        if not isinstance(value, list):
            continue
        for item in value:
            if not isinstance(item, dict):
                continue
            for cls in CONTENT_KEYED_CLASSES:
                # An analysis's keys are those of the sets that list it.
                key = None if cls == "Analysis" else _record_key(cls, item)
                if key and is_content_key(key):
                    keys.add(key)
    return keys


def _resolve_set_aside(base_study, new_keys):
    """Attach stored records' set-aside keys that a newly stored parse now holds.

    A record key no stored parse held was set aside (parked, UNKNOWN_KEY_REASON) rather
    than minted. When a later parse holds it, each stored record naming it has its claims
    re-ingested, so they land on the new entity, and its analysis rows for those keys are
    linked. Returns, per record config, the keys resolved.
    """
    if not new_keys:
        return []
    # Oldest first: a claim two records share keeps the evidence of the newest.
    records = (
        PipelineStudyResult.query.join(PipelineConfig)
        .join(Pipeline)
        .filter(
            Pipeline.name != PARSE_PIPELINE,
            PipelineStudyResult.base_study_id == base_study.id,
        )
        .order_by(
            PipelineStudyResult.date_executed.asc().nulls_first(),
            PipelineStudyResult.created_at,
        )
        .all()
    )
    resolved = []
    for result in records:
        record = result.result_data or {}
        keys = sorted(_record_keys(record) & new_keys)
        if not keys:
            continue
        config = result.config
        _ingest_claims(
            base_study, record, config, (config.config_args or {}).get("schema_version")
        )
        for row in PipelineAnalysisResult.query.filter(
            PipelineAnalysisResult.study_result_id == result.id,
            PipelineAnalysisResult.source_table_analysis.in_(keys),
        ):
            analysis = _analysis_for_key(base_study, row.source_table_analysis)
            row.analysis_id = analysis.id if analysis is not None else None
            row.status = "SUCCESS" if analysis is not None else "FAILURE"
        resolved.append({"result_id": result.id, "config_id": config.id, "keys": keys})
    db.session.flush()
    return resolved


def _stored_parse_result(base_study, parse_id):
    return stored_parse_result(db.session, base_study.id, parse_id)


def _stored_parse(base_study, parse_id):
    return stored_parse(db.session, base_study.id, parse_id)


def _iso(value):
    return value.isoformat() if isinstance(value, datetime) else value


def _provenance(result):
    """The run a stored result came from: pipeline, version, commit, schema and times."""
    config = result.config
    args = config.config_args or {}
    return {
        "result_id": result.id,
        "config_id": config.id,
        "run_id": result.run_id,
        "pipeline": config.pipeline.name,
        "version": config.version,
        "commit": args.get("commit"),
        "schema": config.schema,
        "parse_version": args.get("parse_version") or args.get("producer"),
        "runs": args.get("runs"),
        "date_executed": _iso(result.date_executed),
        "created_at": _iso(result.created_at),
        "updated_at": _iso(result.updated_at),
    }


def _now():
    return datetime.now(timezone.utc)


# ---------------------------------------------------------------------------
# the coordinate skeleton
# ---------------------------------------------------------------------------


def _apply_parse(study, parse, parsed_paper, user):
    """Make ``study`` hold ``parse``'s analyses; move the ones it drops to history."""
    base_study = study.base_study
    current_parse_id = study.source_id
    revision_of = parse.get("revision_of")
    if revision_of and not _revises_current(base_study, study, parse):
        abort_unprocessable(
            "A revision must revise the paper's current parse, or a parse the current one "
            "revises and name the current one in its inputs as the parse it was read from.",
            [
                make_field_error(
                    "coordinate_parse/revision_of",
                    {"revision_of": revision_of, "current": current_parse_id},
                    code="NOT_CURRENT",
                )
            ],
        )
    revised = _stored_parse(base_study, revision_of) if revision_of else None
    if revision_of and revised is None:
        abort_unprocessable(
            "A revision revises a stored parse; the one it names is not stored for the paper.",
            [make_field_error("coordinate_parse/revision_of", revision_of, code="UNKNOWN_PARSE")],
        )
    if revised is not None:
        _check_verdicts(parse, revised)

    uploaded = parse["analyses"]
    wanted = {a["key"] for a in uploaded}
    existing = {a.source_id: a for a in study.analyses}
    tables = {t.t_id: t for t in study.tables}
    paper_tables = {
        t["table_id"]: t for t in (parsed_paper or {}).get("tables") or []
    }
    counts = {"created": 0, "updated": 0, "superseded": 0, "orphaned_claims": []}
    # Text or figure analyses the producer read and left out, each with its reason; kept
    # in the study's metadata beside the table readings.
    counts["omitted_analyses"] = len(parse.get("omitted_analyses") or [])

    superseded = [a for key, a in existing.items() if key not in wanted]
    if superseded:
        history = _history_study(
            base_study, study, current_parse_id, parse["parse_id"], user
        )
        history_tables = {t.t_id: t for t in history.tables}
        for analysis in superseded:
            if analysis.table is not None:
                analysis.table = _table(
                    history, history_tables, analysis.table.t_id, analysis.table
                )
            analysis.study = history
            counts["superseded"] += 1
        counts["orphaned_claims"] = _orphaned_claims(base_study, superseded, parse)
        dropped = _relabels_dropped(superseded, revision_of)
        if dropped:
            counts["relabels_dropped"] = dropped

    relabelled = {
        v["key"] for v in parse.get("verdicts") or [] if v["verdict"] == "relabel"
    }
    for order, parsed in enumerate(uploaded):
        analysis = existing.get(parsed["key"])
        if analysis is None:
            analysis = Analysis(study=study, source_id=parsed["key"], user=user)
            db.session.add(analysis)
            counts["created"] += 1
        else:
            counts["updated"] += 1
        analysis.name = parsed["name"]
        analysis.description = parsed.get("description")
        analysis.order = order
        role = parsed["role"]
        if parsed["key"] in relabelled:
            analysis.relabelled_by = parse["parse_id"]
        elif analysis.relabelled_by is not None and role != analysis.role:
            # A reviewer's relabel is a correction: no later parse's role replaces it.
            counts.setdefault("relabels_kept", []).append(
                {
                    "key": parsed["key"],
                    "role": analysis.role,
                    "parse_role": role,
                    "relabelled_by": analysis.relabelled_by,
                }
            )
            role = analysis.role
        was_result = analysis.id is not None and analysis.role in OUTCOME_ROLES
        analysis.role = role
        if analysis.role not in OUTCOME_ROLES:
            analysis.outcome = None
        elif not was_result:
            analysis.outcome = _claimed_outcome(
                study.base_study_id, parsed["key"], parse["parse_id"]
            )
        analysis.from_prior_study = parsed.get("from_prior_study")
        analysis.metadata_ = _analysis_metadata(parsed, parse["parse_id"])
        analysis.table = (
            _table(study, tables, parsed["table_id"], paper_tables.get(parsed["table_id"]))
            if parsed.get("table_id")
            else None
        )
        _set_points(analysis, parsed, user)

    study.source_id = parse["parse_id"]
    study.source_updated_at = _now()
    study.metadata_ = {
        **(study.metadata_ or {}),
        "coordinate_parse": {
            "parse_id": parse["parse_id"],
            "revision_of": revision_of,
            "text_sha256": parse["text_sha256"],
            "schema_version": parse["header"]["schema_version"],
            "producer": _parse_version(parse["header"]),
            "tables": parse.get("tables"),
            "omitted_analyses": parse.get("omitted_analyses"),
            "text_sweep": parse.get("text_sweep"),
        },
    }
    db.session.flush()
    _link_entities(base_study, study)
    return counts


def _revises_current(base_study, study, revision):
    """Whether ``revision`` revises the paper's current parse, or revises a parse the current
    one descends from and its header inputs name the current one as a parse it read."""
    current = study.source_id
    if current in (None, revision["parse_id"], revision["revision_of"]):
        return True
    read = {
        entry["fingerprint"]
        for entry in revision["header"].get("inputs") or ()
        if entry["artifact_kind"] == "coordinate_parse"
    }
    return current in read and bool(_revisions_since(base_study, revision["revision_of"], study))


def _table(study, tables, t_id, source):
    """The study's Table for ``t_id``, created from a parsed table or another Table."""
    table = tables.get(t_id)
    if table is None:
        table = Table(study=study, t_id=t_id)
        db.session.add(table)
        tables[t_id] = table
    if isinstance(source, Table):
        for field in ("name", "table_label", "caption", "footer"):
            setattr(table, field, getattr(source, field))
    elif source is not None:
        table.table_label = source.get("label")
        table.caption = source.get("caption")
        table.footer = source.get("footer")
    table.name = table.name or table.table_label or t_id
    return table


def _analysis_metadata(parsed, parse_id):
    metadata = {
        key: value
        for key, value in parsed.items()
        if key not in _ANALYSIS_COLUMNS and value is not None
    }
    metadata["parse_id"] = parse_id
    # Points with no directional statistic, so no side of their own; derived from their
    # values. The facet projection reads the count from here.
    metadata["unsigned_points"] = sum(
        1 for point in parsed.get("points") or [] if point_side(point.get("values")) is None
    )
    return metadata


def _point_rows(parsed):
    rows = []
    for point in parsed.get("points") or []:
        space = normalize_space(point.get("space") or parsed.get("coordinate_space"))
        x, y, z = point["coordinates"]
        rows.append(
            {
                "x": x,
                "y": y,
                "z": z,
                "space": space,
                "cluster_size": point.get("cluster_size"),
                "cluster_measurement_unit": point.get("cluster_measure"),
                "subpeak": point.get("is_subpeak"),
                "values": [(v["kind"], v["value"]) for v in point.get("values") or []],
            }
        )
    return rows


def _stored_point_rows(analysis):
    return [
        {
            "x": p.x,
            "y": p.y,
            "z": p.z,
            "space": p.space,
            "cluster_size": p.cluster_size,
            "cluster_measurement_unit": p.cluster_measurement_unit,
            "subpeak": p.subpeak,
            "values": [(v.kind, v.value) for v in p.values],
        }
        for p in sorted(analysis.points, key=lambda p: p.order or 0)
    ]


def _set_points(analysis, parsed, user):
    """Replace the analysis's points when, and only when, the parse's differ."""
    rows = _point_rows(parsed)
    if analysis.id is not None and _stored_point_rows(analysis) == rows:
        return
    for point in list(analysis.points):
        analysis.points.remove(point)
    for order, row in enumerate(rows):
        values = row.pop("values")
        point = Point(order=order, user=user, **row)
        point.values = [PointValue(kind=k, value=v, user=user) for k, v in values]
        analysis.points.append(point)


RELABEL_REVISED_REASON = "the revision split or merged the set; its verdicts give the new sets"
RELABEL_GONE_REASON = "no analysis of the new parse is the same set"


def _relabels_dropped(superseded, revision_of):
    """The relabelled sets a parse superseded; no new analysis carries their relabel."""
    return [
        {
            "key": analysis.source_id,
            "role": analysis.role,
            "relabelled_by": analysis.relabelled_by,
            "reason": RELABEL_REVISED_REASON if revision_of else RELABEL_GONE_REASON,
        }
        for analysis in superseded
        if analysis.relabelled_by is not None
    ]


def _orphaned_claims(base_study, superseded, parse):
    """The entities with claims that a superseded analysis keeps, each with its reason.

    An entity a replacing verdict of the revision replaced is left out: its claims are copied
    on to the replacements.
    """
    verdicts = {v["key"]: v["verdict"] for v in parse.get("verdicts") or []}
    reason = NOT_CARRIED if parse.get("revision_of") else NO_SUCCESSOR
    orphaned = []
    for analysis in superseded:
        key = analysis.source_id
        if verdicts.get(key) in REPLACING:
            continue
        for entity_class in CONTENT_KEYED_CLASSES:
            entity = _stored_entity(base_study, entity_class, analysis)
            if entity is None:
                continue
            claims = FieldClaim.query.filter_by(entity_id=entity.id).count()
            if claims:
                orphaned.append(
                    {
                        "key": key,
                        "class": entity_class,
                        "entity_id": entity.id,
                        "claims": claims,
                        "reason": reason,
                    }
                )
    return orphaned


def _stored_entity(base_study, entity_class, analysis):
    """The entity of a stored Analysis row's key, or None."""
    entity_hash = study_entity_hash(base_study.id, entity_class, analysis.source_id)
    return StudyEntity.query.filter_by(entity_hash=entity_hash).first()


def _link_entities(base_study, study):
    """Point each Analysis entity at the current analysis with its key."""
    by_hash = {
        study_entity_hash(base_study.id, "Analysis", a.source_id): a.id for a in study.analyses
    }
    for entity in StudyEntity.query.filter(StudyEntity.entity_hash.in_(list(by_hash))):
        entity.analysis_id = by_hash[entity.entity_hash]


def _identity_for_key(base_study, key):
    """The identity of the Analysis or CoordinateSet entity a parse key names: the key
    itself, once a stored parse of this paper holds it; None before."""
    stored = (
        db.session.query(PipelineStudyResult.id)
        .join(PipelineConfig)
        .join(Pipeline)
        .filter(
            Pipeline.name == PARSE_PIPELINE,
            PipelineStudyResult.base_study_id == base_study.id,
            PipelineStudyResult.result_data["analyses"].contains([{"key": key}]),
        )
        .first()
    )
    return key if stored is not None else None


def _hash_for_key(base_study, entity_class, key):
    """The hash of the Analysis or CoordinateSet entity a parse key names, or None."""
    identity = _identity_for_key(base_study, key)
    return (
        study_entity_hash(base_study.id, entity_class, identity) if identity is not None else None
    )


def _analysis_for_key(base_study, key):
    """The analysis stored under ``key``: the current version's, else the newest history."""
    return (
        Analysis.query.join(Study, Analysis.study_id == Study.id)
        .filter(
            Study.base_study_id == base_study.id,
            Study.source.in_((STUDY_SOURCE, HISTORY_SOURCE)),
            Analysis.source_id == key,
        )
        .order_by(
            (Study.source == STUDY_SOURCE).desc(),
            Study.source_updated_at.desc().nulls_last(),
        )
        .first()
    )


# ---------------------------------------------------------------------------
# carrying claims through a revision
# ---------------------------------------------------------------------------


def _entity(base_study, entity_class, key, config=None):
    """The Analysis or CoordinateSet entity a parse key names, created if new; None when
    no stored parse holds ``key``."""
    identity = _identity_for_key(base_study, key)
    if identity is None:
        return None
    entity_hash = study_entity_hash(base_study.id, entity_class, identity)
    entity = StudyEntity.query.filter_by(entity_hash=entity_hash).first()
    if entity is None:
        entity = StudyEntity(
            base_study_id=base_study.id,
            entity_class=entity_class,
            entity_hash=entity_hash,
            identity=identity,
            first_seen_config_id=config.id if config is not None else None,
        )
        db.session.add(entity)
    if config is not None:
        entity.last_seen_config_id = config.id
    return entity


def _carry_claims(base_study, study, revision):
    """Copy what is stored against each key a replacing verdict replaced to its replacements."""
    current = {a.source_id: a for a in study.analyses}
    carried = {"claims": 0}
    for verdict in revision.get("verdicts") or []:
        if verdict["verdict"] not in REPLACING:
            continue
        hashes = [
            h
            for h in (_hash_for_key(base_study, c, verdict["key"]) for c in CONTENT_KEYED_CLASSES)
            if h is not None
        ]
        for source in StudyEntity.query.filter(StudyEntity.entity_hash.in_(hashes)).all():
            for new_key in verdict["replaced_by"]:
                target = _entity(base_study, source.entity_class, new_key)
                if source.entity_class == "Analysis" and new_key in current:
                    target.analysis_id = current[new_key].id
                db.session.flush()
                carried["claims"] += _copy_claims(source, target)
    db.session.flush()
    return carried


def _copy_claims(source, target):
    """Copy ``source``'s claims onto ``target``; return how many claims were made.

    A claim whose value ``target`` already holds is merged into that claim rather than
    copied: its runs and evidence are added where missing, so two sources that collapse
    into one claim keep everything. ``carried_from`` names the first origin.
    """
    existing = {
        (c.field_path, c.value_hash): c
        for c in FieldClaim.query.filter_by(entity_id=target.id)
    }
    copied = 0
    for claim in FieldClaim.query.filter_by(entity_id=source.id).order_by(
        FieldClaim.created_at, FieldClaim.id
    ):
        copy = existing.get((claim.field_path, claim.value_hash))
        if copy is None:
            copy = FieldClaim(
                entity_id=target.id,
                field_path=claim.field_path,
                schema_version=claim.schema_version,
                value=claim.value,
                extraction_status=claim.extraction_status,
                value_source=claim.value_source,
                value_hash=claim.value_hash,
                origin=claim.origin,
                origin_user_id=claim.origin_user_id,
                carried_from=claim.id,
            )
            db.session.add(copy)
            db.session.flush()
            existing[(claim.field_path, claim.value_hash)] = copy
            copied += 1
        _merge_claim(claim, copy)
    return copied


def _evidence_key(evidence):
    return (evidence.status, evidence.source, canonical(evidence.spans), evidence.config_id)


def _merge_claim(claim, copy):
    """Add ``claim``'s runs and evidence to ``copy`` where it lacks them."""
    runs = {r.config_id for r in FieldClaimRun.query.filter_by(claim_id=copy.id)}
    for run in FieldClaimRun.query.filter_by(claim_id=claim.id):
        if run.config_id not in runs:
            db.session.add(FieldClaimRun(claim_id=copy.id, config_id=run.config_id))
            runs.add(run.config_id)
    held = {_evidence_key(e) for e in FieldClaimEvidence.query.filter_by(claim_id=copy.id)}
    for evidence in FieldClaimEvidence.query.filter_by(claim_id=claim.id):
        if _evidence_key(evidence) in held:
            continue
        held.add(_evidence_key(evidence))
        db.session.add(
            FieldClaimEvidence(
                claim_id=copy.id,
                status=evidence.status,
                source=evidence.source,
                spans=evidence.spans,
                origin=evidence.origin,
                origin_user_id=evidence.origin_user_id,
                config_id=evidence.config_id,
            )
        )
    db.session.flush()


# ---------------------------------------------------------------------------
# extraction records
# ---------------------------------------------------------------------------


def _ingest_record(base_study, study, record, parse, pipeline, user, run_id=None, runs=None):
    metadata = record["extraction_metadata"]
    schema_version = load_json_schema("extraction-record").get("version")
    config_args = {
        "extractor_model": metadata["extractor_model"],
        "schema_version": schema_version,
        # PipelineConfig names the parse version beside the schema version; the
        # paper's own parse_id is the result's parse_id (and in its file_inputs).
        "parse_version": _parse_version(parse["header"]),
    }
    if pipeline.get("commit"):
        # The code that produced the record, so two builds of one version stay apart.
        config_args["commit"] = pipeline["commit"]
    if runs is not None:
        _check_run_ids(runs)
        config_args["runs"] = runs
    config = _get_config(
        pipeline.get("name") or DEFAULT_RECORD_PIPELINE,
        pipeline.get("version") or metadata["extractor_version"],
        config_args,
        schema={"name": "neuroimaging-study-extraction", "version": schema_version},
    )
    executed = metadata.get("extraction_date") or _now()
    inputs = [
        {"artifact_kind": "coordinate_parse", "fingerprint": parse["parse_id"]},
        {"artifact_kind": "parsed_paper", "fingerprint": parse["text_sha256"]},
    ]

    read = parse["parse_id"]
    _check_run(config, base_study, run_id, record, read)
    written = []

    def write():
        # One record per config, paper and parse read: a record of another parse is kept
        # beside this one, and the same record again leaves it as it was.
        result = PipelineStudyResult.query.filter_by(
            config_id=config.id, base_study_id=base_study.id, parse_id=read
        ).first()
        if result is None:
            result = PipelineStudyResult(
                config_id=config.id, base_study_id=base_study.id, parse_id=read
            )
            db.session.add(result)
        written.append(result)
        if result.result_data == record and result.run_id == run_id:
            return result
        result.run_id = run_id
        result.result_data = record
        result.file_inputs = inputs
        result.status = "SUCCESS"
        result.date_executed = executed
        return result

    result = _write_run(write, config, base_study, run_id, record, read)
    if result not in written:
        # A concurrent upload stored this same record under the run_id; its results stand.
        abort_unprocessable(
            "This run_id already stored this record; replay the upload as a whole.",
            [make_field_error("run_id", run_id, code="RUN_ID_REUSED")],
        )

    # A record that read an older parse: its keys the revisions since replacing verdicts
    # resolve to history, and its claims are carried on to their replacements.
    revisions = _revisions_since(base_study, parse["parse_id"], study)
    analyses = {"resolved": 0, "unresolved": [], "parked": [], "superseded": []}
    conditions, conflicts = {}, []
    outcomes = {}
    names = _local_id_names(record)
    rows = _AnalysisRows(result)
    for extracted, keys in record_analysis_keys(record):
        # Conflicts are the record entry's, whichever analyses its keys resolve to.
        weights, conflicting = _cell_weights(extracted, names)
        # An entry no set lists is held as a result row of its own, never dropped.
        for key in keys or [None]:
            positional = bool(key) and not is_content_key(key)
            analysis = (
                _analysis_for_key(base_study, key)
                if key and not positional
                else None
            )
            row = rows.take(key)
            row.analysis_id = analysis.id if analysis is not None else None
            row.result_data = extracted
            superseded = analysis is not None and analysis.study_id != study.id
            # A key that resolves to no current analysis is held, never dropped: an ingest
            # error on that analysis, not a quiet null.
            row.status = "SUCCESS" if analysis is not None and not superseded else "FAILURE"
            row.date_executed = executed
            if conflicting:
                conflicts.append({"key": key or extracted["local_id"], "cells": conflicting})
            if superseded:
                replaced_by = _replaced_by(revisions, analysis.source_id)
                analyses["superseded"].append(
                    {
                        "key": key,
                        "replaced_by": replaced_by,
                        "reason": SUPERSEDED_REASON if replaced_by else DROPPED_REASON,
                    }
                )
                _want_entry(
                    conditions, outcomes, study, analysis, replaced_by, extracted, weights
                )
            elif analysis is not None:
                analyses["resolved"] += 1
                _want_entry(conditions, outcomes, study, analysis, [], extracted, weights)
            elif positional:
                analyses["parked"].append({"key": key, "reason": POSITIONAL_KEY_REASON})
            else:
                analyses["unresolved"].append(key or extracted["local_id"])

    rows.drop_rest()
    claims = _ingest_claims(base_study, record, config, schema_version)
    db.session.flush()
    carried = {"claims": 0}
    for revision in revisions:
        for name, count in _carry_claims(base_study, study, revision).items():
            carried[name] += count
    # Only the paper's current record writes conditions and outcomes onto its analyses; a
    # record of an older parse, uploaded or replayed later, is stored and claimed alone.
    current = current_record_results([base_study.id]).get(base_study.id) == result.id
    exported = _exported_state(study)
    withheld = []
    if current:
        for analysis, weights, _ in conditions.values():
            _set_conditions(analysis, weights, user)
        withheld = _apply_outcomes(outcomes)
    db.session.flush()
    if _exported_state(study) != exported:
        _touch(study)
    summary = {
        "config_id": config.id,
        "current": current,
        "analyses": analyses,
        "claims": claims,
        "condition_conflicts": conflicts,
    }
    if withheld:
        summary["outcomes_withheld"] = withheld
    if revisions:
        summary["carried"] = carried
    return summary, result


class _AnalysisRows:
    """A record result's analysis rows, handed out by key as its entries are written.

    An entry takes the row stored under its key (two entries naming one key share it, the
    last one writing), a keyless entry a stored keyless row; ``drop_rest`` deletes the rows
    no entry took. So the rows are the record's entries, and a replay keeps their ids.
    """

    def __init__(self, result):
        self.result = result
        self.keyed, self.keyless, self.taken = {}, [], set()
        for row in PipelineAnalysisResult.query.filter_by(study_result_id=result.id).order_by(
            PipelineAnalysisResult.created_at, PipelineAnalysisResult.id
        ):
            if row.source_table_analysis:
                self.keyed[row.source_table_analysis] = row
            else:
                self.keyless.append(row)

    def take(self, key):
        row = self.keyed.get(key) if key else (self.keyless.pop(0) if self.keyless else None)
        if row is None:
            row = PipelineAnalysisResult(
                config_id=self.result.config_id,
                base_study_id=self.result.base_study_id,
                study_result_id=self.result.id,
                source_table_analysis=key,
            )
            db.session.add(row)
            if key:
                self.keyed[key] = row
        self.taken.add(key)
        return row

    def drop_rest(self):
        for key, row in self.keyed.items():
            if key not in self.taken:
                db.session.delete(row)
        for row in self.keyless:
            db.session.delete(row)


def _want_entry(conditions, outcomes, study, analysis, replaced_by, extracted, weights):
    """Queue what one record entry, resolved to ``analysis``, gives ``study``'s analyses.

    An analysis of ``study`` takes the entry's conditions and outcome as its own, and the
    inverse half of a split it is the original of takes them derived. An analysis a
    revision since replaced gives them, derived, to each replacement in ``replaced_by``.
    """
    if analysis.study_id != study.id:
        current = {a.source_id: a for a in study.analyses}
        for new_key in replaced_by:
            if new_key in current:
                _want_conditions(conditions, current[new_key], weights, True)
                _want_outcome(outcomes, current[new_key], extracted, derived=True)
        return
    _want_conditions(conditions, analysis, weights, False)
    _want_outcome(outcomes, analysis, extracted, derived=False)
    partner = _inverse_half(study, analysis)
    if partner is not None:
        _want_conditions(conditions, partner, weights, True)
        _want_outcome(outcomes, partner, extracted, derived=True)


def _apply_current_record(base_study, study, user):
    """Give a new parse's analyses the paper's current record, when it read an older parse.

    The record is applied as a record of that older parse uploaded now would be: each
    analysis a revision since replaced gives its entry's conditions and outcome, derived,
    to its replacements (an inverse half's conditions negated). None when the record read
    the current parse, or one the current parse is not a revision of.
    """
    latest = latest_records([base_study.id]).get(base_study.id)
    if latest is None or latest.parse_id in (None, study.source_id):
        return None
    revisions = _revisions_since(base_study, latest.parse_id, study)
    if not revisions:
        return None
    record = latest.record
    names = _local_id_names(record)
    conditions, outcomes = {}, {}
    for extracted, keys in record_analysis_keys(record):
        weights, _ = _cell_weights(extracted, names)
        for key in keys:
            analysis = _analysis_for_key(base_study, key) if is_content_key(key) else None
            if analysis is None:
                continue
            replaced_by = _replaced_by(revisions, analysis.source_id)
            _want_entry(conditions, outcomes, study, analysis, replaced_by, extracted, weights)
    exported = _exported_state(study)
    for analysis, weights, _ in conditions.values():
        _set_conditions(analysis, weights, user)
    withheld = _apply_outcomes(outcomes)
    db.session.flush()
    if _exported_state(study) != exported:
        _touch(study)
    applied = {
        "parse_id": latest.parse_id,
        "conditions": sorted(a.source_id for a, _, derived in conditions.values() if derived),
        "outcomes": sorted(a.source_id for a, _, derived in outcomes.values() if derived),
    }
    if withheld:
        applied["outcomes_withheld"] = withheld
    return applied


def _apply_outcomes(outcomes):
    """Set each wanted outcome on a result; return those withheld from other roles."""
    withheld = []
    for analysis, outcome, _ in outcomes.values():
        if analysis.role in OUTCOME_ROLES:
            analysis.outcome = outcome
            continue
        analysis.outcome = None
        if outcome is not None:
            withheld.append(
                {
                    "key": analysis.source_id,
                    "role": analysis.role,
                    "outcome": outcome,
                    "reason": OUTCOME_WITHHELD_REASON,
                }
            )
    return withheld


def _exported_state(study):
    """What a release exports from the record's writes: each analysis's outcome and conditions."""
    return {
        a.id: (a.outcome, {(ac.condition_id, ac.weight) for ac in a.analysis_conditions})
        for a in study.analyses
    }


def _touch(study):
    """Mark ``study`` changed, so a release rebuilds its cached shard.

    Writes to its analyses alone leave the Study row's ``updated_at``, which the release
    compares, as it was.
    """
    now = _now()
    study.source_updated_at = now
    study.updated_at = now
    db.session.flush()


def _revisions_since(base_study, parse_id, study):
    """The revisions from ``parse_id`` to the current parse, oldest first."""
    current = study.source_id if study is not None else None
    return revisions_between(db.session, base_study.id, parse_id, current)


# ---------------------------------------------------------------------------
# conditions: the sign of a contrast lives on its condition weights
# ---------------------------------------------------------------------------


def _split(analysis):
    return split_of(analysis.metadata_)


def _inverse_half(study, analysis):
    """The inverse half of a sign split whose original half is ``analysis``.

    The inverse half names its original by key (``split.original_analysis``), which the
    ingester stores as ``Analysis.source_id``.
    """
    if _split(analysis).get("half") != "original":
        return None
    return next(
        (
            a
            for a in study.analyses
            if _split(a).get("half") == "inverse"
            and _split(a).get("original_analysis") == analysis.source_id
        ),
        None,
    )


def _plain(value):
    return value.get("value") if isinstance(value, dict) else value


def _cell_weights(extracted, names=None):
    """Condition name -> weight for the directional cells of a record analysis's effect,
    and the cells the record gives both directions.

    A cell is identified by its term, level and label, so two cells that differ only by
    label each keep their weight. Its condition is named by its label, else
    its level. When two cells would share a name (an interaction whose cells are labelled
    by one factor's level, "Patients" once + and once -), each takes its level, and then
    its term's name as well, so every cell keeps its weight and the interaction does not
    collapse to a main effect. A cell listed with both directions, or two cells that still
    share a name (one cell's label is another's level), is a contradiction: the analysis
    gets no weights, and the cells are returned as conflicts, each with its reason.
    """
    names = names or {}
    cells, directions, conflicts = {}, {}, []
    for cell in ((extracted.get("effect") or {}).get("cells")) or []:
        direction = _plain(cell.get("direction"))
        if direction not in ("positive", "negative"):
            continue
        term, level, label = (_plain(cell.get(f)) for f in ("term", "level", "label"))
        # A slope names no level; it has no condition to weight.
        if not (level or label):
            continue
        weight = 1.0 if direction == "positive" else -1.0
        # The same place listed in both directions is a contradiction whatever its labels.
        place = (term, level or label)
        if directions.setdefault(place, weight) != weight:
            conflicts.append({"term": term, "level": level or label, "reason": BOTH_DIRECTIONS})
            continue
        cells[(term, level, label)] = (label or level, weight)
    if conflicts:
        return {}, conflicts

    def collide(name_of):
        counts = Counter(name_of(i, c) for i, c in cells.items())
        return lambda i, c: counts[name_of(i, c)] > 1

    def labelled(identity, cell):
        return cell[0]

    def by_level(identity, cell):
        return identity[1] or identity[2]

    def by_term(identity, cell):
        term = names.get(identity[0], identity[0])
        return f"{term}: {by_level(identity, cell)}" if term else by_level(identity, cell)

    shared_label, shared_level = collide(labelled), collide(by_level)
    named = {}
    for identity, cell in cells.items():
        if not shared_label(identity, cell):
            named[identity] = labelled(identity, cell)
        elif not shared_level(identity, cell):
            named[identity] = by_level(identity, cell)
        else:
            named[identity] = by_term(identity, cell)
    # Each tier is collision-free on its own, but a name from one tier can equal a name
    # from another; one condition would then carry two cells' weights.
    shared = Counter(named.values())
    conflicts = [
        {
            "term": identity[0],
            "level": identity[1] or identity[2],
            "name": name,
            "reason": SHARED_NAME,
        }
        for identity, name in named.items()
        if shared[name] > 1
    ]
    if conflicts:
        return {}, conflicts
    return {named[identity]: cell[1] for identity, cell in cells.items()}, []


def _want_conditions(wanted, analysis, weights, derived):
    """Queue a record entry's condition ``weights`` (``_cell_weights``) for ``analysis``.

    ``derived`` conditions come from another analysis's cells: the original half of a
    split, or a key a revision replaced. On an inverse half they are negated, since the
    inverse half is the reversed contrast. An analysis's own record entry wins over them.
    """
    if not weights or (derived and analysis.id in wanted and not wanted[analysis.id][2]):
        return
    if derived and _split(analysis).get("half") == "inverse":
        weights = {name: -weight for name, weight in weights.items()}
    wanted[analysis.id] = (analysis, weights, derived)


def _want_outcome(wanted, analysis, extracted, derived):
    """Queue ``extracted``'s outcome for ``analysis``, by the same rule as conditions.

    An analysis's own entry sets its outcome, to null when the record does not report it;
    a derived one (the other half of a split, a key a revision replaced) only adds one.
    """
    value = reported_value(extracted.get("outcome"))
    if derived and (value is None or (analysis.id in wanted and not wanted[analysis.id][2])):
        return
    wanted[analysis.id] = (analysis, value, derived)


def _claimed_outcome(base_study_id, key, parse_id):
    """The outcome the latest record run reported for the analysis under ``key``, else None.

    Applied when a parse makes an anchor (or other set) a result: the outcome a record
    reported for it while it was not one was kept only as a claim. Only the latest run
    counts, read from its stored record, because claims are linked to a config rather than
    to one execution of it: a claim an earlier run made and the latest one dropped stays
    linked and would otherwise be restored. A key a revision made since the record's parse
    takes the outcome of the key it replaced.
    """
    latest = latest_records([base_study_id]).get(base_study_id, NO_RECORD)
    return _record_outcome(latest, key, base_study_id, parse_id)


def _record_outcome(latest, key, base_study_id, parse_id):
    """The outcome ``latest``'s record reports for ``key`` of the parse ``parse_id``, by
    `record_analysis_links` through the revisions since the record's parse."""
    if latest.record is None:
        return None
    revisions = revisions_between(db.session, base_study_id, latest.parse_id, parse_id)
    analysis = record_analysis_links(latest.record, revisions).get(key)
    return reported_value(analysis.get("outcome")) if analysis is not None else None


def _set_conditions(analysis, weights, user):
    """Give ``analysis`` exactly ``weights``' conditions.

    A pipeline condition belongs to its base study: it is reused only from the
    pipeline's studies of the same paper, never by name across papers, so "Control" in
    two papers is two Conditions and editing one does not change the other.
    """
    base_study_id = analysis.study.base_study_id
    by_name = {}
    for name in weights:
        condition = (
            Condition.query.join(
                AnalysisConditions, AnalysisConditions.condition_id == Condition.id
            )
            .join(Analysis, Analysis.id == AnalysisConditions.analysis_id)
            .join(Study, Study.id == Analysis.study_id)
            .filter(
                Condition.name == name,
                Study.base_study_id == base_study_id,
                Study.source.in_((STUDY_SOURCE, HISTORY_SOURCE)),
            )
            .order_by(Condition.created_at)
            .first()
        )
        if condition is None:
            condition = Condition(name=name, user=user)
            db.session.add(condition)
        by_name[name] = condition
    db.session.flush()
    held = {ac.condition_id: ac for ac in analysis.analysis_conditions}
    wanted = {by_name[name].id: weight for name, weight in weights.items()}
    for condition_id, link in held.items():
        if condition_id not in wanted:
            analysis.analysis_conditions.remove(link)
    for condition_id, weight in wanted.items():
        if condition_id in held:
            held[condition_id].weight = weight
        else:
            analysis.analysis_conditions.append(
                AnalysisConditions(condition_id=condition_id, weight=weight)
            )


def _ingest_claims(base_study, record, config, schema_version):
    defs = load_json_schema("extraction-record")["$defs"]
    names = _local_id_names(record)
    parked = []

    # A record analysis listed under several keys is the entity of its first.
    analysis_keys = {
        analysis.get("local_id"): keys[0]
        for analysis, keys in record_analysis_keys(record)
        if keys
    }

    def key_of(entity_class, item):
        if entity_class == "Analysis":
            return analysis_keys.get(item.get("local_id"))
        return _record_key(entity_class, item)

    def locate(entity_class, item):
        key = key_of(entity_class, item)
        if not key:
            return None
        if not is_content_key(key):
            parked.append({"entity": f"{entity_class}[{key}]", "reason": POSITIONAL_KEY_REASON})
            return None
        identity = _identity_for_key(base_study, key)
        if identity is None:
            parked.append({"entity": f"{entity_class}[{key}]", "reason": UNKNOWN_KEY_REASON})
        return identity

    synced = sync_record_entities(base_study, record, locate, config)
    counts = {
        "created": 0,
        "matched": 0,
        "rejected_paths": [],
        "entities": {"created": synced["created"], "matched": synced["matched"]},
        "parked_entities": parked,
        # Claims stay on the old entity of a rename candidate until a curator links them.
        **{
            name: synced[name]
            for name in (
                "unlocated",
                "unidentified",
                "duplicates",
                "rename_candidates",
            )
        },
    }
    def_names = {}
    # extraction_entity_links is keyed by (config, local_id) and local_ids repeat across
    # papers, so the base study prefixes them.
    local_ids = {
        f"{base_study.id}:{e.item['local_id']}"
        for e in synced["entities"]
        if e.item.get("local_id")
    }
    links = {
        link.local_id: link
        for link in ExtractionEntityLink.query.filter(
            ExtractionEntityLink.config_id == config.id,
            ExtractionEntityLink.local_id.in_(local_ids),
        )
    }
    claimed = []
    for record_entity in synced["entities"]:
        entity, item = record_entity.entity, record_entity.item
        def_name = _def_name(defs, def_names, record_entity)
        def_names[record_entity.path] = def_name
        if record_entity.entity_class == "Analysis":
            analysis = _analysis_for_key(base_study, key_of("Analysis", item))
            entity.analysis_id = analysis.id if analysis is not None else None
        if item.get("local_id"):
            local_id = f"{base_study.id}:{item['local_id']}"
            link = links.get(local_id)
            if link is None:
                link = links[local_id] = ExtractionEntityLink(
                    config_id=config.id, local_id=local_id, entity_id=entity.id
                )
                db.session.add(link)
            else:
                link.entity_id = entity.id

        # An entity's own fields; its entity lists (a study's tasks, a task's conditions,
        # a model's terms, the design's arms) are entities of their own.
        skip = {path for path, _ in CHILD_LISTS.get(record_entity.entity_class, ())}
        leaves, rejected = [], []
        _walk(defs, def_name, item, "", names, leaves, rejected, skip)
        counts["rejected_paths"].extend(
            f"{record_entity.entity_class}[{record_entity.path}].{path}" for path in rejected
        )
        claimed.append((entity, leaves))
    _upsert_claims(claimed, config, schema_version, counts)
    return counts


def _def_name(defs, def_names, record_entity):
    """The extraction-record $defs class of an entity's item (an Acquisition's modality)."""
    parent = record_entity.parent
    if parent is None and not record_entity.path:
        return "Study"
    owner = def_names[parent.path] if parent is not None else "Study"
    prefix = f"{parent.path}." if parent is not None and parent.path else ""
    dotted = record_entity.path[len(prefix):].rsplit("[", 1)[0]
    schema = {"$ref": f"#/$defs/{owner}"}
    for attribute in dotted.split("."):
        schema = defs[refs(schema)[0]]["properties"][attribute]
    return class_of(defs, schema, record_entity.item) or record_entity.entity_class


def _local_id_names(record):
    """Per-run local_ids mapped to the names a claim path can use instead."""
    names = {}
    for value in record.values():
        if not isinstance(value, list):
            continue
        for item in value:
            if not isinstance(item, dict) or "local_id" not in item:
                continue
            name = _record_key(None, item)
            if name:
                names[item["local_id"]] = name
            for term in item.get("terms") or []:
                term_name = (term.get("name") or {}).get("value")
                if term.get("local_id") and term_name:
                    names[term["local_id"]] = term_name
    return names


def _record_key(cls, item):
    if cls in ("CoordinateSet", "Table"):
        return item.get("local_id")
    name = item.get("name")
    if isinstance(name, dict) and name.get("value"):
        return name["value"]
    return None


def _key_value(value, names):
    value = extracted_value(value)
    return names.get(value, value)


def _walk(defs, name, obj, prefix, names, leaves, rejected, skip=()):
    """Collect (path, ExtractedValue) for every extracted field below ``obj``.

    ``skip`` holds dotted paths below ``obj`` that are not walked.
    """
    props = defs.get(name, {}).get("properties", {})
    for attribute, value in obj.items():
        path = f"{prefix}{attribute}"
        if value is None or path in skip or attribute not in props:
            continue
        schema = props[attribute]
        if isinstance(value, dict):
            cls = class_of(defs, schema, value)
            if cls is None:
                continue
            if is_extracted(defs, cls):
                leaves.append((path, value))
            else:
                _walk(defs, cls, value, f"{path}.", names, leaves, rejected, skip)
        elif isinstance(value, list) and value and all(isinstance(v, dict) for v in value):
            for item in value:
                cls = class_of(defs, schema, item)
                key_slots = DECLARED_KEYS.get(cls)
                if cls is None or is_extracted(defs, cls) or key_slots is None:
                    # No declared key: an index would be positional, so the path is
                    # rejected rather than stored as a guess.
                    rejected.append(f"{path}[]")
                    break
                predicate = ",".join(
                    f"{slot}={_key_value(item.get(slot), names)}" for slot in key_slots
                )
                _walk(defs, cls, item, f"{path}[{predicate}].", names, leaves, rejected)


def _upsert_claims(claimed, config, schema_version, counts):
    """Write the claims of ``claimed``, (entity, leaves) pairs, and this run's evidence.

    A record holds hundreds of claims, so they are read and written a statement per table
    rather than a row at a time.
    """
    entity_ids = list({entity.id for entity, _ in claimed})
    existing = {
        (entity_id, path, value_hash): claim_id
        for claim_id, entity_id, path, value_hash in db.session.execute(
            sa.select(
                FieldClaim.id, FieldClaim.entity_id, FieldClaim.field_path, FieldClaim.value_hash
            ).where(FieldClaim.entity_id.in_(entity_ids))
        )
    }
    stored = set(existing.values())
    runs = set(
        db.session.scalars(
            sa.select(FieldClaimRun.claim_id)
            .join(FieldClaim, FieldClaim.id == FieldClaimRun.claim_id)
            .where(FieldClaim.entity_id.in_(entity_ids), FieldClaimRun.config_id == config.id)
        )
    )
    new_claims, new_runs, evidence_of = [], [], {}
    for entity, leaves in claimed:
        for path, leaf in leaves:
            value = leaf.get("value")
            value_hash = sha256_of(value)
            claim_id = existing.get((entity.id, path, value_hash))
            if claim_id is None:
                claim_id = existing[(entity.id, path, value_hash)] = generate_id()
                new_claims.append(
                    {
                        "id": claim_id,
                        "entity_id": entity.id,
                        "field_path": path,
                        "schema_version": schema_version,
                        "value": value,
                        "extraction_status": leaf["extraction_status"],
                        "value_source": leaf.get("value_source"),
                        "value_hash": value_hash,
                        "origin": "extraction",
                    }
                )
                counts["created"] += 1
            else:
                counts["matched"] += 1
            if claim_id not in runs:
                new_runs.append({"claim_id": claim_id, "config_id": config.id})
                runs.add(claim_id)
            # One run's evidence for a claim is replaced, not appended, on re-upload; a
            # claim two leaves reach keeps the last one's.
            evidence = leaf["evidence"]
            evidence_of[claim_id] = [
                {
                    "id": generate_id(),
                    "claim_id": claim_id,
                    "status": evidence["status"],
                    "source": (evidence_set or {}).get("source"),
                    "spans": (evidence_set or {}).get("spans"),
                    "origin": "extraction",
                    "config_id": config.id,
                }
                for evidence_set in evidence.get("sets") or [None]
            ]
    replaced = [claim_id for claim_id in evidence_of if claim_id in stored]
    if replaced:
        db.session.execute(
            sa.delete(FieldClaimEvidence).where(
                FieldClaimEvidence.config_id == config.id,
                FieldClaimEvidence.claim_id.in_(replaced),
            )
        )
    for model, rows in (
        (FieldClaim, new_claims),
        (FieldClaimRun, new_runs),
        (FieldClaimEvidence, [row for rows in evidence_of.values() for row in rows]),
    ):
        if rows:
            # render_nulls: rows whose None columns differ stay in one batch.
            db.session.execute(sa.insert(model).execution_options(render_nulls=True), rows)


NO_STORED_PARSE_REASON = "no stored coordinate parse of the paper holds the analysis's key"
BACKFILL_BATCH_SIZE = 500

# Each stored parse of the papers in a batch, newest first: its parse_id, its verdicts, and
# its roles by key. Only the keys and roles leave the database, not the parse documents.
_PARSE_ROLES_SQL = sa.text(
    """
    SELECT r.base_study_id,
           r.result_data ->> 'parse_id' AS parse_id,
           r.result_data -> 'verdicts' AS verdicts,
           (SELECT jsonb_object_agg(a ->> 'key', a -> 'role')
              FROM jsonb_array_elements(
                     CASE WHEN jsonb_typeof(r.result_data -> 'analyses') = 'array'
                          THEN r.result_data -> 'analyses' ELSE '[]'::jsonb END) AS a
             WHERE a ->> 'key' IS NOT NULL) AS roles
      FROM pipeline_study_results r
      JOIN pipeline_configs c ON c.id = r.config_id
      JOIN pipelines p ON p.id = c.pipeline_id
     WHERE p.name = :pipeline AND r.base_study_id IN :base_study_ids
     ORDER BY r.base_study_id, r.date_executed DESC NULLS LAST, r.created_at DESC, r.id DESC
    """
).bindparams(sa.bindparam("base_study_ids", expanding=True))


def backfill_roles(apply=False, base_study_id=None, batch_size=BACKFILL_BATCH_SIZE):
    """Set the role of analyses written before roles were columns.

    Only analyses with no role and a ``source_id`` are read, in papers with a stored
    coordinate parse. An analysis of a pipeline Study (current or history) takes, by key,
    the first of:

    1. the newest relabel: a revision's ``relabel`` verdict for the key, with that
       revision's role for it; ``relabelled_by`` records the revision, so no later parse
       replaces it;
    2. the role in the parse the analysis was written from (its metadata's ``parse_id``);
    3. the role the upload wrote in its metadata;
    4. the newest other stored parse holding the key; where those parses disagree, the
       analysis is listed under ``disagreements``.

    "Newest" orders stored parses by ``date_executed``, then ``created_at``, then id. An
    analysis of any other version whose ``source_id`` is an analysis (a clone) takes its
    parent's role, ``relabelled_by``, outcome and ``from_prior_study``, once the parent has
    a role. A pipeline analysis left unmatched is reported; an unmatched one of another
    version is a legacy analysis and only counted.

    Papers are read ``batch_size`` at a time. On ``apply`` each batch also gives a new
    result the outcome the paper's latest record claimed for it, moves ``role`` and
    ``from_prior_study`` out of metadata, marks the changed Studies for a shard rebuild,
    recomputes the papers' media flags and commits, so locks last one batch. Nothing is
    written unless ``apply``.
    """
    bases = (
        sa.select(PipelineStudyResult.base_study_id)
        .join(PipelineConfig, PipelineConfig.id == PipelineStudyResult.config_id)
        .join(Pipeline, Pipeline.id == PipelineConfig.pipeline_id)
        .where(Pipeline.name == PARSE_PIPELINE)
        .distinct()
        .order_by(PipelineStudyResult.base_study_id)
    )
    if base_study_id is not None:
        bases = bases.where(PipelineStudyResult.base_study_id == base_study_id)
    base_ids = db.session.scalars(bases).all()
    summary = {
        "matched": {},
        "matched_by": {},
        "unmatched": [],
        "legacy_unmatched": 0,
        "disagreements": [],
    }
    for start in range(0, len(base_ids), batch_size):
        end = start + batch_size
        _backfill_batch(base_ids[start:end], apply, summary)
        if apply:
            db.session.commit()
    summary["applied"] = bool(apply)
    return summary


def _parse_roles(base_study_ids):
    """Per paper: its stored parses' roles by parse_id, newest first, and its relabels."""
    papers = {}
    rows = db.session.execute(
        _PARSE_ROLES_SQL, {"pipeline": PARSE_PIPELINE, "base_study_ids": base_study_ids}
    )
    for base_study_id, parse_id, verdicts, roles in rows:
        paper = papers.setdefault(base_study_id, {"parses": {}, "relabels": {}})
        roles = roles or {}
        paper["parses"][parse_id] = roles
        for verdict in verdicts or []:
            if verdict.get("verdict") != "relabel":
                continue
            role = roles.get(verdict.get("key")) or verdict.get("role")
            if role:
                paper["relabels"].setdefault(verdict["key"], (role, parse_id))
    return papers


def _parse_role(analysis, paper):
    """``(role, relabelled_by, matched_by, other_roles)`` for a pipeline analysis, by key."""
    key = analysis.source_id
    if key in paper["relabels"]:
        role, parse_id = paper["relabels"][key]
        return role, parse_id, "relabel", None
    metadata = analysis.metadata_ or {}
    own = paper["parses"].get(metadata.get("parse_id")) or {}
    if own.get(key):
        return own[key], None, "own_parse", None
    if metadata.get("role"):
        return metadata["role"], None, "upload", None
    roles = [roles[key] for roles in paper["parses"].values() if roles.get(key)]
    if not roles:
        return None, None, None, None
    return roles[0], None, "other_parse", roles


def _backfill_batch(base_study_ids, apply, summary):
    candidates = db.session.execute(
        sa.select(Analysis, Study)
        .join(Study, Study.id == Analysis.study_id)
        .where(
            Analysis.role.is_(None),
            Analysis.source_id.isnot(None),
            Study.base_study_id.in_(base_study_ids),
        )
        .order_by(Study.base_study_id, Analysis.id)
    ).all()
    if not candidates:
        return
    papers = _parse_roles(base_study_ids)
    empty = {"parses": {}, "relabels": {}}
    # Each resolved analysis's (role, relabelled_by, outcome, from_prior_study); its
    # outcome is filled in on apply.
    resolved = {}
    clones = []
    for analysis, study in candidates:
        if study.source not in PIPELINE_STUDY_SOURCES:
            clones.append((analysis, study))
            continue
        paper = papers.get(study.base_study_id, empty)
        role, relabelled_by, matched_by, roles = _parse_role(analysis, paper)
        if role is None:
            summary["unmatched"].append(
                {
                    "analysis_id": analysis.id,
                    "study_id": study.id,
                    "key": analysis.source_id,
                    "reason": NO_STORED_PARSE_REASON,
                }
            )
            continue
        if roles and len(set(roles)) > 1:
            summary["disagreements"].append(
                {"analysis_id": analysis.id, "key": analysis.source_id, "roles": roles}
            )
        prior = (analysis.metadata_ or {}).get("from_prior_study")
        resolved[analysis.id] = (analysis, study, role, relabelled_by, None, prior)
        _count(summary, role, matched_by)

    # A clone's source_id is the analysis it was cloned from, which may itself be a clone.
    parents = {
        a.id: a
        for a in Analysis.query.filter(
            Analysis.id.in_([a.source_id for a, _ in clones]), Analysis.role.isnot(None)
        )
    }
    pending = clones
    while pending:
        waiting = []
        for analysis, study in pending:
            if analysis.source_id in resolved:
                _, _, role, relabelled_by, outcome, prior = resolved[analysis.source_id]
            elif analysis.source_id in parents:
                parent = parents[analysis.source_id]
                role, relabelled_by = parent.role, parent.relabelled_by
                outcome, prior = parent.outcome, parent.from_prior_study
            else:
                waiting.append((analysis, study))
                continue
            resolved[analysis.id] = (analysis, study, role, relabelled_by, outcome, prior)
            _count(summary, role, "parent")
        if len(waiting) == len(pending):
            summary["legacy_unmatched"] += len(waiting)
            break
        pending = waiting
    if not apply or not resolved:
        return

    records = latest_records(
        list({s.base_study_id for _, s, role, *_ in resolved.values() if role in OUTCOME_ROLES})
    )
    changed = set()
    # Parents before their clones: dict order is the order they were resolved in.
    for analysis_id, (analysis, study, role, relabelled_by, outcome, prior) in resolved.items():
        analysis.role = role
        analysis.relabelled_by = relabelled_by
        if role in OUTCOME_ROLES and analysis.outcome is None:
            if study.source in PIPELINE_STUDY_SOURCES:
                outcome = _record_outcome(
                    records.get(study.base_study_id, NO_RECORD),
                    analysis.source_id,
                    study.base_study_id,
                    study.source_id,
                )
            elif analysis.source_id in resolved:
                outcome = resolved[analysis.source_id][4]
            analysis.outcome = outcome
        if analysis.from_prior_study is None:
            analysis.from_prior_study = prior
        # The columns are the one copy; an older ingest kept these in metadata.
        metadata = analysis.metadata_ or {}
        if "role" in metadata or "from_prior_study" in metadata:
            analysis.metadata_ = {
                k: v for k, v in metadata.items() if k not in ("role", "from_prior_study")
            }
        resolved[analysis_id] = (analysis, study, role, relabelled_by, analysis.outcome, prior)
        changed.add(study)
    db.session.flush()
    for study in changed:
        _touch(study)
    recompute_media_flags(sorted({s.base_study_id for s in changed}))


def _count(summary, role, matched_by):
    summary["matched"][role] = summary["matched"].get(role, 0) + 1
    summary["matched_by"][matched_by] = summary["matched_by"].get(matched_by, 0) + 1
