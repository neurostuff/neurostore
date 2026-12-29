"""Service CLI for Neurosynth Compose."""

from types import SimpleNamespace

import click

from neurosynth_compose.scripts.transfer_ownership import (
    OwnershipTransferError,
    transfer_user_ownership,
)


def _load_app_and_db():
    from neurosynth_compose import initialize_application
    from neurosynth_compose.database import db

    settings, logger = initialize_application(component="compose-cli")
    app = SimpleNamespace(config=settings, logger=logger)
    return app, db


def _run_with_runtime(callback):
    app, db = _load_app_and_db()
    return callback(app, db)


def _load_shell_runtime():
    import importlib
    import logging

    from neurosynth_compose import create_asgi_app
    from neurosynth_compose.database import db
    from neurosynth_compose.settings import load_settings

    settings = load_settings()
    app = create_asgi_app(settings)
    namespace = {
        "app": app,
        "asgi_app": app,
        "settings": settings,
        "db": db,
        "session": db.session,
        "logger": logging.getLogger("neurosynth_compose"),
        "models": importlib.import_module("neurosynth_compose.models"),
    }
    return namespace, db


@click.group()
def main():
    """Neurosynth Compose service management commands."""


@main.group("db")
def db_group():
    """Database migration commands."""


@db_group.command("upgrade")
@click.option("--revision", default="heads", show_default=True)
def db_upgrade(revision):
    from neurosynth_compose import service_migrations

    service_migrations.upgrade(revision)


@db_group.command("downgrade")
@click.option("--revision", default="-1", show_default=True)
def db_downgrade(revision):
    from neurosynth_compose import service_migrations

    service_migrations.downgrade(revision)


@db_group.command("migrate")
@click.option("-m", "--message", default=None)
def db_migrate(message):
    from neurosynth_compose import service_migrations

    service_migrations.migrate(message=message)


@db_group.command("current")
@click.option("--verbose/--no-verbose", default=False, show_default=True)
def db_current(verbose):
    from neurosynth_compose import service_migrations

    service_migrations.current(verbose=verbose)


@main.command("shell")
def shell():
    """Open an IPython shell with the initialized ASGI runtime."""
    from IPython import start_ipython

    namespace, database = _load_shell_runtime()
    try:
        start_ipython(argv=[], user_ns=namespace)
    finally:
        database.dispose()


@main.command("ingest-neurostore")
@click.option("--n-studysets", default=None)
@click.option("--neurostore-url", default="https://neurostore.org")
def ingest_neurostore(n_studysets, neurostore_url):
    def _run(_app, _db):
        from neurosynth_compose.ingest import neurostore as ingest_nstore

        ingest_nstore.ingest_neurostore(
            url=neurostore_url,
            n_studysets=int(n_studysets) if n_studysets is not None else None,
        )

    _run_with_runtime(_run)


@main.command("create-meta-analyses")
@click.option("--n-studysets", default=None)
@click.option("--neurostore-url", default="https://neurostore.org")
def create_meta_analyses(n_studysets, neurostore_url):
    def _run(_app, _db):
        from neurosynth_compose.ingest import neurostore as ingest_nstore

        ingest_nstore.create_meta_analyses(
            url=neurostore_url,
            n_studysets=int(n_studysets) if n_studysets is not None else None,
        )

    _run_with_runtime(_run)


@main.command("backfill-extraction-metadata")
def backfill_extraction_metadata():
    def _run(_app, _db):
        from neurosynth_compose.scripts.backfill_extraction_metadata import (
            add_missing_extraction_ids,
        )

        updated, skipped = add_missing_extraction_ids()
        click.echo(
            f"Updated {updated} project(s); "
            f"skipped {skipped} project(s) with no changes."
        )

    _run_with_runtime(_run)


@main.command("sync-neurostore-study-privacy")
@click.option(
    "--execute",
    is_flag=True,
    help="Write to Neurostore. Without this flag, only report how many studies would change.",
)
def sync_neurostore_study_privacy_command(execute):
    """Give each project's Neurostore meta study the project's privacy, name and description."""

    def _run(app, _db):
        from neurosynth_compose.scripts.sync_neurostore_studies import (
            sync_neurostore_studies,
        )

        summary = sync_neurostore_studies(settings=app.config, dry_run=not execute)
        mode = "Would sync" if summary.dry_run else "Synced"
        click.echo(
            f"{mode} {summary.counts['private']} private and "
            f"{summary.counts['public']} public project(s)."
        )
        if summary.failed:
            raise click.ClickException(
                f"{len(summary.failed)} write(s) failed: {', '.join(summary.failed)}"
            )

    _run_with_runtime(_run)


@main.command("transfer-user-ownership")
@click.argument("source_user_id")
@click.argument("destination_user_id")
@click.option(
    "--execute",
    is_flag=True,
    help="Commit the transfer. Without this flag, only report matching row counts.",
)
def transfer_user_ownership_command(source_user_id, destination_user_id, execute):
    """Transfer all user-owned Compose objects from one external_id to another."""
    try:
        summary = transfer_user_ownership(
            source_user_id,
            destination_user_id,
            dry_run=not execute,
        )
    except OwnershipTransferError as exc:
        raise click.ClickException(str(exc)) from exc

    mode = "Dry-run" if summary.dry_run else "Transferred"
    click.echo(
        f"{mode} {summary.total} object(s) from "
        f"{summary.source_user_id} to {summary.destination_user_id}."
    )
    for table_name, count in summary.counts.items():
        click.echo(f"{table_name}: {count}")


@main.command("merge-base-studies")
@click.argument("plan", type=click.Path(exists=True, dir_okay=False))
@click.option(
    "--execute",
    is_flag=True,
    help="Commit each pair. Without this flag, each pair is rolled back after printing.",
)
def merge_base_studies_command(plan, execute):
    """Point project curation stubs at the keeper of each merged base study pair.

    Run after neurostore's merge-base-studies has applied the same plan. Each pair runs
    in its own transaction and prints every JSON change; a pair whose old base study
    appears anywhere but a curation stub is refused and changes nothing.
    """
    from neurosynth_compose.scripts.merge_base_studies import (
        load_plan,
        merge_base_studies,
    )

    try:
        pairs = load_plan(plan)
    except ValueError as exc:
        raise click.ClickException(str(exc)) from exc

    def shown(value):
        text = repr(value)
        return text if len(text) <= 100 else text[:97] + "..."

    def _run(_app, _db):
        refused = False
        for outcome in merge_base_studies(pairs, dry_run=not execute):
            if outcome.status == "refused":
                refused = True
                click.echo(
                    f"REFUSED {outcome.old_id} -> {outcome.keeper_id}: {outcome.refusal}"
                )
                continue
            if not outcome.changes:
                click.echo(
                    f"{outcome.status} {outcome.old_id} -> {outcome.keeper_id}: no change"
                )
                continue
            verb = "merged" if execute else "would merge"
            click.echo(
                f"{verb} {outcome.old_id} -> {outcome.keeper_id}: "
                f"{len(outcome.changes)} change(s)"
            )
            for change in outcome.changes:
                click.echo(
                    f"  {change.table} {change.row_id} {change.field}: "
                    f"{shown(change.before)} -> {shown(change.after)}"
                )
        return refused

    if _run_with_runtime(_run):
        raise SystemExit(1)


@main.command("sanitize-null-curation-stubs")
@click.option(
    "--execute",
    is_flag=True,
    help="Commit each project. Without this flag, each project is rolled back after printing.",
)
def sanitize_null_curation_stubs_command(execute):
    """Remove null stub studies from the six projects in issue #2029.

    Only the projects listed in the script are read or written. Each runs in its own
    transaction; one holding anything but null stubs, or one that does not exist, is
    reported and the command exits 1.
    """
    from neurosynth_compose.scripts.sanitize_null_curation_stubs import (
        CLEANED,
        FAILED,
        MISSING,
        REFUSED,
        UNCHANGED,
        sanitize_null_curation_stubs,
    )

    def _run(_app, _db):
        problem = False
        for outcome in sanitize_null_curation_stubs(dry_run=not execute):
            if outcome.status == REFUSED:
                problem = True
                click.echo(f"REFUSED {outcome.project_id}: {outcome.reason}")
            elif outcome.status == FAILED:
                problem = True
                click.echo(f"FAILED {outcome.project_id}: {outcome.reason}")
            elif outcome.status == MISSING:
                problem = True
                click.echo(f"missing {outcome.project_id}: no such project")
            elif outcome.status == UNCHANGED:
                click.echo(f"unchanged {outcome.project_id}: no null stubs")
            elif outcome.status == CLEANED:
                verb = "cleaned" if execute else "would clean"
                total = sum(removal.count for removal in outcome.removed)
                click.echo(f"{verb} {outcome.project_id}: removed {total} null stub(s)")
                for removal in outcome.removed:
                    click.echo(
                        f"  column {removal.column_id} ({removal.column_name}): "
                        f"{removal.count}"
                    )
        return problem

    if _run_with_runtime(_run):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
