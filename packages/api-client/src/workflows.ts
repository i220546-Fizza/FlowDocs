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
  'incoming.received': 'A document is received',
};

export const ACTIONS: Record<ActionType, string> = {
  request_approval: 'Ask for approval',
  email_party: 'Email the customer or vendor',
  notify: 'Notify colleagues',
  forward: 'Forward the file to colleagues',
};

export const newAction = (type: ActionType) => ({ type, message: '', subject: '', body: '' });

/** Kinds that exist both as our own documents and as received ones. */
export const RECEIVABLE_TYPES = ['invoice', 'quotation', 'purchase_order', 'delivery_note', 'receipt', 'credit_note'] as const;

export const isTimed = (type: TriggerType) =>
  type.startsWith('invoice.') || type.startsWith('quotation.');

export const actionsFor = (type: TriggerType) =>
  (Object.keys(ACTIONS) as ActionType[]).filter((action) => {
    if (type === 'incoming.received') return action === 'notify' || action === 'forward';
    if (action === 'forward') return false;
    if (action === 'request_approval') return type === 'document.created';
    return action === 'notify' || type !== 'document.created';
  });

export function describeTrigger(trigger: Trigger): string {
  const days = `${trigger.days} day${trigger.days === 1 ? '' : 's'}`;
  if (trigger.type === 'invoice.due_soon') return `Invoice due within ${days}`;
  if (trigger.type === 'invoice.overdue') return `Invoice ${days} overdue`;
  if (trigger.type === 'quotation.unanswered') return `Quotation unanswered for ${days}`;
  if (trigger.type === 'incoming.received') {
    return `${trigger.doc_type ? DOC_TYPES[trigger.doc_type].one : 'Document'} received`;
  }
  const what = trigger.doc_type ? DOC_TYPES[trigger.doc_type].one : 'Document';
  return `${what} ${trigger.type === 'document.created' ? 'created' : 'approved'}`;
}
