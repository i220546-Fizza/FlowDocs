import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { api } from '../../lib/api';
import { CreateScreen } from './DocumentForm';

jest.mock('../../lib/api', () => ({ api: { GET: jest.fn(), POST: jest.fn() } }));
jest.mock('../../lib/auth', () => {
  const value = { can: () => true, user: { id: 'u1' } };
  return { useAuth: () => value };
});
jest.mock('expo-router', () => ({ router: { push: jest.fn() }, useLocalSearchParams: () => ({}) }));

const ok = { ok: true, status: 200 };

test('saves a draft for the chosen customer with a retry-safe key', async () => {
  (api.GET as jest.Mock).mockResolvedValue({
    data: { items: [{ id: 'c1', name: 'Bright Foods' }], total: 1 },
    response: ok,
  });
  (api.POST as jest.Mock).mockResolvedValue({ data: { id: 'd1' }, response: ok });
  await render(
    <QueryClientProvider client={new QueryClient()}>
      <CreateScreen />
    </QueryClientProvider>,
  );
  await fireEvent.press(await screen.findByRole('button', { name: 'Bright Foods' }));
  await fireEvent.changeText(screen.getByLabelText('Item 1'), 'Paper');
  await fireEvent.changeText(screen.getByLabelText('Unit price'), '250');
  await fireEvent.press(screen.getByRole('button', { name: 'Save draft' }));

  await waitFor(() => expect(api.POST).toHaveBeenCalled());
  const [path, options] = (api.POST as jest.Mock).mock.calls[0];
  expect(path).toBe('/api/v1/documents');
  expect(options.body).toMatchObject({ doc_type: 'invoice', customer_id: 'c1' });
  expect(options.body.items[0]).toMatchObject({ description: 'Paper', unit_price: '250' });
  expect(options.params.header['idempotency-key']).toBeTruthy();
});

test('an unsent draft survives leaving the screen and keeps its retry key', async () => {
  (api.GET as jest.Mock).mockResolvedValue({
    data: { items: [{ id: 'c1', name: 'Bright Foods' }], total: 1 },
    response: ok,
  });
  (api.POST as jest.Mock).mockReset().mockRejectedValue(new TypeError('offline'));
  const open = () =>
    render(
      <QueryClientProvider client={new QueryClient()}>
        <CreateScreen />
      </QueryClientProvider>,
    );
  const first = await open();
  await fireEvent.press(await screen.findByRole('button', { name: 'Bright Foods' }));
  await fireEvent.changeText(screen.getByLabelText('Item 1'), 'Toner');
  await fireEvent.press(screen.getByRole('button', { name: 'Save draft' }));
  await screen.findByRole('alert');
  await first.unmount();

  await open();
  await waitFor(() => expect(screen.getByDisplayValue('Toner')).toBeTruthy());
  await fireEvent.press(screen.getByRole('button', { name: 'Save draft' }));
  await waitFor(() => expect(api.POST).toHaveBeenCalledTimes(2));
  const keys = (api.POST as jest.Mock).mock.calls.map((c) => c[1].params.header['idempotency-key']);
  expect(keys[0]).toBe(keys[1]);
});
