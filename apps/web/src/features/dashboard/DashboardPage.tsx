import { formatMoney, unwrap, type Dashboard } from '@flowdocs/api-client';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

import { api, useAuth } from '../../app/auth';
import { Card, ErrorNote, PageHeader, Skeleton } from '../../components/ui';

type MoneySection = NonNullable<Dashboard['money']>;

const monthName = (value: string) => new Date(`${value}T00:00:00`).toLocaleDateString(undefined, { month: 'short', year: '2-digit' });
const compact = (value: number) => Intl.NumberFormat(undefined, { notation: 'compact' }).format(value);

// Status colours are fixed, and every slice is also named and counted beside the chart.
const STATES = [
  { key: 'paid', label: 'Paid', color: '#0ca30c' },
  { key: 'partially_paid', label: 'Partly paid', color: '#fab219' },
  { key: 'unpaid', label: 'Unpaid, not yet late', color: '#8a8f98' },
  { key: 'overdue', label: 'Overdue', color: '#d03b3b' },
] as const;

export function DashboardPage() {
  const { user, can } = useAuth();
  const data = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => unwrap(api.GET('/api/v1/dashboard')),
    enabled: can('documents.view'),
    refetchOnMount: 'always',
  });
  const d = data.data;
  const quick = [
    { to: '/invoices/new', label: 'New invoice', show: can('documents.manage') },
    { to: '/quotations/new', label: 'New quotation', show: can('documents.manage') },
    { to: '/customers', label: 'Customers', show: can('parties.view') },
    { to: '/payments', label: 'Payments', show: can('payments.view') },
    { to: '/workflows', label: 'Automations', show: can('workflows.view') },
  ].filter((q) => q.show);

  return (
    <>
      <PageHeader title={`Welcome, ${user?.name.split(' ')[0]}`} description="Where your documents and money stand today." />
      <ErrorNote error={data.error} />
      {can('company.manage') && <SetupChecklist invoices={d?.counts?.invoices ?? 0} />}
      {can('documents.view') && data.isPending && <Skeleton rows={6} />}
      {d && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {d.counts && (
              <>
                <Tile label="Invoices" value={d.counts.invoices} to="/invoices" />
                <Tile label="Quotations" value={d.counts.quotations} to="/quotations" />
                <Tile label="Pending approvals" value={d.counts.pending_approvals} to="/documents?status=pending_approval" />
              </>
            )}
            {d.failed_emails != null && <Tile label="Failed emails" value={d.failed_emails} to="/email" alert={d.failed_emails > 0} />}
            {d.money && <MoneyTiles money={d.money} />}
          </div>

          {d.money && (
            <div className="grid items-start gap-4 lg:grid-cols-[2fr_1fr]">
              <Revenue money={d.money} />
              <PaymentStatus money={d.money} />
            </div>
          )}

          <div className="grid items-start gap-4 lg:grid-cols-[2fr_1fr]">
            <Card>
              <h2 className="mb-3 font-semibold">Recent activity</h2>
              {!d.activity?.length && <p className="text-sm text-muted">Nothing yet. Create a document to get started.</p>}
              <ul className="divide-y divide-line text-sm">
                {d.activity?.map((a, i) => (
                  <li key={i} className="flex flex-wrap justify-between gap-2 py-2">
                    <span>
                      <Link className="font-medium underline" to={`/documents/${a.document_id}`}>{a.title}</Link> {a.action} by {a.actor_name ?? 'System'}
                    </span>
                    <span className="text-muted">{new Date(a.created_at).toLocaleString()}</span>
                  </li>
                ))}
              </ul>
            </Card>
            <div className="space-y-4">
              <Card>
                <h2 className="mb-3 font-semibold">Quick actions</h2>
                <div className="grid gap-2">
                  {quick.map((q) => (
                    <Link key={q.to} to={q.to} className="rounded-lg border border-line px-3 py-2 text-sm font-medium hover:bg-hover">{q.label}</Link>
                  ))}
                </div>
              </Card>
              {d.automation && (
                <Card>
                  <h2 className="mb-2 font-semibold">Automations, last 30 days</h2>
                  <dl className="space-y-1 text-sm">
                    {([['Succeeded', d.automation.succeeded], ['Failed', d.automation.failed], ['Skipped', d.automation.skipped], ['Waiting', d.automation.pending]] as const).map(([k, v]) => (
                      <div key={k} className="flex justify-between"><dt className="text-muted">{k}</dt><dd className="tabular-nums">{v}</dd></div>
                    ))}
                  </dl>
                </Card>
              )}
            </div>
          </div>
        </div>
      )}
      {!can('documents.view') && <Card><p className="text-sm">Use the menu to get to your work.</p></Card>}
    </>
  );
}

/** Shown to administrators until the basics are in place. */
function SetupChecklist({ invoices }: { invoices: number }) {
  const { can } = useAuth();
  const company = useQuery({ queryKey: ['company'], queryFn: () => unwrap(api.GET('/api/v1/company')) });
  const users = useQuery({ queryKey: ['users'], queryFn: () => unwrap(api.GET('/api/v1/users')), enabled: can('users.view') });
  const customers = useQuery({
    queryKey: ['customers', 'count'],
    queryFn: () => unwrap(api.GET('/api/v1/customers', { params: { query: { page_size: 1 } } })),
    enabled: can('parties.view'),
  });
  if (!company.data) return null;
  const steps = [
    { label: 'Add your tax number', done: !!company.data.tax_number, to: '/settings/company' },
    { label: 'Add your business address', done: !!company.data.address, to: '/settings/company' },
    { label: 'Invite a colleague', done: (users.data?.length ?? 0) > 1, to: '/settings/users' },
    { label: 'Add a customer', done: (customers.data?.total ?? 0) > 0, to: '/customers' },
    { label: 'Create your first invoice', done: invoices > 0, to: '/invoices/new' },
  ];
  if (steps.every((s) => s.done)) return null;
  return (
    <Card className="mb-4 max-w-xl">
      <h2 className="mb-3 font-semibold">Finish setting up</h2>
      <ul className="space-y-2 text-sm">
        {steps.map((s) => (
          <li key={s.label} className="flex justify-between gap-3">
            <Link to={s.to} className="underline">{s.label}</Link>
            <span className={s.done ? 'text-primary' : 'text-muted'}>{s.done ? 'Done' : 'To do'}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Tile({ label, value, to, alert }: { label: string; value: number | string; to: string; alert?: boolean }) {
  return (
    <Link to={to} className="rounded-xl border border-line bg-surface p-4 hover:bg-hover">
      <p className="text-sm text-muted">{label}</p>
      <p className={`mt-1 text-2xl font-semibold wrap-anywhere ${alert ? 'text-danger' : ''}`}>{value}</p>
    </Link>
  );
}

function MoneyTiles({ money }: { money: MoneySection }) {
  const month = money.months.at(-1);
  return (
    <>
      <Tile label="Paid invoices" value={money.states.paid} to="/documents?status=paid" />
      <Tile label="Unpaid invoices" value={money.states.unpaid + money.states.partially_paid} to="/invoices" />
      <Tile label="Overdue invoices" value={money.states.overdue} to="/documents?status=overdue" alert={money.states.overdue > 0} />
      <Tile label="Invoiced this month" value={formatMoney(month?.invoiced ?? '0', money.currency)} to="/reports" />
      <Tile label="Collected this month" value={formatMoney(month?.collected ?? '0', money.currency)} to="/payments" />
      {money.outstanding.length === 0 && <Tile label="Outstanding" value={formatMoney('0', money.currency)} to="/reports" />}
      {money.outstanding.map((o) => (
        <Tile key={o.currency} label={`Outstanding (${o.currency})`} value={formatMoney(o.total, o.currency)} to="/reports" />
      ))}
    </>
  );
}

function Revenue({ money }: { money: MoneySection }) {
  const [table, setTable] = useState(false);
  const rows = money.months.map((m) => ({ month: monthName(m.month), Invoiced: Number(m.invoiced), Collected: Number(m.collected) }));
  return (
    <Card>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Monthly revenue ({money.currency})</h2>
        <button type="button" className="text-sm underline" onClick={() => setTable(!table)}>{table ? 'Show chart' : 'Show table'}</button>
      </div>
      {table ? (
        <table className="w-full text-sm tabular-nums">
          <thead className="text-left text-muted"><tr><th>Month</th><th className="text-right">Invoiced</th><th className="text-right">Collected</th></tr></thead>
          <tbody>
            {money.months.map((m) => (
              <tr key={m.month} className="border-t border-line"><td>{monthName(m.month)}</td><td className="text-right">{m.invoiced}</td><td className="text-right">{m.collected}</td></tr>
            ))}
          </tbody>
        </table>
      ) : (
        <>
          <div className="mb-2 flex gap-4 text-sm">
            {[['Invoiced', 'var(--chart-1)'], ['Collected', 'var(--chart-2)']].map(([name, color]) => (
              <span key={name} className="flex items-center gap-1.5"><span className="size-3 rounded-sm" style={{ background: color }} />{name}</span>
            ))}
          </div>
          <div className="h-64" role="img" aria-label="Invoiced and collected amounts for the last twelve months">
            <ResponsiveContainer>
              <BarChart data={rows} barGap={2}>
                <CartesianGrid vertical={false} stroke="var(--color-line)" />
                <XAxis dataKey="month" tickLine={false} axisLine={false} fontSize={12} stroke="var(--fd-text-muted)" />
                <YAxis tickFormatter={compact} tickLine={false} axisLine={false} fontSize={12} width={44} stroke="var(--fd-text-muted)" />
                <Tooltip cursor={{ fill: 'var(--color-hover)' }} contentStyle={{ background: 'var(--fd-surface)', border: '1px solid var(--color-line)', borderRadius: 8 }} formatter={(v) => Number(v).toLocaleString()} />
                <Bar dataKey="Invoiced" fill="var(--chart-1)" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Collected" fill="var(--chart-2)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </>
      )}
    </Card>
  );
}

function PaymentStatus({ money }: { money: MoneySection }) {
  const slices = STATES.map((s) => ({ ...s, value: money.states[s.key] }));
  const total = slices.reduce((sum, s) => sum + s.value, 0);
  return (
    <Card>
      <h2 className="mb-3 font-semibold">Payment status</h2>
      {total === 0 ? (
        <p className="text-sm text-muted">No approved invoices yet.</p>
      ) : (
        <div className="h-44" role="img" aria-label="Approved invoices by payment status">
          <ResponsiveContainer>
            <PieChart>
              <Pie data={slices.filter((s) => s.value)} dataKey="value" nameKey="label" innerRadius="62%" outerRadius="90%" stroke="var(--fd-surface)" strokeWidth={2}>
                {slices.filter((s) => s.value).map((s) => <Cell key={s.key} fill={s.color} />)}
              </Pie>
              <Tooltip />
            </PieChart>
          </ResponsiveContainer>
        </div>
      )}
      <ul className="mt-2 space-y-1 text-sm">
        {slices.map((s) => (
          <li key={s.key} className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2"><span className="size-3 rounded-sm" style={{ background: s.color }} />{s.label}</span>
            <span className="tabular-nums">{s.value}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
