/** The operator's console. The server refuses everyone who is not an operator. */
import { unwrap } from '@flowdocs/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';

import { api } from '../../app/auth';
import { Pager } from '../../components/Pager';
import { useToast } from '../../components/toast';
import { Badge, Button, Card, DataTable, EmptyState, ErrorNote, Input, PageHeader, Select, Textarea } from '../../components/ui';
import { useDebounced } from '../../lib';

function useAction<V>(mutationFn: (v: V) => Promise<unknown>, message: string) {
  const queries = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn,
    onSuccess: () => {
      void queries.invalidateQueries({ queryKey: ['platform'] });
      toast(message);
    },
    onError: (error) => toast(error.message, true),
  });
}

export function PlatformPage() {
  return (
    <>
      <PageHeader title="Operator console" description="Accounts, plans and payments. Company documents are not shown here." />
      <Claims />
      <Companies />
      <Plans />
      <Instructions />
    </>
  );
}

function Claims() {
  const claims = useQuery({
    queryKey: ['platform', 'claims'],
    queryFn: () => unwrap(api.GET('/api/v1/platform/claims')),
    // Payments arrive from other people, so look again each time the console is opened.
    staleTime: 0,
  });
  const decide = useAction(
    ({ id, approve }: { id: string; approve: boolean }) =>
      unwrap(
        api.POST(approve ? '/api/v1/platform/claims/{claim_id}/approve' : '/api/v1/platform/claims/{claim_id}/reject', {
          params: { path: { claim_id: id } },
          body: { note: '' },
        }),
      ),
    'Recorded.',
  );
  return (
    <Card>
      <h2 className="mb-2 font-semibold">Payments to check</h2>
      <ErrorNote error={claims.error} />
      {claims.data?.length === 0 && <EmptyState title="Nothing waiting" />}
      {!!claims.data?.length && (
        <DataTable
          rows={claims.data}
          rowKey={(c) => c.id}
          columns={[
            { header: 'Company', cell: (c) => c.company_name },
            { header: 'Plan', cell: (c) => c.plan_name },
            { header: 'Amount', align: 'right', cell: (c) => `${c.currency} ${c.amount}` },
            { header: 'Reference', cell: (c) => c.reference },
            {
              header: '',
              cell: (c) => (
                <span className="flex gap-2">
                  <Button onClick={() => decide.mutate({ id: c.id, approve: true })}>Money received</Button>
                  <Button variant="danger" onClick={() => decide.mutate({ id: c.id, approve: false })}>Reject</Button>
                </span>
              ),
            },
          ]}
        />
      )}
    </Card>
  );
}

function Companies() {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const q = useDebounced(search);
  const companies = useQuery({
    queryKey: ['platform', 'companies', q, page],
    queryFn: () => unwrap(api.GET('/api/v1/platform/companies', { params: { query: { q, page } } })),
  });
  const act = useAction(
    ({ id, action }: { id: string; action: 'suspend' | 'resume' | 'reopen' }) =>
      unwrap(api.POST(`/api/v1/platform/companies/{company_id}/${action}`, { params: { path: { company_id: id } } })),
    'Done.',
  );
  return (
    <Card className="mt-4">
      <h2 className="mb-2 font-semibold">Companies</h2>
      <input className="input mb-3 max-w-xs" aria-label="Search companies" placeholder="Search by name" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
      <ErrorNote error={companies.error} />
      {companies.data && (
        <>
          <DataTable
            rows={companies.data.items}
            rowKey={(c) => c.id}
            columns={[
              { header: 'Name', cell: (c) => c.name },
              { header: 'Email', cell: (c) => c.email },
              { header: 'Users', align: 'right', cell: (c) => c.users },
              { header: 'Status', cell: (c) => <Badge tone={c.state === 'active' || c.state === 'trial' ? 'good' : 'bad'}>{c.state}</Badge> },
              { header: 'Paid until', cell: (c) => c.paid_until && new Date(c.paid_until).toLocaleDateString() },
              {
                header: '',
                cell: (c) =>
                  c.state === 'closed' ? (
                    <Button variant="secondary" onClick={() => act.mutate({ id: c.id, action: 'reopen' })}>Reopen</Button>
                  ) : c.state === 'suspended' ? (
                    <Button variant="secondary" onClick={() => act.mutate({ id: c.id, action: 'resume' })}>Resume</Button>
                  ) : (
                    <Button variant="danger" onClick={() => act.mutate({ id: c.id, action: 'suspend' })}>Suspend</Button>
                  ),
              },
            ]}
          />
          <Pager page={page} size={25} total={companies.data.total} onPage={setPage} />
        </>
      )}
    </Card>
  );
}

function Plans() {
  const plans = useQuery({ queryKey: ['platform', 'plans'], queryFn: () => unwrap(api.GET('/api/v1/platform/plans')) });
  const create = useAction(
    (body: { name: string; price: string; currency: string; period_months: number; max_users: number | null; max_documents_per_month: number | null; active: boolean }) =>
      unwrap(api.POST('/api/v1/platform/plans', { body })),
    'Plan added.',
  );
  const toggle = useAction(
    (p: NonNullable<typeof plans.data>[number]) =>
      unwrap(api.PUT('/api/v1/platform/plans/{plan_id}', { params: { path: { plan_id: p.id } }, body: { ...p, active: !p.active } })),
    'Saved.',
  );
  const add = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const number = (name: string) => (form.get(name) ? Number(form.get(name)) : null);
    create.mutate({
      name: String(form.get('name')),
      price: String(form.get('price')),
      currency: String(form.get('currency')).toUpperCase(),
      period_months: Number(form.get('period_months')),
      max_users: number('max_users'),
      max_documents_per_month: number('max_documents_per_month'),
      active: true,
    });
  };
  return (
    <Card className="mt-4 space-y-3">
      <h2 className="font-semibold">Plans</h2>
      <ErrorNote error={plans.error} />
      {!!plans.data?.length && (
        <DataTable
          rows={plans.data}
          rowKey={(p) => p.id}
          columns={[
            { header: 'Plan', cell: (p) => p.name },
            { header: 'Price', align: 'right', cell: (p) => `${p.currency} ${p.price}` },
            { header: 'Months', align: 'right', cell: (p) => p.period_months },
            { header: 'Offered', cell: (p) => <Button variant="secondary" onClick={() => toggle.mutate(p)}>{p.active ? 'Stop offering' : 'Offer again'}</Button> },
          ]}
        />
      )}
      <form className="grid gap-3 sm:grid-cols-3" onSubmit={add}>
        <Input label="Plan name" name="name" required />
        <Input label="Price" name="price" inputMode="decimal" pattern="\d+(\.\d{1,2})?" required />
        <Input label="Currency" name="currency" defaultValue="PKR" pattern="[A-Za-z]{3}" required />
        <Select label="Billed every" name="period_months">
          <option value="1">Month</option>
          <option value="12">Year</option>
        </Select>
        <Input label="User limit" name="max_users" type="number" min={1} />
        <Input label="Documents a month" name="max_documents_per_month" type="number" min={1} />
        <div><Button type="submit" busy={create.isPending}>Add plan</Button></div>
      </form>
    </Card>
  );
}

function Instructions() {
  const settings = useQuery({ queryKey: ['platform', 'settings'], queryFn: () => unwrap(api.GET('/api/v1/platform/settings')) });
  const save = useAction((payment_instructions: string) => unwrap(api.PUT('/api/v1/platform/settings', { body: { payment_instructions } })), 'Saved.');
  if (!settings.data) return <ErrorNote error={settings.error} />;
  return (
    <Card className="mt-4">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(String(new FormData(e.currentTarget).get('instructions')));
        }}
      >
        <Textarea label="How customers pay (bank name, account, anything to quote)" name="instructions" defaultValue={settings.data.payment_instructions} />
        <Button type="submit" busy={save.isPending}>Save instructions</Button>
      </form>
    </Card>
  );
}
