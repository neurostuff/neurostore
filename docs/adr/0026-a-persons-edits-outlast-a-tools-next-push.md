# 0026. A person's edits in Compose outlast a tool's next push

Status: proposed; the record is built in Compose (2026-12-15). Synthesizer keeps the edits (neurostuff/synthesizer#26), and the website records them (#2033).

## Context

Synthesizer pushes a finished review to Compose as a project. Until now:
- each push replaced the curation board, the studyset and the annotation;
- the website kept those parts read-only until the owner unlocked them, warning that the next push would undo any edit;
- nothing recorded which of the tool's decisions a person disagreed with.

The plan for the MVP splits the work:
- **Synthesizer, on the user's machine, is for tuning the criteria.** Disagreeing with a judge there changes the criteria, not one study.
- **Compose is where a person fixes individual studies and analyses** to get the final meta-analysis right.
- **The loop back is optional.** After a round of fixes in Compose, the person can re-run the meta-analysis there, or bring the fixes back to Synthesizer, which proposes criteria changes and pushes again.

For that, two things must hold:
- a fix made in Compose must survive the next push;
- the tool must know which decisions a person changed, who changed them and when.

Meanwhile, Compose's curation board is being rebuilt:
- #2010 and its follow-ups move saves to a queue and then to changesets;
- #1977 stores the board in tables;
- a later redesign is to center the board on reviewing an agent's decisions instead of a manual first pass.

## Decision

1. **Compose records each edit a person makes to a decision a tool made,** as an append-only row in `decision_edits`. A row holds:
   - the project, user and time, all set by the server;
   - the kind: `study` (a record's place on the curation board) or `analysis` (an analysis's inclusion in an annotation column, which is a meta-analysis);
   - the item, its value before and after, the tool whose decision it was, and an optional note.

   `POST` and `GET /projects/{id}/decision-edits`; only the owner and admins.
2. **The website records them only when the tool declares that it keeps edits,** with `provenance.managed.keeps: "edits"`. It compares the state before and after each change in its stores, not at each control. So the record doesn't depend on how the board saves.
3. **The tool keeps them.** Before a push it reads the project's state and the edits.
   - A decision a person changed since the last push keeps the person's value, on this push and on later ones, until the person sets it back to the tool's decision.
   - What the tool didn't make is left alone: a record the person imported, a column or meta-analysis they added, a spec they changed.
   - Compose's state is the truth for values. The records say which changes a person made, who made them and when.
4. **No lock for a tool that keeps edits.** The website shows a notice instead. A tool that doesn't declare it, and any project pushed before this, keeps the lock.
5. **The server stays generic.** It stores edits and doesn't interpret them, and it never merges a push with edits. Keeping edits is the tool's job, because only the tool knows its decisions.

## Consequences

- **A person's fix survives later pushes, and the tool can learn from it.** In Synthesizer, an edit becomes a disagreement with the judge's screening or selection decision. Those are grouped by criterion to propose criteria changes, as the review page's verdicts are.
- **Versions:** a project is the latest push with the person's edits laid over it. Results and their snapshots are kept as before ([ADR 0025](0025-every-write-is-recorded-per-request.md)).
- **The record and the state can disagree.** A save can fail after its edit was recorded, or a script can change a decision with no record. The tool trusts the state and reports a change without a record as "not recorded".
- **Only the website records edits.** Changes made through the API by scripts or other agents have no edit record; the activity table still holds their writes.
- **For the curation work in progress:**
  - When stubs move to changesets, the before-and-after comparison moves to where the changeset ops are built.
  - A browser save must keep the provenance keys the website doesn't model (`managed`, `origin`, the tool's review document).
  - A redesigned board would write the same records from its own review controls.
- **Collaborators:** each row names its user. A membership model will decide who may record and read edits.

## Rejected

- **Detecting edits at push time,** by comparing Compose with what the last push wrote. It needs no change to the website, but it gives no who or when, and an edit is known only afterwards. (The tool still compares, to catch changes without a record.)
- **Edits in the project's provenance.** They would be saved together with the board, but whatever the client sends would overwrite them, every save would rewrite them, and they would depend on the save path being rebuilt. Analysis edits are saved to NeuroStore, not the project, in any case.
- **The server merging a push with the edits.** It would need each tool's model of its decisions.
- **Keeping the lock with new wording.** Every fix would take an extra click, and the lock says nothing about learning from the fix.
