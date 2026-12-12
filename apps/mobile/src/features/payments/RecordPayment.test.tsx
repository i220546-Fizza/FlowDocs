import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { api } from '../../lib/api';
import { InvoicePayments } from './RecordPayment';

jest.mock('../../lib/api', () => ({ api: { GET: jest.fn(), POST: jest.fn() } }));
jest.mock('../../lib/auth', () => ({ useAuth: () => ({ can: () => true }) }));

const ok = { ok: true, status: 200 };

test('a payment is sent with an idempotency key against that invoice', async () => {
  (api.GET as jest.Mock).mockResolvedValue({ data: { items: [], total: 0 }, response: ok });
  (api.POST as jest.Mock).mockResolvedValue({ data: {}, response: ok });
  await render(
    <QueryClientProvider client={new QueryClient()}>
      <InvoicePayments invoice={{ id: 'i1', customer_id: 'c1', balance: '500.00', currency: 'PKR' }} />
    </QueryClientProvider>,
  );
  await fireEvent.changeText(screen.getByLabelText(/Amount received/), '200');
  await fireEvent.press(screen.getByRole('button', { name: 'Record payment' }));
  await waitFor(() => expect(api.POST).toHaveBeenCalled());
  const [, options] = (api.POST as jest.Mock).mock.calls[0];
  expect(options.body.allocations).toEqual([{ document_id: 'i1', amount: '200' }]);
  expect(options.params.header['idempotency-key']).toMatch(/^m-/);
});
