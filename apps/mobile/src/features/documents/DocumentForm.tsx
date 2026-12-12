import { DOC_TYPES, formatMoney, unwrap, type DocType, type DocumentIn, type DocumentOut } from '@flowdocs/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';

import { Button, Card, Chips, ErrorText, Field, Label, Screen } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { readDraft, removeDraft, saveDraft } from '../../lib/offline';

// Reminders and credit notes start from an invoice, not from this form.
const TYPES = (Object.keys(DOC_TYPES) as DocType[])
  .filter((k) => !DOC_TYPES[k].needsInvoice)
  .map((k) => [k, DOC_TYPES[k].one] as const);
const DUE = [
  ['keep', 'No change'],
  ['7', 'In 7 days'],
  ['15', 'In 15 days'],
  ['30', 'In 30 days'],
] as const;

type Draft = {
  party: { id: string; name: string } | null;
  due: (typeof DUE)[number][0];
  lines: Line[];
  key: string;
};
type Line = { description: string; quantity: string; unit_price: string; tax_percent: string; unit: string; discount_percent: string };
const blank: Line = { description: '', quantity: '1', unit_price: '', tax_percent: '0', unit: '', discount_percent: '0' };

const isoDate = (date: Date) =>
  new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
const addDays = (start: string, days: number) => {
  const date = new Date(`${start}T12:00:00`);
  date.setDate(date.getDate() + days);
  return isoDate(date);
};

export function CreateScreen() {
  const { can } = useAuth();
  const [type, setType] = useState<DocType>('invoice');
  const [round, setRound] = useState(0);
  if (!can('documents.manage')) {
    return (
      <Screen>
        <Label>You do not have permission to create documents.</Label>
      </Screen>
    );
  }
  return (
    <Screen>
      <Chips label="Document type" options={TYPES} value={type} onChange={setType} />
      <NewForm key={`${type}-${round}`} type={type} onReset={() => setRound((r) => r + 1)} />
    </Screen>
  );
}

/** A new document is kept on the phone until the server has it. */
function NewForm({ type, onReset }: { type: DocType; onReset: () => void }) {
  const { user } = useAuth();
  const [stored, setStored] = useState<{ draft: Draft | null } | null>(null);
  useEffect(() => {
    void readDraft<Draft>(user!.id, type).then((draft) => setStored({ draft }));
  }, [user, type]);
  if (!stored) return <Label muted>Loading…</Label>;
  return (
    <>
      {stored.draft && (
        <Card>
          <Label>Your unsent draft is back.</Label>
          <Button
            quiet
            title="Discard draft"
            onPress={() => void removeDraft(user!.id, type).then(onReset)}
          />
        </Card>
      )}
      <Form type={type} draft={stored.draft} onSaved={onReset} />
    </>
  );
}

export function EditScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const document = useQuery({
    queryKey: ['document', id],
    queryFn: () =>
      unwrap(api.GET('/api/v1/documents/{document_id}', { params: { path: { document_id: id } } })),
  });
  return (
    <Screen>
      <ErrorText error={document.error} />
      {document.data && (
        <Form type={document.data.doc_type} existing={document.data} onSaved={() => {}} />
      )}
    </Screen>
  );
}

function Form({
  type,
  existing,
  draft,
  onSaved,
}: {
  type: DocType;
  existing?: DocumentOut;
  draft?: Draft | null;
  onSaved: () => void;
}) {
  const { user } = useAuth();
  const info = DOC_TYPES[type];
  const queries = useQueryClient();
  // Kept with the draft, so saving again after a lost connection cannot create a second copy.
  const key = useRef(draft?.key ?? `m-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const [search, setSearch] = useState('');
  const [party, setParty] = useState<{ id: string; name: string } | null>(
    existing
      ? { id: (existing.customer_id ?? existing.vendor_id)!, name: existing.party_name }
      : (draft?.party ?? null),
  );
  const [due, setDue] = useState<(typeof DUE)[number][0]>(draft?.due ?? 'keep');
  const [lines, setLines] = useState<Line[]>(
    existing
      ? existing.items.map(({ amount: _amount, ...item }) => ({ ...blank, ...item }))
      : (draft?.lines ?? [blank]),
  );

  const saved = useRef(false);
  useEffect(() => {
    const touched = party || lines.some((l) => l.description || l.unit_price);
    if (existing || saved.current || !touched) return;
    void saveDraft(user!.id, type, { party, due, lines, key: key.current } satisfies Draft);
  }, [existing, user, type, party, due, lines]);

  const parties = useQuery({
    queryKey: [info.party, 'search', search],
    queryFn: () => {
      const params = { query: { q: search.trim(), page_size: 8 } };
      return info.party === 'vendor'
        ? unwrap(api.GET('/api/v1/vendors', { params }))
        : unwrap(api.GET('/api/v1/customers', { params }));
    },
    enabled: !party,
  });

  const issue = existing?.issue_date ?? isoDate(new Date());
  const body = (): DocumentIn => ({
    doc_type: type,
    customer_id: info.party === 'customer' ? party!.id : null,
    vendor_id: info.party === 'vendor' ? party!.id : null,
    source_id: existing?.source_id ?? null,
    issue_date: issue,
    due_date: due === 'keep' ? (existing?.due_date ?? null) : addDays(issue, Number(due)),
    currency: existing?.currency ?? null,
    reference: existing?.reference ?? '',
    discount_percent: existing?.discount_percent ?? '0',
    notes: existing?.notes ?? '',
    terms: existing?.terms ?? null,
    items: lines.map((l) => ({ ...l, unit_price: l.unit_price || '0' })),
  });

  const totals = useMutation({
    mutationFn: () =>
      unwrap(
        api.POST('/api/v1/documents/preview', {
          body: { items: body().items, discount_percent: existing?.discount_percent ?? '0' },
        }),
      ),
  });
  const save = useMutation({
    mutationFn: () => {
      if (!party) return Promise.reject(new Error(`Choose a ${info.party} first.`));
      return existing
        ? unwrap(
            api.PUT('/api/v1/documents/{document_id}', {
              params: { path: { document_id: existing.id } },
              body: { ...body(), version: existing.version },
            }),
          )
        : unwrap(
            api.POST('/api/v1/documents', {
              body: body(),
              params: { header: { 'idempotency-key': key.current } },
            }),
          );
    },
    onSuccess: async (result) => {
      saved.current = true;
      queries.setQueryData(['document', result.id], result);
      void queries.invalidateQueries({ queryKey: ['documents'] });
      if (existing) router.back();
      else {
        await removeDraft(user!.id, type);
        onSaved();
        router.push({ pathname: '/documents/[id]', params: { id: result.id } });
      }
    },
  });

  const edit = (index: number, patch: Partial<Line>) => {
    totals.reset();
    setLines((all) => all.map((l, i) => (i === index ? { ...l, ...patch } : l)));
  };

  return (
    <>
      <Card>
        {party ? (
          <>
            <Label bold>{party.name}</Label>
            <Button quiet title={`Change ${info.party}`} onPress={() => setParty(null)} />
          </>
        ) : (
          <>
            <Field label={`Find ${info.party}`} value={search} onChangeText={setSearch} />
            <ErrorText error={parties.error} />
            {parties.data?.items.map((p) => (
              <Button key={p.id} quiet title={p.name} onPress={() => setParty({ id: p.id, name: p.name })} />
            ))}
            {parties.data?.items.length === 0 && (
              <Label muted>No match. Add one under More.</Label>
            )}
          </>
        )}
        <Label muted>Date {issue}</Label>
        <Chips label="Due date" options={DUE} value={due} onChange={setDue} />
      </Card>
      {lines.map((line, i) => (
        <Card key={i}>
          <Field label={`Item ${i + 1}`} value={line.description} onChangeText={(description) => edit(i, { description })} />
          <Field label="Quantity" keyboardType="decimal-pad" value={line.quantity} onChangeText={(quantity) => edit(i, { quantity })} />
          {info.priced && (
            <>
              <Field label="Unit price" keyboardType="decimal-pad" value={line.unit_price} onChangeText={(unit_price) => edit(i, { unit_price })} />
              <Field label="Tax %" keyboardType="decimal-pad" value={line.tax_percent} onChangeText={(tax_percent) => edit(i, { tax_percent })} />
            </>
          )}
          {lines.length > 1 && (
            <Button quiet title={`Remove item ${i + 1}`} onPress={() => setLines((all) => all.filter((_, x) => x !== i))} />
          )}
        </Card>
      ))}
      <Button quiet title="Add item" onPress={() => setLines((all) => [...all, blank])} />
      {info.priced && (
        <>
          <Button quiet title="Calculate total" busy={totals.isPending} onPress={() => totals.mutate()} />
          {totals.data && (
            <Label bold>
              Total {formatMoney(totals.data.total, existing?.currency ?? '').trim()}
            </Label>
          )}
        </>
      )}
      <ErrorText error={save.error ?? totals.error} />
      <Button title="Save draft" busy={save.isPending} onPress={() => save.mutate()} />
    </>
  );
}
