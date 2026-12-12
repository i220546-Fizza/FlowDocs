import { FIELD_LABELS, INCOMING_KINDS, INCOMING_STATUS, unwrap } from '@flowdocs/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';

import { api, useAuth } from '../../app/auth';
import { useToast } from '../../components/toast';
import { Badge, Button, Card, ErrorNote, Input, PageHeader, Select, Skeleton } from '../../components/ui';
import { partyApi } from '../parties/partyApi';

function fetchIncoming(id: string) {
  return unwrap(api.GET('/api/v1/incoming/{incoming_id}', { params: { path: { incoming_id: id } } }));
}
type Detail = Awaited<ReturnType<typeof fetchIncoming>>;

export function ReviewPage() {
  const { id = '' } = useParams();
  const found = useQuery({
    queryKey: ['incoming', 'one', id],
    queryFn: () => fetchIncoming(id),
    refetchInterval: (query) => (query.state.data?.status === 'processing' ? 2000 : false),
  });
  if (found.error) return <ErrorNote error={found.error} />;
  if (!found.data) return <Skeleton rows={6} />;
  const d = found.data;
  return (
    <>
      <PageHeader title={d.filename} description={d.sender ? `Received by email from ${d.sender}` : 'Uploaded'} actions={<Badge>{INCOMING_STATUS[d.status]}</Badge>} />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Preview id={d.id} type={d.content_type} name={d.filename} />
        {d.status === 'processing' ? (
          <Card><p className="mb-3 text-sm">Reading the document. This can take a minute for a scan.</p><Skeleton rows={3} /></Card>
        ) : (
          <ReviewForm key={`${d.id}-${d.status}`} document={d} />
        )}
      </div>
    </>
  );
}

function Preview({ id, type, name }: { id: string; type: string; name: string }) {
  const file = useQuery({
    queryKey: ['incoming', 'file', id],
    queryFn: () => unwrap(api.GET('/api/v1/incoming/{incoming_id}/file', { params: { path: { incoming_id: id } }, parseAs: 'blob' })),
    staleTime: Infinity,
  });
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!file.data) return;
    const next = URL.createObjectURL(new Blob([file.data as Blob], { type }));
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file.data, type]);
  return (
    <Card>
      <ErrorNote error={file.error} />
      {!url && !file.error && <Skeleton rows={8} />}
      {url && (type === 'application/pdf' ? <iframe title={name} src={url} className="h-[70vh] w-full rounded" /> : <img src={url} alt={name} className="mx-auto max-h-[70vh] rounded" />)}
      {url && <a className="mt-2 inline-block text-sm underline" href={url} download={name}>Download original</a>}
    </Card>
  );
}

function ReviewForm({ document: d }: { document: Detail }) {
  const manage = useAuth().can('incoming.manage');
  const queries = useQueryClient();
  const toast = useToast();
  const [kind, setKind] = useState(d.kind);
  const [vendor, setVendor] = useState(d.vendor_id ?? '');
  const vendors = useQuery({ queryKey: ['vendors', 'picker'], queryFn: () => partyApi('vendors').list({ q: '', archived: false, page: 1, page_size: 100 }) });
  const done = (message: string) => () => {
    void queries.invalidateQueries({ queryKey: ['incoming'] });
    toast(message);
  };
  const file = useMutation({
    mutationFn: (fields: Detail['fields']) =>
      unwrap(api.PUT('/api/v1/incoming/{incoming_id}', { params: { path: { incoming_id: d.id } }, body: { kind, vendor_id: vendor || null, fields } })),
    onSuccess: done('Filed.'),
  });
  const discard = useMutation({
    mutationFn: () => unwrap(api.POST('/api/v1/incoming/{incoming_id}/discard', { params: { path: { incoming_id: d.id } } })),
    onSuccess: done('Discarded.'),
    onError: (error) => toast(error.message, true),
  });
  const addVendor = useMutation({
    mutationFn: (name: string) => unwrap(partyApi('vendors').create({ name, contacts: [] } as never)),
    onSuccess: (saved) => {
      void queries.invalidateQueries({ queryKey: ['vendors'] });
      setVendor(saved.id);
      toast(`${saved.name} added to vendors.`);
    },
    onError: (error) => toast(error.message, true),
  });

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const text = (name: string) => String(form.get(name) ?? '').trim() || null;
    file.mutate({
      vendor_name: d.fields.vendor_name,
      number: text('number'),
      issue_date: text('issue_date'),
      due_date: text('due_date'),
      currency: text('currency')?.toUpperCase() ?? null,
      total: text('total'),
      tax: text('tax'),
    });
  };
  const open = d.status !== 'discarded';
  return (
    <Card>
      <div className="mb-3 space-y-2 text-sm">
        {d.status === 'needs_review' && <p>These values were read automatically. Check each one against the document before filing.</p>}
        {d.error && <p role="alert" className="text-danger">{d.error} You can still enter the details yourself.</p>}
        {d.duplicate_of && (
          <p role="alert" className="text-danger">
            This looks like a <Link className="underline" to={`/storage/${d.duplicate_of}`}>document you already have</Link>.
          </p>
        )}
        {d.missing.some((m) => m !== 'vendor' || !vendor) && <p className="text-danger">Not found: {d.missing.filter((m) => m !== 'vendor' || !vendor).map((m) => FIELD_LABELS[m] ?? m).join(', ')}.</p>}
        <p className="text-muted">Usually handled by: {d.suggested_department}</p>
      </div>
      <form className="space-y-3" onSubmit={submit}>
        <fieldset disabled={!manage || !open} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Select label="Type" value={kind} onChange={(e) => setKind(e.target.value as Detail['kind'])}>
              {Object.entries(INCOMING_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
            <Select label="Vendor" value={vendor} onChange={(e) => setVendor(e.target.value)}>
              <option value="">Not chosen</option>
              {vendors.data?.items.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </Select>
            <Input label="Document number" name="number" maxLength={60} defaultValue={d.fields.number ?? ''} />
            <Input label="Date" name="issue_date" type="date" defaultValue={d.fields.issue_date ?? ''} />
            <Input label="Due date" name="due_date" type="date" defaultValue={d.fields.due_date ?? ''} />
            <Input label="Currency" name="currency" pattern="[A-Za-z]{3}" defaultValue={d.fields.currency ?? ''} />
            <Input label="Total" name="total" inputMode="decimal" pattern="\d+(\.\d{1,2})?" defaultValue={d.fields.total ?? ''} />
            <Input label="Tax" name="tax" inputMode="decimal" pattern="\d+(\.\d{1,2})?" defaultValue={d.fields.tax ?? ''} />
          </div>
          {!vendor && d.fields.vendor_name && (
            <Button variant="ghost" busy={addVendor.isPending} onClick={() => addVendor.mutate(d.fields.vendor_name!)}>
              Add “{d.fields.vendor_name}” as a vendor
            </Button>
          )}
        </fieldset>
        <ErrorNote error={file.error} />
        {manage && open && (
          <div className="flex justify-between">
            <Button type="submit" busy={file.isPending}>{d.status === 'filed' ? 'Save changes' : 'Confirm and file'}</Button>
            <Button variant="danger" busy={discard.isPending} onClick={() => discard.mutate()}>Discard</Button>
          </div>
        )}
      </form>
    </Card>
  );
}
