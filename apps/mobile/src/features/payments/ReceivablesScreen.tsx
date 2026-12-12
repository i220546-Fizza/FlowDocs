import { formatMoney, unwrap } from '@flowdocs/api-client';
import { useQuery } from '@tanstack/react-query';

import { Card, ErrorText, Label, Screen } from '../../components/ui';
import { api } from '../../lib/api';

export function ReceivablesScreen() {
  const rows = useQuery({
    queryKey: ['receivables'],
    queryFn: () => unwrap(api.GET('/api/v1/reports/receivables')),
  });
  const payments = useQuery({
    queryKey: ['payments', 'recent'],
    queryFn: () => unwrap(api.GET('/api/v1/payments')),
  });
  return (
    <Screen>
      <ErrorText error={rows.error ?? payments.error} />
      <Label bold>Who owes you</Label>
      {rows.data?.length === 0 && <Label muted>Nothing is outstanding.</Label>}
      {rows.data?.map((r) => (
        <Card key={`${r.customer_id}-${r.currency}`}>
          <Label bold>{r.customer_name}</Label>
          <Label>{formatMoney(r.total, r.currency)}</Label>
          {Number(r.total) > Number(r.current) && (
            <Label muted>
              {formatMoney((Number(r.total) - Number(r.current)).toFixed(2), r.currency)} overdue
            </Label>
          )}
        </Card>
      ))}
      <Label bold>Recent payments</Label>
      {payments.data?.items.map((p) => (
        <Card key={p.id}>
          <Label>{p.customer_name}</Label>
          <Label muted>
            {p.paid_on} · {formatMoney(p.amount, p.currency)}
            {p.voided_at ? ' (reversed)' : ''}
          </Label>
        </Card>
      ))}
    </Screen>
  );
}
