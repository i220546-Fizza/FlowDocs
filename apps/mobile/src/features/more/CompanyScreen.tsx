import { unwrap, type CompanyProfile } from '@flowdocs/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { Button, ErrorText, Field, Label, Screen } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';

const FIELDS = [
  ['name', 'Company name'],
  ['legal_name', 'Legal name'],
  ['tax_number', 'Tax number'],
  ['email', 'Company email'],
  ['phone', 'Phone'],
  ['address', 'Address'],
  ['city', 'City'],
  ['country', 'Country'],
  ['currency', 'Currency'],
  ['timezone', 'Time zone'],
] as const;

export function CompanyScreen() {
  const company = useQuery({
    queryKey: ['company'],
    queryFn: () => unwrap(api.GET('/api/v1/company')),
  });
  return (
    <Screen>
      <ErrorText error={company.error} />
      {company.isPending && <Label muted>Loading…</Label>}
      {company.data && <CompanyForm initial={company.data} />}
    </Screen>
  );
}

function CompanyForm({ initial }: { initial: CompanyProfile }) {
  const { can } = useAuth();
  const editable = can('company.manage');
  const queries = useQueryClient();
  const [values, setValues] = useState(initial);
  const save = useMutation({
    mutationFn: () => unwrap(api.PUT('/api/v1/company', { body: values })),
    onSuccess: (data) => queries.setQueryData(['company'], data),
  });
  return (
    <>
      {FIELDS.map(([key, label]) => (
        <Field
          key={key}
          label={label}
          value={values[key] ?? ''}
          editable={editable}
          onChangeText={(text) => {
            save.reset();
            setValues((current) => ({ ...current, [key]: text }));
          }}
        />
      ))}
      <ErrorText error={save.error} />
      {save.isSuccess && <Label>Saved.</Label>}
      {editable && <Button title="Save changes" busy={save.isPending} onPress={() => save.mutate()} />}
    </>
  );
}
