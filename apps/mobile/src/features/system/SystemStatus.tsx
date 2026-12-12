import { getReadiness, type Readiness } from '@flowdocs/api-client';
import { radius, spacing } from '@flowdocs/design-tokens';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { api } from '../../lib/api';
import { useTheme } from '../../lib/theme';

type State = { kind: 'loading' } | { kind: 'error' } | { kind: 'done'; data: Readiness };

export function SystemStatus() {
  const theme = useTheme();
  const [state, setState] = useState<State>({ kind: 'loading' });

  const check = useCallback(async () => {
    setState({ kind: 'loading' });
    try {
      setState({ kind: 'done', data: await getReadiness(api) });
    } catch {
      setState({ kind: 'error' });
    }
  }, []);

  useEffect(() => {
    void check();
  }, [check]);

  const row = (label: string, ok: boolean) => (
    <View style={styles.row}>
      <Text style={{ color: theme.text }}>{label}</Text>
      <Text style={{ color: ok ? theme.primary : theme.danger }}>
        {ok ? 'Connected' : 'Unavailable'}
      </Text>
    </View>
  );

  return (
    <View style={[styles.card, { backgroundColor: theme.surface }]}>
      <Text style={[styles.title, { color: theme.text }]}>System status</Text>
      {state.kind === 'loading' && <Text style={{ color: theme.textMuted }}>Checking…</Text>}
      {state.kind === 'error' && (
        <Text style={{ color: theme.danger }}>Cannot reach the FlowDocs API.</Text>
      )}
      {state.kind === 'done' && (
        <>
          {row('Database', state.data.database)}
          {row('Job queue', state.data.queue)}
        </>
      )}
      <Pressable
        accessibilityRole="button"
        disabled={state.kind === 'loading'}
        onPress={() => void check()}
        style={[styles.button, { backgroundColor: theme.primary }]}>
        <Text style={{ color: theme.onPrimary, fontWeight: '600' }}>Check again</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.lg, padding: spacing.lg, gap: spacing.sm, width: '100%', maxWidth: 440 },
  title: { fontSize: 18, fontWeight: '600', marginBottom: spacing.sm },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  button: {
    minHeight: 48,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.md,
  },
});
