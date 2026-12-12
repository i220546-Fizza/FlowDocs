/** Words for received documents, shared by web and mobile. */
import type { components } from './schema';

type Summary = components['schemas']['Summary'];

export const INCOMING_KINDS: Record<Summary['kind'], string> = {
  invoice: 'Invoice',
  quotation: 'Quotation',
  purchase_order: 'Purchase order',
  delivery_note: 'Delivery note',
  receipt: 'Receipt',
  credit_note: 'Credit note',
  other: 'Other',
};

export const INCOMING_STATUS: Record<Summary['status'], string> = {
  processing: 'Reading…',
  needs_review: 'Needs review',
  filed: 'Filed',
  discarded: 'Discarded',
  failed: 'Could not be read',
};

export const FIELD_LABELS = {
  vendor: 'vendor',
  number: 'document number',
  issue_date: 'date',
  due_date: 'due date',
  total: 'total',
  currency: 'currency',
} as Record<string, string>;
