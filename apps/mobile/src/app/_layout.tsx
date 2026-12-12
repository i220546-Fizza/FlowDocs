import { unwrap } from '@flowdocs/api-client';
import { QueryClient, useQuery } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import Constants from 'expo-constants';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { Button, Label, Screen } from '../components/ui';
import { authApi } from '../lib/api';
import { AuthProvider, useAuth } from '../lib/auth';
import { KEEP_MS, persister } from '../lib/offline';
import { useTheme } from '../lib/theme';
import { isOlder } from '../lib/version';

function Navigator() {
  const theme = useTheme();
  const { status, offline, retry } = useAuth();
  // A failed check never blocks the app; only a clear answer from the server does.
  const config = useQuery({
    queryKey: ['app-config'],
    queryFn: () => unwrap(authApi.GET('/api/v1/app-config')),
  });
  const minimum = config.data?.min_mobile_version;

  if (minimum && isOlder(Constants.expoConfig?.version ?? minimum, minimum)) {
    return (
      <Screen>
        <Label bold>Please update FlowDocs</Label>
        <Label>This version is too old to work with the service. Update it from the app store.</Label>
      </Screen>
    );
  }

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
    <>
      {offline && (
        <View style={{ backgroundColor: theme.surface, paddingTop: 44, paddingHorizontal: 16 }}>
          <Label muted>Offline. Showing saved information.</Label>
        </View>
      )}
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
    </>
  );
}

export default function RootLayout() {
  const [queries] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { retry: 1, staleTime: 15_000, gcTime: KEEP_MS } },
      }),
  );
  return (
    <PersistQueryClientProvider
      client={queries}
      persistOptions={{ persister, maxAge: KEEP_MS, buster: Constants.expoConfig?.version }}
    >
      <AuthProvider>
        <StatusBar style="light" />
        <Navigator />
      </AuthProvider>
    </PersistQueryClientProvider>
  );
}
