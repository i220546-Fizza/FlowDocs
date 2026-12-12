import { unwrap } from '@flowdocs/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api, useAuth } from '../../app/auth';
import { useToast } from '../../components/toast';
import { Badge, Button, Card, DataTable, ErrorNote, PageHeader, Skeleton } from '../../components/ui';

export function AccountPage() {
  const { user } = useAuth();
  const queries = useQueryClient();
  const toast = useToast();
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: () => unwrap(api.GET('/api/v1/auth/sessions')) });
  const revoke = useMutation({
    mutationFn: (id: string) =>
      unwrap(api.DELETE('/api/v1/auth/sessions/{session_id}', { params: { path: { session_id: id } } })),
    onSuccess: () => {
      void queries.invalidateQueries({ queryKey: ['sessions'] });
      toast('That device has been signed out.');
    },
    onError: (error) => toast(error.message, true),
  });
  return (
    <>
      <PageHeader title="My account" description={user?.email} />
      <Card>
        <h2 className="mb-2 font-semibold">Signed-in devices</h2>
        <ErrorNote error={sessions.error} />
        {sessions.isPending && <Skeleton rows={2} />}
        {sessions.data && (
          <DataTable
            rows={sessions.data}
            rowKey={(s) => s.id}
            columns={[
              { header: 'Device', cell: (s) => s.device_name || (s.client === 'web' ? 'Web browser' : 'Mobile app') },
              { header: 'Last active', cell: (s) => new Date(s.last_used_at).toLocaleString() },
              {
                header: '',
                cell: (s) =>
                  s.current ? <Badge tone="good">This device</Badge> : <Button variant="danger" onClick={() => revoke.mutate(s.id)}>Sign out</Button>,
              },
            ]}
          />
        )}
      </Card>
    </>
  );
}
