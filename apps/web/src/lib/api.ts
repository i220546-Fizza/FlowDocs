import { createApiClient } from '@flowdocs/api-client';

export const api = createApiClient(import.meta.env.VITE_API_URL ?? 'http://localhost:8000', {
  fetch: (request) => globalThis.fetch(request),
});
