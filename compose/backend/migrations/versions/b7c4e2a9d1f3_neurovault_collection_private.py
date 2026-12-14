"""neurovault collections can be unlisted

Revision ID: b7c4e2a9d1f3
Revises: a5f1c7d3e904
Create Date: 2026-12-10 00:00:00.000000

"""

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision = "b7c4e2a9d1f3"
down_revision = "a5f1c7d3e904"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "neurovault_collections",
        sa.Column("private", sa.Boolean(), nullable=False, server_default="false"),
    )
    op.add_column(
        "neurovault_collections", sa.Column("private_token", sa.Text(), nullable=True)
    )


def downgrade():
    op.drop_column("neurovault_collections", "private_token")
    op.drop_column("neurovault_collections", "private")
