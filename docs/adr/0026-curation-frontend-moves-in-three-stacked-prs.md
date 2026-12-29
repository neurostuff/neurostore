# 0026. The curation frontend moves off the whole-provenance PUT in three PRs, stacked on #1977

Status: superseded by ADR 0028. On 2026-12-17 the scope was cut to keeping the whole-document GET and only
shrinking writes, with no PR 3.

## Context

neurostuff/neurostore#1977 stores curation as rows (ADR 0024) and adds `GET` and `POST
/projects/{id}/curation-stubs`, `GET /projects/{id}/curation-summary`, and the `include_stubs`, `keep_stubs`
and `include_provenance` parameters. The largest project's PUT was 104.9 MB and failed with a 413. The
frontend still read and wrote the whole document.

## Decision

The frontend work was split so that each PR could be reviewed on its own, and the riskiest part, the save
mechanism, landed first and alone:

1. **PR 1: the save queue only** (ADR 0025, neurostuff/neurostore#2010). No API change. Based on #1977's
   branch.
2. **PR 2: the new API.** Load with `include_stubs=false`, read stubs per column in pages of 200, take
   counts from `curation-summary`, and save with `POST curation-stubs` changesets that carry `updated_at`.
   Settings saves use `PUT ?keep_stubs=true`, and imports send stubs in chunks of 2,000.
3. **PR 3: server-side pagination and filtering.** Table filtering and sorting become `curation-stubs` query
   parameters.

## Consequences

- PR 1 cannot merge before #1977.
- Cypress checks that no request sends the whole body belong to PR 2. PR 1's Cypress covers one PUT for
  rapid edits, the navigation dialog, and a retry after a 500.

## Rejected

- **One frontend PR.** The queue rewrite does not depend on the API and is the riskiest piece. Reviewing it
  inside a data-layer rewrite would hide it.
- **The queue rewrite in a PR based on `master`, before #1977's stack.** It could not use the new routes
  without being rebased later.
- **Client-side filtering and export for good.** Rejected at the time, because server-side pagination moves
  less data both ways. ADR 0028 revisits this.
