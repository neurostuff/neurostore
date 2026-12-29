#!/bin/bash
# Create or update the roles pgHero and Grafana connect as. They can read server
# statistics (pg_read_all_stats) and no application table; both are cluster-wide, so they
# survive a database being dropped and restored. Runs before either console starts.
set -euo pipefail

passwords=(PGHERO_DB_PASSWORD GRAFANA_DB_PASSWORD PGHERO_PASSWORD GRAFANA_ADMIN_PASSWORD)
declare -A seen
for name in "${passwords[@]}"; do
    value="${!name:-}"
    # URL-safe characters only: pgHero's goes into DATABASE_URL as is.
    if ! [[ "${value}" =~ ^[A-Za-z0-9_-]{24,}$ ]]; then
        echo "${name} must be at least 24 characters of A-Z a-z 0-9 _ - (openssl rand -hex 32)" >&2
        exit 1
    fi
    if [ -n "${seen[${value}]:-}" ] || [ "${value}" = "${POSTGRES_PASSWORD}" ]; then
        echo "${name} must differ from every other password" >&2
        exit 1
    fi
    seen["${value}"]=1
done

export PGHOST="${POSTGRES_HOST}" PGUSER="${POSTGRES_USER}" PGPASSWORD="${POSTGRES_PASSWORD}"

# \getenv keeps the passwords off psql's command line.
psql -v ON_ERROR_STOP=1 -q -d postgres <<'SQL'
\getenv pghero_password PGHERO_DB_PASSWORD
\getenv grafana_password GRAFANA_DB_PASSWORD
BEGIN;
SELECT format('CREATE ROLE %I', name)
FROM unnest(ARRAY['pghero', 'grafana']) AS name
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = name) \gexec

ALTER ROLE pghero LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS
    CONNECTION LIMIT 20 PASSWORD :'pghero_password';
ALTER ROLE grafana LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS
    CONNECTION LIMIT 20 PASSWORD :'grafana_password';
ALTER ROLE pghero SET statement_timeout = '10s';
ALTER ROLE grafana SET statement_timeout = '10s';
ALTER ROLE pghero SET lock_timeout = '1s';
ALTER ROLE grafana SET lock_timeout = '1s';
GRANT pg_read_all_stats TO pghero, grafana;

-- A role of either name that already existed may belong to something stronger.
DO $$
DECLARE extra text;
BEGIN
    SELECT string_agg(r.rolname || ' in ' || g.rolname, ', ') INTO extra
    FROM pg_roles r JOIN pg_roles g ON pg_has_role(r.oid, g.oid, 'MEMBER')
    WHERE r.rolname IN ('pghero', 'grafana')
      AND g.rolname NOT IN (r.rolname, 'pg_read_all_stats');
    IF extra IS NOT NULL THEN
        RAISE EXCEPTION 'monitoring roles have unexpected memberships: %', extra;
    END IF;
END $$;
COMMIT;
SQL
echo "Monitoring roles are ready"
