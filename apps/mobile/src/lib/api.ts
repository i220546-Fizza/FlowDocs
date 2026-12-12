import { createApiClient } from '@flowdocs/api-client';

export const api = createApiClient(process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:8000', {
  fetch: (request) => globalThis.fetch(request),
});
