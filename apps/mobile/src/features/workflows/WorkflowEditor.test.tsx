import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { api } from '../../lib/api';
import { NewWorkflow } from './WorkflowEditor';

jest.mock('../../lib/api', () => ({ api: { GET: jest.fn(), POST: jest.fn() } }));
jest.mock('expo-router', () => ({ router: { back: jest.fn() }, useLocalSearchParams: () => ({}) }));

const ok = { ok: true, status: 200 };

test('a new automation is saved in the shared definition format', async () => {
  (api.GET as jest.Mock).mockResolvedValue({ data: [], response: ok });
  (api.POST as jest.Mock).mockResolvedValue({ data: {}, response: ok });
  await render(
    <QueryClientProvider client={new QueryClient()}>
      <NewWorkflow />
    </QueryClientProvider>,
  );
  await fireEvent.press(screen.getByRole('button', { name: 'Start empty' }));
  await fireEvent.changeText(screen.getByLabelText('Name'), 'Big ones');
  await fireEvent.press(screen.getByRole('button', { name: 'Add amount condition' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Save automation' }));
  await waitFor(() => expect(api.POST).toHaveBeenCalled());
  const [, options] = (api.POST as jest.Mock).mock.calls[0];
  expect(options.body).toEqual({
    name: 'Big ones',
    definition: {
      trigger: { type: 'document.created', doc_type: 'invoice', days: 3 },
      conditions: [{ field: 'total', op: 'gt', value: '100000' }],
      actions: [{ type: 'request_approval', message: '', subject: '', body: '' }],
    },
  });
});
