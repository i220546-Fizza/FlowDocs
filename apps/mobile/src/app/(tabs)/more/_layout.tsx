import { Stack } from 'expo-router';

import { useTheme } from '../../../lib/theme';

export default function MoreLayout() {
  const theme = useTheme();
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: theme.sidebar },
        headerTintColor: theme.onSidebar,
        contentStyle: { backgroundColor: theme.background },
      }}
    >
      <Stack.Screen name="index" options={{ title: 'More' }} />
      <Stack.Screen name="company" options={{ title: 'Company profile' }} />
      <Stack.Screen name="users" options={{ title: 'Users and roles' }} />
      <Stack.Screen name="devices" options={{ title: 'Signed-in devices' }} />
    </Stack>
  );
}
