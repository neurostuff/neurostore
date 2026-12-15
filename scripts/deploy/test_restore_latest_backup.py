from __future__ import annotations

import os
import subprocess
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

import pytest

import restore_latest_backup


def test_local_dump_path_bypasses_production_lookup(tmp_path: Path) -> None:
    dump_path = tmp_path / "snapshot.dump"
    dump_path.write_bytes(b"dump")

    with patch.object(restore_latest_backup, "recreate_database") as recreate, patch.object(
        restore_latest_backup, "restore_dump"
    ) as restore, patch.object(restore_latest_backup.BackupFolder, "latest_key") as latest:
        with patch(
            "sys.argv",
            [
                "restore_latest_backup.py",
                "--compose-dir",
                ".",
                "--dump-path",
                str(dump_path),
                "--container",
                "pgsql",
                "--database",
                "app_db",
            ],
        ):
            assert restore_latest_backup.main() == 0

    latest.assert_not_called()
    recreate.assert_called_once()
    restore.assert_called_once()


def run_template_restore(tmp_path: Path, templates: dict[str, bool], *extra: str):
    dump_path = tmp_path / "11-06-2026-at-00-00-01_neurostore.dump"
    dump_path.write_bytes(b"dump")
    statements: list[tuple[str, str]] = []

    def record(compose_dir, project_name, container, database, sql, **kwargs):
        statements.append((database, sql))

    with patch.object(restore_latest_backup, "psql", side_effect=record), patch.object(
        restore_latest_backup, "template_databases", return_value=templates
    ), patch.object(restore_latest_backup, "restore_dump") as restore, patch(
        "sys.argv",
        [
            "restore_latest_backup.py",
            "--compose-dir",
            ".",
            "--dump-path",
            str(dump_path),
            "--container",
            "pgsql",
            "--database",
            "neurostore",
            "--template",
            *extra,
        ],
    ):
        assert restore_latest_backup.main() == 0

    final = restore_latest_backup.template_name("neurostore", f"local:{dump_path.name}")
    return final, [sql for _, sql in statements], restore


def test_complete_template_is_cloned_without_restoring(tmp_path: Path) -> None:
    final = restore_latest_backup.template_name(
        "neurostore", "local:11-06-2026-at-00-00-01_neurostore.dump"
    )
    _, statements, restore = run_template_restore(tmp_path, {final: True})

    restore.assert_not_called()
    assert statements == [
        "DROP DATABASE IF EXISTS neurostore WITH (FORCE);",
        f"CREATE DATABASE neurostore TEMPLATE {final} STRATEGY FILE_COPY;",
    ]


def test_new_backup_replaces_other_templates_and_renames_last(tmp_path: Path) -> None:
    stale = {"neurostore_tpl_0123456789ab": True, "neurostore_tpl_restoring": True}
    final, statements, restore = run_template_restore(tmp_path, stale)

    for name in stale:
        drop = statements.index(f"DROP DATABASE IF EXISTS {name} WITH (FORCE);")
        assert statements[drop - 1] == f"ALTER DATABASE {name} WITH IS_TEMPLATE false;"
    assert restore.call_args.args[3] == "neurostore_tpl_restoring"
    freeze = statements.index(
        "ALTER DATABASE neurostore_tpl_restoring WITH IS_TEMPLATE true ALLOW_CONNECTIONS false;"
    )
    rename = statements.index(f"ALTER DATABASE neurostore_tpl_restoring RENAME TO {final};")
    assert freeze < rename
    assert statements[rename + 1 :] == [
        "DROP DATABASE IF EXISTS neurostore WITH (FORCE);",
        f"CREATE DATABASE neurostore TEMPLATE {final} STRATEGY FILE_COPY;",
    ]


def test_incomplete_template_under_final_name_is_restored_again(tmp_path: Path) -> None:
    final = restore_latest_backup.template_name(
        "neurostore", "local:11-06-2026-at-00-00-01_neurostore.dump"
    )
    _, statements, restore = run_template_restore(tmp_path, {final: False})

    restore.assert_called_once()
    assert f"DROP DATABASE IF EXISTS {final} WITH (FORCE);" in statements


def test_template_only_leaves_the_database_alone(tmp_path: Path) -> None:
    _, statements, _ = run_template_restore(tmp_path, {}, "--template-only")

    assert not any("DATABASE neurostore " in sql for sql in statements)


def test_prune_keeps_only_the_selected_dump(tmp_path: Path) -> None:
    for name in (
        "11-05-2026-at-00-00-01_neurostore.dump",
        "11-06-2026-at-00-00-01_neurostore.dump",
    ):
        (tmp_path / name).write_bytes(b"dump")
    (tmp_path / "notes.txt").write_text("not a dump")

    with patch.object(
        restore_latest_backup.BackupFolder,
        "latest_key",
        return_value="11-06-2026-at-00-00-01_neurostore.dump",
    ):
        key, dump_path = restore_latest_backup.resolve_cached_dump(
            restore_latest_backup.BackupFolder.parse("/backups"),
            tmp_path,
            refresh_latest=True,
            prune=True,
        )

    assert dump_path.name == "11-06-2026-at-00-00-01_neurostore.dump"
    assert sorted(path.name for path in tmp_path.iterdir()) == [
        "11-06-2026-at-00-00-01_neurostore.dump",
        "notes.txt",
        "selected-key.txt",
    ]


def dump_name(age: timedelta, suffix: str = "neurostore") -> str:
    made = datetime.now(timezone.utc) - age
    return f"{made:%m-%d-%Y-at-%H-%M-%S}_{suffix}.dump"


def test_backups_subdir_is_restored_from_the_backups_root(tmp_path: Path) -> None:
    root = tmp_path / "pushed backups"
    reduced = root / "store" / "dev-reduced"
    reduced.mkdir(parents=True)
    (reduced / dump_name(timedelta(hours=1), "neurostore_dev-reduced")).write_bytes(b"reduced")
    (root / "store" / dump_name(timedelta(hours=1))).write_bytes(b"full")

    restored: list[bytes] = []
    with patch.object(restore_latest_backup, "recreate_database"), patch.object(
        restore_latest_backup,
        "restore_dump",
        side_effect=lambda *args, **kwargs: restored.append(args[4].read_bytes()),
    ), patch(
        "sys.argv",
        [
            "restore_latest_backup.py",
            "--compose-dir",
            ".",
            "--backups",
            "store/dev-reduced",
            "--backups-root",
            f"{root}/",
            "--container",
            "pgsql",
            "--database",
            "store_dev_db",
            "--cache-dir",
            str(tmp_path / "cache"),
        ],
    ):
        assert restore_latest_backup.main() == 0

    assert restored == [b"reduced"]


def test_a_dump_source_is_required() -> None:
    with patch(
        "sys.argv",
        ["restore_latest_backup.py", "--compose-dir", ".", "--container", "c", "--database", "d"],
    ), pytest.raises(SystemExit):
        restore_latest_backup.main()


def fake_ssh_on_path(tmp_path: Path, monkeypatch) -> None:
    """Put an ``ssh`` on PATH that runs the remote command on this machine."""
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    ssh = bin_dir / "ssh"
    ssh.write_text(
        "#!/bin/sh\n"
        'while [ "${1#-}" != "$1" ]; do [ "$1" = -o ] && shift; shift; done\n'
        "shift\n"
        'exec sh -c "$*"\n'
    )
    ssh.chmod(0o755)
    monkeypatch.setenv("PATH", f"{bin_dir}:{os.environ['PATH']}")


@pytest.mark.parametrize("remote", [False, True])
def test_newest_dump_goes_by_its_name_not_its_mtime(
    tmp_path: Path, monkeypatch, remote: bool
) -> None:
    fake_ssh_on_path(tmp_path, monkeypatch)
    folder = tmp_path / "backups dir"
    folder.mkdir()
    # Across a new year, so name order and time order disagree.
    older = folder / "12-31-2025-at-00-00-01_neurostore.dump"
    newer = folder / "01-02-2026-at-00-00-01_neurostore.dump"
    in_progress = folder / "01-03-2026-at-00-00-01_neurostore.dump.partial"
    unnamed = folder / "snapshot.dump"
    for mtime, path in enumerate((newer, older, in_progress, unnamed)):
        path.write_bytes(path.name.encode())
        os.utime(path, (1_000_000 + mtime, 1_000_000 + mtime))

    source = restore_latest_backup.BackupFolder.parse(f"prod:{folder}/" if remote else str(folder))
    key, dump_path = restore_latest_backup.resolve_cached_dump(
        source, tmp_path / "cache", refresh_latest=True
    )

    assert key == newer.name
    assert dump_path.read_bytes() == newer.name.encode()
    assert sorted(path.name for path in dump_path.parent.iterdir()) == [
        newer.name,
        "selected-key.txt",
    ]


def test_a_stale_newest_backup_is_refused(tmp_path: Path) -> None:
    (tmp_path / dump_name(timedelta(hours=40))).write_bytes(b"dump")

    stale = restore_latest_backup.BackupFolder.parse(str(tmp_path), timedelta(hours=36))
    with pytest.raises(RuntimeError, match="did production's push fail"):
        stale.latest_key()
    assert restore_latest_backup.BackupFolder.parse(str(tmp_path)).latest_key()


@pytest.mark.parametrize("remote", [False, True])
def test_an_empty_folder_fails(tmp_path: Path, monkeypatch, remote: bool) -> None:
    fake_ssh_on_path(tmp_path, monkeypatch)
    source = restore_latest_backup.BackupFolder.parse(
        f"prod:{tmp_path}" if remote else str(tmp_path)
    )

    with pytest.raises(RuntimeError, match="No backups found"):
        source.latest_key()


@pytest.mark.parametrize(
    ("spec", "host", "directory"),
    [("/srv/backups/", None, "/srv/backups"), ("staging:/srv/backups", "staging", "/srv/backups")],
)
def test_backup_folder_parses_local_and_remote(spec: str, host, directory: str) -> None:
    folder = restore_latest_backup.BackupFolder.parse(spec)
    assert (folder.host, folder.directory) == (host, directory)


@pytest.mark.parametrize("spec", ["", "prod:", ":/backups"])
def test_backup_folder_needs_a_directory_and_any_host_named(spec: str) -> None:
    with pytest.raises(ValueError):
        restore_latest_backup.BackupFolder.parse(spec)
