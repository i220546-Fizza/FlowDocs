import { unwrap } from '@flowdocs/api-client';
import { File } from 'expo-file-system';

import { api } from '../../lib/api';

export type Picked = { uri: string; name: string; type: string };

/**
 * One file part in the shape Expo's fetch accepts: a name, a type and a way to read the bytes.
 * The React Native `{ uri }` shape is rejected by it.
 */
export function filePart({ uri, name, type }: Picked) {
  const local = new File(uri);
  // The name travels percent-encoded, so keep it to characters that survive unchanged.
  const safe = name.replace(/\s+/g, '-').replace(/[^A-Za-z0-9._()-]/g, '') || 'document';
  return { name: safe, type, bytes: () => local.bytes() };
}

export function uploadIncoming(picked: Picked) {
  const form = new FormData();
  form.append('file', filePart(picked) as unknown as Blob);
  return unwrap(
    api.POST('/api/v1/incoming', { body: form as never, bodySerializer: (body) => body as never }),
  );
}
