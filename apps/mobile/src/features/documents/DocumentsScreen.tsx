import { DOC_TYPES, STATUS_LABELS, formatMoney, unwrap, type DocType } from '@flowdocs/api-client';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable } from 'react-native';

import { Button, Card, Chips, ErrorText, Field, Label, Screen } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';

const TYPES = [
  ['all', 'All'],
  ...(Object.keys(DOC_TYPES) as DocType[]).map((k) => [k, DOC_TYPES[k].many] as const),
] as const;

export function DocumentsScreen() {
  const { can } = useAuth();
  const [type, setType] = useState<DocType | 'all'>('all');
  const [search, setSearch] = useState('');
  const [size, setSize] = useState(20);
  const query = { doc_type: type === 'all' ? undefined : type, q: search.trim(), page_size: size };
  const documents = useQuery({
    queryKey: ['documents', query],
    queryFn: () => unwrap(api.GET('/api/v1/documents', { params: { query } })),
    enabled: can('documents.view'),
  });

  if (!can('documents.view')) {
    return (
      <Screen>
        <Label>You do not have access to documents.</Label>
      </Screen>
    );
  }
  return (
    <Screen>
      <Field label="Search" value={search} onChangeText={setSearch} placeholder="Number, name or reference" />
      <Chips label="Document type" options={TYPES} value={type} onChange={setType} />
      <ErrorText error={documents.error} />
      {documents.isPending && <Label muted>Loading…</Label>}
      {documents.data?.items.length === 0 && <Label muted>No documents found.</Label>}
      {documents.data?.items.map((d) => (
        <Pressable
          key={d.id}
          accessibilityRole="button"
          onPress={() => router.push({ pathname: '/documents/[id]', params: { id: d.id } })}
        >
          <Card>
            <Label bold>
              {d.number ?? `Draft ${DOC_TYPES[d.doc_type].one.toLowerCase()}`} · {d.party_name}
            </Label>
            <Label muted>
              {d.issue_date} · {STATUS_LABELS[d.status]}
            </Label>
            <Label>{formatMoney(d.total, d.currency)}</Label>
          </Card>
        </Pressable>
      ))}
      {!!documents.data && documents.data.total > size && size < 100 && (
        <Button quiet title="Show more" onPress={() => setSize((s) => Math.min(s + 20, 100))} />
      )}
    </Screen>
  );
}
