## Directory Structure

- [`store/backend/`](store/backend): Contains all neurostore backend code and configuration.
  - [`neurostore/`](store/backend/neurostore): Python package source code
  - [`pyproject.toml`](pyproject.toml), [`setup.cfg`](setup.cfg), [`README.md`](README.md): Backend config and docs

Other unrelated files (data, cassettes, nginx, postgres, scripts, docker compose files) remain at the top level of `store/`.
# neurostore

Requirements: Docker and docker compose.

## Configuration
First, set up the main environment variables in `.env` (see: `.env.example`).

    cp .env.example .env

Edit the `.env` template to set the correct variables

`APP_ENV` is the environment selector. Supported values are `development`,
`staging`, `production`, `testing`, and `docker_test`. The stack resolves the
matching service config and database name automatically.

## Initializing backend
Create the network, build the containers, and start services using the development configuration:

    docker network create ${SHARED_PROXY_NETWORK:-nginx-proxy}
    docker compose build
    docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d

The server should now be running at http://localhost/

The shared cross-stack network name is controlled by `SHARED_PROXY_NETWORK` in `.env`.
Keep the default `nginx-proxy` for normal local development, or use a track-specific
value when running multiple environments on the same host.

With `APP_ENV=development`, a fresh Postgres volume initializes `store_dev_db`
automatically. If you are reusing an older volume created under a different
environment, recreate the volume or create `store_dev_db` manually before migrating.
Dev data from before the split sits in `store_test_db`; with the stack stopped, rename
it: `psql -U postgres -c "ALTER DATABASE store_test_db RENAME TO store_dev_db"`.

Next, apply the existing migrations (they are the canonical definition of the schema).

    docker compose exec neurostore manage db upgrade

The tracked migrations create the `pgvector` extension automatically. If you are recovering from a partially migrated database, it is also safe to run:

    docker compose exec store-pgsql17 psql -U postgres -d store_dev_db -c "CREATE EXTENSION IF NOT EXISTS vector;"

Finally ingest data

    docker compose exec neurostore manage ingest-neurosynth --max-rows 100

Note: the stack now resolves the database from `APP_ENV` automatically.
Development uses `store_dev_db`; testing and `docker_test` use `store_test_db`, which the
tests drop and truncate; staging and production use `neurostore` by default. Set
`DEV_DB_NAME` or `TEST_DB_NAME` in `.env` to change the first two.


## Maintaining docker image and db
If you make a change to neurostore, you should be able to simply restart the server.

    docker compose restart neurostore

If you change any models, generate a new Alembic migration and migrate the database (commit the generated revision file so it becomes the new source of truth):

    docker compose exec neurostore manage db migrate
    docker compose exec neurostore manage db upgrade


## Database migrations

The migrations stored in `backend/migrations` are the **only** source of truth for the schema—avoid merging heads, stamping, or manually altering the history. Always move the database forward (or rebuilt-from-scratch) by applying the tracked revisions.

### Applying migrations after pulling a branch

Any time you start the backend or pull the latest changes, bring the database to the expected state with:

```sh
docker compose exec neurostore manage db upgrade
```

`upgrade` is idempotent, so rerunning it is harmless; it only applies migrations that have not been run yet.

For a deployment rollback within the current compatible migration window, use:

```sh
docker compose exec neurostore manage db downgrade --revision -1
```

Migrations must follow expand/contract: add compatible schema first, deploy
read-compatible code, backfill, then remove obsolete schema only in a later
release. CI verifies the current-head downgrade/upgrade round trip.

## Interactive ASGI shell

Open an IPython session with the initialized ASGI application and database:

```sh
docker compose exec neurostore manage shell
```

The shell exposes `app`/`asgi_app`, `settings`, `db`, `session`, `models`, and
`logger`. Starlette has no Flask-style application context; use these explicit
objects, or exercise HTTP routes with an ASGI test client.

### Resetting the database when switching branches

Because each branch might change the schema independently, recreate the database before starting work on a different branch so that Alembic can replay only the migrations that exist on that branch.

```sh
    docker compose stop neurostore store_outbox_worker store_metadata_outbox_worker store_nginx
    docker compose exec store-pgsql17 psql -U postgres -c "DROP DATABASE IF EXISTS store_dev_db;"
    docker compose exec store-pgsql17 psql -U postgres -c "CREATE DATABASE store_dev_db;"
    docker compose up -d
    docker compose exec neurostore manage db upgrade
```

Re-run any ingestion or seed scripts your branch requires once the upgrade completes.


## Running tests
To run tests after starting services, ensure `store_test_db` exists.

and execute:

    docker compose exec store-pgsql17 psql -U postgres -tAc "SELECT 1 FROM pg_database WHERE datname = 'store_test_db'" | grep -q 1 || docker compose exec store-pgsql17 psql -U postgres -c "CREATE DATABASE store_test_db;"
    docker compose run -e "APP_ENV=docker_test" --rm neurostore bash -c "python -m pytest neurostore/tests"

## Admin interface
The admin UI is served at `/admin` once the stack is running.

Access:
- Dev: http://localhost/admin
- Prod: https://neurostore.org/admin

Auth:
- Set `ADMIN_USERNAME` and `ADMIN_PASSWORD` in the environment.
- The browser will prompt for HTTP Basic auth when you visit `/admin`.

Grant admin access (recommended for any admin UI access):
```sh
# Find the user ID
docker compose exec store-pgsql17 psql -U postgres -d store_dev_db \
  -c "SELECT id, external_id FROM users WHERE external_id = 'user-external-id';"

# Assign admin role
docker compose exec store-pgsql17 psql -U postgres -d store_dev_db \
  -c "INSERT INTO roles_users (user_id, role_id) VALUES ('user-id', 'admin');"
```

## Monitoring consoles (pgHero and Grafana)

[pgHero](https://github.com/ankane/pghero) and Grafana are in the `monitoring` profile:
staging, dev and production deploys start them, a bare `docker compose up` does not.
nginx serves them at `/pghero/` and `/grafana/` to the UT Austin network only, the prefixes
UT's AS18 announces plus campus 10.x addresses, and answers 403 to everyone else. The rules
are `nginx/monitoring-map.conf` and `nginx/monitoring-access.conf`, identical in both
stacks. They connect as the roles `pghero` and `grafana`, which can read server statistics
but no application table, so a Grafana panel that queries application tables needs its own
`GRANT SELECT` on them. pgHero asks for `PGHERO_USERNAME`/`PGHERO_PASSWORD`; its Explain and
kill are off.

1. Set `PGHERO_PASSWORD`, `PGHERO_DB_PASSWORD`, `GRAFANA_ADMIN_PASSWORD` and
   `GRAFANA_DB_PASSWORD`, each to its own `openssl rand -hex 32`, in `store/.env` (production
   and local) or in the track's `store/.env.dev` / `store/.env.staging` on the staging host.
   While any is missing or reused, a deploy fails at its last step, after both sites pass
   their smoke checks.
2. Start them by hand (a deploy does this). `store-monitoring-roles` creates or updates the
   two roles first:

   ```sh
   docker compose --profile monitoring up -d store-pghero store-grafana
   ```

3. On campus, open `https://neurostore.org/pghero/` or `https://neurostore.org/grafana/`. The UT VPN reaches
   staging and dev, which are on UT's network, but not production: the VPN carries only UT's
   own addresses and production resolves to Cloudflare. Off campus, send the browser through
   a campus host, e.g. `ssh -N -D 1080 <campus host>` and a SOCKS proxy of `localhost:1080`.
4. A local stack (`docker-compose.dev.yml`) also publishes them on this machine's loopback:
   <http://localhost:8085/pghero/> and <http://localhost:3031/grafana/>.

`PGHERO_PORT` and `GRAFANA_PORT` change the ports. Grafana reads `GRAFANA_ADMIN_PASSWORD`
only when its volume is new; to change it later, run
`docker compose exec store-grafana grafana cli admin reset-admin-password <new>`.
