#!/bin/bash
PATH=/usr/lib/postgresql/17/bin:/usr/lib/postgresql/12/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

set -euo pipefail

# Database credentials
PG_HOST="${PG_HOST:-${POSTGRES_HOST:-127.0.0.1}}"
PG_USER="${PG_USER:-${POSTGRES_USER:-postgres}}"
PG_PASSWORD="${PG_PASSWORD:-${POSTGRES_PASSWORD:-}}"

if [ -n "${PG_PASSWORD}" ]; then
    export PGPASSWORD="${PG_PASSWORD}"
fi

# Mounted from the host, which keeps only the newest dump of each kind; staging, dev and
# local resets copy them from there over SSH.
BACKUP_DIR=/backups
# Off-site copies of the full dumps (the reduced ones stay on the host only).
S3_PATH="${S3_PATH:-neurostore-backup}"
ENABLE_DEV_REDUCED_BACKUP="${ENABLE_DEV_REDUCED_BACKUP:-1}"

# get databases list
if [ "$#" -eq 0 ]; then
    dbs=("$("/usr/local/bin/resolve-app-db.sh" neurostore)")
else
    dbs=("$@")
fi

if [ "${#dbs[@]}" -eq 0 ]; then
    echo "No databases provided and no app database could be resolved." >&2
    exit 1
fi

NOW=$(date +"%m-%d-%Y-at-%H-%M-%S")

# Give a finished dump its .dump name, then delete the older dumps matching $2. A dump is
# written under .partial, so a copy never picks up an incomplete one.
replace_previous() {
    local partial="$1"
    local pattern="$2"
    local final="${partial%.partial}"

    mv "${partial}" "${final}"
    find "$(dirname "${final}")" -maxdepth 1 -name "${pattern}" ! -name "$(basename "${final}")" -delete
}

mkdir -p "${BACKUP_DIR}/dev-reduced"
reduced_failed=0

for db in "${dbs[@]}"; do
    full_dump="${BACKUP_DIR}/${NOW}_${db}.dump.partial"
    reduced_dump="${BACKUP_DIR}/dev-reduced/${NOW}_${db}_dev-reduced.dump.partial"
    trap 'rm -f "${full_dump}" "${reduced_dump}"' EXIT

    pg_dump -Fc -h "${PG_HOST}" -U "${PG_USER}" "${db}" > "${full_dump}"
    replace_previous "${full_dump}" "*_${db}.dump"
    aws s3 cp "${full_dump%.partial}" "s3://${S3_PATH}/${NOW}_${db}.dump" --storage-class STANDARD_IA

    # A failed reduced dump keeps the previous one and still lets the S3 cleanup run.
    if [ "${ENABLE_DEV_REDUCED_BACKUP}" = "1" ]; then
        if /home/build-reduced-dev-backup.sh "${db}" "${reduced_dump}"; then
            replace_previous "${reduced_dump}" "*_${db}_dev-reduced.dump"
        else
            echo "* Reduced dev dump of ${db} failed" >&2
            reduced_failed=1
        fi
    fi

    echo "* Database ${db} is backed up"
done

echo "* Delete old backups"
/home/s3-autodelete.sh "${S3_PATH}" "7 days"
exit "${reduced_failed}"
