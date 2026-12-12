import { unwrap, type ContactData, type PartyIn, type PartyOut } from '@flowdocs/api-client';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';

import { api, useAuth } from '../../app/auth';
import { Pager } from '../../components/Pager';
import { useToast } from '../../components/toast';
import { Button, Card, DataTable, EmptyState, ErrorNote, Input, Modal, PageHeader, Skeleton, Textarea } from '../../components/ui';
import { useDebounced } from '../../lib';
import { ImportParties } from './ImportParties';
import { partyApi, type PartyKind } from './partyApi';

const PAGE = 20;

export function PartiesPage({ kind }: { kind: PartyKind }) {
  const { can } = useAuth();
  const manage = can('parties.manage');
  const { one, many, list } = partyApi(kind);
  const [search, setSearch] = useState('');
  const [archived, setArchived] = useState(false);
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<PartyOut | 'new' | null>(null);
  const q = useDebounced(search);
  const [importing, setImporting] = useState(false);

  const parties = useQuery({
    queryKey: [kind, q, archived, page],
    queryFn: () => list({ q, archived, page, page_size: PAGE }),
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <PageHeader
        title={many}
        description={`Who you ${kind === 'customers' ? 'bill' : 'buy from'}.`}
        actions={
          manage && (
            <>
              <Button variant="secondary" onClick={() => setImporting(true)}>Import CSV</Button>
              <Button onClick={() => setEditing('new')}>Add {one.toLowerCase()}</Button>
            </>
          )
        }
      />
      {manage && <ImportParties kind={kind} open={importing} onClose={() => setImporting(false)} />}
      <Card>
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <input className="input max-w-xs" aria-label={`Search ${many.toLowerCase()}`} placeholder="Search name, email, phone, city" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={archived} onChange={(e) => { setArchived(e.target.checked); setPage(1); }} />
            Show archived
          </label>
        </div>
        <ErrorNote error={parties.error} />
        {parties.isPending && <Skeleton />}
        {parties.data?.items.length === 0 && (
          <EmptyState title={q || archived ? 'Nothing matches' : `No ${many.toLowerCase()} yet`} />
        )}
        {!!parties.data?.items.length && (
          <DataTable
            rows={parties.data.items}
            rowKey={(p) => p.id}
            onRowClick={setEditing}
            columns={[
              { header: 'Name', cell: (p) => p.name },
              { header: 'Email', cell: (p) => p.email },
              { header: 'Phone', cell: (p) => p.phone },
              { header: 'City', cell: (p) => p.city },
              ...(kind === 'customers'
                ? [
                    {
                      header: 'History',
                      cell: (party: PartyOut) => (
                        <Link className="text-primary underline" onClick={(e) => e.stopPropagation()} to={`/customers/${party.id}`}>
                          Open
                        </Link>
                      ),
                    },
                  ]
                : []),
              {
                header: 'Documents',
                cell: (p) => (
                  <Link className="text-primary underline" onClick={(e) => e.stopPropagation()} to={`/documents?${kind === 'customers' ? 'customer_id' : 'vendor_id'}=${p.id}`}>
                    View
                  </Link>
                ),
              },
            ]}
          />
        )}
        {parties.data && <Pager page={page} size={PAGE} total={parties.data.total} onPage={setPage} />}
      </Card>
      <Modal
        title={editing === 'new' ? `Add ${one.toLowerCase()}` : (editing?.name ?? '')}
        open={!!editing}
        onClose={() => setEditing(null)}
      >
        {editing && (
          <PartyForm
            key={editing === 'new' ? 'new' : editing.id}
            kind={kind}
            party={editing === 'new' ? null : editing}
            onDone={() => setEditing(null)}
          />
        )}
      </Modal>
    </>
  );
}

const FIELDS = [
  ['name', 'Name'],
  ['email', 'Email'],
  ['phone', 'Phone'],
  ['tax_number', 'Tax number'],
  ['city', 'City'],
  ['country', 'Country'],
] as const;

const emptyContact: ContactData = { name: '', email: '', phone: '', job_title: '' };

export function PartyForm({ kind, party, onDone }: { kind: PartyKind; party: PartyOut | null; onDone: (saved?: PartyOut) => void }) {
  const { can } = useAuth();
  const manage = can('parties.manage');
  const { one, create, update, setArchived } = partyApi(kind);
  const queries = useQueryClient();
  const toast = useToast();
  const [contacts, setContacts] = useState<ContactData[]>(party?.contacts ?? []);

  const finish = (message: string) => (saved: PartyOut) => {
    void queries.invalidateQueries({ queryKey: [kind] });
    toast(message);
    onDone(saved);
  };
  const save = useMutation({
    mutationFn: (body: PartyIn) => unwrap(party ? update(party.id, body) : create(body)),
    onSuccess: finish(`${one} saved.`),
  });
  const archive = useMutation({
    mutationFn: () => unwrap(setArchived(party!.id, !party!.archived_at)),
    onSuccess: finish(party?.archived_at ? `${one} restored.` : `${one} archived.`),
    onError: (error) => toast(error.message, true),
  });

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const form = Object.fromEntries(new FormData(e.currentTarget)) as unknown as PartyIn;
    save.mutate({ ...form, contacts: contacts.filter((c) => c.name.trim()) });
  };
  const setContact = (index: number, patch: Partial<ContactData>) =>
    setContacts((all) => all.map((c, i) => (i === index ? { ...c, ...patch } : c)));

  return (
    <form className="space-y-4" onSubmit={submit}>
      <fieldset disabled={!manage} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          {FIELDS.map(([key, label]) => (
            <Input key={key} name={key} label={label} type={key === 'email' ? 'email' : 'text'} required={key === 'name'} defaultValue={party?.[key] ?? ''} />
          ))}
        </div>
        <Textarea name="address" label="Billing address" defaultValue={party?.address} />
        <Textarea name="shipping_address" label="Delivery address (if different)" defaultValue={party?.shipping_address} />
        <Textarea name="notes" label="Notes" defaultValue={party?.notes} />
        <div className="space-y-2">
          <p className="text-sm font-medium">Contact people</p>
          {contacts.map((c, i) => (
            <div key={i} className="grid gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
              <input className="input" aria-label={`Contact ${i + 1} name`} placeholder="Name" value={c.name} onChange={(e) => setContact(i, { name: e.target.value })} />
              <input className="input" aria-label={`Contact ${i + 1} email`} placeholder="Email" type="email" value={c.email} onChange={(e) => setContact(i, { email: e.target.value })} />
              <input className="input" aria-label={`Contact ${i + 1} phone`} placeholder="Phone" value={c.phone} onChange={(e) => setContact(i, { phone: e.target.value })} />
              <Button variant="ghost" onClick={() => setContacts((all) => all.filter((_, x) => x !== i))}>Remove</Button>
            </div>
          ))}
          <Button variant="secondary" onClick={() => setContacts((all) => [...all, emptyContact])}>Add contact</Button>
        </div>
      </fieldset>
      <ErrorNote error={save.error} />
      {manage && (
        <div className="flex justify-between">
          <Button type="submit" busy={save.isPending}>Save</Button>
          {party && (
            <Button variant="danger" busy={archive.isPending} onClick={() => archive.mutate()}>
              {party.archived_at ? 'Restore' : 'Archive'}
            </Button>
          )}
        </div>
      )}
    </form>
  );
}
