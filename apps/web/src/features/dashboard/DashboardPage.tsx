import { formatMoney, unwrap, type Dashboard } from '@flowdocs/api-client';
import { useQuery } from '@tanstack/react-query';
import { FilePlus2, FileText, Wallet } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

import { api, useAuth } from '../../app/auth';
import { Button, ErrorNote, Skeleton } from '../../components/ui';
import { StatusBadge } from '../documents/StatusBadge';

type MoneySection = NonNullable<Dashboard['money']>;

const monthName = (value: string) => new Date(`${value}T00:00:00`).toLocaleDateString(undefined, { month: 'short', year: '2-digit' });
const day = (value: string) => new Date(`${value}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const compact = (value: number) => Intl.NumberFormat(undefined, { notation: 'compact' }).format(value);
const panel = 'rounded-lg border border-line bg-surface';
const textLink = 'text-sm font-semibold text-accent-text hover:underline';

// Every state is also named and counted beside its bar, so colour is never the only signal.
const STATES = [
  { key: 'paid', label: 'Paid', color: 'bg-primary' },
  { key: 'partially_paid', label: 'Partly paid', color: 'bg-sea' },
  { key: 'unpaid', label: 'Unpaid, not yet late', color: 'bg-mustard' },
  { key: 'overdue', label: 'Overdue', color: 'bg-danger' },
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
  const actions = [
    { to: '/invoices/new', label: 'New invoice', icon: FilePlus2, style: 'bg-primary text-on-primary hover:opacity-90' },
    { to: '/quotations/new', label: 'New quotation', icon: FileText, style: 'border border-accent text-accent-text hover:bg-subtle' },
  ].filter(() => can('documents.manage'));
  const links = [
    { to: '/customers', label: 'Customers', show: can('parties.view') },
    { to: '/payments', label: 'Payments', show: can('payments.view') },
    { to: '/reports', label: 'Reports', show: can('payments.view') },
    { to: '/workflows', label: 'Automations', show: can('workflows.view') },
  ].filter((q) => q.show);

  return (
    <>
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Welcome, {user?.name.split(' ')[0]}</h1>
          <p className="text-sm text-muted">{new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {actions.map(({ to, label, icon: Icon, style }) => (
            <Link key={to} to={to} className={`inline-flex items-center gap-2 rounded-md px-3.5 py-2 text-sm font-semibold ${style}`}>
              <Icon size={16} aria-hidden />
              {label}
            </Link>
          ))}
        </div>
      </header>

      {data.error && (
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <ErrorNote error={data.error} />
          <Button variant="secondary" onClick={() => void data.refetch()}>Try again</Button>
        </div>
      )}
      {can('company.manage') && <SetupChecklist invoices={d?.counts?.invoices ?? 0} />}
      {can('documents.view') && data.isPending && <Skeleton rows={6} />}
      {!can('documents.view') && <p className={`${panel} p-5 text-sm`}>Use the menu to get to your work.</p>}

      {d && (
        <div className="space-y-5">
          <Summary data={d} />
          {d.money && (
            <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <Revenue money={d.money} />
              <PaymentStatus money={d.money} />
            </div>
          )}
          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <RecentInvoices />
            <div className="space-y-6">
              {links.length > 0 && (
                <nav aria-label="Quick actions">
                  <h2 className="mb-2 font-semibold">Go to</h2>
                  <ul className="grid grid-cols-2 gap-x-4 border-t border-line">
                    {links.map((q) => (
                      <li key={q.to} className="border-b border-line">
                        <Link to={q.to} className="flex justify-between py-2 text-sm font-medium hover:text-accent-text">
                          {q.label}
                          <span aria-hidden>→</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </nav>
              )}
              <Activity items={d.activity ?? []} />
              {d.automation && <Automations runs={d.automation} />}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/** The money that matters first, then the document counts as a plain ledger line. */
function Summary({ data }: { data: Dashboard }) {
  const { money, counts } = data;
  const figures: { label: string; value: number; to: string; tone?: string }[] = [];
  if (counts) {
    figures.push(
      { label: 'Invoices', value: counts.invoices, to: '/invoices' },
      { label: 'Quotations', value: counts.quotations, to: '/quotations' },
      { label: 'Pending approvals', value: counts.pending_approvals, to: '/documents?status=pending_approval', tone: counts.pending_approvals ? 'text-mustard-text' : '' },
    );
  }
  if (money) {
    figures.push(
      { label: 'Paid invoices', value: money.states.paid, to: '/documents?status=paid' },
      { label: 'Unpaid invoices', value: money.states.unpaid + money.states.partially_paid, to: '/invoices' },
      { label: 'Overdue invoices', value: money.states.overdue, to: '/documents?status=overdue', tone: money.states.overdue ? 'text-danger' : '' },
    );
  }
  if (data.failed_emails) figures.push({ label: 'Failed emails', value: data.failed_emails, to: '/email', tone: 'text-danger' });

  const [previous, current] = [money?.months.at(-2), money?.months.at(-1)];
  return (
    <section aria-label="Summary" className={`${panel} overflow-hidden`}>
      {money && (
        <div className="grid divide-line max-md:divide-y md:grid-cols-[1.3fr_1fr_1fr] md:divide-x">
          <div className="border-l-4 border-l-primary px-5 py-4">
            {(money.outstanding.length ? money.outstanding : [{ currency: money.currency, total: '0', overdue: '0' }]).map((o) => (
              <div key={o.currency} className="not-first:mt-3">
                <Figure large to="/reports" label={money.outstanding.length ? `Outstanding (${o.currency})` : 'Outstanding'} value={formatMoney(o.total, o.currency)} />
                <p className={`text-sm ${Number(o.overdue) > 0 ? 'font-medium text-danger' : 'text-muted'}`}>
                  {Number(o.overdue) > 0 ? `${formatMoney(o.overdue, o.currency)} of this is overdue` : 'Nothing overdue'}
                </p>
              </div>
            ))}
          </div>
          <div className="px-5 py-4">
            <Figure to="/payments" label="Collected this month" value={formatMoney(current?.collected ?? '0', money.currency)} />
            {previous && <p className="text-sm text-muted">Last month {formatMoney(previous.collected, money.currency)}</p>}
          </div>
          <div className="px-5 py-4">
            <Figure to="/reports" label="Invoiced this month" value={formatMoney(current?.invoiced ?? '0', money.currency)} />
            {previous && <p className="text-sm text-muted">Last month {formatMoney(previous.invoiced, money.currency)}</p>}
          </div>
        </div>
      )}
      <ul className={`flex flex-wrap gap-x-8 gap-y-2 bg-subtle px-5 py-3 ${money ? 'border-t border-line' : ''}`}>
        {figures.map((f) => (
          <li key={f.label}>
            <Link to={f.to} className="flex items-baseline gap-2 text-sm hover:underline">
              <span className={`text-lg font-bold tabular-nums ${f.tone ?? ''}`}>{f.value}</span>
              <span className="text-muted">{f.label}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Figure({ label, value, to, large }: { label: string; value: string; to: string; large?: boolean }) {
  return (
    <Link to={to} className="block hover:underline">
      <span className="block text-sm font-medium text-muted">{label}</span>
      <span className={`block font-bold tracking-tight tabular-nums wrap-anywhere ${large ? 'text-3xl' : 'text-xl'}`}>{value}</span>
    </Link>
  );
}

function Revenue({ money }: { money: MoneySection }) {
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const [range, setRange] = useState(6);
  const months = money.months.slice(-range);
  const rows = months.map((m) => ({ month: range === 6 ? new Date(`${m.month}T00:00:00`).toLocaleDateString(undefined, { month: 'short' }) : monthName(m.month), Invoiced: Number(m.invoiced), Collected: Number(m.collected) }));
  const empty = rows.every((r) => !r.Invoiced && !r.Collected);
  return (
    <section className={`${panel} p-5`}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">Monthly revenue ({money.currency})</h2>
        <div className="flex items-center gap-4">
          <label className="text-sm">
            <span className="sr-only">Period</span>
            <select className="input !w-auto !py-1" value={range} onChange={(e) => setRange(Number(e.target.value))}>
              <option value={6}>Last 6 months</option>
              <option value={12}>Last 12 months</option>
            </select>
          </label>
          <button type="button" className={textLink} onClick={() => setView(view === 'chart' ? 'table' : 'chart')}>
            {view === 'chart' ? 'Show table' : 'Show chart'}
          </button>
        </div>
      </div>
      {view === 'table' ? (
        <table className="w-full text-sm tabular-nums">
          <thead className="text-left text-muted"><tr><th className="py-1">Month</th><th className="text-right">Invoiced</th><th className="text-right">Collected</th></tr></thead>
          <tbody>
            {months.map((m) => (
              <tr key={m.month} className="border-t border-line"><td className="py-1.5">{monthName(m.month)}</td><td className="text-right">{formatMoney(m.invoiced, money.currency)}</td><td className="text-right">{formatMoney(m.collected, money.currency)}</td></tr>
            ))}
          </tbody>
        </table>
      ) : empty ? (
        <p className="py-16 text-center text-sm text-muted">Nothing was invoiced or collected in this period.</p>
      ) : (
        <>
          <div className="mb-2 flex gap-4 text-sm">
            {[['Invoiced', 'var(--chart-1)'], ['Collected', 'var(--chart-2)']].map(([name, color]) => (
              <span key={name} className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: color }} />{name}</span>
            ))}
          </div>
          <div className="h-64" role="img" aria-label={`Invoiced and collected amounts for the last ${range} months`}>
            <ResponsiveContainer>
              <BarChart data={rows} barGap={2} maxBarSize={26}>
                <CartesianGrid vertical={false} stroke="var(--color-line)" />
                <XAxis dataKey="month" tickLine={false} axisLine={{ stroke: 'var(--color-line)' }} fontSize={12} stroke="var(--fd-text-muted)" />
                <YAxis tickFormatter={compact} tickCount={4} tickLine={false} axisLine={false} fontSize={12} width={44} stroke="var(--fd-text-muted)" />
                <Tooltip cursor={{ fill: 'var(--color-hover)' }} contentStyle={{ background: 'var(--fd-surface)', border: '1px solid var(--color-line)', borderRadius: 6 }} itemStyle={{ color: 'var(--fd-text)' }} formatter={(v) => formatMoney(String(v), money.currency)} />
                <Bar dataKey="Invoiced" fill="var(--chart-1)" radius={[3, 3, 0, 0]} isAnimationActive={false} />
                <Bar dataKey="Collected" fill="var(--chart-2)" radius={[3, 3, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </>
      )}
    </section>
  );
}

function PaymentStatus({ money }: { money: MoneySection }) {
  const total = STATES.reduce((sum, s) => sum + money.states[s.key], 0);
  return (
    <section className="self-start rounded-lg bg-subtle p-5">
      <h2 className="font-semibold">Payment status</h2>
      {total === 0 ? (
        <p className="mt-3 text-sm text-muted">No approved invoices yet.</p>
      ) : (
        <>
          <p className="mb-3 text-sm text-muted">{total} approved {total === 1 ? 'invoice' : 'invoices'}</p>
          <div aria-hidden className="flex h-3 gap-0.5 overflow-hidden rounded-sm">
            {STATES.filter((s) => money.states[s.key]).map((s) => (
              <span key={s.key} className={s.color} style={{ flexGrow: money.states[s.key] }} />
            ))}
          </div>
          <ul className="mt-4 text-sm">
            {STATES.map((s) => (
              <li key={s.key} className="flex items-center gap-2 border-b border-line py-2 last:border-0">
                <span aria-hidden className={`size-2.5 rounded-sm ${s.color}`} />
                <span className="flex-1">{s.label}</span>
                <span className="font-semibold tabular-nums">{money.states[s.key]}</span>
                <span className="w-11 text-right text-muted tabular-nums">{Math.round((money.states[s.key] / total) * 100)}%</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function RecentInvoices() {
  const { can } = useAuth();
  const list = useQuery({
    queryKey: ['documents', 'recent-invoices'],
    queryFn: () => unwrap(api.GET('/api/v1/documents', { params: { query: { doc_type: 'invoice', page_size: 7 } } })),
    refetchOnMount: 'always',
  });
  const items = list.data?.items ?? [];
  return (
    <section aria-labelledby="recent-invoices" className={`${panel} min-w-0`}>
      <div className="flex items-center justify-between gap-3 px-5 pt-4 pb-2">
        <h2 id="recent-invoices" className="font-semibold">Recent invoices</h2>
        <Link to="/invoices" className={textLink}>All invoices</Link>
      </div>
      <div className="px-2 pb-2">
        <ErrorNote error={list.error} />
        {list.isPending && <Skeleton rows={4} />}
        {list.data && !items.length && (
          <p className="px-3 py-8 text-center text-sm text-muted">
            No invoices yet.{' '}
            {can('documents.manage') && <Link to="/invoices/new" className={textLink}>Create the first one</Link>}
          </p>
        )}
        {items.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-[13px] text-muted">
                  <Th>Invoice</Th><Th wide>Issued</Th><Th wide>Due</Th><th className="px-3 py-2 font-semibold max-sm:hidden">Status</th><Th right>Amount</Th>
                </tr>
              </thead>
              <tbody>
                {items.map((i) => (
                  <tr key={i.id} className="border-b border-line last:border-0">
                    <td className="px-3 py-2.5">
                      <Link to={`/documents/${i.id}`} className="font-semibold whitespace-nowrap hover:underline">{i.number ?? 'Draft'}</Link>
                      <span className="block text-muted">{i.party_name}</span>
                      <span className="sm:hidden"><StatusBadge status={i.status} /></span>
                    </td>
                    <td className="px-3 whitespace-nowrap max-xl:hidden">{day(i.issue_date)}</td>
                    <td className="px-3 whitespace-nowrap max-xl:hidden">{i.due_date ? day(i.due_date) : '—'}</td>
                    <td className="px-3 max-sm:hidden"><StatusBadge status={i.status} /></td>
                    <td className="px-3 text-right font-semibold whitespace-nowrap tabular-nums">{formatMoney(i.total, i.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}

const Th = ({ children, wide, right }: { children: ReactNode; wide?: boolean; right?: boolean }) => (
  <th className={`px-3 py-2 font-semibold ${wide ? 'max-xl:hidden' : ''} ${right ? 'text-right' : ''}`}>{children}</th>
);

function Activity({ items }: { items: NonNullable<Dashboard['activity']> }) {
  return (
    <section>
      <h2 className="mb-3 font-semibold">Recent activity</h2>
      {!items.length && <p className="text-sm text-muted">Nothing yet. Create a document to get started.</p>}
      <ol className="ml-1 border-l border-line text-sm">
        {items.map((a, i) => (
          <li key={i} className="relative pb-4 pl-4 last:pb-0">
            <span aria-hidden className="absolute top-1.5 -left-[5px] size-[9px] rounded-full border-2 border-primary bg-surface" />
            <p>
              <Link className="font-semibold hover:underline" to={`/documents/${a.document_id}`}>{a.title}</Link> {a.action.replaceAll('_', ' ')}
            </p>
            <p className="text-[13px] text-muted">
              {a.actor_name ?? 'System'} · {new Date(a.created_at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
            </p>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Automations({ runs }: { runs: NonNullable<Dashboard['automation']> }) {
  return (
    <section>
      <h2 className="mb-2 font-semibold">Automations, last 30 days</h2>
      <dl className="grid grid-cols-4 border-y border-line py-2 text-sm">
        {([['Succeeded', runs.succeeded], ['Failed', runs.failed], ['Skipped', runs.skipped], ['Waiting', runs.pending]] as const).map(([k, v]) => (
          <div key={k}>
            <dt className="text-[13px] text-muted">{k}</dt>
            <dd className={`font-bold tabular-nums ${k === 'Failed' && v ? 'text-danger' : ''}`}>{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** Shown to administrators until the basics are in place: what is left, on one line. */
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
  const left = steps.filter((s) => !s.done);
  if (!left.length) return null;
  return (
    <section className="mb-5 flex flex-wrap items-baseline gap-x-5 gap-y-1 border-l-4 border-mustard bg-subtle px-4 py-3 text-sm">
      <h2 className="font-semibold">
        Finish setting up <span className="font-normal text-muted">({steps.length - left.length} of {steps.length} done)</span>
      </h2>
      <ul className="contents">
        {left.map((s) => (
          <li key={s.label}><Link to={s.to} className="underline">{s.label}</Link></li>
        ))}
      </ul>
    </section>
  );
}
