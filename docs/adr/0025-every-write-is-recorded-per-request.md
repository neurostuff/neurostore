# 0025. Every write is recorded, with the verified channel and what the client declared

Status: proposed; built in Store, Compose and the MCP server (2026-12-14)

## Context

Agents now write to Store and Compose as their users, through three channels:

- **Agent sign-in** ([ADR 0021](0021-agents-act-for-users-on-an-agents-audience.md)): a token for the agents audience from the device flow or a localhost callback. Synthesizer's push to Compose works this way.
- **On-behalf-of tokens** from the MCP server (#1949), which carry `act`.
- **API keys** (`nsk_…`, #1902), which scripts and agents also use.

Each delegated write was logged only to a Python logger (`agent write … user= agent= actor=`). The database never saw it, and API-key writes weren't logged at all. Readers of a project couldn't tell that an agent had built it.

The first answer was Synthesizer-specific: Synthesizer wrote `provenance.origin` on its projects, and the frontend drew a chip from it. That label was self-declared. It covered projects only, each push overwrote it, and a PUT of provenance could erase it.

People will also review what agents did. A person may correct an agent's decisions on the website, and later invite collaborators to do the same (see "Future" below). For that, a person's edit after an agent's has to be told apart from it in the same history.

**What the server can know.** The user (`sub`) and the channel are verified. Which agent it is (Claude Code, Codex, OpenCode, a script) isn't:

- Every CLI agent signs in through one shared public Auth0 application, so `azp` is the same for all of them.
- A separate Auth0 application per tool would prove nothing either: a public client id isn't a secret.
- The staging tenant is at its application limit.

The agent and the tool can only be what the client says.

## Decision

1. **One append-only `agent_activity` table in each backend.** It gets a row for every successful write (any method but GET, HEAD and OPTIONS) made with a token or an API key. A row holds:
   - **Verified:** `user_id` (`sub`); `channel`; `client_id` (`azp`); `actor` (`act.sub`); `api_key_id`. The channel is one of:
     - `agent-app`: a token for the agents audience;
     - `on-behalf-of`: a token with `act`, such as the MCP server's;
     - `api-key`: an `nsk_…` key;
     - `browser`: the user's own sign-in on the main audience, as the website uses. `client_id` names the application, so a script holding a copied website token can be told apart from the website.
   - **Declared:** `agent_name`/`agent_version`, `tool_name`/`tool_version`/`tool_commit`, and `push_id`.
   - **The request:** `method`, `path`, `status`, `record_type` (the collection in the path), and `record_id` (the id in the path, or the `id` of a POST's response).
2. **The client declares itself in three optional headers:**
   - `Neurostore-Agent: claude-code/2.1.4`
   - `Neurostore-Tool: synthesizer/0.4.0; commit=f5907b4`
   - `Neurostore-Push: <id>`, which groups the requests of one push.

   The server parses them strictly: names `[a-z0-9][a-z0-9._-]{0,39}`, versions at most 64 safe characters, commits 7–40 hex characters, push ids 8–64 characters from `[A-Za-z0-9_-]`. A malformed part is dropped; a request is never refused over a header. A write without headers is still recorded, under its channel alone.
3. **Who sets the row.** `decode_token` marks the request with its verified channel. An ASGI middleware outside Connexion writes the row after the response, on its own connection. A failure to record is logged and never changes the response.
4. **Compose forwards the declared headers** when it calls Store with the caller's token, so Store attributes those writes to the same agent.
5. **The MCP server** sends `Neurostore-Tool: neurostore-mcp/<version>`, plus `Neurostore-Agent` built from the `clientInfo` its client declared.
6. **Two read endpoints in each API**, outside the MCP's tool list:
   - `GET /agent-activity/` lists the caller's own rows, filterable by record, by push and by `channel`. It needs sign-in. Without `channel` it lists the agent channels (`agent-app`, `on-behalf-of`, `api-key`); `channel=browser` asks for the website's writes.
   - `GET /agent-activity-summaries/?record_type=…&record_id=…` gives, for up to 100 records, the number of agent writes and pushes and the first and last agent write: when, the channel, and the declared agent and tool. Browser writes aren't counted, so "pushed by an agent on …" stays true after the owner edits the record. It is public, as reading a record by its id is. It holds no paths, user ids or client ids.

## Consequences

- **One mechanism for every agent, tool and model.** A Synthesizer push, a Claude Code session on the MCP that adds a study, a Codex script with an API key and a future Compose MCP client all leave rows of the same shape. Projects, meta-analyses, studysets, annotations and study versions need no new columns.
- **The UI can say only what is known:** "pushed by Claude Code via Synthesizer" is what the client reported, and "through the agent sign-in, as <user>" is what was verified. A write made with agent credentials may still have been typed by a person, and an agent driving a browser looks like the browser. The record means "written with agent credentials", not "an AI was involved".
- **Push history comes for free:** the rows grouped by `push_id`, joined across Store and Compose by the records a push touched.
- **A nested create is one row** (a study POSTed with its analyses and points). Its children are reached through it.
- **Storage:** one row per write. A Synthesizer push of an 80-study review writes a few dozen rows. Browser rows are most of the table: the website saves a project 2.5 s after each burst of edits, so a busy curation session writes a row every few seconds. A row's size is bounded by the header limits and a 512-character path.
- **Rows are kept when their record is deleted,** as an audit log should be. Retention can be decided later, and could differ for browser rows.
- **What isn't recorded:** writes that don't come through `decode_token`. compose-runner uploads results with a meta-analysis's run key, and Celery tasks write to the database directly. The result itself names the run that made it.
- **The edit lock is separate.** Whether a tool will overwrite a project on its next push is the tool's to declare in the project's provenance (`provenance.managed`), not something to infer from who wrote it. While a tool declares it, Compose keeps those parts read-only until the owner chooses to edit anyway.

## Versions: the latest push wins, as Compose does today

A Compose project holds one pool of studies: one curation board, one studyset and one annotation, shared by its meta-analyses. Editing a project today replaces what was there. Meta-analyses and their results are kept, each result with a snapshot of the studyset and annotation it was run on, so the current curation board may not show the inputs of an older result. The results are archived, not the states that led to them.

Agent pushes work the same way. A tool pushing a new version of its work (for Synthesizer, after a protocol amendment) updates the same project: the studyset, annotation and curation board become the new version's. Each meta-analysis keeps its earlier results and their snapshots, and a meta-analysis the new version dropped stays. A tool should say in the project's provenance which version it pushed and what changed since the last one, as Synthesizer does with its protocol versions. The activity table records when each push happened and which records it touched, not their content.

An explicit model of project versions would keep every earlier state and say what changed between them. That differs from how Compose works today, for people as well as agents, so it is a separate decision. Nothing here needs to change for it: a version could name the push id that made it.

## Future: human review and collaborators

The direction is for people to review, and override, decisions an agent made, on the website, and later to invite collaborators to review their own decisions or an agent's. Overrides on the website are final, bespoke decisions, and may also be sent back to an agent. That differs from a reviewer's disagreement inside a tool such as Synthesizer, which is feedback to improve the criteria and the judges. What this decision gives that work, and what it leaves:

- **Who changed what is recorded for both.** With browser writes recorded, an agent's push and a person's later correction of the same record sit in one history, each with its user and channel.
- **Decisions need stable keys, not just records.** The table knows that an annotation was written, not that one study was excluded under criterion 3. To override one decision, the tool's decisions must be addressable: for Synthesizer, a screening decision by stage and PMID, and an analysis selection by PMID, analysis id and meta-analysis. Synthesizer's review document is keyed this way.
- **The edit lock would become an override mode.** Today a managed part is read-only until the owner unlocks it, because the next push would undo an edit. With overrides, the edit is allowed and kept, and the tool declares that it will keep it.
- **A push must keep overrides.** "Latest wins" would overwrite a person's override. A tool that supports review would read the overrides before pushing, and treat them as fixed or send them back to its agent. That is the main design work left, and it belongs to the tool.
- **Collaborators need a membership model.** Every record has one owner today. When projects have members, the activity rows already say which user made each write; `/agent-activity` would list a project's rows to its members, not only the writer; the public summaries stay as they are.
