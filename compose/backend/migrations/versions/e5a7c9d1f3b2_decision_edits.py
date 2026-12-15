"""decision edits: a person's changes to the decisions a tool made on a project

Revision ID: e5a7c9d1f3b2
Revises: c8d2e4f6a1b3
Create Date: 2026-12-15 00:00:00.000000

"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision = "e5a7c9d1f3b2"
down_revision = "c8d2e4f6a1b3"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "decision_edits",
        sa.Column("id", sa.BigInteger(), sa.Identity(), primary_key=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "project_id",
            sa.Text(),
            sa.ForeignKey("projects.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("user_id", sa.Text(), nullable=False),
        sa.Column("channel", sa.Text(), nullable=True),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("item", postgresql.JSONB(), nullable=False),
        sa.Column("before", postgresql.JSONB(), nullable=True),
        sa.Column("after", postgresql.JSONB(), nullable=False),
        sa.Column("decided_by", sa.Text(), nullable=True),
        sa.Column("note", sa.Text(), nullable=True),
    )
    op.create_index(
        "ix_decision_edits_project",
        "decision_edits",
        ["project_id", "created_at", "id"],
    )


def downgrade():
    op.drop_index("ix_decision_edits_project", table_name="decision_edits")
    op.drop_table("decision_edits")
