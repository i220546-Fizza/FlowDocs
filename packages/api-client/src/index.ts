/** Typed client for the FlowDocs API, used by web and mobile. */
import type { components } from './schema';

export { createApiClient, type ApiClient } from './client';
export { createSession } from './session';

type Schemas = components['schemas'];
export type Readiness = Schemas['Readiness'];
export type Me = Schemas['Me'];
export type TokenResponse = Schemas['TokenResponse'];
export type UserOut = Schemas['UserOut'];
export type RoleOut = Schemas['RoleOut'];
export type InvitationOut = Schemas['InvitationOut'];
export type PermissionOut = Schemas['PermissionOut'];
export type CompanyProfile = Schemas['CompanyProfile'];
export type SessionOut = Schemas['SessionOut'];
export type AuditEntry = Schemas['AuditEntry'];
export type PartyIn = Schemas['PartyIn'];
export type PartyOut = Schemas['PartyOut'];
export type ContactData = Schemas['ContactData'];
export type DocumentIn = Schemas['DocumentIn'];
export type DocumentOut = Schemas['DocumentOut'];
export type DocumentSummary = Schemas['DocumentSummary'];
export type TotalsOut = Schemas['TotalsOut'];
export type TaxRateOut = Schemas['TaxRateOut'];
export type BrandingOut = Schemas['BrandingOut'];
export type EmailLogOut = Schemas['LogOut'];
export type EmailAccountOut = Schemas['AccountOut'];
export type AccountIn = Schemas['AccountIn'];
export type SendingRules = Schemas['SendingRules'];
export type NotificationOut = Schemas['NotificationOut'];
export type WorkflowOut = Schemas['WorkflowOut'];
export type WorkflowDefinition = Schemas['Definition'];
export type WorkflowTrigger = Schemas['Trigger'];
export type WorkflowCondition = Schemas['Condition'];
export type WorkflowAction = Schemas['Action'];
export type ExecutionOut = Schemas['ExecutionOut'];
export type Dashboard = Schemas['Dashboard'];
export type PaymentOut = Schemas['PaymentOut'];
export type PaymentIn = Schemas['PaymentIn'];
export type Receivable = Schemas['Receivable'];
export type DocType = DocumentSummary['doc_type'];
export type DocStatus = DocumentSummary['status'];

export { DOC_TYPES, STATUS_LABELS, formatMoney } from './documents';
export { FIELD_LABELS, INCOMING_KINDS, INCOMING_STATUS } from './intake';
export { ACTIONS, TRIGGERS, actionsFor, describeTrigger, isTimed, newAction, RECEIVABLE_TYPES } from './workflows';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly fields: { field: string; message: string }[] = [],
    /** Set when the app has to do something, such as ask for a sign-in code. */
    readonly code?: string,
  ) {
    super(message);
  }
}

/** Turns an openapi-fetch result into data, or throws an ApiError with the server's message. */
export async function unwrap<T>(
  call: Promise<{ data?: T; error?: unknown; response: Response }>,
): Promise<T> {
  let result;
  try {
    result = await call;
  } catch {
    throw new ApiError('Cannot reach the server. Check your connection and try again.', 0);
  }
  const { data, error, response } = result;
  if (response.ok) return data as T;
  const problem = (error ?? {}) as { detail?: string; errors?: ApiError['fields']; code?: string };
  const fields = problem.errors ?? [];
  const message = fields.length
    ? fields.map((f) => `${f.field.replace(/^body\./, '').replace(/_/g, ' ')}: ${f.message}`).join('. ')
    : (problem.detail ?? 'Something went wrong. Please try again.');
  throw new ApiError(message, response.status, fields, problem.code);
}
