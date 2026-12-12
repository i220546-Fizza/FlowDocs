/**
 * Registers this phone for push notifications. It needs a real device and an EAS project id,
 * so it does nothing in simulators, Expo Go on Android, or before the project is linked.
 */
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { api } from './api';

export async function registerForPush(): Promise<void> {
  try {
    const projectId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined;
    if (!projectId) return;
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'FlowDocs',
        importance: Notifications.AndroidImportance.DEFAULT,
      });
    }
    let { granted } = await Notifications.getPermissionsAsync();
    if (!granted) ({ granted } = await Notifications.requestPermissionsAsync());
    if (!granted) return;
    const token = await Notifications.getExpoPushTokenAsync({ projectId });
    await api.POST('/api/v1/devices', {
      body: { push_token: token.data, platform: Platform.OS === 'ios' ? 'ios' : 'android' },
    });
  } catch {
    // Push is a convenience; the in-app list always works.
  }
}
