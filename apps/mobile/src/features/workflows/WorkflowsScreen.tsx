import { ACTIONS, DOC_TYPES, describeTrigger, unwrap } from '@flowdocs/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { Switch, View } from 'react-native';

import { Button, Card, ErrorText, Label, Screen } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';

const RUN = { pending: 'Waiting', succeeded: 'Done', skipped: 'Skipped', failed: 'Failed' } as const;

export function WorkflowsScreen() {
  const manage = useAuth().can('workflows.manage');
  const queries = useQueryClient();
  const workflows = useQuery({
    queryKey: ['workflows'],
    queryFn: () => unwrap(api.GET('/api/v1/workflows')),
  });
  const runs = useQuery({
    queryKey: ['workflow-runs'],
    queryFn: () => unwrap(api.GET('/api/v1/workflows/executions')),
    refetchInterval: 10_000,
  });
  const toggle = useMutation({
    mutationFn: (v: { id: string; enabled: boolean }) =>
      unwrap(
        api.POST('/api/v1/workflows/{workflow_id}/enabled', {
          params: { path: { workflow_id: v.id } },
          body: { enabled: v.enabled },
        }),
      ),
    onSuccess: () => queries.invalidateQueries({ queryKey: ['workflows'] }),
  });
  const retry = useMutation({
    mutationFn: (id: string) =>
      unwrap(
        api.POST('/api/v1/workflows/executions/{execution_id}/retry', {
          params: { path: { execution_id: id } },
        }),
      ),
    onSuccess: () => queries.invalidateQueries({ queryKey: ['workflow-runs'] }),
  });

  return (
    <Screen>
      <ErrorText error={workflows.error ?? runs.error ?? toggle.error ?? retry.error} />
      {manage && <Button title="New automation" onPress={() => router.push('/more/workflows/new')} />}
      {workflows.data?.length === 0 && <Label muted>No automations yet.</Label>}
      {workflows.data?.map((w) => (
        <Card key={w.id}>
          <View style={{ flexDirection: 'row', gap: 8, justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}>
              <Label bold>{w.name}</Label>
              <Label muted>
                {describeTrigger(w.definition.trigger)} →{' '}
                {w.definition.actions.map((a) => ACTIONS[a.type]).join(', then ')}
              </Label>
            </View>
            <Switch
              accessibilityLabel={`${w.name} enabled`}
              value={w.enabled}
              disabled={!manage || toggle.isPending}
              onValueChange={(enabled) => toggle.mutate({ id: w.id, enabled })}
            />
          </View>
          {manage && (
            <Button
              quiet
              title="Edit"
              onPress={() => router.push({ pathname: '/more/workflows/[id]', params: { id: w.id } })}
            />
          )}
        </Card>
      ))}
      <Label bold>Run history</Label>
      {runs.data?.items.length === 0 && <Label muted>Nothing has run yet.</Label>}
      {runs.data?.items.map((r) => (
        <Card key={r.id}>
          <Label bold>
            {RUN[r.status]} · {r.workflow_name}
          </Label>
          <Label muted>
            {r.filename ??
              `${DOC_TYPES[r.doc_type as keyof typeof DOC_TYPES].one} ${r.document_number ?? '(draft)'}`}
          </Label>
          <Label muted>{r.steps.map((s) => s.detail).join(' ') || r.detail}</Label>
          {manage && r.status === 'failed' && (
            <Button quiet title="Retry" onPress={() => retry.mutate(r.id)} />
          )}
        </Card>
      ))}
    </Screen>
  );
}
