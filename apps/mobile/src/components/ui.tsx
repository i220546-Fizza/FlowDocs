import { radius, spacing } from '@flowdocs/design-tokens';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';

import { useTheme } from '../lib/theme';

export function Screen({ children }: { children: React.ReactNode }) {
  const theme = useTheme();
  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentContainerStyle={styles.screen}
      keyboardShouldPersistTaps="handled"
      contentInsetAdjustmentBehavior="automatic"
    >
      {children}
    </ScrollView>
  );
}

export function Card({ children }: { children: React.ReactNode }) {
  const theme = useTheme();
  return <View style={[styles.card, { backgroundColor: theme.surface }]}>{children}</View>;
}

export function Label({ children, muted, bold }: { children: React.ReactNode; muted?: boolean; bold?: boolean }) {
  const theme = useTheme();
  return (
    <Text style={{ color: muted ? theme.textMuted : theme.text, fontWeight: bold ? '600' : '400', fontSize: 16 }}>
      {children}
    </Text>
  );
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  const theme = useTheme();
  return (
    <View style={{ gap: spacing.xs }}>
      <Label bold>{label}</Label>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={theme.textMuted}
        {...props}
        style={[styles.input, { color: theme.text, borderColor: theme.textMuted, backgroundColor: theme.surface }]}
      />
    </View>
  );
}

export function Button({
  title,
  onPress,
  busy,
  quiet,
}: {
  title: string;
  onPress: () => void;
  busy?: boolean;
  quiet?: boolean;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      disabled={busy}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: quiet ? 'transparent' : theme.primary, opacity: pressed || busy ? 0.7 : 1 },
      ]}
    >
      {busy ? (
        <ActivityIndicator color={quiet ? theme.primary : theme.onPrimary} />
      ) : (
        <Text style={{ color: quiet ? theme.primary : theme.onPrimary, fontWeight: '600', fontSize: 16 }}>{title}</Text>
      )}
    </Pressable>
  );
}

export function ErrorText({ error }: { error: unknown }) {
  const theme = useTheme();
  if (!error) return null;
  return (
    <Text accessibilityRole="alert" style={{ color: theme.danger }}>
      {error instanceof Error ? error.message : 'Something went wrong.'}
    </Text>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  chip: { borderWidth: 1, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  screen: { padding: spacing.md, gap: spacing.md },
  card: { borderRadius: radius.md, padding: spacing.md, gap: spacing.sm },
  input: { borderWidth: 1, borderRadius: radius.sm, padding: spacing.sm + 4, fontSize: 16, minHeight: 48 },
  button: { borderRadius: radius.sm, minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.md },
});

/** A row of choices, one of which is selected. */
export function Chips<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly (readonly [T, string])[];
  value: T;
  onChange: (value: T) => void;
}) {
  const theme = useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.chips}>
      {options.map(([key, text]) => (
        <Pressable
          key={key}
          accessibilityRole="radio"
          accessibilityLabel={text}
          accessibilityState={{ checked: key === value }}
          onPress={() => onChange(key)}
          style={[
            styles.chip,
            { borderColor: theme.primary, backgroundColor: key === value ? theme.primary : 'transparent' },
          ]}
        >
          <Text style={{ color: key === value ? theme.onPrimary : theme.text }}>{text}</Text>
        </Pressable>
      ))}
    </View>
  );
}
