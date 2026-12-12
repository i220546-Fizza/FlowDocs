import { INCOMING_KINDS, INCOMING_STATUS, unwrap } from '@flowdocs/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { Button, Card, Chips, ErrorText, Field, Label, Screen } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';

const load = (id: string) =>
  unwrap(api.GET('/api/v1/incoming/{incoming_id}', { params: { path: { incoming_id: id } } }));
type Detail = Awaited<ReturnType<typeof load>>;

export function ReviewScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const found = useQuery({
    queryKey: ['incoming', 'one', id],
    queryFn: () => load(id),
    refetchInterval: (query) => (query.state.data?.status === 'processing' ? 2000 : false),
  });
  const d = found.data;
  if (!d || d.status === 'processing') {
    return (
      <Screen>
        <ErrorText error={found.error} />
        <Label muted>{d ? 'Reading the document…' : 'Loading…'}</Label>
      </Screen>
    );
  }
  return <Form key={`${d.id}-${d.status}`} document={d} />;
}

function Form({ document: d }: { document: Detail }) {
  const manage = useAuth().can('incoming.manage') && d.status !== 'discarded';
  const queries = useQueryClient();
  const [kind, setKind] = useState(d.kind);
  const [vendor, setVendor] = useState(d.vendor_id ?? '');
  const [fields, setFields] = useState({
    number: d.fields.number ?? '',
    issue_date: d.fields.issue_date ?? '',
    due_date: d.fields.due_date ?? '',
    currency: d.fields.currency ?? '',
    total: d.fields.total ?? '',
    tax: d.fields.tax ?? '',
  });
  const vendors = useQuery({
    queryKey: ['vendors', 'picker'],
    queryFn: () => unwrap(api.GET('/api/v1/vendors', { params: { query: { page_size: 100 } } })),
  });
  const done = async () => {
    await queries.invalidateQueries({ queryKey: ['incoming'] });
    router.back();
  };
  const file = useMutation({
    mutationFn: () => {
      const clean = Object.fromEntries(
        Object.entries(fields).map(([k, v]) => [k, String(v).trim() || null]),
      );
      return unwrap(
        api.PUT('/api/v1/incoming/{incoming_id}', {
          params: { path: { incoming_id: d.id } },
          body: {
            kind,
            vendor_id: vendor || null,
            fields: { ...clean, vendor_name: d.fields.vendor_name },
          },
        }),
      );
    },
    onSuccess: done,
  });
  const discard = useMutation({
    mutationFn: () =>
      unwrap(
        api.POST('/api/v1/incoming/{incoming_id}/discard', {
          params: { path: { incoming_id: d.id } },
        }),
      ),
    onSuccess: done,
  });
  const input = (key: keyof typeof fields, label: string) => (
    <Field
      label={label}
      value={String(fields[key])}
      onChangeText={(value) => setFields({ ...fields, [key]: value })}
    />
  );

  return (
    <Screen>
      <Label bold>{d.filename}</Label>
      <Label muted>{INCOMING_STATUS[d.status]}</Label>
      {d.status === 'needs_review' && <Label>Read automatically. Check each value before filing.</Label>}
      {!!d.error && <Label bold>{d.error}</Label>}
      {d.duplicate_of && <Label bold>This looks like a document you already have.</Label>}
      <Card>
        <Chips
          label="Type"
          options={Object.entries(INCOMING_KINDS) as [Detail['kind'], string][]}
          value={kind}
          onChange={setKind}
        />
        <Label bold>Vendor</Label>
        <Chips
          label="Vendor"
          options={[
            ['', 'Not chosen'] as const,
            ...(vendors.data?.items ?? []).map((v) => [v.id, v.name] as const),
          ]}
          value={vendor}
          onChange={setVendor}
        />
        {input('number', 'Document number')}
        {input('issue_date', 'Date (YYYY-MM-DD)')}
        {input('due_date', 'Due date (YYYY-MM-DD)')}
        {input('currency', 'Currency')}
        {input('total', 'Total')}
        {input('tax', 'Tax')}
      </Card>
      <ErrorText error={file.error ?? discard.error} />
      {manage && (
        <>
          <Button title="Confirm and file" busy={file.isPending} onPress={() => file.mutate()} />
          <Button quiet title="Discard" onPress={() => discard.mutate()} />
        </>
      )}
    </Screen>
  );
}
