import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { api } from '../../lib/api';
import { DocumentScreen } from './DocumentScreen';

jest.mock('../../lib/api', () => ({ api: { GET: jest.fn(), POST: jest.fn() } }));
let mockPermissions: string[] = [];
jest.mock('../../lib/auth', () => ({
  useAuth: () => ({ can: (p: string) => mockPermissions.includes(p) }),
}));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn() },
  useLocalSearchParams: () => ({ id: 'd1' }),
}));

const ok = { ok: true, status: 200 };
const draft = {
  id: 'd1',
  doc_type: 'invoice',
  number: null,
  party_name: 'Bright Foods',
  status: 'draft',
  lifecycle: 'draft',
  version: 3,
  issue_date: '2026-01-01',
  due_date: null,
  currency: 'PKR',
  total: '100.00',
  tax: '0.00',
  items: [],
  converts_to: [],
};

test('someone without approval rights can only submit', async () => {
  mockPermissions = ['documents.manage'];
  (api.GET as jest.Mock).mockResolvedValue({ data: draft, response: ok });
  (api.POST as jest.Mock).mockResolvedValue({ data: draft, response: ok });
  await render(
    <QueryClientProvider client={new QueryClient()}>
      <DocumentScreen />
    </QueryClientProvider>,
  );
  await fireEvent.press(await screen.findByRole('button', { name: 'Submit for approval' }));
  expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
  await waitFor(() => expect(api.POST).toHaveBeenCalled());
  const [path, options] = (api.POST as jest.Mock).mock.calls[0];
  expect(path).toBe('/api/v1/documents/{document_id}/submit');
  expect(options.body).toEqual({ version: 3 });
});
