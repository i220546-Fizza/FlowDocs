import copy
import uuid
from datetime import UTC, datetime
from typing import Literal

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import func, select

from app.modules.audit import service as audit
from app.modules.documents.models import Document
from app.modules.identity.deps import Context, require
from app.modules.identity.models import Role
from app.modules.intake.models import IncomingDocument
from app.modules.workflows.engine import current_version
from app.modules.workflows.examples import EXAMPLES
from app.modules.workflows.models import Execution, Step, Workflow, WorkflowVersion
from app.modules.workflows.schemas import Definition, Name
from app.workers.dispatch import dispatch_workflows

router = APIRouter(prefix="/workflows", tags=["workflows"])

RunStatus = Literal["pending", "succeeded", "skipped", "failed"]


class WorkflowIn(BaseModel):
    name: Name
    definition: Definition


class EnabledIn(BaseModel):
    enabled: bool


class WorkflowOut(BaseModel):
    id: uuid.UUID
    name: str
    enabled: bool
    version: int
    definition: Definition
    runs: int
    last_run_at: datetime | None


class Example(BaseModel):
    key: str
    name: str
    description: str
    definition: Definition


class RoleOption(BaseModel):
    id: uuid.UUID
    name: str


class StepOut(BaseModel):
    action: str
    status: str
    detail: str


class ExecutionOut(BaseModel):
    id: uuid.UUID
    workflow_id: uuid.UUID
    workflow_name: str
    document_id: uuid.UUID | None
    incoming_id: uuid.UUID | None
    document_number: str | None
    doc_type: str
    filename: str | None
    status: RunStatus
    detail: str
    created_at: datetime
    finished_at: datetime | None
    steps: list[StepOut]


class ExecutionPage(BaseModel):
    items: list[ExecutionOut]
    total: int


def out(context: Context, workflow: Workflow) -> WorkflowOut:
    runs, last = context.db.execute(
        select(func.count(), func.max(Execution.created_at)).where(
            Execution.workflow_id == workflow.id, Execution.status != "skipped"
        )
    ).one()
    return WorkflowOut(
        id=workflow.id,
        name=workflow.name,
        enabled=workflow.enabled,
        version=workflow.version,
        definition=current_version(context.db, workflow).definition,
        runs=runs,
        last_run_at=last,
    )


def find(context: Context, workflow_id: uuid.UUID) -> Workflow:
    workflow = context.db.get(Workflow, workflow_id, with_for_update=True)
    if not workflow or workflow.archived_at:
        raise HTTPException(404, "Workflow not found.")
    return workflow


def check(context: Context, definition: Definition) -> None:
    """A workflow cannot do more than the person saving it may do."""
    for action in definition.actions:
        if action.type in ("email_party", "forward") and "email.send" not in context.permissions:
            raise HTTPException(403, "You need permission to send email to use that action.")
        if action.role_id and not context.db.get(Role, action.role_id):
            raise HTTPException(422, "That role no longer exists.")


def publish(context: Context, workflow: Workflow, definition: Definition) -> None:
    context.db.add(
        WorkflowVersion(
            company_id=context.company_id,
            workflow_id=workflow.id,
            number=workflow.version,
            definition=definition.model_dump(mode="json"),
            published_by=context.user.id,
        )
    )


def log(context: Context, action: str, workflow: Workflow) -> None:
    audit.record(
        context.db,
        context.company_id,
        context.user.id,
        action,
        "workflow",
        workflow.id,
        context.ip,
        name=workflow.name,
    )


@router.get("", response_model=list[WorkflowOut], operation_id="listWorkflows")
def list_workflows(context: Context = Depends(require("workflows.view"))):
    rows = context.db.scalars(
        select(Workflow).where(Workflow.archived_at.is_(None)).order_by(Workflow.created_at)
    )
    return [out(context, w) for w in rows]


@router.get("/examples", response_model=list[Example], operation_id="listWorkflowExamples")
def list_examples(context: Context = Depends(require("workflows.view"))):
    accounts = context.db.scalar(select(Role.id).where(Role.name == "Accounts Department"))
    examples = copy.deepcopy(EXAMPLES)
    for example in examples:
        for action in example["definition"]["actions"]:
            if action["type"] == "forward":
                # Without that role the person picks another in the builder.
                action["role_id"] = accounts
    return [e for e in examples if accounts or e["key"] != "forward-incoming"]


@router.get("/roles", response_model=list[RoleOption], operation_id="listWorkflowRoles")
def list_roles(context: Context = Depends(require("workflows.view"))):
    rows = context.db.scalars(select(Role).order_by(Role.name))
    return [RoleOption(id=r.id, name=r.name) for r in rows]


@router.post("", response_model=WorkflowOut, status_code=201, operation_id="createWorkflow")
def create(body: WorkflowIn, context: Context = Depends(require("workflows.manage"))):
    check(context, body.definition)
    workflow = Workflow(company_id=context.company_id, name=body.name)
    context.db.add(workflow)
    context.db.flush()
    publish(context, workflow, body.definition)
    log(context, "workflow.created", workflow)
    context.db.commit()
    return out(context, workflow)


@router.put("/{workflow_id}", response_model=WorkflowOut, operation_id="updateWorkflow")
def update(
    workflow_id: uuid.UUID,
    body: WorkflowIn,
    context: Context = Depends(require("workflows.manage")),
):
    check(context, body.definition)
    workflow = find(context, workflow_id)
    workflow.name = body.name
    workflow.version += 1
    publish(context, workflow, body.definition)
    log(context, "workflow.updated", workflow)
    context.db.commit()
    return out(context, workflow)


@router.post("/{workflow_id}/enabled", response_model=WorkflowOut, operation_id="enableWorkflow")
def set_enabled(
    workflow_id: uuid.UUID,
    body: EnabledIn,
    context: Context = Depends(require("workflows.manage")),
):
    workflow = find(context, workflow_id)
    if body.enabled and not workflow.enabled:
        check(context, Definition.model_validate(current_version(context.db, workflow).definition))
        workflow.enabled_at = datetime.now(UTC)
    workflow.enabled = body.enabled
    log(context, "workflow.enabled" if body.enabled else "workflow.disabled", workflow)
    context.db.commit()
    return out(context, workflow)


@router.delete("/{workflow_id}", status_code=204, operation_id="deleteWorkflow")
def delete(workflow_id: uuid.UUID, context: Context = Depends(require("workflows.manage"))):
    workflow = find(context, workflow_id)
    workflow.enabled, workflow.archived_at = False, datetime.now(UTC)
    log(context, "workflow.deleted", workflow)
    context.db.commit()


def execution_out(context: Context, rows: list[Execution]) -> list[ExecutionOut]:
    db = context.db
    ids = [r.id for r in rows]
    steps: dict[uuid.UUID, list[StepOut]] = {}
    for step in db.scalars(select(Step).where(Step.execution_id.in_(ids)).order_by(Step.position)):
        steps.setdefault(step.execution_id, []).append(
            StepOut(action=step.action, status=step.status, detail=step.detail)
        )
    result = []
    for row in rows:
        document = db.get(Document, row.document_id) if row.document_id else None
        incoming = db.get(IncomingDocument, row.incoming_id) if row.incoming_id else None
        result.append(
            ExecutionOut(
                id=row.id,
                workflow_id=row.workflow_id,
                workflow_name=db.get_one(Workflow, row.workflow_id).name,
                document_id=row.document_id,
                incoming_id=row.incoming_id,
                document_number=document.number if document else incoming.data.get("number"),
                doc_type=document.doc_type if document else incoming.kind,
                filename=incoming.filename if incoming else None,
                status=row.status,
                detail=row.detail,
                created_at=row.created_at,
                finished_at=row.finished_at,
                steps=steps.get(row.id, []),
            )
        )
    return result


@router.get("/executions", response_model=ExecutionPage, operation_id="listWorkflowExecutions")
def list_executions(
    workflow_id: uuid.UUID | None = None,
    status: RunStatus | None = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=100),
    context: Context = Depends(require("workflows.view")),
):
    query = select(Execution)
    if workflow_id:
        query = query.where(Execution.workflow_id == workflow_id)
    if status:
        query = query.where(Execution.status == status)
    total = context.db.scalar(select(func.count()).select_from(query.subquery()))
    rows = context.db.scalars(
        query.order_by(Execution.created_at.desc()).offset((page - 1) * page_size).limit(page_size)
    ).all()
    return ExecutionPage(items=execution_out(context, list(rows)), total=total or 0)


@router.post(
    "/executions/{execution_id}/retry",
    response_model=ExecutionOut,
    operation_id="retryWorkflowExecution",
)
def retry(
    execution_id: uuid.UUID,
    tasks: BackgroundTasks,
    context: Context = Depends(require("workflows.manage")),
):
    execution = context.db.get(Execution, execution_id, with_for_update=True)
    if not execution:
        raise HTTPException(404, "Run not found.")
    if execution.status != "failed":
        raise HTTPException(409, "Only failed runs can be retried.")
    execution.status, execution.detail, execution.finished_at = "pending", "", None
    log(context, "workflow.retried", context.db.get_one(Workflow, execution.workflow_id))
    context.db.commit()
    tasks.add_task(dispatch_workflows)
    return execution_out(context, [execution])[0]
