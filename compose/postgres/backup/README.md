# Database backups

The postgres image backs up the app database every night at 00:00 (`backup.txt`) and
keeps the dumps on the host, in the folder compose mounts at `/backups`
(`LOCAL_BACKUP_HOST_DIR`, default `./backups`).

Each run writes two custom-format dumps and, once each is complete, deletes the one it
replaces, so the folder holds only the newest of each:

- `backups/<MM-DD-YYYY-at-HH-MM-SS>_<db>.dump`: the whole database. Staging and the
  production benchmark restore this one. It is also uploaded to `s3://${S3_PATH}/` as
  the off-site backup, where `s3-autodelete.sh` keeps a week of them (always at least
  one).
- `backups/dev-reduced/<MM-DD-YYYY-at-HH-MM-SS>_<db>_dev-reduced.dump`: a small seed
  copied from the live database (`build-reduced-dev-backup.sh`). Dev and local resets
  restore this one. It is not uploaded to S3.

A dump being written ends in `.partial`, so a copy never picks up an incomplete file.

## Pushing to staging

With `BACKUP_PUSH_TARGET` set (production only), each run then mirrors `/backups` to that
rsync target over SSH, so staging holds the same newest dumps. Staging, dev, local resets
and the benchmark restore from there (`scripts/deploy/restore_latest_backup.py --backups`);
nothing reads production's host or S3. A failed push leaves staging's copies as they
were, and restores refuse a backup older than 36 hours, so it shows up as a failed deploy.

One-time setup:

1. On staging, as root: an account that can only write into its folder, with the
   push key's public half:

   ```
   useradd --system --create-home --shell /bin/sh neurostore-backups
   usermod -p '*' neurostore-backups   # no password, but not locked: sshd refuses locked accounts
   install -d -m 755 -o neurostore-backups /srv/neurostore-backups
   install -d -m 700 -o neurostore-backups ~neurostore-backups/.ssh
   echo 'from="<production's address>",restrict,command="/usr/bin/rrsync -wo /srv/neurostore-backups" <public key>' \
     > ~neurostore-backups/.ssh/authorized_keys
   ```

2. On production, in `/var/www/store/compose`: `backup-push-ssh/id_ed25519` (the private
   half, mode 600) and `backup-push-ssh/known_hosts` (from `ssh-keyscan neurostore.xyz`),
   and in `.env`:

   ```
   BACKUP_PUSH_TARGET=neurostore-backups@neurostore.xyz:compose/
   ```

   then recreate the `compose-pgsql17` container so cron picks it up.

The S3 upload needs `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_DEFAULT_REGION`
and `S3_PATH` in the container's environment. Set `ENABLE_DEV_REDUCED_BACKUP=0` to skip
the reduced dump, and `PG_HOST` / `PG_USER` to override the defaults taken from the
postgres environment. The entrypoint writes `.pgpass` and the AWS config for `root`, which
cron runs as; the `postgres` user can read neither.

## Manual backup

```
cd compose
docker compose exec -T compose-pgsql17 /bin/bash /home/backup.sh
```

or name the database: `/home/backup.sh compose`. With no name it backs up the database
`APP_ENV` selects (`resolve-app-db.sh`).
