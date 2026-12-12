import { DOC_TYPES, formatMoney, unwrap } from '@flowdocs/api-client';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { Pressable } from 'react-native';

import { Button, Card, ErrorText, Label, Screen } from '../../components/ui';
import { api } from '../../lib/api';

export function ApprovalsScreen() {
  const waiting = useQuery({
    queryKey: ['documents', 'pending'],
    queryFn: () =>
      unwrap(
        api.GET('/api/v1/documents', {
          params: { query: { status: 'pending_approval', page_size: 100 } },
        }),
      ),
    refetchInterval: 30_000,
  });
  return (
    <Screen>
      <ErrorText error={waiting.error} />
      {waiting.isPending && <Label muted>Loading…</Label>}
      {waiting.data?.items.length === 0 && <Label muted>Nothing is waiting for approval.</Label>}
      {waiting.data?.items.map((d) => (
        <Pressable
          key={d.id}
          accessibilityRole="button"
          onPress={() => router.push({ pathname: '/documents/[id]', params: { id: d.id } })}
        >
          <Card>
            <Label bold>
              {DOC_TYPES[d.doc_type].one} · {d.party_name}
            </Label>
            <Label>{formatMoney(d.total, d.currency)}</Label>
          </Card>
        </Pressable>
      ))}
      <Button quiet title="Refresh" onPress={() => void waiting.refetch()} />
    </Screen>
  );
}
