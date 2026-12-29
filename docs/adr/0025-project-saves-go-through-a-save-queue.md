# 0025. Compose project saves go through a standalone save queue, not a debounce inside the store

Status: accepted, built (neurostuff/neurostore#2010)

## Context

The Compose project store saved by calling `updateProjectInDBDebounced()` from 27 actions. That function kept
a timer in store metadata and sent the save through a React Query `mutate` function stored in metadata. It
had these bugs:

- It took a snapshot of the store before an awaited GET, so an edit made during that GET was not in the PUT,
  yet the unsaved flag was cleared.
- Two saves could overlap, and the GET-then-PUT out-of-sync check raced with them.
- A failed PUT was never retried.
- The tab-close warning flag was cleared after every save, including a failed one.
- Leaving a project's pages did not wait for an unsent edit.

The bugs came from where the code lived, in store metadata with a React mutation as the sender, so none of
them could be fixed or tested without React.

## Decision

- `SaveQueue` (`compose/neurosynth-frontend/src/helpers/SaveQueue.ts`) is a class with no React or zustand in
  it. It is generic over its op type, with `send`, `coalesce` and `classifyError` passed in. There is one
  queue per project.
- `enqueue(op)` adds an op and restarts a 2.5 second wait. `flush()` sends now. Its promise resolves once the
  queue is empty and rejects with a typed error when it cannot be emptied. Calls to `flush()` made at the same
  time share one promise.
- One send runs at a time. Edits made during a send go in the next batch. A failed batch goes back in front
  of newer ops and is never dropped.
- A network error, 5xx, 429 or 408 is retried 3 times, 2 seconds apart. After that the queue is `failed` and
  keeps its ops, and the next edit or flush tries again. 401, 403, 404 and 422 are not retried. A 409, or a
  pre-save check that finds a newer server copy, stops the queue as `conflict` until the page is reloaded.
- The project queue has one op, "save the current project", which is built from the store when it is sent.
  A save always carries the latest edits.
- A zustand middleware (`stores/middleware/autosave.ts`) wraps a declared list of the actions that change
  saved data and enqueues a save after each. Loading, clearing and metadata actions are not on the list and
  never save.
- The queue's status (`idle`, `scheduled`, `flushing`, `retrying`, `failed`, `conflict`) and pending count
  are read with `useSyncExternalStore`. The unsaved, saving and error flags are derived from them.
- Leaving a project's pages (`/projects/:id/*`) with unsent edits shows a dialog, flushes, and leaves only
  when the save works. After the queue's retries fail, the dialog offers "Try again" and "Stay on this page".
  On a conflict it offers only "Stay on this page". Closing the tab shows the browser's leave-site warning
  whenever the queue is not idle, including after a failure.

## Consequences

- PR 1 still sends the whole document with `PUT /projects/{id}`. Its out-of-sync check is
  `GET /projects/{id}?include_provenance=false`, compared with the `updated_at` the store holds. Because the
  queue is generic, a later PR can change the op type and `send` without rewriting the queue.
- A queue that holds unsent edits is kept when the store is cleared. Only an idle queue is removed. If the
  store then holds a different project, that queue's save fails rather than sending the wrong project.
- There is no cap on the wait. Continuous editing delays the save until a pause, as before.
- The in-app guard needs a react-router data router for `useBlocker`. See ADR 0027.
- The study store is unchanged. It saves on an explicit button and has no wait to debounce.

## Rejected

- **Fixing the old debounce in place.** Each fix would have patched around the shape that caused the bugs,
  and the code would still need React to test.
- **Exponential backoff.** 3 retries at a fixed 2 seconds ride out a short drop, and the user sees the failed
  state sooner.
- **Rolling back and refetching after a failed save.** That loses a curator's work after a brief network
  drop. The queue keeps the ops instead.
- **Saving on any store change.** Loading, clearing and syncing would all fire saves and need opt-outs. A
  declared list says exactly which actions save.
- **A "leave anyway" button when saves keep failing.** It throws away unsaved work. The tab-close warning
  stays the way out.
- **Retrying forever inside the dialog, with only "Stay".** With a 422 or a dead server it never ends and
  gives the user nothing to do. "Try again" after the queue's retries lets the user choose.
