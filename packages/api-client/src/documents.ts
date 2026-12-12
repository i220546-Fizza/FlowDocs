/** Labels for document types and statuses, shared so web and mobile read the same. */
import type { components } from './schema';

type Summary = components['schemas']['DocumentSummary'];
type DocType = Summary['doc_type'];

export const DOC_TYPES: Record<
  DocType,
  { one: string; many: string; path: string; party: 'customer' | 'vendor'; priced: boolean; needsInvoice: boolean }
> = {
  invoice: { one: 'Invoice', many: 'Invoices', path: 'invoices', party: 'customer', priced: true, needsInvoice: false },
  quotation: { one: 'Quotation', many: 'Quotations', path: 'quotations', party: 'customer', priced: true, needsInvoice: false },
  purchase_order: { one: 'Purchase order', many: 'Purchase orders', path: 'purchase-orders', party: 'vendor', priced: true, needsInvoice: false },
  sales_order: { one: 'Sales order', many: 'Sales orders', path: 'sales-orders', party: 'customer', priced: true, needsInvoice: false },
  delivery_note: { one: 'Delivery note', many: 'Delivery notes', path: 'delivery-notes', party: 'customer', priced: false, needsInvoice: false },
  receipt: { one: 'Receipt', many: 'Receipts', path: 'receipts', party: 'customer', priced: true, needsInvoice: false },
  payment_reminder: { one: 'Payment reminder', many: 'Payment reminders', path: 'payment-reminders', party: 'customer', priced: true, needsInvoice: true },
  credit_note: { one: 'Credit note', many: 'Credit notes', path: 'credit-notes', party: 'customer', priced: true, needsInvoice: true },
};

export const STATUS_LABELS: Record<Summary['status'], string> = {
  draft: 'Draft',
  pending_approval: 'Pending approval',
  approved: 'Approved',
  sent: 'Sent',
  partially_paid: 'Partly paid',
  paid: 'Paid',
  overdue: 'Overdue',
  rejected: 'Rejected',
  void: 'Void',
};

/** Amounts arrive as decimal strings. They are only formatted here, never recalculated. */
export function formatMoney(value: string, currency: string): string {
  const [whole = '0', cents = '00'] = value.split('.');
  return `${currency} ${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${cents}`;
}
