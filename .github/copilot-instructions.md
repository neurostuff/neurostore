# Neurostore: Meta-Analysis Backend Services & Frontend

Neurostore is a containerized neuroimaging meta-analysis platform consisting of two Python backend services (Neurostore and Neurosynth-Compose) and a React/TypeScript frontend. All services are deployed using Docker Compose.

**Always reference these instructions first and fallback to `.github/workflows/workflow.yml` for testing setup help, and then fallback to search or bash commands only when you encounter unexpected information that does not match the info here.**

## Working Effectively

### Initial Setup - CRITICAL: Git Submodules Required

Initialize Git submodules before any build or development work:

- `git submodule update --init --recursive` -- takes 1-2 seconds. **NEVER CANCEL**.
- This downloads OpenAPI specifications and TypeScript SDKs required for builds.

### Build Services - NEVER CANCEL These Commands

Build times vary significantly. Set appropriate timeouts and **DO NOT CANCEL** builds:

#### Store Service (Neurostore Backend)

- `cd store && cp .env.example .env`
- `docker network create ${SHARED_PROXY_NETWORK:-nginx-proxy}` -- creates the shared proxy network used by the stack
- `docker compose build` -- takes 1-2 minutes. **NEVER CANCEL. Set timeout to 180+ seconds.**
- `docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d` -- takes 10-15 seconds

#### Compose Service (Neurosynth-Compose Backend + Frontend)

- `cd compose && cp .env.example .env`
- `docker compose build` -- takes 2-3 minutes. **NEVER CANCEL. Set timeout to 240+ seconds.**
- `docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d` -- takes 5-10 seconds

### Database Setup

Create and migrate databases for both services:

#### Store Database

- `.env` selects the environment with `APP_ENV`; on a fresh volume, the matching default database is created automatically (`store_dev_db` for development, `store_test_db` for testing/docker_test, `neurostore` for staging/production; override with `DEV_DB_NAME` and `TEST_DB_NAME` in `store/.env`). The test suite wipes its database, so the two names must differ.
- `docker compose exec -T neurostore manage db upgrade` -- takes 5-10 seconds
- `docker compose exec -T neurostore manage ingest-neurosynth --max-rows 100` -- takes 5-10 seconds
- `docker compose exec -T neurostore manage shell` -- opens IPython with the ASGI app and database
- The tracked store migrations create `pgvector` automatically. If you are recovering a partially migrated database, `docker compose exec -T store-pgsql17 psql -U postgres -d store_dev_db -c "CREATE EXTENSION IF NOT EXISTS vector;"` is still a safe fallback.

#### Compose Database

- `.env` selects the environment with `APP_ENV`; on a fresh volume, the matching default database is created automatically (`compose_test_db` for development/testing/docker_test, `compose` for staging/production)
- `docker compose exec -T compose manage db upgrade` -- takes 5-10 seconds
- `docker compose exec -T compose manage shell` -- opens IPython with the ASGI app and database

### Frontend Development

Navigate to `compose/neurosynth-frontend/`:

#### Build & Development

- `cp .env.example .env.dev`
- `npm install` -- takes 25-30 seconds
- `npm run build:dev` -- takes 25-35 seconds
- `npm run start:dev` -- starts development server on http://localhost:3000

#### Configuration Files Needed

- `.env.dev` -- development environment configuration
- `.env.staging` -- staging environment configuration

## Testing - Set Long Timeouts

### Backend Tests - NEVER CANCEL

**CRITICAL**: Backend tests take significant time. Set appropriate timeouts.

#### Store Backend Tests

- `docker compose run -e "APP_ENV=docker_test" --rm neurostore bash -c "python -m pytest neurostore/tests"`
- Ensure `store_test_db` exists first if you are reusing an existing Postgres volume:
  `docker compose exec -T store-pgsql17 bash -lc "psql -U postgres -tAc \"SELECT 1 FROM pg_database WHERE datname = 'store_test_db'\" | grep -q 1 || psql -U postgres -c \"create database store_test_db\""`
- Takes 2-3 minutes. **NEVER CANCEL. Set timeout to 300+ seconds.**
- Expected: the suite should run against `store_test_db`

#### Compose Backend Tests

- `docker compose run -e "APP_ENV=docker_test" --rm compose bash -c "python -m pytest neurosynth_compose/tests"`
- Ensure `compose_test_db` exists first if you are reusing an existing Postgres volume:
  `docker compose exec -T compose-pgsql17 bash -lc "psql -U postgres -tAc \"SELECT 1 FROM pg_database WHERE datname = 'compose_test_db'\" | grep -q 1 || psql -U postgres -c \"create database compose_test_db\""`
- Takes 2-4 minutes. **NEVER CANCEL. Set timeout to 360+ seconds.**

#### Frontend Tests

- `npm run test` -- defaults to one Vitest worker locally to limit memory use; set `VITEST_MAX_WORKERS` to increase parallelism
- Expected: ~345 tests passing
- `npm run cy:e2e-headless-dev` -- Cypress E2E (loads `.env.dev` via `env-cmd`; create it from `.env.example` if missing). Requires backends running and the app served per repo docs.

## Validation Scenarios

### Always Test These Workflows After Changes

1. **API Functionality**: `curl http://localhost/api/studies` -- Store API should return JSON
2. **Base Study Datatype Filtering**: `curl "http://localhost/api/base-studies?data_type=coordinate"` -- should return ingested coordinate studies after `manage ingest-neurosynth --max-rows 100`
3. **Frontend Build**: Ensure `npm run build:dev` completes without errors
4. **Backend Migration**: Test database migration commands work
5. **Docker Services**: All containers should start and stay healthy

### Service URLs

- **Store API**: http://localhost/api (port 80)
- **Compose API**: http://localhost:81/api (port 81)
- **Frontend Dev**: http://localhost:3000 (when running `npm run start:dev`)
- **pgHero and Grafana**: in the `monitoring` profile, served at `/pghero/` and `/grafana/` to the UT Austin network only; see "Monitoring consoles" in `store/backend/README.md`

## Linting & Code Quality

### Backend Linting

- `pip install flake8` (if not installed)
- `cd store/backend && flake8 ./neurostore` -- takes <1 second
- `cd compose/backend && flake8 ./neurosynth_compose` -- takes <1 second

### Frontend Linting

- `npm run lint` -- takes 30-40 seconds
- **Expected**: ~899 linting issues exist (mostly formatting). This is normal.
- `npm run lint --fix` -- auto-fixes many issues

## Configuration Notes

### Environment Variables

Both services use similar `.env` configurations:

- `APP_ENV` -- Primary environment selector (`development`, `staging`, `production`). This drives the service config class and the default database name used by app/runtime services.
- `WEB_CONCURRENCY` -- Gunicorn worker count. Local `.env` defaults to `1`; increase only after measuring the target host's memory and load. Above `1`, each worker writes its own error log (`<name>.<pid>.log`) because workers cannot share a self-rotating file; see `ERROR_LOG_ROTATION` in `.env.example`.
- `LOG_LEVEL` / `ROOT_LOG_LEVEL` -- Verbosity for this application's loggers and for everything else in the process (default `INFO` / `WARNING`).
- `ERROR_LOG_FILE` -- Where errors (ERROR and above) are also written on disk; unset writes to stderr only. Set per service in `docker-compose.yml` so no two processes share a file.
- `POSTGRES_HOST` -- Database host (store-pgsql17 or compose-pgsql17)
- `POSTGRES_PASSWORD` -- Database password (usually "example")
- `AUTH0_CLIENT_ID` -- Auth0 integration (can be placeholder for dev)
- `DEBUG=True` -- Enable debug mode

### Docker Configuration Issues

Use `APP_ENV` as the only environment selector. For Docker-based tests, use `APP_ENV=docker_test`.

- `SHARED_PROXY_NETWORK` controls the external cross-stack network name. Leave it as `nginx-proxy` for ordinary local/CI runs, or give dev and staging different values when both tracks must coexist on the same host.

## Directory Structure Reference

```
/
├── store/                    # Neurostore backend service
│   ├── backend/             # Python backend application
│   │   ├── neurostore/      # Main package
│   │   ├── migrations/      # Database migrations
│   │   └── pyproject.toml   # Python dependencies
│   ├── docker-compose.yml   # Production config
│   └── docker-compose.dev.yml # Development overrides
├── compose/                 # Neurosynth-Compose service
│   ├── backend/             # Python backend application
│   │   ├── neurosynth_compose/ # Main package
│   │   └── pyproject.toml   # Python dependencies
│   ├── neurosynth-frontend/ # React/TypeScript app
│   │   ├── src/            # Source code
│   │   ├── package.json    # Node.js dependencies
│   │   └── vite.config.ts  # Build configuration
│   ├── docker-compose.yml  # Production config
│   └── docker-compose.dev.yml # Development overrides
```

## Common Issues & Solutions

### Missing OpenAPI Specs Error

- **Problem**: `FileNotFoundError: neurostore-openapi.yml` or `neurosynth-compose-openapi.yml`
- **Solution**: Run `git submodule update --init --recursive`

### Missing TypeScript SDK Error

- **Problem**: `Could not resolve "../neurostore-typescript-sdk"`
- **Solution**: Initialize git submodules first

### Container Won't Start

- **Problem**: `Worker failed to boot` or similar gunicorn errors
- **Solution**: Check OpenAPI submodules are initialized and container logs with `docker compose logs [service]`

### Database Connection Errors

- **Problem**: `database "store_test_db" does not exist` or `database "compose_test_db" does not exist`
- **Solution**: Create the service-specific test database as shown in the test steps

### Frontend Build Sentry Warnings

- **Problem**: Sentry API token errors during build
- **Solution**: Expected in development. Build still succeeds - ignore Sentry warnings.

## Performance Expectations

| Operation            | Time  | Timeout |
| -------------------- | ----- | ------- |
| Git submodules       | 1-2s  | 30s     |
| Store build          | 1m36s | 180s    |
| Compose build        | 1m56s | 240s    |
| Frontend npm install | 26s   | 60s     |
| Frontend build       | 29s   | 90s     |
| Backend tests        | 2m30s | 300s    |
| Frontend tests       | 59s   | 120s    |
| Database migrations  | 5s    | 30s     |
| Backend linting      | <1s   | 10s     |
| Frontend linting     | 37s   | 60s     |

**Remember**: Always use `--timeout` parameters longer than these estimates. Builds may take longer on slower systems.
