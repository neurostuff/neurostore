from sqlalchemy import BigInteger, Column, DateTime, Identity, Index, Integer, Text, func

from neurosynth_compose.database import db


class AgentActivity(db.Model):
    """One write made with an agent's token or an API key (ADR 0024). Append-only.

    ``channel``, ``client_id``, ``actor``, ``api_key_id`` and ``user_id`` come from the
    verified token; the agent, tool and push columns are what the client declared."""

    __tablename__ = "agent_activity"

    id = Column(BigInteger, Identity(), primary_key=True)
    created_at = Column(
        DateTime(timezone=True), server_default=func.now(), nullable=False, index=True
    )
    user_id = Column(Text, nullable=False, index=True)
    method = Column(Text, nullable=False)
    path = Column(Text, nullable=False)
    status = Column(Integer, nullable=False)
    record_type = Column(Text)
    record_id = Column(Text)
    channel = Column(Text, nullable=False)
    client_id = Column(Text)
    actor = Column(Text)
    api_key_id = Column(Text)
    agent_name = Column(Text)
    agent_version = Column(Text)
    tool_name = Column(Text)
    tool_version = Column(Text)
    tool_commit = Column(Text)
    push_id = Column(Text, index=True)

    __table_args__ = (
        Index("ix_agent_activity_record", "record_type", "record_id"),
    )
