import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';

import { api } from '../../lib/api';
import { AccountScreen } from './AccountScreen';

jest.mock('../../lib/api', () => ({ api: { POST: jest.fn() } }));
const mockSignOut = jest.fn();
jest.mock('../../lib/auth', () => ({
  useAuth: () => ({ user: { roles: [{ name: 'Employee' }] }, signOut: mockSignOut }),
}));

test('deleting the account asks first, then signs out', async () => {
  (api.POST as jest.Mock).mockResolvedValue({ response: { ok: true, status: 204 } });
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await render(
    <QueryClientProvider client={new QueryClient()}>
      <AccountScreen />
    </QueryClientProvider>,
  );
  expect(screen.queryByRole('button', { name: 'Close the company' })).toBeNull();
  await fireEvent.changeText(screen.getByLabelText('Your password'), 'secret-password');
  await fireEvent.press(screen.getByRole('button', { name: 'Delete my account' }));
  expect(api.POST).not.toHaveBeenCalled();

  alert.mock.calls[0]![2]![1]!.onPress!();
  await waitFor(() => expect(mockSignOut).toHaveBeenCalled());
  expect(api.POST).toHaveBeenCalledWith('/api/v1/auth/account/delete', {
    body: { password: 'secret-password' },
  });
});
