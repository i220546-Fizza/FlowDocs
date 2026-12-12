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
      <PushPreferences />
    </>
  );
}

function PushPreferences() {
  const queries = useQueryClient();
  const toast = useToast();
  const preferences = useQuery({ queryKey: ['preferences'], queryFn: () => unwrap(api.GET('/api/v1/notification-preferences')) });
  const set = useMutation({
    mutationFn: (v: { kind: string; push: boolean }) =>
      unwrap(api.PUT('/api/v1/notification-preferences/{kind}', { params: { path: { kind: v.kind } }, body: { push: v.push } })),
    onSuccess: () => void queries.invalidateQueries({ queryKey: ['preferences'] }),
    onError: (error) => toast(error.message, true),
  });
  return (
    <Card className="mt-4">
      <h2 className="mb-1 font-semibold">Phone notifications</h2>
      <p className="mb-2 text-sm text-muted">Everything also appears under the bell.</p>
      <ErrorNote error={preferences.error} />
      {preferences.data?.map((p) => (
        <label key={p.kind} className="flex items-center gap-2 py-1 text-sm">
          <input type="checkbox" checked={p.push} onChange={(e) => set.mutate({ kind: p.kind, push: e.target.checked })} />
          {p.label}
        </label>
      ))}
    </Card>
  );
}
