import { formatMoney, type Receivable } from '@flowdocs/api-client';
import { Link } from 'react-router';

import { DataTable } from '../../components/ui';

const AGES = [
  ['current', 'Not yet due'],
  ['days_1_30', '1–30 days'],
  ['days_31_60', '31–60 days'],
  ['days_61_90', '61–90 days'],
  ['over_90', 'Over 90 days'],
] as const;

export function ReceivablesTable({ rows }: { rows: Receivable[] }) {
  return (
    <DataTable
      rows={rows}
      rowKey={(r) => `${r.customer_id}-${r.currency}`}
      columns={[
        { header: 'Customer', cell: (r) => <Link className="underline" to={`/customers/${r.customer_id}`}>{r.customer_name}</Link> },
        ...AGES.map(([key, header]) => ({ header, align: 'right' as const, cell: (r: Receivable) => r[key] })),
        { header: 'Total', align: 'right', cell: (r) => formatMoney(r.total, r.currency) },
      ]}
    />
  );
}
