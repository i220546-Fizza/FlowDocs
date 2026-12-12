import { formatMoney, unwrap, type PaymentOut } from '@flowdocs/api-client';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';

import { api, useAuth } from '../../app/auth';
import { useToast } from '../../components/toast';
import { Badge, Button, DataTable, Modal, Textarea } from '../../components/ui';
import { useRefreshMoney } from './RecordPayment';

export function PaymentList({ payments }: { payments: PaymentOut[] }) {
  const manage = useAuth().can('payments.manage');
  const refresh = useRefreshMoney();
  const toast = useToast();
  const [reversing, setReversing] = useState<PaymentOut | null>(null);
  const reverse = useMutation({
    mutationFn: (reason: string) => unwrap(api.POST('/api/v1/payments/{payment_id}/void', { params: { path: { payment_id: reversing!.id } }, body: { reason } })),
    onSuccess: () => {
      refresh();
      toast('Payment reversed.');
      setReversing(null);
    },
    onError: (error) => toast(error.message, true),
  });
  return (
    <>
      <DataTable
        rows={payments}
        rowKey={(p) => p.id}
        columns={[
          { header: 'Date', cell: (p) => p.paid_on },
          { header: 'Customer', cell: (p) => <Link className="underline" to={`/customers/${p.customer_id}`}>{p.customer_name}</Link> },
          {
            header: 'Invoices',
            cell: (p) => (
              <span>
                {p.allocations.map((a) => <Link key={a.document_id} className="mr-2 underline" to={`/documents/${a.document_id}`}>{a.number}</Link>)}
              </span>
            ),
          },
          { header: 'Method', cell: (p) => p.method.replace('_', ' ') },
          { header: 'Amount', align: 'right', cell: (p) => formatMoney(p.amount, p.currency) },
          {
            header: '',
            cell: (p) =>
              p.voided_at ? (
                <Badge tone="bad">Reversed</Badge>
              ) : (
                manage && <Button variant="secondary" onClick={() => setReversing(p)}>Reverse</Button>
              ),
          },
        ]}
      />
      <Modal title="Reverse payment" open={!!reversing} onClose={() => setReversing(null)}>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            reverse.mutate(String(new FormData(e.currentTarget).get('reason')));
          }}
        >
          <Textarea label="Why is it being reversed?" name="reason" required minLength={3} />
          <Button type="submit" variant="danger" busy={reverse.isPending}>Reverse payment</Button>
        </form>
      </Modal>
    </>
  );
}
