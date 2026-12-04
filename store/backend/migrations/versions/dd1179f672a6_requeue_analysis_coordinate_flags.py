"""Queue a flag recompute for papers whose analyses' has_coordinates is out of date

Revision ID: dd1179f672a6
Revises: a88cb14fb489
Create Date: 2026-12-04

An analysis's has_coordinates now says whether it has points, whatever its role; it used
to be false for any non-result analysis. This queues each paper with an analysis whose
flag disagrees with its points on base_study_flag_outbox, so the outbox worker recomputes
the paper's flags and invalidates its cached responses.
"""

from alembic import op

# revision identifiers, used by Alembic.
revision = "dd1179f672a6"
down_revision = "a88cb14fb489"
branch_labels = None
depends_on = None


def upgrade():
    op.execute(
        """
        INSERT INTO base_study_flag_outbox (base_study_id, reason)
        SELECT DISTINCT s.base_study_id, 'dd1179f672a6 analysis has_coordinates'
        FROM analyses a
        JOIN studies s ON s.id = a.study_id
        WHERE s.base_study_id IS NOT NULL
          AND a.has_coordinates
              <> EXISTS (SELECT 1 FROM points p WHERE p.analysis_id = a.id)
        ON CONFLICT (base_study_id) DO UPDATE
        SET reason = EXCLUDED.reason, updated_at = now()
        """
    )


def downgrade():
    # Queued recomputes are idempotent; nothing to undo.
    pass
