"""agent activity: one row per write made with an agent's token or an API key

Revision ID: c8d2e4f6a1b3
Revises: b7c4e2a9d1f3
Create Date: 2026-12-14 00:00:00.000000

"""

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision = "c8d2e4f6a1b3"
down_revision = "b7c4e2a9d1f3"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "agent_activity",
        sa.Column("id", sa.BigInteger(), sa.Identity(), primary_key=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("user_id", sa.Text(), nullable=False),
        sa.Column("method", sa.Text(), nullable=False),
        sa.Column("path", sa.Text(), nullable=False),
        sa.Column("status", sa.Integer(), nullable=False),
        sa.Column("record_type", sa.Text(), nullable=True),
        sa.Column("record_id", sa.Text(), nullable=True),
        sa.Column("channel", sa.Text(), nullable=False),
        sa.Column("client_id", sa.Text(), nullable=True),
        sa.Column("actor", sa.Text(), nullable=True),
        sa.Column("api_key_id", sa.Text(), nullable=True),
        sa.Column("agent_name", sa.Text(), nullable=True),
        sa.Column("agent_version", sa.Text(), nullable=True),
        sa.Column("tool_name", sa.Text(), nullable=True),
        sa.Column("tool_version", sa.Text(), nullable=True),
        sa.Column("tool_commit", sa.Text(), nullable=True),
        sa.Column("push_id", sa.Text(), nullable=True),
    )
    op.create_index("ix_agent_activity_created_at", "agent_activity", ["created_at"])
    op.create_index("ix_agent_activity_user_id", "agent_activity", ["user_id"])
    op.create_index("ix_agent_activity_push_id", "agent_activity", ["push_id"])
    op.create_index(
        "ix_agent_activity_record", "agent_activity", ["record_type", "record_id"]
    )


def downgrade():
    op.drop_table("agent_activity")
