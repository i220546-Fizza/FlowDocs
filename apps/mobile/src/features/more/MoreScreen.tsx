import { Link } from 'expo-router';

import { Button, Card, Label, Screen } from '../../components/ui';
import { useAuth } from '../../lib/auth';

export function MoreScreen() {
  const { user, can, signOut } = useAuth();
  return (
    <Screen>
      {(user?.access === 'lapsed' || user?.access === 'suspended') && (
        // No prices or payment links here: app stores do not allow them.
        <Card>
          <Label bold>This account is read-only.</Label>
          <Label muted>Ask your Company Admin about it.</Label>
        </Card>
      )}
      <Card>
        <Label bold>{user?.name}</Label>
        <Label muted>{user?.email}</Label>
      </Card>
      <Card>
        <Link href="/more/notifications">
          <Label>Notifications</Label>
        </Link>
        {can('incoming.view') && (
          <Link href="/more/scan">
            <Label>Scan documents</Label>
          </Link>
        )}
        {can('payments.view') && (
          <Link href="/more/payments">
            <Label>Payments</Label>
          </Link>
        )}
        {can('workflows.view') && (
          <Link href="/more/workflows">
            <Label>Automations</Label>
          </Link>
        )}
        {can('parties.view') && (
          <>
            <Link href="/more/customers">
              <Label>Customers</Label>
            </Link>
            <Link href="/more/vendors">
              <Label>Vendors</Label>
            </Link>
          </>
        )}
        <Link href="/more/company">
          <Label>Company profile</Label>
        </Link>
        {can('users.view') && (
          <Link href="/more/users">
            <Label>Users and roles</Label>
          </Link>
        )}
        <Link href="/more/account">
          <Label>My account</Label>
        </Link>
        <Link href="/more/devices">
          <Label>Signed-in devices</Label>
        </Link>
      </Card>
      <Button title="Sign out" quiet onPress={() => void signOut()} />
    </Screen>
  );
}
