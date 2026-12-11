# 0023. A record is kept per parse it read

Status: accepted, built

## Context

The study_schema ingester keeps one pipeline Study per paper, every coordinate parse whole (a PARSE_PIPELINE PipelineStudyResult), and the analyses a newer parse drops on a non-public history Study. A record's PipelineConfig names the producer version of the parse it read (`parse_version`) and, since [ADR 0018](0018-record-config-names-its-runs.md), the runs that made it. The parse itself was named only in the result's `file_inputs`.

The record result was looked up by config and paper and overwritten, and its per-analysis PipelineAnalysisResult rows by config, paper and analysis key. A later record from the same config, read from another parse of the paper, replaced the earlier record, and the parse it named went with it. A new producer version gets a new config, so ns-pond's nu-v24 re-parse would happen to leave its 67,619 v23-era records in place. A re-parse by the same producer version, a pondie revision read by the same runs, or a re-upload of the same record against a newer parse would not. The requirement (James, 2026-12-08): a record that read an older version of a paper can still be queried and related to that version after a newer one exists.

## Decision

**Key.** `pipeline_study_results.parse_id` holds a stored parse's own parse_id, or the parse a record read. A record result is one per (config, paper, parse read): `uq_psr__config_study_parse`. A record from the same config read from another parse is a new result beside the earlier one. The same record for the same parse, with the same run_id, is a replay and leaves the result as it was, its `date_executed` included. Any other record for that config, paper and parse replaces it, as before.

**Analysis results.** `pipeline_analysis_results.study_result_id` names the record result each row is an entry of, unique per (record result, analysis key). A record's rows are exactly its entries: a replacement's dropped entries are deleted, and a replay keeps the rows' ids.

**run_id.** A run_id names one document per config, paper and, for a record, parse read: one run's records of two parses are two records, and the same run_id with another record for the same parse is still RUN_ID_REUSED. A parse run's run_id still names one parse per paper (`uq_psr__config_run_study`, now a partial index over every row but a record: those whose `parse_id` is null or their own document's).

**Current record.** `analysis_features.current_record_results` (and `latest_records`, which reads it) picks the latest record read from the paper's current parse, else the latest of any, by `date_executed` as before. Feature rows (`analysis_features`), the outcome a role change restores (`_claimed_outcome`) and the role backfill read that record. A record upload writes conditions and outcomes onto the paper's analyses only when it is the current record after it is stored; an older one, uploaded or replayed later, is stored and its claims ingested, and the summary says `current: false`. Studyset releases export those conditions and outcomes and test only that a record exists, so they need no change.

**Revisions after the record.** A revision of the parse the current record read gives the analyses it made what the record gave the ones they replaced, as a record of that revision would: conditions and outcome through the replacing verdicts (`_apply_current_record`, reusing the rules for a record of an older parse uploaded late: derived, an inverse half's conditions negated, a merged analysis taking the last entry that has them), and feature rows (`sync_analysis_features` maps the record's keys through the same verdicts, an inverse half's sides swapped, the last entry winning). So ns-pond can send a new parse as a revision and not send the record again. The revision chain (`revisions_between`, `replaced_by`) lives in `stored_parses.py`, shared by both.

**Claims.** Unchanged: claims are linked to configs, and the carry-forward through revisions (`_revisions_since`, `_carry_claims`) runs for each record from the parse it read. Re-resolving set-aside keys after a new parse re-ingests each stored record oldest first, so a claim two records share keeps the newest one's evidence.

**API.** Each pipeline-study-result carries `parse_id`, and `GET /pipeline-study-results/?study_id=<paper>&parse_id=<parse>` returns that stored parse and every record read from it. `file_inputs` is served as stored (a record's is a list naming its parse and parsed paper).

**Migration.** The column is backfilled from a parse's `result_data.parse_id` and a record's `file_inputs` coordinate_parse fingerprint, and `study_result_id` from (config, paper), which named one record until now. A row whose record stayed on a base study merged away matches none and keeps a null. A merge keeps on the old base study a parse the keeper already stores.

## Consequences

- Each paper keeps every record its configs made, one per parse read; a paper re-parsed N times by one producer version may hold N records of that config.
- `parse_id` names a record's parse in one indexed column, so `stored_parse_result` and the API filter on it instead of the JSON.
- `extraction_entity_links` is still keyed by (config, local_id): two records of one config that reuse a local_id link it to the later record's entity. The review import reads these links for the record it loads.
- The generic per-pipeline readers (a base study's `features`, through `BaseStudy.display_features`, and an annotation's pipeline columns) still take a pipeline's latest result by date. They show another record than the current one only when a record of an older parse is dated after one of the current parse.
- A revision reaches the record of the parse it revises without the record being sent again (ns-pond's carried records): the revision's `revision_of` is the record's `parse_id`, and its verdicts map each record analysis to its replacements, onto which `_carry_claims` copied the claims. A re-parse that is not a revision has no such link: its records are found through the paper (`study_id`), and a record analysis maps to the new parse only where its content key is unchanged.
- The downgrade fails while a config holds two records of one paper.

## Rejected

- **A new config per parse** (parse_id in `config_args`). One config per paper per run, and ADR 0018's configs would no longer name a combination of runs.
- **Keying analysis results by parse_id instead of the record result.** Two columns to agree with the record, and a merge that keeps the record on the old base study while moving its rows would break the join; the foreign key follows the row.
- **Parse rows with a null `parse_id`, the column naming only what a record read.** It keeps the run index a plain `parse_id IS NULL`, but the parse would then be found by its JSON, and the filter for a parse and its records would need two conditions.
