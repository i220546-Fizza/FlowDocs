import { unwrap } from '@flowdocs/api-client';
import { useQuery } from '@tanstack/react-query';

import { Button, Card, ErrorText, Label, Screen } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';

export function HomeScreen() {
  const { user } = useAuth();
  const company = useQuery({
    queryKey: ['company'],
    queryFn: () => unwrap(api.GET('/api/v1/company')),
  });
  return (
    <Screen>
      <Label bold>Welcome, {user?.name}</Label>
      <Card>
        <Label bold>{company.data?.name ?? user?.company_name}</Label>
        <Label muted>Your role: {user?.roles.map((r) => r.name).join(', ')}</Label>
        {company.data && <Label muted>Currency: {company.data.currency}</Label>}
        <ErrorText error={company.error} />
        {company.error && <Button title="Try again" quiet onPress={() => void company.refetch()} />}
      </Card>
    </Screen>
  );
}
