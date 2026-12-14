# 0024. Every write made with an agent's token or an API key is recorded, with the verified channel and what the client declared

Status: proposed; built in Store, Compose and the MCP server (2026-12-14)

## Context

Agents now write to Store and Compose as their users, through three channels:

- **Agent sign-in** ([ADR 0021](0021-agents-act-for-users-on-an-agents-audience.md)): a token for the agents audience from the device flow or a localhost callback. Synthesizer's push to Compose works this way.
- **On-behalf-of tokens** from the MCP server (#1949), which carry `act`.
- **API keys** (`nsk_…`, #1902), which scripts and agents also use.

Each delegated write was logged only to a Python logger (`agent write … user= agent= actor=`). The database never saw it, and API-key writes weren't logged at all. Readers of a project couldn't tell that an agent had built it.

The first answer was Synthesizer-specific: Synthesizer wrote `provenance.origin` on its projects, and the frontend drew a chip from it. That label was self-declared. It covered projects only, each push overwrote it, and a PUT of provenance could erase it.

**What the server can know.** The user (`sub`) and the channel are verified. Which agent it is (Claude Code, Codex, OpenCode, a script) isn't:

- Every CLI agent signs in through one shared public Auth0 application, so `azp` is the same for all of them.
- A separate Auth0 application per tool would prove nothing either: a public client id isn't a secret.
- The staging tenant is at its application limit.

The agent and the tool can only be what the client says.

## Decision

1. **One append-only `agent_activity` table in each backend.** It gets a row for every successful write (any method but GET, HEAD and OPTIONS) whose token is delegated (agents audience or `act`) or is an API key. Browser logins aren't recorded: a record's `user_id` and `updated_at` already cover them. A row holds:
   - **Verified:** `user_id` (`sub`); `channel`, one of `agent-app`, `on-behalf-of` or `api-key`; `client_id` (`azp`); `actor` (`act.sub`); `api_key_id`.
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
   - `GET /agent-activity/` lists the caller's own rows, filterable by record and by push, and needs sign-in.
   - `GET /agent-activity-summaries/?record_type=…&record_id=…` gives, for up to 100 records, the number of writes and pushes and the first and last write: when, the channel, and the declared agent and tool. It is public, as reading a record by its id is. It holds no paths, user ids or client ids.

## Consequences

- **One mechanism for every agent, tool and model.** A Synthesizer push, a Claude Code session on the MCP that adds a study, a Codex script with an API key and a future Compose MCP client all leave rows of the same shape. Projects, meta-analyses, studysets, annotations and study versions need no new columns.
- **The UI can say only what is known:** "pushed by Claude Code via Synthesizer" is what the client reported, and "through the agent sign-in, as <user>" is what was verified. A write made with agent credentials may still have been typed by a person, and an agent driving a browser is invisible. The record means "written with agent credentials", not "an AI was involved".
- **Push history comes for free:** the rows grouped by `push_id`, joined across Store and Compose by the records a push touched.
- **A nested create is one row** (a study POSTed with its analyses and points). Its children are reached through it.
- **Storage:** one row per agent write. A Synthesizer push of an 80-study review writes a few dozen rows. A row's size is bounded by the header limits and a 512-character path.
- **Rows are kept when their record is deleted,** as an audit log should be. Retention can be decided later.
- **The edit lock is separate.** Whether a tool will overwrite a project on its next push is the tool's to declare in the project's provenance, not something to infer from who wrote it.

## Rejected

- **A free-form `provenance.origin` on projects:** self-declared even for what the server can verify, projects only, overwritten on each push, erasable by any PUT, and lists can't be filtered by it.
- **`created_via`/`updated_via` columns on each model:** only the first and last write survive, with migrations on many tables in two databases.
- **A separate Auth0 application per agent or tool:** a public client id is no proof, the staging tenant is full, and every new agent would need an admin.
- **The agent in the request body:** every write schema would grow a field, and the MCP server couldn't add it to the generic tools it serves.
- **The User-Agent header:** HTTP libraries and proxies set or rewrite it, and it carries one product, not an agent and a tool.
