import { unwrap } from '@flowdocs/api-client';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';

import { api, useAuth } from '../../app/auth';
import { Card, PageHeader } from '../../components/ui';

export function DashboardPage() {
  const { user, can } = useAuth();
  const company = useQuery({
    queryKey: ['company'],
    queryFn: () => unwrap(api.GET('/api/v1/company')),
  });
  const users = useQuery({
    queryKey: ['users'],
    queryFn: () => unwrap(api.GET('/api/v1/users')),
    enabled: can('users.view'),
  });
  const customers = useQuery({
    queryKey: ['customers', 'count'],
    queryFn: () => unwrap(api.GET('/api/v1/customers', { params: { query: { page_size: 1 } } })),
    enabled: can('parties.view'),
  });
  const invoices = useQuery({
    queryKey: ['documents', 'invoice-count'],
    queryFn: () => unwrap(api.GET('/api/v1/documents', { params: { query: { doc_type: 'invoice', page_size: 1 } } })),
    enabled: can('documents.view'),
  });
  const steps = [
    { label: 'Add your tax number', done: !!company.data?.tax_number, to: '/settings/company' },
    { label: 'Add your business address', done: !!company.data?.address, to: '/settings/company' },
    ...(can('users.manage')
      ? [{ label: 'Invite a colleague', done: (users.data?.length ?? 0) > 1, to: '/settings/users' }]
      : []),
    ...(can('parties.manage')
      ? [{ label: 'Add a customer', done: (customers.data?.total ?? 0) > 0, to: '/customers' }]
      : []),
    ...(can('documents.manage')
      ? [{ label: 'Create your first invoice', done: (invoices.data?.total ?? 0) > 0, to: '/invoices/new' }]
      : []),
  ];
  return (
    <>
      <PageHeader title={`Welcome, ${user?.name.split(' ')[0]}`} description="Here is what is set up so far." />
      {can('company.manage') && company.data && (
        <Card className="max-w-xl">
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
      )}
    </>
  );
}
