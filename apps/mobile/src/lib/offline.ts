/**
 * What the phone keeps so the app is useful without a network: the last data seen, who is signed
 * in and unsent drafts. All of it is removed on sign-out.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Me } from '@flowdocs/api-client';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';

const PREFIX = 'flowdocs:';
export const KEEP_MS = 7 * 24 * 60 * 60 * 1000;

export const persister = createAsyncStoragePersister({
  storage: AsyncStorage,
  key: `${PREFIX}cache`,
});

async function read<T>(key: string): Promise<T | null> {
  try {
    const value = await AsyncStorage.getItem(PREFIX + key);
    return value ? (JSON.parse(value) as T) : null;
  } catch {
    return null;
  }
}

const write = (key: string, value: unknown) =>
  AsyncStorage.setItem(PREFIX + key, JSON.stringify(value)).catch(() => {});

export const savedUser = () => read<Me>('user');
export const saveUser = (user: Me) => write('user', user);

export const readDraft = <T>(userId: string, type: string) => read<T>(`draft:${userId}:${type}`);
export const saveDraft = (userId: string, type: string, draft: unknown) =>
  write(`draft:${userId}:${type}`, draft);
export const removeDraft = (userId: string, type: string) =>
  AsyncStorage.removeItem(`${PREFIX}draft:${userId}:${type}`).catch(() => {});

export async function wipeOffline() {
  try {
    const keys = await AsyncStorage.getAllKeys();
    await AsyncStorage.multiRemove(keys.filter((k) => k.startsWith(PREFIX)));
  } catch {
    // Nothing more can be done if the phone's storage is unavailable.
  }
}
