import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { authApi } from '../../lib/api';
import { SignInScreen } from './SignInScreen';

const mockSignIn = jest.fn();
jest.mock('../../lib/api', () => ({ authApi: { POST: jest.fn() } }));
jest.mock('../../lib/auth', () => ({ useAuth: () => ({ signIn: mockSignIn }) }));
const post = authApi.POST as jest.Mock;

async function submit() {
  await render(
    <QueryClientProvider client={new QueryClient()}>
      <SignInScreen />
    </QueryClientProvider>,
  );
  await fireEvent.changeText(screen.getByLabelText('Email'), ' a@example.com ');
  await fireEvent.changeText(screen.getByLabelText('Password'), 'correct-horse-battery');
  await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
}

test('signs in as a mobile client', async () => {
  post.mockResolvedValue({ data: { access_token: 'x' }, response: { ok: true, status: 200 } });
  await submit();
  await waitFor(() => expect(mockSignIn).toHaveBeenCalled());
  expect(post.mock.calls[0][1].body).toMatchObject({ email: 'a@example.com', client: 'mobile' });
});

test('shows the server message when sign-in fails', async () => {
  post.mockResolvedValue({
    error: { detail: 'Email or password is incorrect.' },
    response: { ok: false, status: 401 },
  });
  await submit();
  expect(await screen.findByText('Email or password is incorrect.')).toBeTruthy();
});
