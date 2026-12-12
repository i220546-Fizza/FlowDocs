/** Words for the workflow builder, shared by web and mobile. */
import { DOC_TYPES } from './documents';
import type { components } from './schema';

type Trigger = components['schemas']['Trigger'];
type TriggerType = Trigger['type'];
type ActionType = components['schemas']['Action']['type'];

export const TRIGGERS: Record<TriggerType, string> = {
  'document.created': 'A document is created',
  'document.approved': 'A document is approved',
  'invoice.due_soon': 'An unpaid invoice is nearly due',
  'invoice.overdue': 'An unpaid invoice is overdue',
  'quotation.unanswered': 'A sent quotation gets no order or invoice',
};

export const ACTIONS: Record<ActionType, string> = {
  request_approval: 'Ask for approval',
  email_party: 'Email the customer or vendor',
  notify: 'Notify colleagues',
};

export const newAction = (type: ActionType) => ({ type, message: '', subject: '', body: '' });

export const isTimed = (type: TriggerType) =>
  type !== 'document.created' && type !== 'document.approved';

export const actionsFor = (type: TriggerType) =>
  (Object.keys(ACTIONS) as ActionType[]).filter((action) =>
    action === 'request_approval'
      ? type === 'document.created'
      : action !== 'email_party' || type !== 'document.created',
  );

export function describeTrigger(trigger: Trigger): string {
  const days = `${trigger.days} day${trigger.days === 1 ? '' : 's'}`;
  if (trigger.type === 'invoice.due_soon') return `Invoice due within ${days}`;
  if (trigger.type === 'invoice.overdue') return `Invoice ${days} overdue`;
  if (trigger.type === 'quotation.unanswered') return `Quotation unanswered for ${days}`;
  const what = trigger.doc_type ? DOC_TYPES[trigger.doc_type].one : 'Document';
  return `${what} ${trigger.type === 'document.created' ? 'created' : 'approved'}`;
}
