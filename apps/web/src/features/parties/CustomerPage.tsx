import { DOC_TYPES, formatMoney, unwrap } from '@flowdocs/api-client';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';

import { api, useAuth } from '../../app/auth';
import { Card, DataTable, EmptyState, ErrorNote, PageHeader, Skeleton } from '../../components/ui';
import { StatusBadge } from '../documents/StatusBadge';
import { PaymentList } from '../payments/PaymentList';
import { ReceivablesTable } from '../reports/ReceivablesTable';

/** One customer's history: what they owe, what they paid and every document. */
export function CustomerPage() {
  const { id = '' } = useParams();
  const { can } = useAuth();
  const money = can('payments.view');
  const customer = useQuery({
    queryKey: ['customer', id],
    queryFn: () => unwrap(api.GET('/api/v1/customers/{party_id}', { params: { path: { party_id: id } } })),
  });
  const owed = useQuery({
    queryKey: ['receivables', id],
    queryFn: () => unwrap(api.GET('/api/v1/reports/receivables', { params: { query: { customer_id: id } } })),
    enabled: money,
  });
  const payments = useQuery({
    queryKey: ['payments', 'customer', id],
    queryFn: () => unwrap(api.GET('/api/v1/payments', { params: { query: { customer_id: id, page_size: 100 } } })),
    enabled: money,
  });
  const documents = useQuery({
    queryKey: ['documents', 'customer', id],
    queryFn: () => unwrap(api.GET('/api/v1/documents', { params: { query: { customer_id: id, page_size: 100 } } })),
    enabled: can('documents.view'),
  });
  if (customer.error) return <ErrorNote error={customer.error} />;
  if (!customer.data) return <Skeleton rows={6} />;
  const c = customer.data;
  return (
    <div className="space-y-4">
      <PageHeader title={c.name} description={[c.email, c.phone, c.city].filter(Boolean).join(' · ')} />
      {money && (
        <Card>
          <h2 className="mb-3 font-semibold">Outstanding</h2>
          {owed.data?.length ? <ReceivablesTable rows={owed.data} /> : <p className="text-sm text-muted">Nothing is outstanding.</p>}
        </Card>
      )}
      {money && (
        <Card>
          <h2 className="mb-3 font-semibold">Payments</h2>
          {payments.data?.items.length ? <PaymentList payments={payments.data.items} /> : <p className="text-sm text-muted">No payments recorded.</p>}
        </Card>
      )}
      {can('documents.view') && (
        <Card>
          <h2 className="mb-3 font-semibold">Documents</h2>
          {documents.data?.items.length === 0 && <EmptyState title="No documents yet" />}
          {!!documents.data?.items.length && (
            <DataTable
              rows={documents.data.items}
              rowKey={(d) => d.id}
              columns={[
                { header: 'Document', cell: (d) => <Link className="underline" to={`/documents/${d.id}`}>{DOC_TYPES[d.doc_type].one} {d.number ?? '(draft)'}</Link> },
                { header: 'Date', cell: (d) => d.issue_date },
                { header: 'Status', cell: (d) => <StatusBadge status={d.status} /> },
                { header: 'Total', align: 'right', cell: (d) => formatMoney(d.total, d.currency) },
              ]}
            />
          )}
        </Card>
      )}
    </div>
  );
}
