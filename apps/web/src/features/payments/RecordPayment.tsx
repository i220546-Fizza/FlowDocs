import { formatMoney, unwrap, type PaymentIn } from '@flowdocs/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type FormEvent } from 'react';

import { api } from '../../app/auth';
import { useToast } from '../../components/toast';
import { Button, ErrorNote, Input, Select, Skeleton } from '../../components/ui';
import { partyApi } from '../parties/partyApi';

export function useRefreshMoney() {
  const queries = useQueryClient();
  return () => {
    for (const key of ['payments', 'document', 'documents', 'timeline', 'dashboard', 'receivables', 'open-invoices']) {
      void queries.invalidateQueries({ queryKey: [key] });
    }
  };
}

export function RecordPayment({ customerId, invoiceId, onDone }: { customerId?: string; invoiceId?: string; onDone: () => void }) {
  const refresh = useRefreshMoney();
  const toast = useToast();
  const [customer, setCustomer] = useState(customerId ?? '');
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const key = useRef(crypto.randomUUID());

  const customers = useQuery({
    queryKey: ['customers', 'picker'],
    queryFn: () => partyApi('customers').list({ q: '', archived: false, page: 1, page_size: 100 }),
    enabled: !customerId,
  });
  const invoices = useQuery({
    queryKey: ['open-invoices', customer],
    queryFn: () => unwrap(api.GET('/api/v1/documents', { params: { query: { doc_type: 'invoice', customer_id: customer, page_size: 100 } } })),
    enabled: !!customer,
  });
  const open = (invoices.data?.items ?? []).filter(
    (i) => !['draft', 'pending_approval', 'rejected', 'void'].includes(i.status) && Number(i.balance) > 0,
  );
  const shown = invoiceId ? open.filter((i) => i.id === invoiceId) : open;

  const save = useMutation({
    mutationFn: (body: PaymentIn) => unwrap(api.POST('/api/v1/payments', { body, params: { header: { 'idempotency-key': key.current } } })),
    onSuccess: () => {
      refresh();
      toast('Payment recorded.');
      onDone();
    },
    // A changed form is a new request; a lost connection keeps the key so a retry is safe.
    onError: (error) => {
      if ('status' in error && error.status !== 0) key.current = crypto.randomUUID();
    },
  });

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const allocations = shown
      .map((i) => ({ document_id: i.id, amount: (amounts[i.id] ?? (invoiceId ? i.balance : '')).trim() }))
      .filter((a) => Number(a.amount) > 0);
    save.mutate({
      customer_id: customer,
      paid_on: String(form.get('paid_on')),
      method: String(form.get('method')) as PaymentIn['method'],
      reference: String(form.get('reference')),
      notes: '',
      allocations,
    });
  };

  return (
    <form className="space-y-3" onSubmit={submit}>
      {!customerId && (
        <Select label="Customer" required value={customer} onChange={(e) => { setCustomer(e.target.value); setAmounts({}); }}>
          <option value="">Choose a customer</option>
          {customers.data?.items.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Input label="Date received" name="paid_on" type="date" required defaultValue={new Date().toLocaleDateString('en-CA')} />
        <Select label="Method" name="method" defaultValue="bank_transfer">
          <option value="bank_transfer">Bank transfer</option>
          <option value="cash">Cash</option>
          <option value="cheque">Cheque</option>
          <option value="card">Card</option>
          <option value="online">Online</option>
          <option value="other">Other</option>
        </Select>
      </div>
      <Input label="Reference" name="reference" maxLength={120} />
      {customer && invoices.isPending && <Skeleton rows={2} />}
      {customer && invoices.data && shown.length === 0 && <p className="text-sm text-muted">No invoices are waiting for payment.</p>}
      {shown.map((i) => (
        <Input
          key={i.id}
          label={`Amount for ${i.number}`}
          hint={`${formatMoney(i.balance, i.currency)} outstanding`}
          inputMode="decimal"
          pattern="\d+(\.\d{1,2})?"
          value={amounts[i.id] ?? (invoiceId ? i.balance : '')}
          onChange={(e) => setAmounts({ ...amounts, [i.id]: e.target.value })}
        />
      ))}
      <ErrorNote error={save.error ?? invoices.error} />
      <Button type="submit" busy={save.isPending} disabled={!shown.length}>Save payment</Button>
    </form>
  );
}
