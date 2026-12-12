import AsyncStorage from '@react-native-async-storage/async-storage';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';

import { renewTokens } from './api';
import { AuthProvider, useAuth } from './auth';
import { saveUser, savedUser, wipeOffline } from './offline';
import { isOlder } from './version';

jest.mock('./api', () => ({
  renewTokens: jest.fn(),
  revokeAndClear: jest.fn(),
  storeTokens: jest.fn(),
  setSignedOutHandler: jest.fn(),
}));
jest.mock('./push', () => ({ registerForPush: jest.fn() }));

function Probe() {
  const { status, offline, user } = useAuth();
  return <Text>{`${status} ${offline} ${user?.name ?? '-'}`}</Text>;
}

const start = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AuthProvider>
        <Probe />
      </AuthProvider>
    </QueryClientProvider>,
  );

beforeEach(() => AsyncStorage.clear());

test('without a network, a person who was signed in still gets in', async () => {
  await saveUser({ name: 'Sana', permissions: [] } as never);
  (renewTokens as jest.Mock).mockRejectedValue(new Error('no network'));
  await start();
  await waitFor(() => expect(screen.getByText('signedIn true Sana')).toBeTruthy());
});

test('when the server says the session ended, saved data is removed', async () => {
  await saveUser({ name: 'Sana', permissions: [] } as never);
  (renewTokens as jest.Mock).mockResolvedValue(null);
  await start();
  await waitFor(() => expect(screen.getByText('signedOut false -')).toBeTruthy());
  await waitFor(async () => expect(await savedUser()).toBeNull());
});

test('wiping removes only what this app saved', async () => {
  await saveUser({ name: 'Sana' } as never);
  await AsyncStorage.setItem('other', '1');
  await wipeOffline();
  expect(await AsyncStorage.getAllKeys()).toEqual(['other']);
});

test('versions compare by number, not by text', () => {
  expect(isOlder('0.9.0', '0.10.0')).toBe(true);
  expect(isOlder('0.10.0', '0.9.0')).toBe(false);
  expect(isOlder('1.0', '1.0.0')).toBe(false);
});
