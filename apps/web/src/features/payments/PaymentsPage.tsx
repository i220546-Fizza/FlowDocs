import { unwrap } from '@flowdocs/api-client';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { api, useAuth } from '../../app/auth';
import { Pager } from '../../components/Pager';
import { Button, Card, EmptyState, ErrorNote, Modal, PageHeader, Skeleton } from '../../components/ui';
import { PaymentList } from './PaymentList';
import { RecordPayment } from './RecordPayment';

export function PaymentsPage() {
  const manage = useAuth().can('payments.manage');
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  const payments = useQuery({
    queryKey: ['payments', page],
    queryFn: () => unwrap(api.GET('/api/v1/payments', { params: { query: { page } } })),
    placeholderData: keepPreviousData,
  });
  return (
    <>
      <PageHeader title="Payments" description="Money received against your invoices." actions={manage && <Button onClick={() => setAdding(true)}>Record payment</Button>} />
      <Card>
        <ErrorNote error={payments.error} />
        {payments.isPending && <Skeleton />}
        {payments.data?.items.length === 0 && <EmptyState title="No payments recorded yet" />}
        {!!payments.data?.items.length && <PaymentList payments={payments.data.items} />}
        {payments.data && <Pager page={page} size={25} total={payments.data.total} onPage={setPage} />}
      </Card>
      <Modal title="Record payment" open={adding} onClose={() => setAdding(false)}>
        {adding && <RecordPayment onDone={() => setAdding(false)} />}
      </Modal>
    </>
  );
}
