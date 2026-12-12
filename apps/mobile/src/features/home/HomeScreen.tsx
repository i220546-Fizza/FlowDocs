import { formatMoney, unwrap } from '@flowdocs/api-client';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { Button, Card, ErrorText, Label, Screen } from '../../components/ui';
import { useTheme } from '../../lib/theme';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';

export function HomeScreen() {
  const { user, can } = useAuth();
  const dashboard = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => unwrap(api.GET('/api/v1/dashboard')),
    enabled: can('documents.view'),
    refetchOnMount: 'always',
  });
  const d = dashboard.data;
  const theme = useTheme();
  const month = d?.money?.months.at(-1);
  const largest = Math.max(
    1,
    ...(d?.money?.months.flatMap((m) => [Number(m.invoiced), Number(m.collected)]) ?? []),
  );

  return (
    <Screen>
      {(user?.access === 'lapsed' || user?.access === 'suspended') && (
        <Card>
          <Label bold>This account is read-only.</Label>
        </Card>
      )}
      <Label bold>Welcome, {user?.name}</Label>
      <Label muted>{user?.company_name}</Label>
      <ErrorText error={dashboard.error} />
      {dashboard.error && <Button title="Try again" quiet onPress={() => void dashboard.refetch()} />}
      {d?.counts && (
        <Card>
          <Label>Invoices: {d.counts.invoices}</Label>
          <Label>Quotations: {d.counts.quotations}</Label>
          <Label bold>Waiting for approval: {d.counts.pending_approvals}</Label>
          {!!d.failed_emails && <Label bold>Failed emails: {d.failed_emails}</Label>}
        </Card>
      )}
      {d?.money && (
        <Card>
          <Label bold>Money</Label>
          {d.money.outstanding.length === 0 && <Label>Nothing outstanding</Label>}
          {d.money.outstanding.map((o) => (
            <Label key={o.currency}>Outstanding: {formatMoney(o.total, o.currency)}</Label>
          ))}
          <Label>Collected this month: {formatMoney(month?.collected ?? '0', d.money.currency)}</Label>
          <Label muted>
            Paid {d.money.states.paid} · Partly {d.money.states.partially_paid} · Unpaid{' '}
            {d.money.states.unpaid} · Overdue {d.money.states.overdue}
          </Label>
          <Label muted>Collected, last six months</Label>
          {d.money.months.slice(-6).map((m) => (
            <View key={m.month} accessible accessibilityLabel={`${m.month.slice(0, 7)}: ${m.collected}`}>
              <Label muted>
                {m.month.slice(0, 7)} · {formatMoney(m.collected, d.money!.currency)}
              </Label>
              <View
                style={{
                  height: 6,
                  borderRadius: 3,
                  backgroundColor: theme.primary,
                  width: `${(Number(m.collected) / largest) * 100}%`,
                }}
              />
            </View>
          ))}
        </Card>
      )}
      {!!d?.activity?.length && (
        <Card>
          <Label bold>Recent activity</Label>
          {d.activity.map((a, i) => (
            <Pressable
              key={i}
              accessibilityRole="button"
              onPress={() => router.push({ pathname: '/documents/[id]', params: { id: a.document_id } })}
            >
              <Label>
                {a.title} {a.action}
              </Label>
              <Label muted>{a.actor_name ?? 'System'}</Label>
            </Pressable>
          ))}
        </Card>
      )}
    </Screen>
  );
}
