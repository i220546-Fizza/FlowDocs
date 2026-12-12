import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { ActivityIndicator } from 'react-native';

import { Button, Label, Screen } from '../components/ui';
import { AuthProvider, useAuth } from '../lib/auth';
import { useTheme } from '../lib/theme';

function Navigator() {
  const theme = useTheme();
  const { status, retry } = useAuth();

  if (status === 'loading') return <ActivityIndicator style={{ flex: 1 }} color={theme.primary} />;
  if (status === 'offline') {
    return (
      <Screen>
        <Label>Cannot reach FlowDocs. You are still signed in.</Label>
        <Button title="Try again" onPress={() => void retry()} />
      </Screen>
    );
  }
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: theme.sidebar },
        headerTintColor: theme.onSidebar,
        contentStyle: { backgroundColor: theme.background },
      }}
    >
      <Stack.Protected guard={status === 'signedIn'}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      </Stack.Protected>
      <Stack.Protected guard={status === 'signedOut'}>
        <Stack.Screen name="sign-in" options={{ title: 'FlowDocs' }} />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  const [queries] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 15_000 } } }),
  );
  return (
    <QueryClientProvider client={queries}>
      <AuthProvider>
        <StatusBar style="light" />
        <Navigator />
      </AuthProvider>
    </QueryClientProvider>
  );
}
