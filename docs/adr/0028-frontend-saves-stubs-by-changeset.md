# 0028. The Compose frontend saves stub edits as changesets and settings as a stub-less PUT, through one queue

Status: accepted, building in the frontend's "Small curation writes" PR; supersedes [0026](0026-curation-frontend-moves-in-three-stacked-prs.md)

## Context

The Compose frontend saved a project by PUTting the whole document, stubs included. On the largest project
that body is 105 MB, over nginx's 100 MB `client_max_body_size`, so every save failed with 413
(neurostuff/neurostore#1973). [ADR 0024](0024-curation-stubs-as-rows.md) moved stubs into rows and added
`POST /projects/{id}/curation-stubs` (changesets) and `PUT /projects/{id}?keep_stubs=true` (a document whose
`stubStudies` the server ignores).

The goal here is only that no write from the frontend carries a large body. Reads stay as they are: the page
still loads the whole project with `GET /projects/{id}`, and every view that reads all stubs, counts
included, keeps reading the store.

## Decision

- **One queue per project.** Both routes bump `projects.updated_at`, and a changeset is refused when the
  `updated_at` it carries is stale. Two saves in flight at once would refuse each other, so every save goes
  through the project's single-flight save queue
  (`compose/neurosynth-frontend/src/helpers/SaveQueue.ts`), one request at a time, in the order the user made
  the edits.
- **Each store action enqueues the op it made.** A stub edit enqueues `remove`, `add`, `update` or `move`; a
  drag's `move` carries the destination index in the fully loaded column. Any other change enqueues
  `settings`. The action also applies the change to the store at once, as before. The store is not diffed.
- **Batches keep the user's order.** The server applies a changeset as remove, then add, then update, then
  move. A batch is the longest run from the front of the queue whose kinds never go backwards in that order;
  the next run is the next request. A `settings` op is a request of its own, and settings ops in a row become
  one PUT of the latest state. An `update` merges into an earlier pending `update` of the same stub, unless a
  `settings` op or an `add` or `remove` of that stub sits between them. Moves are never merged, since each
  index depends on the moves before it.
- **A request holds at most 15,000 stubs.** Stubs in the largest project average 2.4 KB (105 MB over 43,343
  stubs), so 15,000 is about 36 MB, and still about 75 MB if every stub were 5 KB. Almost every import is one
  request; only an import of more than 15,000 stubs is split.
- **Stale saves.** A changeset carries the `updated_at` the client holds and the server checks it, so a
  changeset sends no GET first. The keep_stubs PUT has no server-side check, so it is preceded by
  `GET /projects/{id}?include_provenance=false` (about 1 KB) to compare `updated_at`. A 409 or a mismatch
  shows the out-of-sync message and stops the queue.
- **After a save** the client keeps the `updated_at` from the response and writes the store's project, with
  its stubs, into the `['projects', id]` query cache. It does not refetch the project, and does not cache the
  PUT's response, which holds the stub-less document that was sent.
- **Failures.** A request is retried 3 times. If it still fails, it and everything after it stay queued, the
  user sees the error, and the next edit tries again. Nothing is rolled back; the store keeps every edit.

## Consequences

- A stub edit is a request of a few hundred bytes, and a settings save is the stub-less document, a few KB.
  The largest project saves again without #1973's gzip.
- The page load is still a 105 MB GET for the largest project. Loading stubs in pages and reading counts from
  `/curation-summary` are future work.
- A split import can be partly saved: the requests before the failed one are stored, the rest are not, until
  the queue succeeds.
- A drag's index is exact only because the whole column is loaded. Paged columns would need another rule.
- "Promote all" sends one `move` per stub, so a large board sends up to 15,000 moves in a request. The
  server's move loop scans the source column for each stub. Timed in plain Python (no database) for 15,000
  moves out of a 40,000-stub column: 0.08 s when the moved stubs are at the top in board order, as promote-all
  sends them; 6.2 s when scattered; 9.7 s when at the bottom. All are well under nginx's 60 s timeout, so bulk
  moves are kept as they are. A lookup by stub id only halved the worst case (5.4 s) and was not built. Timing
  a real promote-all on the largest project before release is worth doing, but does not block this.

## Rejected

- **Diffing the store before and after each save.** It needs no change to the actions, but compares 40k
  stubs on every edit and turns intent (a move) into guesses (a remove and an add).
- **A fixed 2,000-stub chunk for imports.** It turns a large import into tens of requests for no gain; the
  limit only has to stay under nginx's.
- **Splitting by measured body size.** Exact, but a lot of work for imports of more than 15,000 stubs,
  which are rare.
- **Two queues, one per route.** Each save bumps `updated_at`, so the queues would 409 each other.
