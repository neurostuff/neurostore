# Architecture decision records

Decisions behind neurostore's /review app and its base studies that are hard to reverse, surprising without context, or real trade-offs. The current design is in [../review/DESIGN.md](../review/DESIGN.md), and the glossary of terms in [../review/CONTEXT.md](../review/CONTEXT.md).

| ADR | Decision | Status |
| --- | --- | --- |
| [0001](0001-edit-log-not-edited-documents.md) | A review is an append-only edit log, with the edited documents as a cache | accepted |
| [0002](0002-server-applies-structural-and-coordinate-ops.md) | Structural and coordinate ops are applied only on the server | accepted |
| [0003](0003-offsets-are-code-points.md) | Character offsets are Unicode code points; the front end converts at the boundary | accepted |
| [0004](0004-derived-coordinate-verdicts.md) | Coordinate verdicts are derived from the reviewer's analyses, never stored | accepted |
| [0005](0005-fulltexts-table.md) | Full texts live in a shared `fulltexts` table with a code-side source preference | accepted, backfill not built (#1844) |
| [0006](0006-json-schema-beside-openapi.md) | JSON Schema 2020-12 body contracts beside an OpenAPI 3.0 spec with no operationIds | accepted |
| [0007](0007-restrict-delete.md) | A paper with a review source cannot be deleted (RESTRICT) | accepted |
| [0008](0008-provenance-wrapper.md) | Provenance travels in a wrapper beside the record, never inside it | accepted |
| [0009](0009-stable-entity-ids.md) | Entities get a neurostore-minted stable id, kept on the StudyEntity; a rename does not re-hash | accepted, built |
| [0010](0010-one-reference-review.md) | At most one reference review per source, enforced by a partial unique index | accepted |
| [0011](0011-core-app-layering.md) | The review package is a pure `core/` and an `app/` layer, sharing typed errors in `review/errors.py` | accepted, built |
| [0012](0012-offline-queue-one-tab-per-review.md) | Unsaved ops are kept in IndexedDB, and a Web Lock lets one tab edit a review | accepted, built |
| [0013](0013-revision-of-original-read-from-current-parse.md) | The ingester accepts a revision of the original parse that names the current parse as read | accepted, built |
| [0014](0014-spec-generates-every-api-type.md) | Every API type is generated from the spec; batch bounds live only in the served contract | accepted, built |
| [0015](0015-base-study-identifiers.md) | Every article id of a base study is one row, unique across active base studies, resolved by one query | accepted, built |
| [0016](0016-base-study-search-bm25.md) | Base-study text search runs on BM25 indexes inside Postgres (ParadeDB's pg_search) | accepted, built |
| [0017](0017-paper-links-and-licences.md) | A paper's links and licences are stored as rows and categories from the upload, and served nowhere yet | accepted, built |
| [0018](0018-record-config-names-its-runs.md) | A record's pipeline config holds the runs that made it (record, evidence, normalize), so another run is another config | accepted, built |
| [0019](0019-analysis-features-query-surface.md) | Analyses are queried through typed features resolved from the latest record at ingest, not by reading records | accepted, built |
| [0020](0020-public-queries-over-materialized-datasets.md) | Public aggregate queries compile a SoQL subset over materialized public datasets, under a read-only role, a cost gate and per-client limits | accepted, built |
| [0021](0021-agents-act-for-users-on-an-agents-audience.md) | AI agents act for a user on tokens for a second Auth0 API, with `read`/`write` scopes and none of the user's roles | accepted, backends and Auth0 tenants set up |
| [0022](0022-fulltexts-served-by-licence.md) | Full texts are served by id, with the text only when its copy may be passed on | accepted, built |
| [0023](0023-a-record-is-kept-per-parse-it-read.md) | A study_schema record result is one per config, paper and parse read, so a newer parse's record never replaces an older one | accepted, built |
| [0024](0024-curation-stubs-as-rows.md) | A Compose project's curation is stored as rows, with citation fields shared per Neurostore id | accepted, backend built |
| [0025](0025-project-saves-go-through-a-save-queue.md) | Compose project saves go through a standalone save queue, not a debounce inside the store | accepted, built |
| [0026](0026-curation-frontend-moves-in-three-stacked-prs.md) | The curation frontend moves off the whole-provenance PUT in three PRs, stacked on #1977 | superseded by 0028 |
| [0027](0027-compose-uses-a-data-router.md) | The Compose frontend uses a react-router data router instead of `<BrowserRouter>` | accepted, built |
| [0028](0028-frontend-saves-stubs-by-changeset.md) | The Compose frontend saves stub edits as changesets and settings as a stub-less PUT, through one queue | accepted, building; supersedes 0026 |

Each file has Status, Context, Decision and Consequences, and names what was rejected.
