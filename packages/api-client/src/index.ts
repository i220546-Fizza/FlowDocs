/** Typed client for the FlowDocs API, used by web and mobile. */
import createClient, { type ClientOptions } from 'openapi-fetch';

import type { components, paths } from './schema';

export type Readiness = components['schemas']['Readiness'];

export function createApiClient(baseUrl: string, options: Omit<ClientOptions, 'baseUrl'> = {}) {
  return createClient<paths>({ ...options, baseUrl });
}

export type ApiClient = ReturnType<typeof createApiClient>;

export class ApiUnreachableError extends Error {}

/** A 503 still carries a readiness body, so it is returned instead of thrown. */
export async function getReadiness(client: ApiClient): Promise<Readiness> {
  const { data, error } = await client.GET('/api/v1/health/ready', {
    signal: AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined,
  });
  const body = data ?? error;
  if (body && typeof body === 'object' && 'database' in body) return body as Readiness;
  throw new ApiUnreachableError('The FlowDocs API did not answer as expected.');
}
