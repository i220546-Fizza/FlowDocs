import { Stack } from 'expo-router';

import { useTheme } from '../../../lib/theme';

export default function DocumentsLayout() {
  const theme = useTheme();
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: theme.sidebar },
        headerTintColor: theme.onSidebar,
        contentStyle: { backgroundColor: theme.background },
      }}
    >
      <Stack.Screen name="index" options={{ title: 'Documents' }} />
      <Stack.Screen name="[id]" options={{ title: 'Document' }} />
      <Stack.Screen name="edit" options={{ title: 'Edit draft' }} />
    </Stack>
  );
}
