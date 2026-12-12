import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

import { useTheme } from '../lib/theme';

export default function RootLayout() {
  const theme = useTheme();
  return (
    <>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: theme.sidebar },
          headerTintColor: theme.onSidebar,
          contentStyle: { backgroundColor: theme.background },
        }}
      />
    </>
  );
}
