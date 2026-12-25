import { DOC_TYPES, formatMoney, unwrap, type DocType, type DocumentOut } from '@flowdocs/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';

import { api, useAuth } from '../../app/auth';
import { useToast } from '../../components/toast';
import { Button, Card, DataTable, ErrorNote, Modal, PageHeader, Skeleton, Textarea } from '../../components/ui';
import { EmailDelivery } from '../email/EmailDelivery';
import { SendEmail } from '../email/SendEmail';
import { PaymentList } from '../payments/PaymentList';
import { RecordPayment } from '../payments/RecordPayment';
import { StatusBadge } from './StatusBadge';

export function DocumentPage() {
  const { id = '' } = useParams();
  const document = useQuery({
    queryKey: ['document', id],
    queryFn: () => unwrap(api.GET('/api/v1/documents/{document_id}', { params: { path: { document_id: id } } })),
  });
  if (document.error) return <ErrorNote error={document.error} />;
  if (!document.data) return <Skeleton rows={6} />;
  return <View key={id} document={document.data} />;
}

function View({ document: d }: { document: DocumentOut }) {
  const { can } = useAuth();
  const navigate = useNavigate();
  const queries = useQueryClient();
  const toast = useToast();
  const info = DOC_TYPES[d.doc_type];
  const [voiding, setVoiding] = useState(false);
  const path = { params: { path: { document_id: d.id } } };

  const timeline = useQuery({
    queryKey: ['timeline', d.id],
    queryFn: () => unwrap(api.GET('/api/v1/documents/{document_id}/timeline', path)),
  });

  const act = useMutation({
    mutationFn: (run: () => Promise<{ saved: DocumentOut; message: string }>) => run(),
    onSuccess: ({ saved, message }) => {
      queries.setQueryData(['document', saved.id], saved);
      for (const key of ['documents', 'timeline', 'emails']) void queries.invalidateQueries({ queryKey: [key] });
      // A credit note changes the balance of its invoice.
      if (saved.source_id) void queries.invalidateQueries({ queryKey: ['document', saved.source_id] });
      toast(saved.email_notice ? `${message} ${saved.email_notice}` : message, !!saved.email_notice);
      setVoiding(false);
      setRejecting(false);
      if (saved.id !== d.id) void navigate(`/documents/${saved.id}`);
    },
    onError: (error) => toast(error.message, true),
  });
  const run = (call: () => Parameters<typeof unwrap<DocumentOut>>[0], message: string) =>
    act.mutate(async () => ({ saved: await unwrap<DocumentOut>(call()), message }));

  const openPdf = async () => {
    // Open the tab during the click, or the browser blocks it once the link has been fetched.
    const tab = window.open('', '_blank');
    try {
      const link = await unwrap(api.POST('/api/v1/documents/{document_id}/pdf-link', path));
      if (tab) tab.location.href = link.url;
      else window.location.assign(link.url);
    } catch (error) {
      tab?.close();
      toast(error instanceof Error ? error.message : 'Could not open the PDF.', true);
    }
  };

  const draft = d.lifecycle === 'draft' || d.lifecycle === 'rejected';
  const pending = d.lifecycle === 'pending_approval';
  const [rejecting, setRejecting] = useState(false);
  const [emailing, setEmailing] = useState(false);
  const manage = can('documents.manage');
  const [paying, setPaying] = useState(false);
  const approvedInvoice = d.doc_type === 'invoice' && d.lifecycle === 'approved';
  const rules = useQuery({ queryKey: ['sending-rules'], queryFn: () => unwrap(api.GET('/api/v1/email/rules')), refetchOnMount: 'always' });
  const sendable = d.doc_type === 'invoice' || d.doc_type === 'quotation' ? d.doc_type : null;
  const needsApproval = sendable ? (rules.data?.[`${sendable}_needs_approval`] ?? true) : true;
  const autoSend = sendable ? (rules.data?.[`${sendable}_auto_send`] ?? false) : false;
  // Quotations are always sent on purpose. Invoices get their own Send action when no approval is needed.
  const canSend =
    !!rules.data && !!sendable && (d.lifecycle === 'draft' || pending) && can('email.send') &&
    (needsApproval || pending ? can('documents.approve') && sendable === 'quotation' : manage);
  const showApprove = (d.lifecycle === 'draft' || pending) && can('documents.approve') && !(canSend && !needsApproval && autoSend);
  const payments = useQuery({
    queryKey: ['payments', 'document', d.id],
    queryFn: () => unwrap(api.GET('/api/v1/payments', { params: { query: { document_id: d.id } } })),
    enabled: approvedInvoice && can('payments.view'),
  });

  return (
    <>
      <PageHeader
        title={`${info.one} ${d.number ?? '(draft)'}`}
        description={d.party_name}
        actions={
          <>
            <Button variant="secondary" onClick={() => void openPdf()}>Open PDF</Button>
            {draft && manage && <Button variant="secondary" onClick={() => void navigate(`/documents/${d.id}/edit`)}>Edit</Button>}
            {d.lifecycle === 'draft' && manage && needsApproval && (
              <Button variant={can('documents.approve') ? 'secondary' : 'primary'} busy={act.isPending} onClick={() => run(() => api.POST('/api/v1/documents/{document_id}/submit', { ...path, body: { version: d.version } }), 'Sent for approval.')}>
                Submit for approval
              </Button>
            )}
            {showApprove && (
              <Button busy={act.isPending} onClick={() => run(() => api.POST('/api/v1/documents/{document_id}/approve', { ...path, body: { version: d.version } }), `${info.one} approved.`)}>
                {autoSend ? 'Approve and email' : 'Approve'}
              </Button>
            )}
            {canSend && (
              <Button variant={showApprove ? 'secondary' : 'primary'} busy={act.isPending} onClick={() => run(() => api.POST('/api/v1/documents/{document_id}/send', { ...path, body: { version: d.version } }), `Emailing the ${info.one.toLowerCase()}.`)}>
                Send {info.one.toLowerCase()}
              </Button>
            )}
            {pending && can('documents.approve') && <Button variant="danger" onClick={() => setRejecting(true)}>Reject</Button>}
            {pending && manage && (
              <Button variant="secondary" onClick={() => run(() => api.POST('/api/v1/documents/{document_id}/withdraw', path), 'Request withdrawn.')}>Withdraw</Button>
            )}
            {d.lifecycle === 'approved' && can('email.send') && <Button onClick={() => setEmailing(true)}>Email</Button>}
            {approvedInvoice && Number(d.balance) > 0 && can('payments.manage') && <Button variant="secondary" onClick={() => setPaying(true)}>Record payment</Button>}
          </>
        }
      />
      <div className="grid items-start gap-4 lg:grid-cols-[2fr_1fr]">
        <Card>
          <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
            <StatusBadge status={d.status} />
            <span><span className="text-muted">Date </span>{d.issue_date}</span>
            {d.due_date && <span><span className="text-muted">Due </span>{d.due_date}</span>}
            {d.reference && <span><span className="text-muted">Reference </span>{d.reference}</span>}
            {d.source_id && (
              <Link className="text-primary underline" to={`/documents/${d.source_id}`}>From {d.source_number ?? 'draft'}</Link>
            )}
          </div>
          <DataTable
            rows={d.items.map((item, i) => ({ ...item, n: i }))}
            rowKey={(i) => String(i.n)}
            columns={[
              { header: 'Description', cell: (i) => i.description },
              { header: 'Qty', align: 'right', cell: (i) => `${Number(i.quantity)} ${i.unit}` },
              ...(info.priced
                ? [
                    { header: 'Unit price', align: 'right' as const, cell: (i: { unit_price: string }) => i.unit_price },
                    { header: 'Tax %', align: 'right' as const, cell: (i: { tax_percent: string }) => Number(i.tax_percent) },
                    { header: 'Amount', align: 'right' as const, cell: (i: { amount: string }) => i.amount },
                  ]
                : []),
            ]}
          />
          {info.priced && (
            <dl className="mt-4 ml-auto w-full max-w-64 space-y-1 text-sm tabular-nums">
              {[['Subtotal', d.subtotal], ['Discount', d.discount], ['Tax', d.tax]].map(([k, v]) => (
                <div key={k} className="flex justify-between"><dt className="text-muted">{k}</dt><dd>{v}</dd></div>
              ))}
              <div className="flex justify-between border-t border-line pt-1 font-semibold"><dt>Total</dt><dd>{formatMoney(d.total, d.currency)}</dd></div>
              {d.doc_type === 'invoice' && d.lifecycle === 'approved' && (
                <div className="flex justify-between"><dt>Balance due</dt><dd>{formatMoney(d.balance, d.currency)}</dd></div>
              )}
            </dl>
          )}
          {d.notes && <p className="mt-4 text-sm whitespace-pre-wrap"><b>Notes: </b>{d.notes}</p>}
          {d.terms && <p className="mt-2 text-sm whitespace-pre-wrap"><b>Terms: </b>{d.terms}</p>}
        </Card>

        <div className="space-y-4">
          <Card className="space-y-2">
            <h2 className="font-semibold">Actions</h2>
            {manage && d.converts_to.map((t: DocType) => (
              <Button key={t} variant="secondary" className="w-full" onClick={() => run(() => api.POST('/api/v1/documents/{document_id}/convert', { ...path, body: { doc_type: t } }), `Draft ${DOC_TYPES[t].one.toLowerCase()} created.`)}>
                Create {DOC_TYPES[t].one.toLowerCase()}
              </Button>
            ))}
            {manage && !info.needsInvoice && (
              <Button variant="secondary" className="w-full" onClick={() => run(() => api.POST('/api/v1/documents/{document_id}/duplicate', path), 'Copy created.')}>Duplicate</Button>
            )}
            {manage && (
              <Button variant="secondary" className="w-full" onClick={() => run(() => (d.archived_at ? api.POST('/api/v1/documents/{document_id}/restore', path) : api.POST('/api/v1/documents/{document_id}/archive', path)), d.archived_at ? 'Restored.' : 'Archived.')}>
                {d.archived_at ? 'Restore' : 'Archive'}
              </Button>
            )}
            {d.lifecycle === 'approved' && can('documents.void') && (
              <Button variant="danger" className="w-full" onClick={() => setVoiding(true)}>Void</Button>
            )}
          </Card>
          {can('email.send') && <EmailDelivery documentId={d.id} />}
          <Card>
            <h2 className="mb-2 font-semibold">History</h2>
            <ErrorNote error={timeline.error} />
            {timeline.isPending && <Skeleton rows={2} />}
            <ol className="space-y-2 text-sm">
              {timeline.data?.map((e, i) => (
                <li key={i}>
                  <span className="font-medium capitalize">{e.action}</span> by {e.actor_name ?? 'System'}
                  <span className="block text-xs text-muted">{new Date(e.created_at).toLocaleString()}</span>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>
      {!!payments.data?.items.length && (
        <Card className="mt-4">
          <h2 className="mb-3 font-semibold">Payments</h2>
          <PaymentList payments={payments.data.items} />
        </Card>
      )}
      <Modal title="Record payment" open={paying} onClose={() => setPaying(false)}>
        {paying && <RecordPayment customerId={d.customer_id!} invoiceId={d.id} onDone={() => setPaying(false)} />}
      </Modal>
      <Modal title="Reject document" open={rejecting} onClose={() => setRejecting(false)}>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            const comment = String(new FormData(e.currentTarget).get('comment'));
            run(() => api.POST('/api/v1/documents/{document_id}/reject', { ...path, body: { version: d.version, comment } }), 'Document rejected.');
          }}
        >
          <Textarea label="What needs to change?" name="comment" required minLength={3} />
          <Button type="submit" variant="danger" busy={act.isPending}>Reject</Button>
        </form>
      </Modal>
      <Modal title={`Email ${info.one.toLowerCase()} ${d.number ?? ''}`} open={emailing} onClose={() => setEmailing(false)}>
        {emailing && <SendEmail documentId={d.id} onDone={() => setEmailing(false)} />}
      </Modal>
      <Modal title={`Void ${d.number ?? ''}`} open={voiding} onClose={() => setVoiding(false)}>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            const reason = String(new FormData(e.currentTarget).get('reason'));
            run(() => api.POST('/api/v1/documents/{document_id}/void', { ...path, body: { reason } }), 'Document voided.');
          }}
        >
          <p className="text-sm text-muted">The number stays used and the document is kept. This cannot be undone.</p>
          <Textarea label="Reason" name="reason" required minLength={3} />
          <Button type="submit" variant="danger" busy={act.isPending}>Void document</Button>
        </form>
      </Modal>
    </>
  );
}
