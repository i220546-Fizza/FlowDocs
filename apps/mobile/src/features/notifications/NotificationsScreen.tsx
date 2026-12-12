import { unwrap } from '@flowdocs/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { Pressable, Switch, View } from 'react-native';

import { Button, Card, ErrorText, Label, Screen } from '../../components/ui';
import { api } from '../../lib/api';

export function NotificationsScreen() {
  const queries = useQueryClient();
  const list = useQuery({
    queryKey: ['notifications'],
    queryFn: () => unwrap(api.GET('/api/v1/notifications')),
    refetchOnMount: 'always',
    refetchInterval: 30_000,
  });
  const preferences = useQuery({
    queryKey: ['preferences'],
    queryFn: () => unwrap(api.GET('/api/v1/notification-preferences')),
  });
  const refresh = () => queries.invalidateQueries({ queryKey: ['notifications'] });
  const readAll = useMutation({
    mutationFn: () => unwrap(api.POST('/api/v1/notifications/read-all')),
    onSuccess: refresh,
  });
  const readOne = useMutation({
    mutationFn: (id: string) =>
      unwrap(
        api.POST('/api/v1/notifications/{notification_id}/read', {
          params: { path: { notification_id: id } },
        }),
      ),
    onSuccess: refresh,
  });
  const setPush = useMutation({
    mutationFn: (v: { kind: string; push: boolean }) =>
      unwrap(
        api.PUT('/api/v1/notification-preferences/{kind}', {
          params: { path: { kind: v.kind } },
          body: { push: v.push },
        }),
      ),
    onSuccess: () => queries.invalidateQueries({ queryKey: ['preferences'] }),
  });

  return (
    <Screen>
      <ErrorText error={list.error ?? readAll.error} />
      {!!list.data?.unread && <Button quiet title="Mark all as read" onPress={() => readAll.mutate()} />}
      {list.data?.items.length === 0 && <Label muted>Nothing yet.</Label>}
      {list.data?.items.map((n) => (
        <Pressable
          key={n.id}
          accessibilityRole="button"
          onPress={() => {
            if (!n.read_at) readOne.mutate(n.id);
            if (n.document_id) {
              router.push({ pathname: '/documents/[id]', params: { id: n.document_id } });
            }
          }}
        >
          <Card>
            <Label bold={!n.read_at}>{n.title}</Label>
            <Label muted>{n.body}</Label>
          </Card>
        </Pressable>
      ))}
      <Card>
        <Label bold>Phone notifications</Label>
        {preferences.data?.map((p) => (
          <View key={p.kind} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Label>{p.label}</Label>
            </View>
            <Switch
              accessibilityLabel={p.label}
              value={p.push}
              onValueChange={(push) => setPush.mutate({ kind: p.kind, push })}
            />
          </View>
        ))}
        <ErrorText error={setPush.error} />
      </Card>
    </Screen>
  );
}
