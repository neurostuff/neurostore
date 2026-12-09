"""Finding the coordinate parses stored for a paper. Read-only: nothing is created.

A stored parse is a PARSE_PIPELINE PipelineStudyResult whose ``parse_id`` is its own; a
record's result names the parse it read in the same column."""

import sqlalchemy as sa

from neurostore.models import Pipeline, PipelineConfig, PipelineStudyResult
from neurostore.models.data import PARSE_PIPELINE


def stored_parse_result(session, base_study_id, parse_id):
    """The PipelineStudyResult holding the parse ``parse_id`` of the base study; None when
    it is not stored."""
    return session.scalar(
        sa.select(PipelineStudyResult)
        .join(PipelineConfig, PipelineStudyResult.config_id == PipelineConfig.id)
        .join(Pipeline, PipelineConfig.pipeline_id == Pipeline.id)
        .where(
            Pipeline.name == PARSE_PIPELINE,
            PipelineStudyResult.base_study_id == base_study_id,
            PipelineStudyResult.parse_id == parse_id,
        )
        .limit(1)
    )


def stored_parse(session, base_study_id, parse_id):
    """The parse ``parse_id`` of the base study, as uploaded; None when it is not stored."""
    result = stored_parse_result(session, base_study_id, parse_id)
    return result.result_data if result is not None else None


def parse_chain(session, base_study_id, parse_id):
    """The stored parse ``parse_id`` and the parses it revises, the original first; empty when
    one of them is not stored."""
    chain = []
    while parse_id is not None:
        parse = stored_parse(session, base_study_id, parse_id)
        if parse is None:
            return []
        chain.append(parse)
        parse_id = parse.get("revision_of")
    return list(reversed(chain))


#: The verdicts whose analysis is replaced by the keys they name.
REPLACING = ("split", "merge", "edit")


def revisions_between(session, base_study_id, read, current):
    """The stored revisions from the parse ``read`` to the parse ``current``, oldest first;
    empty when ``current`` is not reached from ``read`` by revisions alone."""
    chain = []
    while current is not None and current != read:
        parse = stored_parse(session, base_study_id, current)
        if parse is None or not parse.get("revision_of"):
            # Reached through a re-parse, not revisions: no verdicts map the old keys.
            return []
        chain.append(parse)
        current = parse["revision_of"]
    return list(reversed(chain)) if current == read else []


def replaced_by(revisions, key):
    """The keys ``key`` became through the replacing verdicts of ``revisions``; empty when
    none replaced it."""
    keys = [key]
    for revision in revisions:
        mapped = {
            v["key"]: v["replaced_by"]
            for v in revision.get("verdicts") or []
            if v["verdict"] in REPLACING
        }
        keys = [new for k in keys for new in mapped.get(k, [k])]
    return sorted(set(keys)) if keys != [key] else []
