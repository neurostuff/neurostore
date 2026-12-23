"""drop outreach_uploads.label

The author could describe a map the paper does not table. The share page no longer offers
that, so the column goes. Downgrading brings it back empty.

Revision ID: d7f1a3b5c9e2
Revises: c4e6a8b0d2f1
Create Date: 2026-11-27

"""

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = "d7f1a3b5c9e2"
down_revision = "c4e6a8b0d2f1"
branch_labels = None
depends_on = None


def upgrade():
    op.drop_column("outreach_uploads", "label")


def downgrade():
    op.add_column("outreach_uploads", sa.Column("label", sa.Text(), nullable=True))
