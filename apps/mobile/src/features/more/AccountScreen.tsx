import { unwrap } from '@flowdocs/api-client';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert } from 'react-native';

import { Button, Card, ErrorText, Field, Label, Screen } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';

/** App stores require that people can delete their account from inside the app. */
export function AccountScreen() {
  const { user, signOut } = useAuth();
  const [password, setPassword] = useState('');
  const [companyName, setCompanyName] = useState('');
  const isAdmin = user?.roles.some((r) => r.name === 'Company Admin') ?? false;

  const remove = useMutation({
    mutationFn: () => unwrap(api.POST('/api/v1/auth/account/delete', { body: { password } })),
    onSuccess: signOut,
  });
  const close = useMutation({
    mutationFn: () =>
      unwrap(api.POST('/api/v1/company/close', { body: { password, company_name: companyName } })),
    onSuccess: signOut,
  });
  const confirm = (title: string, message: string, action: () => void) =>
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel' },
      { text: title, style: 'destructive', onPress: action },
    ]);

  return (
    <Screen>
      <Card>
        <Label bold>Delete my account</Label>
        <Label muted>
          Removes your name, email address and sign-in. Records you created stay with the company.
        </Label>
        <Field label="Your password" value={password} onChangeText={setPassword} secureTextEntry />
        <ErrorText error={remove.error} />
        <Button
          title="Delete my account"
          quiet
          busy={remove.isPending}
          onPress={() => confirm('Delete account', 'This cannot be undone.', () => remove.mutate())}
        />
      </Card>
      {isAdmin && (
        <Card>
          <Label bold>Close this company</Label>
          <Label muted>
            Everyone is signed out. After a waiting period all records and files are deleted. Enter
            your password above and the company name below.
          </Label>
          <Field label="Company name" value={companyName} onChangeText={setCompanyName} />
          <ErrorText error={close.error} />
          <Button
            title="Close the company"
            quiet
            busy={close.isPending}
            onPress={() =>
              confirm('Close company', 'All records will be deleted.', () => close.mutate())
            }
          />
        </Card>
      )}
    </Screen>
  );
}
