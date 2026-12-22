"""Requests that only reference a snapshot must not read its payload.

Production snapshots run to hundreds of MB, and decoding one holds the GIL for
seconds, so compose-runner's per-run requests stay off the payload column.
"""

import contextlib
import re

import pytest
from sqlalchemy import event, select

from neurosynth_compose.models import (
    MetaAnalysis,
    SnapshotAnnotation,
    SnapshotStudyset,
)
from neurosynth_compose.utils.snapshots import md5_of_snapshot

SNAPSHOT_PAYLOAD_COLUMN = re.compile(r"\b(?:studysets|annotations)\.snapshot\b")


@contextlib.contextmanager
def snapshot_payload_reads(engine):
    reads = []

    def capture(conn, cursor, statement, parameters, context, executemany):
        if statement.lstrip().upper().startswith("SELECT") and (
            SNAPSHOT_PAYLOAD_COLUMN.search(statement)
        ):
            reads.append(statement)

    event.listen(engine, "before_cursor_execute", capture)
    try:
        yield reads
    finally:
        event.remove(engine, "before_cursor_execute", capture)


@pytest.fixture
def unlinked_snapshots(session, db, user_data):
    """Stored snapshot rows not yet linked to the meta-analysis' Neurostore refs."""
    meta = db.session.execute(select(MetaAnalysis)).scalars().first()
    studyset = SnapshotStudyset(snapshot={"studies": ["stored"]}, user_id=meta.user_id)
    annotation = SnapshotAnnotation(snapshot={"notes": ["stored"]}, user_id=meta.user_id)
    session.add_all([studyset, annotation])
    session.commit()
    return meta, studyset.id, annotation.id


def _upload_headers(auth_client, meta):
    auth_client.token = None
    return {"Compose-Upload-Key": meta.run_key}


def test_nested_meta_analysis_get_reads_no_snapshot_payload(
    session, db, auth_client, user_data
):
    meta = db.session.execute(select(MetaAnalysis)).scalars().first()
    studyset = db.session.execute(
        select(SnapshotStudyset).where(
            SnapshotStudyset.neurostore_id == meta.neurostore_studyset_id
        )
    ).scalar_one()
    db.session.remove()

    with snapshot_payload_reads(db.engine) as reads:
        resp = auth_client.get(f"/api/meta-analyses/{meta.id}?nested=true")

    assert resp.status_code == 200
    assert reads == []
    assert resp.json["neurostore_studyset"]["studysets"] == [
        {"id": studyset.id, "md5": studyset.md5}
    ]
    assert len(resp.json["neurostore_annotation"]["annotations"]) == 1


def test_create_result_from_snapshot_ids_reads_no_snapshot_payload(
    session, db, auth_client, unlinked_snapshots
):
    meta, studyset_id, annotation_id = unlinked_snapshots
    headers = _upload_headers(auth_client, meta)
    db.session.remove()

    with snapshot_payload_reads(db.engine) as reads:
        resp = auth_client.post(
            "/api/meta-analysis-results",
            data={
                "meta_analysis_id": meta.id,
                "snapshot_studyset_id": studyset_id,
                "snapshot_annotation_id": annotation_id,
            },
            headers=headers,
        )

    assert resp.status_code == 200
    assert reads == []
    assert resp.json["snapshot_studyset_id"] == studyset_id
    assert resp.json["snapshot_annotation_id"] == annotation_id

    studyset = db.session.get(SnapshotStudyset, studyset_id)
    annotation = db.session.get(SnapshotAnnotation, annotation_id)
    assert studyset.neurostore_id == meta.neurostore_studyset_id
    assert annotation.neurostore_id == meta.neurostore_annotation_id
    assert annotation.snapshot_studyset_id == studyset_id
    assert studyset.md5 == md5_of_snapshot({"studies": ["stored"]})


def test_snapshot_endpoints_still_serve_the_payload(session, db, auth_client, user_data):
    studyset = db.session.execute(select(SnapshotStudyset)).scalars().first()
    annotation = db.session.execute(select(SnapshotAnnotation)).scalars().first()

    ss_resp = auth_client.get(f"/api/snapshot-studysets/{studyset.id}")
    ann_resp = auth_client.get(f"/api/snapshot-annotations/{annotation.id}")

    assert ss_resp.status_code == 200
    assert md5_of_snapshot(ss_resp.json["snapshot"]) == studyset.md5
    assert ann_resp.status_code == 200
    assert md5_of_snapshot(ann_resp.json["snapshot"]) == annotation.md5


def test_updating_snapshot_metadata_reads_no_payload(session, db, unlinked_snapshots):
    _meta, studyset_id, _annotation_id = unlinked_snapshots
    db.session.remove()
    studyset = db.session.get(SnapshotStudyset, studyset_id)

    with snapshot_payload_reads(db.engine) as reads:
        studyset.version = "v2"
        db.session.commit()

    assert reads == []
    assert db.session.get(SnapshotStudyset, studyset_id).md5 == md5_of_snapshot(
        {"studies": ["stored"]}
    )


def test_replacing_a_snapshot_rehashes_it(session, db, unlinked_snapshots):
    _meta, studyset_id, _annotation_id = unlinked_snapshots
    db.session.remove()
    studyset = db.session.get(SnapshotStudyset, studyset_id)

    studyset.snapshot = {"studies": ["replaced"]}
    db.session.commit()

    assert db.session.get(SnapshotStudyset, studyset_id).md5 == md5_of_snapshot(
        {"studies": ["replaced"]}
    )
