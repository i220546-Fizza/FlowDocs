import { INCOMING_KINDS, INCOMING_STATUS, unwrap } from '@flowdocs/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable } from 'react-native';

import { Button, Card, ErrorText, Label, Screen } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { uploadIncoming, type Picked } from './upload';

export function ScanScreen() {
  const manage = useAuth().can('incoming.manage');
  const queries = useQueryClient();
  const [problem, setProblem] = useState<Error | null>(null);
  const list = useQuery({
    queryKey: ['incoming'],
    queryFn: () => unwrap(api.GET('/api/v1/incoming')),
    refetchInterval: (query) =>
      query.state.data?.items.some((i) => i.status === 'processing') ? 3000 : 30_000,
  });
  const upload = useMutation({
    mutationFn: uploadIncoming,
    onSuccess: async (row) => {
      await queries.invalidateQueries({ queryKey: ['incoming'] });
      router.push({ pathname: '/more/scan/[id]', params: { id: row.id } });
    },
  });

  const photo = async (from: 'camera' | 'library') => {
    setProblem(null);
    if (from === 'camera') {
      const { granted } = await ImagePicker.requestCameraPermissionsAsync();
      if (!granted) {
        setProblem(new Error('Allow camera access in your phone settings to scan.'));
        return;
      }
    }
    // Re-encoding at this quality keeps phone photos under the upload limit.
    const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.6 };
    const result =
      from === 'camera'
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);
    const asset = result.assets?.[0];
    if (asset) send({ uri: asset.uri, name: asset.fileName ?? 'scan.jpg', type: asset.mimeType ?? 'image/jpeg' });
  };
  const file = async () => {
    setProblem(null);
    const result = await DocumentPicker.getDocumentAsync({ type: 'application/pdf' });
    const asset = result.assets?.[0];
    if (asset) send({ uri: asset.uri, name: asset.name, type: 'application/pdf' });
  };
  const send = (picked: Picked) => upload.mutate(picked);

  return (
    <Screen>
      {manage && (
        <>
          <Button title="Scan with camera" busy={upload.isPending} onPress={() => void photo('camera')} />
          <Button quiet title="Choose a photo" onPress={() => void photo('library')} />
          <Button quiet title="Choose a PDF" onPress={() => void file()} />
        </>
      )}
      <ErrorText error={problem ?? upload.error ?? list.error} />
      {list.data?.items.length === 0 && <Label muted>Nothing received yet.</Label>}
      {list.data?.items.map((item) => (
        <Pressable
          key={item.id}
          accessibilityRole="button"
          onPress={() => router.push({ pathname: '/more/scan/[id]', params: { id: item.id } })}
        >
          <Card>
            <Label bold>{item.vendor_name ?? item.filename}</Label>
            <Label muted>
              {INCOMING_KINDS[item.kind]} · {INCOMING_STATUS[item.status]}
              {item.total ? ` · ${item.currency ?? ''} ${item.total}` : ''}
            </Label>
          </Card>
        </Pressable>
      ))}
    </Screen>
  );
}
