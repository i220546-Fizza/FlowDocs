import { unwrap } from '@flowdocs/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api } from '../../app/auth';
import { useToast } from '../../components/toast';
import { Badge, Button, Card, DataTable, ErrorNote, Input, PageHeader, Select, Skeleton } from '../../components/ui';

const STATES: Record<string, string> = {
  active: 'Active',
  trial: 'Free trial',
  lapsed: 'Ended: read-only',
  suspended: 'Suspended: read-only',
};

export function BillingPage() {
  const queries = useQueryClient();
  const toast = useToast();
  const billing = useQuery({ queryKey: ['billing'], queryFn: () => unwrap(api.GET('/api/v1/billing')) });
  const claim = useMutation({
    mutationFn: (body: { plan_id: string; reference: string; note: string }) => unwrap(api.POST('/api/v1/billing/claims', { body })),
    onSuccess: () => {
      void queries.invalidateQueries({ queryKey: ['billing'] });
      toast('Thank you. It will be checked against the bank account.');
    },
  });
  if (billing.error) return <ErrorNote error={billing.error} />;
  const b = billing.data;
  if (!b) return <Skeleton />;
  const plan = (id: string | null) => b.plans.find((p) => p.id === id)?.name;
  const pending = b.claims.some((c) => c.status === 'pending');
  return (
    <>
      <PageHeader title="Subscription" />
      <Card className="space-y-1 text-sm">
        <p><Badge tone={b.state === 'lapsed' || b.state === 'suspended' ? 'bad' : 'good'}>{STATES[b.state] ?? b.state}</Badge></p>
        {b.plan_id && <p>Plan: {plan(b.plan_id) ?? 'No longer offered'}</p>}
        {b.paid_until && <p>Paid until {new Date(b.paid_until).toLocaleDateString()}</p>}
        <p className="text-muted">{b.seats_used} users, {b.documents_this_month} documents this month.</p>
      </Card>
      <Card className="mt-4 space-y-3">
        <h2 className="font-semibold">Pay by bank transfer</h2>
        {b.plans.length === 0 ? (
          <p className="text-sm text-muted">No plans are offered at the moment.</p>
        ) : (
          <>
            <DataTable
              rows={b.plans}
              rowKey={(p) => p.id}
              columns={[
                { header: 'Plan', cell: (p) => p.name },
                { header: 'Price', align: 'right', cell: (p) => `${p.currency} ${p.price}` },
                { header: 'Months', align: 'right', cell: (p) => p.period_months },
                { header: 'Users', align: 'right', cell: (p) => p.max_users ?? 'No limit' },
                { header: 'Documents a month', align: 'right', cell: (p) => p.max_documents_per_month ?? 'No limit' },
              ]}
            />
            {b.payment_instructions && <p className="text-sm whitespace-pre-line">{b.payment_instructions}</p>}
            <form
              className="max-w-sm space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                const form = new FormData(e.currentTarget);
                claim.mutate({ plan_id: String(form.get('plan_id')), reference: String(form.get('reference')), note: '' });
              }}
            >
              <Select label="Plan paid for" name="plan_id">
                {b.plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select>
              <Input label="Bank transaction reference" name="reference" minLength={3} required />
              <ErrorNote error={claim.error} />
              <Button type="submit" busy={claim.isPending} disabled={pending}>{pending ? 'Waiting to be checked' : 'I have paid'}</Button>
            </form>
          </>
        )}
      </Card>
      {b.claims.length > 0 && (
        <Card className="mt-4">
          <h2 className="mb-2 font-semibold">Payments reported</h2>
          <DataTable
            rows={b.claims}
            rowKey={(c) => c.id}
            columns={[
              { header: 'Date', cell: (c) => new Date(c.created_at).toLocaleDateString() },
              { header: 'Reference', cell: (c) => c.reference },
              { header: 'Amount', align: 'right', cell: (c) => `${c.currency} ${c.amount}` },
              { header: 'Status', cell: (c) => <Badge>{c.status}</Badge> },
              { header: 'Note', cell: (c) => c.decision_note },
            ]}
          />
        </Card>
      )}
    </>
  );
}
