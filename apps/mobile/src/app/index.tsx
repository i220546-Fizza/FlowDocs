import { spacing } from '@flowdocs/design-tokens';
import { Stack } from 'expo-router';
import { ScrollView } from 'react-native';

import { SystemStatus } from '../features/system/SystemStatus';

export default function Home() {
  return (
    <ScrollView contentContainerStyle={{ padding: spacing.md, alignItems: 'center' }}>
      <Stack.Screen options={{ title: 'FlowDocs' }} />
      <SystemStatus />
    </ScrollView>
  );
}
