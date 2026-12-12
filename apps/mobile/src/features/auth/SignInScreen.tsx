import { ApiError, unwrap } from '@flowdocs/api-client';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Platform } from 'react-native';

import { Button, ErrorText, Field, Label, Screen } from '../../components/ui';
import { authApi } from '../../lib/api';
import { useAuth } from '../../lib/auth';

export function SignInScreen() {
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [needsCode, setNeedsCode] = useState(false);

  const login = useMutation({
    mutationFn: () =>
      unwrap(
        authApi.POST('/api/v1/auth/login', {
          body: {
            email: email.trim(),
            password,
            code: code.trim(),
            client: 'mobile',
            device_name: Platform.OS === 'ios' ? 'iPhone or iPad' : 'Android device',
          },
        }),
      ),
    onSuccess: signIn,
    onError: (error) => {
      if (error instanceof ApiError && error.code === 'mfa_required') setNeedsCode(true);
    },
  });
  const forgot = useMutation({
    mutationFn: () =>
      unwrap(authApi.POST('/api/v1/auth/password/forgot', { body: { email: email.trim() } })),
  });

  return (
    <Screen>
      <Label muted>Sign in with your FlowDocs account.</Label>
      <Field
        label="Email"
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        autoComplete="email"
        keyboardType="email-address"
      />
      <Field
        label="Password"
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="current-password"
      />
      {needsCode && (
        <Field
          label="Sign-in code"
          value={code}
          onChangeText={setCode}
          autoCapitalize="none"
          autoComplete="one-time-code"
        />
      )}
      <ErrorText error={login.error ?? forgot.error} />
      {forgot.data && <Label>{forgot.data.detail}</Label>}
      <Button title="Sign in" busy={login.isPending} onPress={() => login.mutate()} />
      <Button title="Forgot password?" quiet busy={forgot.isPending} onPress={() => forgot.mutate()} />
    </Screen>
  );
}
