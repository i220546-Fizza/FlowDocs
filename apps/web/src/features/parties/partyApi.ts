/** Customers and vendors have the same shape, so one object hides which routes are called. */
import { unwrap, type PartyIn } from '@flowdocs/api-client';

import { api } from '../../app/auth';

export type PartyKind = 'customers' | 'vendors';

type ListQuery = { q?: string; archived?: boolean; page?: number; page_size?: number };

export function partyApi(kind: PartyKind) {
  const id = (party_id: string) => ({ params: { path: { party_id } } });
  if (kind === 'customers') {
    return {
      one: 'Customer',
      many: 'Customers',
      list: (query: ListQuery) => unwrap(api.GET('/api/v1/customers', { params: { query } })),
      create: (body: PartyIn) => api.POST('/api/v1/customers', { body }),
      update: (p: string, body: PartyIn) => api.PUT('/api/v1/customers/{party_id}', { ...id(p), body }),
      setArchived: (p: string, value: boolean) =>
        value ? api.POST('/api/v1/customers/{party_id}/archive', id(p)) : api.POST('/api/v1/customers/{party_id}/restore', id(p)),
    };
  }
  return {
    one: 'Vendor',
    many: 'Vendors',
    list: (query: ListQuery) => unwrap(api.GET('/api/v1/vendors', { params: { query } })),
    create: (body: PartyIn) => api.POST('/api/v1/vendors', { body }),
    update: (p: string, body: PartyIn) => api.PUT('/api/v1/vendors/{party_id}', { ...id(p), body }),
    setArchived: (p: string, value: boolean) =>
      value ? api.POST('/api/v1/vendors/{party_id}/archive', id(p)) : api.POST('/api/v1/vendors/{party_id}/restore', id(p)),
  };
}
