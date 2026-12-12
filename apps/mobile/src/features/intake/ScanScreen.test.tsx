import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as DocumentPicker from 'expo-document-picker';

import { api } from '../../lib/api';
import { ScanScreen } from './ScanScreen';

jest.mock('../../lib/api', () => ({ api: { GET: jest.fn(), POST: jest.fn() } }));
jest.mock('../../lib/auth', () => ({ useAuth: () => ({ can: () => true }) }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
jest.mock('expo-image-picker', () => ({}));

const ok = { ok: true, status: 200 };

test('a chosen PDF is uploaded as a form', async () => {
  (api.GET as jest.Mock).mockResolvedValue({ data: { items: [], total: 0 }, response: ok });
  (api.POST as jest.Mock).mockResolvedValue({ data: { id: 'x' }, response: ok });
  (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValue({
    assets: [{ uri: 'file:///bill.pdf', name: 'bill.pdf' }],
  });
  await render(
    <QueryClientProvider client={new QueryClient()}>
      <ScanScreen />
    </QueryClientProvider>,
  );
  await fireEvent.press(screen.getByRole('button', { name: 'Choose a PDF' }));
  await waitFor(() => expect(api.POST).toHaveBeenCalled());
  const [path, options] = (api.POST as jest.Mock).mock.calls[0];
  expect(path).toBe('/api/v1/incoming');
  expect(options.body).toBeInstanceOf(FormData);
});
