from sqlalchemy import (
    BigInteger,
    Column,
    DateTime,
    ForeignKey,
    Identity,
    Index,
    Text,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB

from neurosynth_compose.database import db


class DecisionEdit(db.Model):
    """A person's change to a decision a tool made on a project (ADR 0026). Append-only.

    ``user_id``, ``channel`` and ``created_at`` are set by the server; ``kind``, ``item``,
    ``before``, ``after``, ``decided_by`` and ``note`` are what the client sent. ``channel`` is
    the verified channel of the request (``browser`` for the website, or an agent's): a tool
    learns only from a person's edits, while an agent reviewer may record its own. A tool that
    pushes the project reads these before its next push, keeps them, and can learn from them."""

    __tablename__ = "decision_edits"

    id = Column(BigInteger, Identity(), primary_key=True)
    created_at = Column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    project_id = Column(
        Text, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False
    )
    user_id = Column(Text, nullable=False)
    channel = Column(Text)
    kind = Column(Text, nullable=False)
    item = Column(JSONB, nullable=False)
    before = Column(JSONB)
    after = Column(JSONB, nullable=False)
    decided_by = Column(Text)
    note = Column(Text)

    __table_args__ = (
        Index("ix_decision_edits_project", "project_id", "created_at", "id"),
    )
