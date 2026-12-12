import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import CheckConstraint, ForeignKey, Index, UniqueConstraint, func, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base, Record
from app.modules.identity.models import company_fk, same_company_fk


class Workflow(Record, Base):
    __tablename__ = "workflow_definitions"
    __table_args__ = (UniqueConstraint("company_id", "id"),)

    company_id: Mapped[uuid.UUID] = company_fk()
    name: Mapped[str]
    enabled: Mapped[bool] = mapped_column(default=False)
    enabled_at: Mapped[datetime | None]
    version: Mapped[int] = mapped_column(default=1)
    archived_at: Mapped[datetime | None]


class WorkflowVersion(Record, Base):
    """What a workflow said when it was saved. Never changed afterwards."""

    __tablename__ = "workflow_versions"
    __table_args__ = (
        UniqueConstraint("company_id", "id"),
        UniqueConstraint("workflow_id", "number"),
        same_company_fk("workflow_id", "workflow_definitions"),
    )

    company_id: Mapped[uuid.UUID] = company_fk()
    workflow_id: Mapped[uuid.UUID]
    number: Mapped[int]
    definition: Mapped[dict[str, Any]] = mapped_column(JSONB)
    published_by: Mapped[uuid.UUID]


class Execution(Record, Base):
    """One run of one workflow for one event. The unique key stops a second run."""

    __tablename__ = "workflow_executions"
    __table_args__ = (
        UniqueConstraint("company_id", "id"),
        UniqueConstraint("workflow_id", "event_id"),
        same_company_fk("workflow_id", "workflow_definitions"),
        same_company_fk("version_id", "workflow_versions"),
        same_company_fk("document_id", "documents"),
        same_company_fk("incoming_id", "incoming_documents"),
        CheckConstraint("num_nonnulls(document_id, incoming_id) = 1", name="one_subject"),
        Index(None, "status"),
        Index(None, "company_id", "created_at"),
    )

    company_id: Mapped[uuid.UUID] = company_fk()
    workflow_id: Mapped[uuid.UUID]
    version_id: Mapped[uuid.UUID]
    event_id: Mapped[uuid.UUID]
    document_id: Mapped[uuid.UUID | None] = mapped_column(index=True)
    incoming_id: Mapped[uuid.UUID | None] = mapped_column(index=True)
    status: Mapped[str] = mapped_column(default="pending")
    detail: Mapped[str] = mapped_column(default="")
    finished_at: Mapped[datetime | None]


class Step(Record, Base):
    __tablename__ = "workflow_steps"
    __table_args__ = (
        UniqueConstraint("execution_id", "position"),
        same_company_fk("execution_id", "workflow_executions"),
    )

    company_id: Mapped[uuid.UUID] = company_fk()
    execution_id: Mapped[uuid.UUID]
    position: Mapped[int]
    action: Mapped[str]
    status: Mapped[str]
    detail: Mapped[str] = mapped_column(default="")


class OutboxEvent(Base):
    """Written in the same transaction as the change it describes, so neither is lost."""

    __tablename__ = "event_outbox"
    __table_args__ = (
        same_company_fk("document_id", "documents"),
        same_company_fk("incoming_id", "incoming_documents"),
        CheckConstraint("num_nonnulls(document_id, incoming_id) = 1", name="one_subject"),
        Index(
            "ix_event_outbox_waiting",
            "created_at",
            postgresql_where=text("processed_at IS NULL"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    company_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("companies.id", ondelete="CASCADE"), index=True
    )
    type: Mapped[str]
    document_id: Mapped[uuid.UUID | None] = mapped_column(index=True)
    incoming_id: Mapped[uuid.UUID | None] = mapped_column(index=True)
    created_at: Mapped[datetime] = mapped_column(server_default=func.clock_timestamp())
    processed_at: Mapped[datetime | None]
