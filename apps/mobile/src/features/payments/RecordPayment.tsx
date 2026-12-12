import { formatMoney, unwrap } from '@flowdocs/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';

import { Button, Card, Chips, ErrorText, Field, Label } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';

const newKey = () => `m-${Date.now()}-${Math.random().toString(36).slice(2)}`;
const today = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};

type Invoice = { id: string; customer_id: string; balance: string; currency: string };
type Method = 'bank_transfer' | 'cash' | 'cheque';

export function InvoicePayments({ invoice }: { invoice: Invoice }) {
  const { can } = useAuth();
  const queries = useQueryClient();
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<Method>('bank_transfer');
  const key = useRef(newKey());
  const payments = useQuery({
    queryKey: ['payments', invoice.id],
    queryFn: () =>
      unwrap(api.GET('/api/v1/payments', { params: { query: { document_id: invoice.id } } })),
  });
  const record = useMutation({
    mutationFn: () =>
      unwrap(
        api.POST('/api/v1/payments', {
          params: { header: { 'idempotency-key': key.current } },
          body: {
            customer_id: invoice.customer_id,
            paid_on: today(),
            method,
            reference: '',
            notes: '',
            allocations: [{ document_id: invoice.id, amount: amount.trim() }],
          },
        }),
      ),
    onSuccess: () => {
      key.current = newKey();
      setAmount('');
      for (const k of ['payments', 'document', 'documents', 'dashboard', 'timeline']) {
        void queries.invalidateQueries({ queryKey: [k] });
      }
    },
    // Keep the key only when the server may not have heard us, so a retry cannot pay twice.
    onError: (error) => {
      if ('status' in error && error.status !== 0) key.current = newKey();
    },
  });

  return (
    <Card>
      <Label bold>Payments</Label>
      {payments.data?.items.map((p) => (
        <Label key={p.id} muted>
          {p.paid_on}: {formatMoney(p.amount, p.currency)}
          {p.voided_at ? ' (reversed)' : ''}
        </Label>
      ))}
      {can('payments.manage') && Number(invoice.balance) > 0 && (
        <>
          <Field
            label={`Amount received (${formatMoney(invoice.balance, invoice.currency)} outstanding)`}
            value={amount}
            onChangeText={setAmount}
            keyboardType="decimal-pad"
          />
          <Chips
            label="Method"
            options={[
              ['bank_transfer', 'Bank'],
              ['cash', 'Cash'],
              ['cheque', 'Cheque'],
            ]}
            value={method}
            onChange={setMethod}
          />
          <Button
            title="Record payment"
            busy={record.isPending}
            onPress={() => Number(amount) > 0 && record.mutate()}
          />
        </>
      )}
      <ErrorText error={record.error ?? payments.error} />
    </Card>
  );
}
