# Database backups

The postgres image backs up the app database every night at 00:00 (`backup.txt`) and
keeps the dumps on the host, in the folder compose mounts at `/backups`
(`LOCAL_BACKUP_HOST_DIR`, default `./backups`).

Each run writes two custom-format dumps and, once each is complete, deletes the one it
replaces, so the folder holds only the newest of each:

- `backups/<MM-DD-YYYY-at-HH-MM-SS>_<db>.dump`: the whole database. Staging restores
  this one. It is also uploaded to `s3://${S3_PATH}/` as the off-site backup, where
  `s3-autodelete.sh` keeps a week of them (always at least one).
- `backups/dev-reduced/<MM-DD-YYYY-at-HH-MM-SS>_<db>_dev-reduced.dump`: a small seed
  copied from the live database (`build-reduced-dev-backup.sh`). Dev and local resets
  restore this one. It stays on the host only.

A dump being written ends in `.partial`, so a copy never picks up an incomplete file.
Other hosts copy production's dumps over SSH with `scripts/deploy/restore_latest_backup.py`.

The upload needs `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_DEFAULT_REGION`
and `S3_PATH` in the container's environment. Set `ENABLE_DEV_REDUCED_BACKUP=0` to skip
the reduced dump, and `PG_HOST` / `PG_USER` to override the defaults taken from the
postgres environment. The entrypoint writes `.pgpass` and the AWS config for `root` and
`postgres` so cron runs without prompts.

## Manual backup

```
cd compose
docker compose exec -T compose-pgsql17 /bin/bash /home/backup.sh
```

or name the database: `/home/backup.sh compose`. With no name it backs up the database
`APP_ENV` selects (`resolve-app-db.sh`).
