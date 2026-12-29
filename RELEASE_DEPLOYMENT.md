# Release and Production Deployment Runbook

This repo currently has automated deploy tracks for `dev` and `staging`, but not
for production. Use this runbook when preparing a GitHub release and when
manually deploying the released code to production.

## Current Automation

- Pushing to `dev` runs `.github/workflows/deploy-dev.yml`.
- Pushing to `master` runs `.github/workflows/deploy-staging.yml`.
- Both workflows SSH to the deploy host and run
  `scripts/deploy/deploy_environment.sh`.
- `scripts/deploy/deploy_environment.sh` only accepts `--track dev` or
  `--track staging`; it is not a production deploy command.
- The newest push wins. Each workflow cancels its own run still in progress, and
  `deploy_environment.sh` then stops that earlier deploy on the host (its process
  group, plus any `pg_restore` it left in postgres) before starting. Each deploy
  drops the track's databases and restores the latest production backup, so a
  push wipes anything written to staging or dev since the last deploy.
- `.github/workflows/release-sync.yml` keeps release metadata and package
  versions synced with a release tag.
- `.github/workflows/release-drafter.yml` updates the draft GitHub release from
  merged PRs on `master`.
- `.github/workflows/production-benchmark.yml` runs on GitHub release events and
  compares the release against the previous tag.

## Release Tag and Version Sync

The release tag is the source of truth for package versions. The synced files
are:

- `codemeta.json`
- `.zenodo.json`
- `store/backend/pyproject.toml`
- `compose/backend/pyproject.toml`
- `compose/neurosynth-frontend/package.json`

Recommended release flow:

```bash
git fetch upstream --tags --prune
git checkout master
git pull --ff-only upstream master
git submodule update --init --recursive
```

Choose the next tag, for example:

```bash
export TAG=v0.19.0
```

Run the GitHub Actions workflow `Release Metadata Sync` with `tag=$TAG`. That
workflow commits the metadata/version updates first, then creates and pushes the
annotated tag on the resulting commit.

Do not manually create the tag before syncing versions unless this check already
passes:

```bash
python3 scripts/release/sync_release_metadata.py --tag "$TAG" --check
```

If a tag already exists and the check fails, the tag points at a commit whose
release metadata does not match the tag. Do not move a published release tag
casually. If the release has not been published yet, coordinate deleting and
recreating the tag; otherwise create a new patch tag.

Local equivalent of the workflow, if needed:

```bash
python3 scripts/release/sync_release_metadata.py --tag "$TAG"
git diff -- codemeta.json .zenodo.json store/backend/pyproject.toml compose/backend/pyproject.toml compose/neurosynth-frontend/package.json
git add codemeta.json .zenodo.json store/backend/pyproject.toml compose/backend/pyproject.toml compose/neurosynth-frontend/package.json
git commit -m "Sync release metadata for $TAG"
git tag -a "$TAG" -m "$TAG"
git push upstream master "$TAG"
```

After the tag exists:

```bash
git fetch upstream --tags --prune
git checkout "$TAG"
python3 scripts/release/sync_release_metadata.py --tag "$TAG" --check
```

Then publish the GitHub release from the release draft using the same tag.

## Pre-Production Checks

Set the previous and new tags:

```bash
export TAG=v0.19.0
export PREVIOUS_TAG="$(git describe --tags --abbrev=0 "$TAG^")"
```

Review what will change:

```bash
git log --oneline "$PREVIOUS_TAG..$TAG"
git diff --name-status "$PREVIOUS_TAG..$TAG"
```

Check deploy and service definition changes:

```bash
git diff --name-status "$PREVIOUS_TAG..$TAG" -- \
  .github/workflows \
  scripts/deploy \
  store/docker-compose.yml \
  store/docker-compose.deploy.yml \
  compose/docker-compose.yml \
  compose/docker-compose.deploy.yml
```

Check database migrations:

```bash
git diff --name-status "$PREVIOUS_TAG..$TAG" -- \
  store/backend/migrations/versions \
  compose/backend/migrations/versions
```

Check OpenAPI changes:

```bash
git diff --name-status "$PREVIOUS_TAG..$TAG" -- \
  store/backend/neurostore/openapi \
  compose/backend/neurosynth_compose/openapi
```

Check environment variable changes. Run this from the repo root and compare the
example files with the production env files on the production host:

```bash
env_keys() {
  sed -n 's/^\([A-Za-z_][A-Za-z0-9_]*\)=.*/\1/p' "$1" | sort -u
}

comm -23 <(env_keys store/.env.example) <(env_keys store/.env.production)
comm -23 <(env_keys compose/.env.example) <(env_keys compose/.env.production)
comm -23 <(env_keys compose/neurosynth-frontend/.env.example) <(env_keys compose/neurosynth-frontend/.env.production)
```

If production uses `store/.env`, `compose/.env`, or another host-managed name,
substitute those paths. Any output is a key that exists in the example file but
is missing from production.

Environment details to verify before production:

- `APP_ENV=production` for both backend env files.
- `POSTGRES_HOST=store-pgsql17` for Store and `POSTGRES_HOST=compose-pgsql17`
  for Compose.
- Store has `CACHE_REDIS_URL=redis://store_redis:6379/0`.
- Compose has `CELERY_BROKER_URL=redis://compose_redis:6379/0` and
  `CELERY_RESULT_BACKEND=redis://compose_redis:6379/0`.
- Compose has `NEUROSTORE_API_URL` pointed at the production Store API.
- `V_HOST` and `LETSENCRYPT_HOST` values resolve to the production hostnames.
- Frontend env files use `VITE_` keys, not stale `REACT_APP_` keys.
- `VITE_APP_ENV=PROD`, production Auth0 audience/domain/client id, production
  API URLs, `VITE_APP_SITE_URL`, and SEO/Sentry settings are correct.
- `FILE_DIR`, Store `ACE_DIR`, and Compose `CELERY_LOG_DIR` exist on the host
  and are writable by Docker.
- AWS credentials and `S3_PATH` are still correct for production backups (the full
  dumps' off-site copies).
- Production keeps its newest nightly dumps in `store/backups` and `compose/backups`
  of the checkout (mounted at `/backups`) and pushes them to staging:
  `BACKUP_PUSH_TARGET` is set in `store/.env` and `compose/.env`, and
  `store/backup-push-ssh` and `compose/backup-push-ssh` hold the push key
  (`id_ed25519`) and staging's `known_hosts`.
- Store OpenAI, PubMed, Semantic Scholar, and Auth0 secrets are present if the
  release touches those paths.
- The MCP server (`neurostore-mcp`) signs users in only when all five of
  `NEUROSTORE_MCP_PUBLIC_URL`, `NEUROSTORE_MCP_AUTH0_DOMAIN`,
  `NEUROSTORE_MCP_AGENT_AUDIENCE`, `NEUROSTORE_MCP_CLIENT_ID` and
  `NEUROSTORE_MCP_CLIENT_SECRET` are set in `store/.env`; with some missing it
  logs which and serves reads only. Production values and the Auth0 setup they
  rely on are in `mcp/docs/remote-hosting-and-oauth.md`.

The staging/dev deploy script now creates host bind directories for staging/dev
worktrees, but a raw production `docker compose` deploy does not. Create missing
production bind directories manually:

```bash
mkdir -p "$STORE_FILE_DIR" "$STORE_ACE_DIR" "$COMPOSE_FILE_DIR" "$COMPOSE_CELERY_LOG_DIR"
```

## Production Deployment

Production deployment is manual unless a production workflow is added later. Run
the commands on the production host from the production checkout.

Prepare the checkout. The last deploy's frontend build (`npm install`) leaves
`compose/neurosynth-frontend/package-lock.json` modified, which blocks the
checkout when the new tag changes that file; keep a copy and reset it:

```bash
git diff compose/neurosynth-frontend/package-lock.json > "package-lock-before-${TAG}.patch"
git checkout -- compose/neurosynth-frontend/package-lock.json
git fetch upstream --tags --prune
git checkout "$TAG"
git submodule sync --recursive
git submodule update --init --recursive
```

Take database backups before changing containers or running migrations:

```bash
cd store
docker compose exec -T store-pgsql17 pg_dump -U postgres -d neurostore -Fc > "../neurostore-${TAG}-$(date +%Y%m%d%H%M%S).dump"

cd ../compose
docker compose exec -T compose-pgsql17 pg_dump -U postgres -d compose -Fc > "../compose-${TAG}-$(date +%Y%m%d%H%M%S).dump"
```

Build or pull images. The current CI publishes content-hash image tags plus
moving `dev` and `staging` tags; it does not publish `vX.Y.Z` image tags. For
production, either build locally from the checked-out tag or explicitly set
immutable image tags that you know exist.

Local build:

```bash
cd store
docker compose build
# neurostore-mcp is in the `mcp` profile, so the build above skips it
docker compose build neurostore-mcp

cd ../compose
docker compose build
```

Start Store in order:

```bash
cd store
docker compose stop store_nginx neurostore store_outbox_worker store_metadata_outbox_worker store_release_worker store-pghero store-grafana || true
docker compose up -d store-pgsql17 store_redis
docker compose run --rm --no-deps neurostore manage db upgrade --revision heads
# One time, when deploying f1a3c5e7b9d2: set roles before workers recompute flags or
# a release builds (see "Studyset Release Contents" below).
docker compose run --rm --no-deps neurostore manage backfill-analysis-roles
docker compose run --rm --no-deps neurostore manage backfill-analysis-roles --apply
docker compose up -d --no-build neurostore store_outbox_worker store_metadata_outbox_worker
docker compose exec -T store_redis redis-cli FLUSHDB
# One time, with the backfill above: rebuild every cached shard.
docker compose run --rm --no-deps store_release_worker \
  manage build-neurostore-studyset-release --nightly --clear-cache
docker compose up -d --no-build store_release_worker
docker compose up -d --no-build store_nginx
# Load the vocabulary releases study_schema's manifest pins; skipped while they are
# loaded, and rewrites the analysis features when one was loaded or rows are unresolved.
docker compose run --rm --no-deps neurostore manage sync-vocabulary-releases --backfill
```

Start Compose in order:

```bash
cd ../compose
docker compose stop compose_nginx compose compose_worker compose-pghero compose-grafana || true
docker compose up -d compose-pgsql17 compose_redis
docker compose run --rm --no-deps compose manage db upgrade --revision heads
docker compose up -d --no-build compose_worker compose
docker compose exec -T compose bash -lc "cd /compose/neurosynth-frontend && npm install && npm run build:prod"
docker compose up -d --no-build compose_nginx
```

Last, start the monitoring consoles in both stacks. Each `.env` needs `PGHERO_PASSWORD`,
`PGHERO_DB_PASSWORD`, `GRAFANA_ADMIN_PASSWORD` and `GRAFANA_DB_PASSWORD`, each its own
`openssl rand -hex 32`; the roles step refuses to run without them:

```bash
cd ../store && docker compose --profile monitoring up -d --no-build --force-recreate store-monitoring-roles store-pghero store-grafana
cd ../compose && docker compose --profile monitoring up -d --no-build --force-recreate compose-monitoring-roles compose-pghero compose-grafana
```

Check that the monitoring consoles answer only the UT Austin network: from a host off the
UT network (the UT VPN does not count: it does not carry Cloudflare's addresses) each must
print 403. From campus, the pgHero paths print 401 (its login) and the Grafana paths 200
or 302 (`{store,compose}/backend/README.md`, "Monitoring consoles"):

```bash
for host in <production-store-host> <production-compose-host>; do
  for path in pghero/ pghero/explain grafana/ grafana/login; do
    curl -sS -o /dev/null -w "%{http_code} $host/$path\n" "https://$host/$path"
  done
done
```

Service ordering notes:

- Keep Postgres and Redis up while replacing app containers.
- Run migrations before starting queue/release workers against new code.
- Start `store_release_worker` after Store migrations and normal Store workers.
  It builds nightly/monthly studyset release artifacts and should not run during
  schema changes.
- Start nginx last for each stack so public traffic returns only after the app
  and frontend assets are ready.
- Compose needs Redis before `compose_worker`; the API container depends on the
  worker in `compose/docker-compose.yml`.

Start the MCP server last, once both stacks are up: it reads Store's and
Compose's OpenAPI specs when it starts, so restart it after either changes.

```bash
cd ../store
docker compose up -d --no-build neurostore-mcp
docker compose logs --tail=20 neurostore-mcp
```

It calls Store at `http://neurostore:8000/api` and Compose at
`http://compose:8000/api` over the shared proxy network (`SHARED_PROXY_NETWORK`,
`nginx-proxy` on production), and Store's nginx serves it at `/mcp`. Naming the
service starts it although its profile is off; a bare `docker compose up` leaves
it out.

## Studyset Release Contents

`build-neurostore-studyset-release` exports one Study per base study:

- **Which studies.** A study enters when it has a result coordinate, or when it has
  an analysis with outcome `no_significant_effect` (a null-only paper with no points
  is kept). Anchor coordinates (ROIs, seeds) alone do not qualify.
- **Retracted papers** (`base_studies.is_retracted` true) are left out unless the
  build is run with `--include-retracted`; the manifest records `include_retracted`.
  Papers whose retraction status is unknown (null) stay in.
- **Results only.** Only result analyses are in the shards and the annotation:
  `analyses.role = 'result'`, or no role on any analysis other than an unclassified
  pipeline set. An unclassified pipeline set is one the study_schema ingester wrote
  (its metadata has a `parse_id`) to the pipeline Study (`studies.source` is
  `study_schema`) with no role. Every analysis from before roles, a curator's, and one
  added through the API to the pipeline Study without a role are therefore results.
  Anchors, localizations, references, `other` sets, and unclassified pipeline sets are
  left out.
- **Outcome.** An analysis with an outcome gets `metadata.outcome`; a null analysis
  ships as `points: []` plus `metadata.outcome = "no_significant_effect"`.
- **Version choice** (`release_version_order` in
  `services/neurostore_studyset_releases.py`), by rank, then freshest, then id:
  1. the pipeline Study (`source = "study_schema"`) of a paper with a stored pondie
     extraction record (a `pipeline_study_results` row whose config's schema is
     `neuroimaging-study-extraction`);
  2. the pipeline Study of a paper with a coordinate parse alone;
  3. everything else: the automated Neurosynth, NeuroQuery and NeuroVault imports,
     ACE imports, clones (edited or not) and versions made through the API.

  Edits made in a clone do not reach the release; a paper with a pipeline Study ships
  it. A pipeline Study that loses is still updated, and stays reachable by id.

Cached study shards are rebuilt only when the selected Study changes.

When deploying the outcome/role/retraction migration (`f1a3c5e7b9d2`), set the roles
before any release build runs. Until then the analyses an earlier ingest wrote to the
pipeline Study have no role, so a build leaves those papers out and a flag recompute
clears their `has_coordinates`. The Store start sequence above runs these after
`manage db upgrade`, before the workers start:

1. `manage backfill-analysis-roles`: a dry run. It prints the roles it would set and
   where each came from, the pipeline analyses no stored parse matches, and any whose
   stored parses disagree.
2. `manage backfill-analysis-roles --apply`. It works through `--batch-size` papers at
   a time (default 500) and commits each batch.
3. One build with `--clear-cache`, so shards written before the migration get
   `metadata.outcome` and drop non-results.

Read the dry run's output before `--apply`.

## Post-Deploy Verification

Check container state:

```bash
cd store
docker compose ps
docker compose logs --tail=100 neurostore store_outbox_worker store_metadata_outbox_worker store_release_worker

cd ../compose
docker compose ps
docker compose logs --tail=100 compose compose_worker
```

Check database migration heads:

```bash
cd store
docker compose exec -T neurostore manage db current

cd ../compose
docker compose exec -T compose manage db current
```

Smoke check APIs. Replace the hostnames with the production hostnames:

```bash
curl -fsS "https://<production-store-host>/api/studies?per_page=1" >/tmp/neurostore-smoke.json
curl -fsS "https://<production-compose-host>/api/meta-analyses/?per_page=1" >/tmp/compose-smoke.json
```

Smoke check the MCP server: its sign-in metadata, an anonymous read, and the
sign-in challenge on a write:

```bash
H='-H Content-Type:application/json -H Accept:application/json,text/event-stream'
curl -fsS "https://<production-store-host>/.well-known/oauth-protected-resource/mcp"
curl -fsS $H -X POST "https://<production-store-host>/mcp" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"search_projects","arguments":{"page_size":1}}}'
curl -sS -o /dev/null -w '%{http_code}\n' $H -X POST "https://<production-store-host>/mcp" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"create_studyset","arguments":{"name":"x"}}}'
```

The metadata names the production Auth0 tenant, the read returns Compose
projects, and the write prints `401`.

Check the frontend in a browser:

- Home/search loads without stale JS chunks.
- Auth0 login redirects to the production tenant and returns to the site.
- Store-backed study search works.
- A Compose project page loads.
- A small analysis job can be submitted or an existing job status can be read.

Check release artifacts:

- Store release files are still being written under the expected `FILE_DIR`.
- If `FILE_DIR` or release subdirectories changed, confirm nginx can serve the
  files and the mounted directory contains the expected nightly/monthly outputs.
- `store_release_worker` logs show successful
  `build-neurostore-studyset-release --nightly --monthly-if-due` cycles.

If smoke checks fail, leave Postgres volumes intact. Stop public nginx first,
inspect logs, and either fix forward or roll back by checking out the previous
tag and rebuilding/restarting the app containers against the existing database.
