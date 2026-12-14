#!/usr/bin/env python3
"""Restore a PostgreSQL custom-format backup into a target database.

The backup is a local file, or the newest dump in a folder production pushes its backups to
(see {store,compose}/postgres/backup/README.md), here or on another host over SSH.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shlex
import subprocess
import sys
import tempfile
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path


def run(
    cmd: list[str], cwd: Path, *, capture_output: bool = False
) -> subprocess.CompletedProcess:
    return subprocess.run(
        cmd,
        cwd=cwd,
        check=True,
        text=True,
        capture_output=capture_output,
    )


def compose_exec_cmd(project_name: str | None, *args: str) -> list[str]:
    cmd = ["docker", "compose"]
    if project_name:
        cmd.extend(["-p", project_name])
    cmd.extend(args)
    return cmd


# Where production pushes its backups (on staging): store/ and compose/ hold the full
# dumps, and each has a dev-reduced/ folder. Elsewhere, set it to HOST:DIRECTORY.
BACKUPS_ROOT = os.environ.get("NEUROSTORE_BACKUPS", "/srv/neurostore-backups")

# Backups are named <MM-DD-YYYY-at-HH-MM-SS>_<db>[_dev-reduced].dump, in UTC.
DUMP_NAME = re.compile(r"^(\d{2}-\d{2}-\d{4}-at-\d{2}-\d{2}-\d{2})_.+\.dump$")


def dump_time(name: str) -> datetime | None:
    match = DUMP_NAME.match(name)
    if not match:
        return None
    return datetime.strptime(match[1], "%m-%d-%Y-at-%H-%M-%S").replace(tzinfo=timezone.utc)


@dataclass(frozen=True)
class BackupFolder:
    """A folder of dumps, on this host or (HOST:DIRECTORY) another, copied with rsync."""

    host: str | None
    directory: str
    max_age: timedelta | None = None

    @classmethod
    def parse(cls, spec: str, max_age: timedelta | None = None) -> "BackupFolder":
        host, separator, directory = spec.partition(":")
        if not separator:
            host, directory = None, spec
        if not directory or host == "":
            raise ValueError(f"Expected DIRECTORY or HOST:DIRECTORY, got {spec!r}")
        return cls(host, directory.rstrip("/") or "/", max_age)

    def __str__(self) -> str:
        return f"{self.host}:{self.directory}" if self.host else self.directory

    def dump_names(self) -> list[str]:
        if not self.host:
            return [path.name for path in Path(self.directory).glob("*.dump")]
        remote = f"cd {shlex.quote(self.directory)} && ls -1 -- *.dump 2>/dev/null || true"
        result = subprocess.run(
            ["ssh", "-o", "BatchMode=yes", self.host, remote],
            check=True,
            text=True,
            capture_output=True,
        )
        return result.stdout.split()

    def latest_key(self) -> str:
        """Name of the newest dump, refusing one older than ``max_age``."""
        dated = [(dump_time(name), name) for name in self.dump_names()]
        dated = [(time, name) for time, name in dated if time]
        if not dated:
            raise RuntimeError(f"No backups found in {self}")
        time, key = max(dated)
        age = datetime.now(timezone.utc) - time
        if self.max_age and age > self.max_age:
            raise RuntimeError(
                f"The newest backup in {self}, {key}, is {age.total_seconds() / 3600:.0f} h old "
                f"(limit {self.max_age.total_seconds() / 3600:.0f} h): did production's push fail?"
            )
        return key

    def download(self, key: str, destination: Path) -> None:
        destination.parent.mkdir(parents=True, exist_ok=True)
        source = f"{self.directory}/{key}"
        command = ["rsync", "--partial", "--protect-args"]
        if self.host:
            command += ["-e", "ssh -o BatchMode=yes"]
            source = f"{self.host}:{source}"
        # --partial keeps a cut-off copy for the next run to resume.
        partial = destination.with_name(f"{destination.name}.partial")
        subprocess.run([*command, source, str(partial)], check=True)
        partial.rename(destination)


def prune_cached_dumps(cache_dir: Path, keep: Path) -> None:
    """Delete the cached dumps other than ``keep``."""
    for dump in cache_dir.glob("*.dump"):
        if dump != keep:
            dump.unlink()


def resolve_cached_dump(
    source: BackupFolder,
    cache_dir: Path,
    *,
    refresh_latest: bool = False,
    prune: bool = False,
) -> tuple[str, Path]:
    cache_dir.mkdir(parents=True, exist_ok=True)
    key_record_path = cache_dir / "selected-key.txt"
    if not refresh_latest and key_record_path.exists():
        key = key_record_path.read_text().strip()
        if key:
            dump_path = cache_dir / Path(key).name
            if dump_path.exists():
                return key, dump_path

    key = source.latest_key()
    dump_path = cache_dir / Path(key).name
    if not dump_path.exists():
        source.download(key, dump_path)
    key_record_path.write_text(key)
    if prune:
        prune_cached_dumps(cache_dir, dump_path)
    return key, dump_path


# deploy_environment.sh stops a superseded deploy's sessions by this name and pg_restore's.
APPLICATION_NAME = "restore_latest_backup"


def psql(
    compose_dir: Path,
    project_name: str | None,
    container: str,
    database: str,
    sql: str,
    *,
    capture_output: bool = False,
) -> subprocess.CompletedProcess:
    return run(
        compose_exec_cmd(
            project_name,
            "exec",
            "-T",
            "-e",
            f"PGAPPNAME={APPLICATION_NAME}",
            container,
            "psql",
            "-U",
            "postgres",
            "-d",
            database,
            "-v",
            "ON_ERROR_STOP=1",
            "-Atc",
            sql,
        ),
        compose_dir,
        capture_output=capture_output,
    )


def drop_database(
    compose_dir: Path, project_name: str | None, container: str, database: str
) -> None:
    psql(
        compose_dir,
        project_name,
        container,
        "postgres",
        f"DROP DATABASE IF EXISTS {database} WITH (FORCE);",
    )


def recreate_database(
    compose_dir: Path,
    project_name: str | None,
    container: str,
    database: str,
    *,
    with_vector: bool,
) -> None:
    drop_database(compose_dir, project_name, container, database)
    psql(
        compose_dir,
        project_name,
        container,
        "postgres",
        f"CREATE DATABASE {database};",
    )
    if with_vector:
        psql(
            compose_dir,
            project_name,
            container,
            database,
            "CREATE EXTENSION IF NOT EXISTS vector;",
        )


def restore_dump(
    compose_dir: Path,
    project_name: str | None,
    container: str,
    database: str,
    dump_path: Path,
    *,
    jobs: int = 1,
) -> None:
    cmd = compose_exec_cmd(
        project_name,
        "exec",
        "-T",
        container,
        "bash",
        "-lc",
        (
            "cat >/tmp/restore.dump && "
            f"pg_restore -U postgres -d {database} --jobs {jobs} "
            "--no-owner --no-privileges --exit-on-error /tmp/restore.dump && "
            "rm -f /tmp/restore.dump"
        ),
    )
    with dump_path.open("rb") as handle:
        subprocess.run(cmd, cwd=compose_dir, stdin=handle, check=True)


def template_name(database: str, key: str) -> str:
    return f"{database}_tpl_{hashlib.sha256(key.encode()).hexdigest()[:12]}"


def template_databases(
    compose_dir: Path, project_name: str | None, container: str, database: str
) -> dict[str, bool]:
    """Map each of the database's templates to whether it is complete (frozen)."""
    pattern = f"{database}_tpl_".replace("_", r"\_") + "%"
    result = psql(
        compose_dir,
        project_name,
        container,
        "postgres",
        "SELECT datname, datistemplate AND NOT datallowconn FROM pg_database "
        f"WHERE datname LIKE '{pattern}';",
        capture_output=True,
    )
    templates = {}
    for line in result.stdout.splitlines():
        name, complete = line.split("|")
        templates[name] = complete == "t"
    return templates


def ensure_template(
    compose_dir: Path,
    project_name: str | None,
    container: str,
    database: str,
    key: str,
    dump_path: Path,
    *,
    with_vector: bool,
    jobs: int,
) -> str:
    """Return the template holding a pristine restore of ``key``, restoring it if missing.

    The restore goes into a scratch database that is frozen (IS_TEMPLATE, no
    connections) and only then renamed, so a template under its final name is always a
    complete restore that nothing has connected to since. Templates of other backups,
    and a restore cut off partway, are dropped first.
    """
    final = template_name(database, key)
    templates = template_databases(compose_dir, project_name, container, database)
    if templates.get(final):
        return final

    for name in templates:
        psql(
            compose_dir,
            project_name,
            container,
            "postgres",
            f"ALTER DATABASE {name} WITH IS_TEMPLATE false;",
        )
        drop_database(compose_dir, project_name, container, name)

    scratch = f"{database}_tpl_restoring"
    recreate_database(
        compose_dir, project_name, container, scratch, with_vector=with_vector
    )
    restore_dump(compose_dir, project_name, container, scratch, dump_path, jobs=jobs)
    for sql in (
        f"COMMENT ON DATABASE {scratch} IS 'Pristine restore of {key}; cloned by deploys, never used directly.';",
        f"ALTER DATABASE {scratch} WITH IS_TEMPLATE true ALLOW_CONNECTIONS false;",
        f"ALTER DATABASE {scratch} RENAME TO {final};",
    ):
        psql(compose_dir, project_name, container, "postgres", sql)
    return final


def clone_database(
    compose_dir: Path,
    project_name: str | None,
    container: str,
    database: str,
    template: str,
) -> None:
    drop_database(compose_dir, project_name, container, database)
    psql(
        compose_dir,
        project_name,
        container,
        "postgres",
        f"CREATE DATABASE {database} TEMPLATE {template} STRATEGY FILE_COPY;",
    )


def restore_into_database(args: argparse.Namespace, compose_dir: Path, key: str, dump_path: Path) -> str | None:
    """Restore ``dump_path`` into ``args.database``; return the template used, if any."""
    target = (compose_dir, args.project_name, args.container)
    if not args.template:
        recreate_database(*target, args.database, with_vector=args.with_vector_extension)
        restore_dump(*target, args.database, dump_path, jobs=args.jobs)
        return None

    template = ensure_template(
        *target,
        args.database,
        key,
        dump_path,
        with_vector=args.with_vector_extension,
        jobs=args.jobs,
    )
    if not args.template_only:
        clone_database(*target, args.database, template)
    return template


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--compose-dir", required=True)
    sources = parser.add_mutually_exclusive_group(required=True)
    sources.add_argument(
        "--backups",
        metavar="SUBDIR",
        help="Restore the newest *.dump in SUBDIR of the backups root, "
        "e.g. store or store/dev-reduced.",
    )
    sources.add_argument("--dump-path")
    parser.add_argument(
        "--backups-root",
        metavar="[HOST:]DIRECTORY",
        default=BACKUPS_ROOT,
        help="Where production pushes its backups (default: $NEUROSTORE_BACKUPS or %(default)s).",
    )
    parser.add_argument(
        "--max-age-hours",
        type=float,
        default=36,
        help="With --backups: refuse a newest backup older than this; 0 accepts any age.",
    )
    parser.add_argument("--container", required=True)
    parser.add_argument("--database", required=True)
    parser.add_argument("--project-name")
    parser.add_argument("--cache-dir")
    parser.add_argument("--refresh-latest", action="store_true")
    parser.add_argument(
        "--prune-cache",
        action="store_true",
        help="With --cache-dir: delete cached dumps other than the selected one.",
    )
    parser.add_argument("--with-vector-extension", action="store_true")
    parser.add_argument("--jobs", type=int, default=1, help="pg_restore --jobs")
    parser.add_argument(
        "--template",
        action="store_true",
        help="Keep a pristine template database per backup and clone --database from it.",
    )
    parser.add_argument(
        "--template-only",
        action="store_true",
        help="With --template: make sure the template exists, but leave --database alone.",
    )
    args = parser.parse_args()
    if args.template_only and not args.template:
        parser.error("--template-only requires --template")
    if args.template and not (args.dump_path or args.cache_dir):
        parser.error("--template requires --cache-dir or --dump-path")
    if args.prune_cache and not args.cache_dir:
        parser.error("--prune-cache requires --cache-dir")

    compose_dir = Path(args.compose_dir).resolve()
    source = None
    if args.dump_path:
        key = f"local:{Path(args.dump_path).name}"
        dump_path = Path(args.dump_path).resolve()
        template = restore_into_database(args, compose_dir, key, dump_path)
    else:
        source = BackupFolder.parse(
            f"{args.backups_root.rstrip('/')}/{args.backups}",
            timedelta(hours=args.max_age_hours) if args.max_age_hours else None,
        )
        if args.cache_dir:
            key, dump_path = resolve_cached_dump(
                source,
                Path(args.cache_dir).resolve(),
                refresh_latest=args.refresh_latest,
                prune=args.prune_cache,
            )
            template = restore_into_database(args, compose_dir, key, dump_path)
        else:
            key = source.latest_key()
            with tempfile.TemporaryDirectory(prefix="deploy-backup-") as temp_dir:
                dump_path = Path(temp_dir) / Path(key).name
                source.download(key, dump_path)
                template = restore_into_database(args, compose_dir, key, dump_path)

    json.dump(
        {
            "source": source and str(source),
            "key": key,
            "dump_path": str(dump_path),
            "database": args.database,
            "container": args.container,
            "project_name": args.project_name,
            "refresh_latest": args.refresh_latest,
            "with_vector_extension": args.with_vector_extension,
            "jobs": args.jobs,
            "template": template,
            "template_only": args.template_only,
        },
        sys.stdout,
    )
    sys.stdout.write("\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
