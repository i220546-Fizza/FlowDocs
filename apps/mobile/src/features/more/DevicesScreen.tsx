import { unwrap } from '@flowdocs/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { Button, Card, ErrorText, Label, Screen } from '../../components/ui';
import { api } from '../../lib/api';

export function DevicesScreen() {
  const queries = useQueryClient();
  const sessions = useQuery({
    queryKey: ['sessions'],
    queryFn: () => unwrap(api.GET('/api/v1/auth/sessions')),
  });
  const revoke = useMutation({
    mutationFn: (id: string) =>
      unwrap(
        api.DELETE('/api/v1/auth/sessions/{session_id}', { params: { path: { session_id: id } } }),
      ),
    onSuccess: () => queries.invalidateQueries({ queryKey: ['sessions'] }),
  });
  return (
    <Screen>
      <ErrorText error={sessions.error ?? revoke.error} />
      {sessions.isPending && <Label muted>Loading…</Label>}
      {sessions.data?.map((s) => (
        <Card key={s.id}>
          <Label bold>{s.device_name || (s.client === 'web' ? 'Web browser' : 'Mobile app')}</Label>
          <Label muted>Last active {new Date(s.last_used_at).toLocaleString()}</Label>
          {s.current ? (
            <Label muted>This device</Label>
          ) : (
            <Button quiet title="Sign out this device" onPress={() => revoke.mutate(s.id)} />
          )}
        </Card>
      ))}
    </Screen>
  );
}
