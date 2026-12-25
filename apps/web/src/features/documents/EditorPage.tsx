import { DOC_TYPES, formatMoney, unwrap, type DocType, type DocumentIn, type DocumentOut, type TotalsOut } from '@flowdocs/api-client';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router';

import { api, useAuth } from '../../app/auth';
import { useToast } from '../../components/toast';
import { Button, Card, ErrorNote, Field, Modal, PageHeader, Skeleton } from '../../components/ui';
import { today, useDebounced } from '../../lib';
import { partyApi } from '../parties/partyApi';
import { PartyForm } from '../parties/PartiesPage';

type Line = { key: number; description: string; unit: string; quantity: string; unit_price: string; discount_percent: string; tax_percent: string };

let nextKey = 0;
const blankLine = (tax = '0'): Line => ({ key: ++nextKey, description: '', unit: '', quantity: '1', unit_price: '', discount_percent: '0', tax_percent: tax });

const isNumber = (s: string) => /^\d+(\.\d+)?$/.test(s);
const complete = (l: Line) => l.description.trim() !== '' && isNumber(l.quantity) && Number(l.quantity) > 0;

const toItems = (lines: Line[]) =>
  lines.map(({ key: _key, ...line }) => ({
    ...line,
    unit_price: line.unit_price || '0',
    discount_percent: line.discount_percent || '0',
    tax_percent: line.tax_percent || '0',
  }));

export function NewDocumentPage({ type }: { type: DocType }) {
  return <Editor key={type} type={type} />;
}

export function EditDocumentPage() {
  const { id = '' } = useParams();
  const document = useQuery({
    queryKey: ['document', id],
    queryFn: () => unwrap(api.GET('/api/v1/documents/{document_id}', { params: { path: { document_id: id } } })),
  });
  if (document.error) return <ErrorNote error={document.error} />;
  if (!document.data) return <Skeleton rows={6} />;
  return <Editor key={document.data.id} type={document.data.doc_type} existing={document.data} />;
}

function Editor({ type, existing }: { type: DocType; existing?: DocumentOut }) {
  const info = DOC_TYPES[type];
  const kind = info.party === 'vendor' ? 'vendors' : 'customers';
  const { user, can } = useAuth();
  const navigate = useNavigate();
  const queries = useQueryClient();
  const toast = useToast();
  // One key per form: pressing Save twice cannot create two documents.
  const idempotencyKey = useRef(crypto.randomUUID());

  const [partyId, setPartyId] = useState((existing?.customer_id ?? existing?.vendor_id) || '');
  const [issueDate, setIssueDate] = useState(existing?.issue_date ?? today());
  const [dueDate, setDueDate] = useState(existing?.due_date ?? '');
  const [currency, setCurrency] = useState(existing?.currency ?? user!.currency);
  const [reference, setReference] = useState(existing?.reference ?? '');
  const [discount, setDiscount] = useState(existing?.discount_percent ?? '0');
  const [notes, setNotes] = useState(existing?.notes ?? '');
  const [terms, setTerms] = useState<string | null>(existing?.terms ?? null);
  const [lines, setLines] = useState<Line[]>(() =>
    existing ? existing.items.map(({ amount: _amount, ...i }) => ({ ...i, key: ++nextKey }) as Line) : [blankLine()],
  );
  const [adding, setAdding] = useState(false);

  const parties = useQuery({ queryKey: [kind, 'options'], queryFn: () => partyApi(kind).list({ page_size: 200 }) });
  const rates = useQuery({ queryKey: ['tax-rates'], queryFn: () => unwrap(api.GET('/api/v1/tax-rates')) });
  const branding = useQuery({ queryKey: ['branding'], queryFn: () => unwrap(api.GET('/api/v1/branding')) });
  const company = useQuery({ queryKey: ['company'], queryFn: () => unwrap(api.GET('/api/v1/company')) });
  const shownTerms = terms ?? branding.data?.default_terms ?? '';
  const defaultTax = rates.data?.find((r) => r.is_default)?.rate ?? '0';

  // Totals come from the server, so the preview cannot disagree with the saved document.
  const preview = useDebounced(
    JSON.stringify({ items: toItems(lines.filter(complete)), discount_percent: discount || '0' }),
  );
  const totals = useQuery({
    queryKey: ['preview', preview],
    queryFn: () => unwrap(api.POST('/api/v1/documents/preview', { body: JSON.parse(preview) })),
    placeholderData: keepPreviousData,
  });

  const save = useMutation({
    mutationFn: () => {
      const body: DocumentIn = {
        doc_type: type,
        customer_id: info.party === 'customer' ? partyId : null,
        vendor_id: info.party === 'vendor' ? partyId : null,
        source_id: existing?.source_id ?? null,
        issue_date: issueDate,
        due_date: dueDate || null,
        currency,
        reference,
        discount_percent: discount || '0',
        notes,
        terms: shownTerms,
        items: toItems(lines),
      };
      return unwrap(
        existing
          ? api.PUT('/api/v1/documents/{document_id}', { params: { path: { document_id: existing.id } }, body: { ...body, version: existing.version } })
          : api.POST('/api/v1/documents', { body, params: { header: { 'idempotency-key': idempotencyKey.current } } }),
      );
    },
    onSuccess: (saved) => {
      queries.setQueryData(['document', saved.id], saved);
      void queries.invalidateQueries({ queryKey: ['documents'] });
      toast('Draft saved.');
      void navigate(`/documents/${saved.id}`);
    },
  });

  const edit = (key: number, patch: Partial<Line>) => setLines((all) => all.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  const party = parties.data?.items.find((p) => p.id === partyId);

  if (existing && existing.lifecycle !== 'draft' && existing.lifecycle !== 'rejected') {
    return <ErrorNote error={new Error('Only draft documents can be changed.')} />;
  }

  return (
    <>
      <PageHeader title={existing ? `Edit draft ${info.one.toLowerCase()}` : `New ${info.one.toLowerCase()}`} />
      <div className="grid items-start gap-4 xl:grid-cols-[3fr_2fr]">
        <form onSubmit={submit} className="space-y-4">
          <Card className="grid gap-3 sm:grid-cols-2">
            <div className="flex items-end gap-2 sm:col-span-2">
              <div className="flex-1">
                <Field label={info.party === 'vendor' ? 'Vendor' : 'Customer'}>
                  <select className="input" required value={partyId} onChange={(e) => setPartyId(e.target.value)} disabled={info.needsInvoice}>
                    <option value="">Choose…</option>
                    {existing && !party && <option value={partyId}>{existing.party_name}</option>}
                    {parties.data?.items.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </Field>
              </div>
              {can('parties.manage') && !info.needsInvoice && (
                <Button variant="secondary" onClick={() => setAdding(true)}>Add new</Button>
              )}
            </div>
            <Field label="Date"><input className="input" type="date" required value={issueDate} onChange={(e) => setIssueDate(e.target.value)} /></Field>
            <Field label={type === 'quotation' ? 'Valid until' : 'Due date'}><input className="input" type="date" min={issueDate} value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></Field>
            <Field label="Currency"><input className="input" required pattern="[A-Z]{3}" maxLength={3} value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase())} /></Field>
            <Field label="Reference"><input className="input" value={reference} maxLength={200} onChange={(e) => setReference(e.target.value)} /></Field>
          </Card>

          <Card className="space-y-3">
            <h2 className="font-semibold">Items</h2>
            {lines.map((line, i) => (
              <div key={line.key} className="grid grid-cols-2 gap-2 border-b border-line pb-3 sm:grid-cols-6">
                <div className="col-span-2 sm:col-span-6">
                  <input className="input" aria-label={`Item ${i + 1} description`} placeholder="Description" required maxLength={500} value={line.description} onChange={(e) => edit(line.key, { description: e.target.value })} />
                </div>
                <Small label="Quantity" index={i} value={line.quantity} onChange={(v) => edit(line.key, { quantity: v })} step="0.001" required />
                <Field label="Unit"><input className="input" aria-label={`Item ${i + 1} unit`} value={line.unit} onChange={(e) => edit(line.key, { unit: e.target.value })} /></Field>
                {info.priced && (
                  <>
                    <Small label="Unit price" index={i} value={line.unit_price} onChange={(v) => edit(line.key, { unit_price: v })} step="0.01" required />
                    <Small label="Discount %" index={i} value={line.discount_percent} onChange={(v) => edit(line.key, { discount_percent: v })} step="0.01" max={100} />
                    <Small label="Tax %" index={i} value={line.tax_percent} onChange={(v) => edit(line.key, { tax_percent: v })} step="0.01" max={100} />
                  </>
                )}
                <div className="flex items-end justify-end">
                  <Button variant="ghost" aria-label={`Remove item ${i + 1}`} disabled={lines.length === 1} onClick={() => setLines((all) => all.filter((l) => l.key !== line.key))}>
                    <Trash2 size={16} aria-hidden />
                  </Button>
                </div>
              </div>
            ))}
            <Button variant="secondary" onClick={() => setLines((all) => [...all, blankLine(defaultTax)])}>
              <Plus size={16} aria-hidden /> Add item
            </Button>
            {info.priced && !!rates.data?.length && (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-muted">Apply tax to all items:</span>
                {rates.data.map((r) => (
                  <Button key={r.id} variant="secondary" onClick={() => setLines((all) => all.map((l) => ({ ...l, tax_percent: r.rate })))}>
                    {r.name} {Number(r.rate)}%
                  </Button>
                ))}
              </div>
            )}
          </Card>

          <Card className="space-y-3">
            {info.priced && (
              <div className="max-w-40">
                <Field label="Overall discount %"><input className="input" type="number" min="0" max="100" step="0.01" value={discount} onChange={(e) => setDiscount(e.target.value)} /></Field>
              </div>
            )}
            <Field label="Notes"><textarea className="input" rows={2} maxLength={3000} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
            <Field label="Terms"><textarea className="input" rows={2} maxLength={3000} value={shownTerms} onChange={(e) => setTerms(e.target.value)} /></Field>
          </Card>
          <ErrorNote error={save.error} />
          <div className="flex gap-2">
            <Button type="submit" busy={save.isPending}>Save draft</Button>
            <Button variant="secondary" onClick={() => void navigate(-1)}>Cancel</Button>
          </div>
        </form>

        <Preview
          title={info.one}
          company={company.data?.legal_name || company.data?.name || ''}
          party={party?.name ?? existing?.party_name}
          date={issueDate}
          lines={lines.filter(complete)}
          totals={totals.data}
          currency={currency}
          priced={info.priced}
          accent={branding.data?.accent_color}
          error={totals.error}
        />
      </div>
      <Modal title={`Add ${info.party}`} open={adding} onClose={() => setAdding(false)}>
        <PartyForm kind={kind} party={null} onDone={(saved) => { setAdding(false); if (saved) setPartyId(saved.id); }} />
      </Modal>
    </>
  );
}

function Small({ label, index, value, onChange, ...props }: { label: string; index: number; value: string; onChange: (v: string) => void; step: string; max?: number; required?: boolean }) {
  return (
    <Field label={label}>
      <input className="input" type="number" min={label === 'Quantity' ? '0.001' : '0'} inputMode="decimal" aria-label={`Item ${index + 1} ${label.toLowerCase()}`} value={value} onChange={(e) => onChange(e.target.value)} {...props} />
    </Field>
  );
}

const plain = (value: string) => formatMoney(value, '').trim();

function Preview({ title, company, party, date, lines, totals, currency, priced, accent, error }: {
  title: string; company: string; party?: string; date: string; lines: Line[]; totals?: TotalsOut; currency: string; priced: boolean; accent?: string; error: unknown;
}) {
  return (
    <aside aria-label="Preview" className="xl:sticky xl:top-4">
      {/* Paper is white in both themes, like the PDF. */}
      <div className="rounded-xl border border-line bg-white p-5 text-[13px] text-neutral-900 shadow-sm">
        <div className="flex justify-between gap-4">
          <p className="font-semibold">{company}</p>
          <div className="text-right">
            <p className="text-lg font-bold uppercase" style={{ color: accent ?? '#556B2F' }}>{title}</p>
            <p className="text-neutral-500">Draft</p>
            <p className="text-neutral-500">{date}</p>
          </div>
        </div>
        <p className="mt-4 text-neutral-500">To</p>
        <p className="font-medium">{party ?? '-'}</p>
        <table className="mt-4 w-full">
          <thead>
            <tr className="text-left text-white" style={{ background: accent ?? '#556B2F' }}>
              <th className="px-2 py-1 font-medium">Item</th>
              <th className="px-2 py-1 text-right font-medium">Qty</th>
              {priced && <th className="px-2 py-1 text-right font-medium">Amount</th>}
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={l.key} className="border-b border-neutral-200 align-top">
                <td className="px-2 py-1 wrap-anywhere">{l.description}</td>
                <td className="px-2 py-1 text-right">{l.unit ? `${l.quantity} ${l.unit}` : l.quantity}</td>
                {priced && <td className="px-2 py-1 text-right tabular-nums">{totals?.amounts[i] ? plain(totals.amounts[i]) : ''}</td>}
              </tr>
            ))}
          </tbody>
        </table>
        {lines.length === 0 && <p className="py-3 text-center text-neutral-500">Add an item to see it here.</p>}
        {priced && totals && (
          <dl className="mt-3 ml-auto w-56 space-y-1 tabular-nums">
            {[['Subtotal', totals.subtotal], ['Discount', totals.discount], ['Tax', totals.tax]].map(([k, v]) => (
              <div key={k} className="flex justify-between"><dt>{k}</dt><dd>{plain(v!)}</dd></div>
            ))}
            <div className="flex justify-between border-t border-neutral-300 pt-1 font-bold">
              <dt>Total</dt><dd>{formatMoney(totals.total, currency)}</dd>
            </div>
          </dl>
        )}
        <ErrorNote error={error} />
      </div>
    </aside>
  );
}
