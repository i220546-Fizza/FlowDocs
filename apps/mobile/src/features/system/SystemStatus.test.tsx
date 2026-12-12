import { fireEvent, render, screen } from '@testing-library/react-native';

import { api } from '../../lib/api';
import { SystemStatus } from './SystemStatus';

jest.mock('../../lib/api', () => ({ api: { GET: jest.fn() } }));
const get = api.GET as jest.Mock;

test('shows which service is down', async () => {
  get.mockResolvedValue({ error: { status: 'unavailable', database: true, queue: false } });
  await render(<SystemStatus />);
  expect(await screen.findByText('Unavailable')).toBeTruthy();
  expect(screen.getByText('Connected')).toBeTruthy();
});

test('reports an unreachable API and recovers on retry', async () => {
  get
    .mockRejectedValueOnce(new TypeError('offline'))
    .mockResolvedValue({ data: { status: 'ok', database: true, queue: true } });
  await render(<SystemStatus />);
  expect(await screen.findByText('Cannot reach the FlowDocs API.')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button'));
  expect(await screen.findAllByText('Connected')).toHaveLength(2);
});
