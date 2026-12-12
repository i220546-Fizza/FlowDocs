import { unwrap, type PartyIn } from '@flowdocs/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { Button, Card, ErrorText, Field, Label, Screen } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';

export function PartiesScreen({ kind }: { kind: 'customers' | 'vendors' }) {
  const { can } = useAuth();
  const queries = useQueryClient();
  const one = kind === 'customers' ? 'customer' : 'vendor';
  const [search, setSearch] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');

  const parties = useQuery({
    queryKey: [kind, 'list', search],
    queryFn: () => {
      const params = { query: { q: search.trim(), page_size: 50 } };
      return kind === 'vendors'
        ? unwrap(api.GET('/api/v1/vendors', { params }))
        : unwrap(api.GET('/api/v1/customers', { params }));
    },
  });
  const add = useMutation({
    mutationFn: () => {
      const body = { name: name.trim(), email: email.trim(), phone: phone.trim() } as PartyIn;
      return kind === 'vendors'
        ? unwrap(api.POST('/api/v1/vendors', { body }))
        : unwrap(api.POST('/api/v1/customers', { body }));
    },
    onSuccess: () => {
      setName('');
      setEmail('');
      setPhone('');
      void queries.invalidateQueries({ queryKey: [kind] });
      void queries.invalidateQueries({ queryKey: [one] });
    },
  });

  return (
    <Screen>
      <Field label="Search" value={search} onChangeText={setSearch} />
      <ErrorText error={parties.error} />
      {parties.isPending && <Label muted>Loading…</Label>}
      {parties.data?.items.length === 0 && <Label muted>Nothing found.</Label>}
      {parties.data?.items.map((p) => (
        <Card key={p.id}>
          <Label bold>{p.name}</Label>
          {!!(p.email || p.phone) && <Label muted>{[p.email, p.phone].filter(Boolean).join(' · ')}</Label>}
        </Card>
      ))}
      {can('parties.manage') && (
        <Card>
          <Label bold>Add {one}</Label>
          <Field label="Name" value={name} onChangeText={setName} />
          <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" />
          <Field label="Phone" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
          <ErrorText error={add.error} />
          <Button title={`Save ${one}`} busy={add.isPending} onPress={() => name.trim() && add.mutate()} />
        </Card>
      )}
    </Screen>
  );
}
