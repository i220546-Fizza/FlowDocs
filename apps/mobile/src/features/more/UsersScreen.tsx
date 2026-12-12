import { unwrap, type UserOut } from '@flowdocs/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { Button, Card, ErrorText, Field, Label, Screen } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';

export function UsersScreen() {
  const { can, user: self } = useAuth();
  const manage = can('users.manage');
  const queries = useQueryClient();
  const users = useQuery({ queryKey: ['users'], queryFn: () => unwrap(api.GET('/api/v1/users')) });
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => unwrap(api.GET('/api/v1/roles')) });
  const [email, setEmail] = useState('');
  const [roleId, setRoleId] = useState<string>();

  const invite = useMutation({
    mutationFn: () =>
      unwrap(api.POST('/api/v1/invitations', { body: { email: email.trim(), role_id: roleId! } })),
    onSuccess: () => setEmail(''),
  });
  const setActive = useMutation({
    mutationFn: (user: UserOut) =>
      unwrap(
        api.PATCH('/api/v1/users/{user_id}', {
          params: { path: { user_id: user.id } },
          body: { is_active: !user.is_active },
        }),
      ),
    onSuccess: () => queries.invalidateQueries({ queryKey: ['users'] }),
  });

  return (
    <Screen>
      <ErrorText error={users.error ?? setActive.error} />
      {users.isPending && <Label muted>Loading…</Label>}
      {users.data?.map((u) => (
        <Card key={u.id}>
          <Label bold>{u.name}</Label>
          <Label muted>{u.email}</Label>
          <Label muted>
            {u.roles.map((r) => r.name).join(', ')} · {u.is_active ? 'Active' : 'Disabled'}
          </Label>
          {manage && u.id !== self?.id && (
            <Button
              quiet
              title={u.is_active ? `Disable ${u.name}` : `Enable ${u.name}`}
              onPress={() => setActive.mutate(u)}
            />
          )}
        </Card>
      ))}
      {manage && (
        <Card>
          <Label bold>Invite a colleague</Label>
          <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" />
          {roles.data?.map((r) => (
            <Button
              key={r.id}
              quiet={r.id !== roleId}
              title={r.name}
              onPress={() => setRoleId(r.id)}
            />
          ))}
          <ErrorText error={invite.error} />
          {invite.isSuccess && <Label>Invitation sent.</Label>}
          <Button
            title="Send invitation"
            busy={invite.isPending}
            onPress={() => roleId && email.trim() && invite.mutate()}
          />
        </Card>
      )}
    </Screen>
  );
}
