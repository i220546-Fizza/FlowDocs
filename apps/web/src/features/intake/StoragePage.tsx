import { INCOMING_KINDS, INCOMING_STATUS, unwrap } from '@flowdocs/api-client';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';

import { api, useAuth } from '../../app/auth';
import { Pager } from '../../components/Pager';
import { useToast } from '../../components/toast';
import { Badge, Button, Card, DataTable, EmptyState, ErrorNote, PageHeader, Skeleton } from '../../components/ui';
import { useDebounced } from '../../lib';

type Status = keyof typeof INCOMING_STATUS;

export function uploadIncoming(file: File) {
  const form = new FormData();
  form.append('file', file);
  return unwrap(api.POST('/api/v1/incoming', { body: form as never, bodySerializer: (body) => body as never }));
}

export function StoragePage() {
  const manage = useAuth().can('incoming.manage');
  const navigate = useNavigate();
  const queries = useQueryClient();
  const toast = useToast();
  const picker = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<Status | ''>('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const q = useDebounced(search);
  const list = useQuery({
    queryKey: ['incoming', status, q, page],
    queryFn: () => unwrap(api.GET('/api/v1/incoming', { params: { query: { status: status || undefined, q, page } } })),
    placeholderData: keepPreviousData,
    refetchInterval: (query) => (query.state.data?.items.some((i) => i.status === 'processing') ? 3000 : false),
  });
  const upload = useMutation({
    mutationFn: uploadIncoming,
    onSuccess: (row) => {
      void queries.invalidateQueries({ queryKey: ['incoming'] });
      void navigate(`/storage/${row.id}`);
    },
    onError: (error) => toast(error.message, true),
  });
  return (
    <>
      <PageHeader
        title="Document storage"
        description="Bills and other documents you receive."
        actions={
          manage && (
            <>
              <input
                ref={picker}
                type="file"
                className="hidden"
                aria-label="File to upload"
                accept="application/pdf,image/png,image/jpeg"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) upload.mutate(file);
                  e.target.value = '';
                }}
              />
              <Button busy={upload.isPending} onClick={() => picker.current?.click()}>Upload document</Button>
            </>
          )
        }
      />
      <Card>
        <div className="mb-3 flex flex-wrap gap-2">
          <input className="input max-w-xs" aria-label="Search documents" placeholder="Search name, vendor, number or text" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
          <select className="input max-w-52" aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value as Status | ''); setPage(1); }}>
            <option value="">All except discarded</option>
            {Object.entries(INCOMING_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
        <ErrorNote error={list.error} />
        {list.isPending && <Skeleton />}
        {list.data?.items.length === 0 && <EmptyState title={q || status ? 'Nothing matches' : 'Nothing received yet'}>Upload a PDF or a photo of a bill.</EmptyState>}
        {!!list.data?.items.length && (
          <DataTable
            rows={list.data.items}
            rowKey={(r) => r.id}
            columns={[
              { header: 'File', cell: (r) => <Link className="underline" to={`/storage/${r.id}`}>{r.filename}</Link> },
              { header: 'Type', cell: (r) => INCOMING_KINDS[r.kind] },
              { header: 'Vendor', cell: (r) => r.vendor_name },
              { header: 'Number', cell: (r) => r.number },
              { header: 'Total', align: 'right', cell: (r) => r.total && `${r.currency ?? ''} ${r.total}` },
              { header: 'Status', cell: (r) => <Badge tone={r.status === 'failed' ? 'bad' : r.status === 'filed' ? 'good' : 'neutral'}>{INCOMING_STATUS[r.status]}</Badge> },
              { header: 'Received', cell: (r) => new Date(r.created_at).toLocaleDateString() },
            ]}
          />
        )}
        {list.data && <Pager page={page} size={25} total={list.data.total} onPage={setPage} />}
      </Card>
    </>
  );
}
