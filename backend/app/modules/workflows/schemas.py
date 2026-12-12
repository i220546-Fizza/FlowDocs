"""What a workflow may contain. The web and mobile builders edit this same structure."""

import uuid
from decimal import Decimal, InvalidOperation
from typing import Annotated, Literal

from pydantic import BaseModel, EmailStr, Field, StringConstraints, model_validator

from app.modules.documents.types import DocType

TriggerType = Literal[
    "document.created",
    "document.approved",
    "invoice.due_soon",
    "invoice.overdue",
    "quotation.unanswered",
]
ActionType = Literal["request_approval", "email_party", "notify"]
EVENT_TRIGGERS = ("document.created", "document.approved")
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]


class Trigger(BaseModel):
    type: TriggerType
    doc_type: DocType | None = None
    """Only for created and approved. Empty means any document type."""
    days: int = Field(3, ge=0, le=365)
    """Only for the timed triggers."""


class Condition(BaseModel):
    field: Literal["total", "currency"]
    op: Literal["gt", "gte", "lt", "lte", "eq", "ne"]
    value: Name

    @model_validator(mode="after")
    def check(self):
        if self.field == "currency":
            if self.op not in ("eq", "ne"):
                raise ValueError("A currency can only be equal or not equal.")
            self.value = self.value.upper()
        else:
            try:
                if not Decimal(self.value).is_finite():
                    raise ValueError("Enter an amount.")
            except InvalidOperation as error:
                raise ValueError("Enter an amount.") from error
        return self


class Action(BaseModel):
    type: ActionType
    role_id: uuid.UUID | None = None
    """Who to notify. Optional for approval requests: empty means every approver."""
    message: str = Field("", max_length=300)
    subject: str = Field("", max_length=300)
    body: str = Field("", max_length=10_000)
    cc: list[EmailStr] = Field(default_factory=list, max_length=10)


class Definition(BaseModel):
    trigger: Trigger
    conditions: list[Condition] = Field(default_factory=list, max_length=10)
    actions: list[Action] = Field(min_length=1, max_length=10)

    @model_validator(mode="after")
    def check(self):
        trigger = self.trigger.type
        for action in self.actions:
            if action.type == "request_approval" and trigger != "document.created":
                raise ValueError("Approval can only be requested when a document is created.")
            if action.type == "email_party" and trigger == "document.created":
                raise ValueError("A new draft cannot be emailed. Use the approved trigger.")
            if action.type == "notify" and not action.role_id:
                raise ValueError("Choose who to notify.")
        return self
