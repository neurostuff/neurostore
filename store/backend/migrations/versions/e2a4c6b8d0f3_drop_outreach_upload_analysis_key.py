"""drop outreach_uploads.analysis_key

The analyses a map is on live in its check_details (analysis_keys), so the single
analysis_key kept beside them was never read. The column goes. Downgrading brings it back
empty.

Revision ID: e2a4c6b8d0f3
Revises: d7f1a3b5c9e2
Create Date: 2026-12-03

"""

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = "e2a4c6b8d0f3"
down_revision = "d7f1a3b5c9e2"
branch_labels = None
depends_on = None


def upgrade():
    op.drop_column("outreach_uploads", "analysis_key")


def downgrade():
    op.add_column("outreach_uploads", sa.Column("analysis_key", sa.Text(), nullable=True))
