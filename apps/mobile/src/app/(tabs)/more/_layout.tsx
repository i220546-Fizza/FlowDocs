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
      <Stack.Screen name="notifications" options={{ title: 'Notifications' }} />
      <Stack.Screen name="workflows/index" options={{ title: 'Automations' }} />
      <Stack.Screen name="workflows/new" options={{ title: 'New automation' }} />
      <Stack.Screen name="workflows/[id]" options={{ title: 'Edit automation' }} />
      <Stack.Screen name="payments" options={{ title: 'Payments' }} />
      <Stack.Screen name="scan/index" options={{ title: 'Scan documents' }} />
      <Stack.Screen name="scan/[id]" options={{ title: 'Check document' }} />
      <Stack.Screen name="customers" options={{ title: 'Customers' }} />
      <Stack.Screen name="vendors" options={{ title: 'Vendors' }} />
      <Stack.Screen name="company" options={{ title: 'Company profile' }} />
      <Stack.Screen name="users" options={{ title: 'Users and roles' }} />
      <Stack.Screen name="account" options={{ title: 'My account' }} />
      <Stack.Screen name="devices" options={{ title: 'Signed-in devices' }} />
    </Stack>
  );
}
