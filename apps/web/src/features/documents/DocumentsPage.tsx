import { DOC_TYPES, STATUS_LABELS, formatMoney, unwrap, type DocStatus, type DocType } from '@flowdocs/api-client';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';

import { api, useAuth } from '../../app/auth';
import { Pager } from '../../components/Pager';
import { Button, Card, DataTable, EmptyState, ErrorNote, PageHeader, Skeleton } from '../../components/ui';
import { useDebounced } from '../../lib';
import { StatusBadge } from './StatusBadge';

const PAGE = 20;

/** With a type it is that type's management page; without one it is the store of every document. */
export function DocumentsPage({ type }: { type?: DocType }) {
  const { can } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState(params.get('q') ?? '');
  const q = useDebounced(search);

  // Filters live in the address so that they survive Back and can be shared.
  const value = (key: string) => params.get(key) ?? '';
  const set = (key: string, next: string) =>
    setParams(
      (current) => {
        const copy = new URLSearchParams(current);
        if (next) copy.set(key, next);
        else copy.delete(key);
        if (key !== 'page') copy.delete('page');
        return copy;
      },
      { replace: true },
    );
  const page = Number(value('page')) || 1;
  const docType = type ?? (value('doc_type') as DocType | '');
  const query = {
    doc_type: docType || undefined,
    status: (value('status') as DocStatus) || undefined,
    customer_id: value('customer_id') || undefined,
    vendor_id: value('vendor_id') || undefined,
    date_from: value('from') || undefined,
    date_to: value('to') || undefined,
    archived: value('archived') === 'true',
    q,
    page,
    page_size: PAGE,
  };
  const documents = useQuery({
    queryKey: ['documents', query],
    queryFn: () => unwrap(api.GET('/api/v1/documents', { params: { query } })),
    placeholderData: keepPreviousData,
  });
  const info = type ? DOC_TYPES[type] : null;
  const filtered = [...params.keys()].length > 0 || q !== '';

  return (
    <>
      <PageHeader
        title={info?.many ?? 'Documents'}
        description={info ? `Create, find and track ${info.many.toLowerCase()}.` : 'Every document your company has made.'}
        actions={
          info && !info.needsInvoice && can('documents.manage') ? (
            <Button onClick={() => void navigate(`/${info.path}/new`)}>New {info.one.toLowerCase()}</Button>
          ) : undefined
        }
      />
      <Card>
        <div className="mb-3 grid gap-2 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-center">
          <input className="input lg:max-w-60" aria-label="Search documents" placeholder="Number, name or reference" value={search} onChange={(e) => setSearch(e.target.value)} />
          {!type && (
            <select className="input lg:w-44" aria-label="Type" value={docType} onChange={(e) => set('doc_type', e.target.value)}>
              <option value="">All types</option>
              {Object.entries(DOC_TYPES).map(([k, v]) => <option key={k} value={k}>{v.many}</option>)}
            </select>
          )}
          <select className="input lg:w-44" aria-label="Status" value={value('status')} onChange={(e) => set('status', e.target.value)}>
            <option value="">All statuses</option>
            {Object.entries(STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <input className="input lg:w-40" type="date" aria-label="From date" value={value('from')} onChange={(e) => set('from', e.target.value)} />
          <input className="input lg:w-40" type="date" aria-label="To date" value={value('to')} onChange={(e) => set('to', e.target.value)} />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={query.archived} onChange={(e) => set('archived', e.target.checked ? 'true' : '')} />
            Archived
          </label>
          {filtered && <Button variant="ghost" onClick={() => { setSearch(''); setParams({}, { replace: true }); }}>Clear filters</Button>}
        </div>
        <ErrorNote error={documents.error} />
        {documents.isPending && <Skeleton />}
        {documents.data?.items.length === 0 && (
          <EmptyState title={filtered ? 'Nothing matches' : `No ${(info?.many ?? 'documents').toLowerCase()} yet`}>
            {!filtered && info?.needsInvoice && (
              <>Open an approved <Link className="underline" to="/invoices">invoice</Link> to create one.</>
            )}
          </EmptyState>
        )}
        {!!documents.data?.items.length && (
          <DataTable
            rows={documents.data.items}
            rowKey={(d) => d.id}
            onRowClick={(d) => void navigate(`/documents/${d.id}`)}
            columns={[
              { header: 'Number', cell: (d) => d.number ?? 'Draft' },
              ...(type ? [] : [{ header: 'Type', cell: (d: { doc_type: DocType }) => DOC_TYPES[d.doc_type].one }]),
              { header: info?.party === 'vendor' ? 'Vendor' : info ? 'Customer' : 'Customer or vendor', cell: (d) => d.party_name },
              { header: 'Date', cell: (d) => d.issue_date },
              { header: 'Due', cell: (d) => d.due_date ?? '-' },
              { header: 'Total', align: 'right', cell: (d) => formatMoney(d.total, d.currency) },
              { header: 'Status', cell: (d) => <StatusBadge status={d.status} /> },
            ]}
          />
        )}
        {documents.data && <Pager page={page} size={PAGE} total={documents.data.total} onPage={(p) => set('page', String(p))} />}
      </Card>
    </>
  );
}
