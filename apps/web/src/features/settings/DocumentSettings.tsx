import { DOC_TYPES, unwrap, type DocType } from '@flowdocs/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';

import { api, API_URL, session, useAuth } from '../../app/auth';
import { useToast } from '../../components/toast';
import { Button, Card, ErrorNote, Field, Input, Skeleton, Textarea } from '../../components/ui';

function useSaved(key: string, message: string) {
  const queries = useQueryClient();
  const toast = useToast();
  return {
    onSuccess: () => {
      void queries.invalidateQueries({ queryKey: [key] });
      toast(message);
    },
    onError: (error: Error) => toast(error.message, true),
  };
}

export function BrandingSettings() {
  const editable = useAuth().can('company.manage');
  const branding = useQuery({ queryKey: ['branding'], queryFn: () => unwrap(api.GET('/api/v1/branding')) });
  const save = useMutation({
    mutationFn: (body: { accent_color: string; payment_instructions: string; default_terms: string; footer: string }) =>
      unwrap(api.PUT('/api/v1/branding', { body })),
    ...useSaved('branding', 'Branding saved.'),
  });
  if (branding.error) return <ErrorNote error={branding.error} />;
  if (!branding.data) return <Skeleton />;
  const b = branding.data;
  return (
    <div className="space-y-4">
      <Card className="grid gap-4 sm:grid-cols-2">
        <ImageSetting kind="logo" label="Logo" present={b.has_logo} editable={editable} />
        <ImageSetting kind="signature" label="Signature" present={b.has_signature} editable={editable} />
      </Card>
      <Card>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate(Object.fromEntries(new FormData(e.currentTarget)) as Parameters<typeof save.mutate>[0]);
          }}
        >
          <fieldset disabled={!editable} className="space-y-3">
            <Field label="Accent colour"><input type="color" name="accent_color" defaultValue={b.accent_color} className="h-10 w-20 rounded border border-line" /></Field>
            <Textarea label="Payment instructions" name="payment_instructions" defaultValue={b.payment_instructions} />
            <Textarea label="Default terms" name="default_terms" defaultValue={b.default_terms} />
            <Input label="Page footer" name="footer" defaultValue={b.footer} maxLength={120} />
          </fieldset>
          {editable && <Button type="submit" busy={save.isPending}>Save branding</Button>}
        </form>
      </Card>
    </div>
  );
}

function ImageSetting({ kind, label, present, editable }: { kind: 'logo' | 'signature'; label: string; present: boolean; editable: boolean }) {
  const [url, setUrl] = useState<string>();
  const [version, setVersion] = useState(0);
  const options = useSaved('branding', `${label} updated.`);

  // Images need the sign-in header, so they are fetched rather than linked.
  useEffect(() => {
    if (!present) return setUrl(undefined);
    let made: string | undefined;
    let cancelled = false;
    void fetch(`${API_URL}/api/v1/branding/${kind}`, { headers: { Authorization: `Bearer ${session.getToken()}` } })
      .then((r) => (r.ok ? r.blob() : null))
      .then((blob) => {
        if (blob && !cancelled) setUrl((made = URL.createObjectURL(blob)));
      });
    return () => {
      cancelled = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [kind, present, version]);

  const upload = useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append('file', file);
      return unwrap(api.PUT('/api/v1/branding/{kind}', { params: { path: { kind } }, body: form as never, bodySerializer: (b) => b as never }));
    },
    ...options,
    onSuccess: () => {
      setVersion((v) => v + 1);
      options.onSuccess();
    },
  });
  const remove = useMutation({
    mutationFn: () => unwrap(api.DELETE('/api/v1/branding/{kind}', { params: { path: { kind } } })),
    ...options,
  });

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">{label}</p>
      <div className="flex h-24 items-center justify-center rounded-lg border border-dashed border-line bg-white p-2">
        {url ? <img src={url} alt={label} className="max-h-full max-w-full" /> : <span className="text-xs text-neutral-500">None uploaded</span>}
      </div>
      {editable && (
        <div className="flex flex-wrap items-center gap-2">
          <input type="file" accept="image/png,image/jpeg" aria-label={`Upload ${label.toLowerCase()}`} className="max-w-full text-sm" onChange={(e) => { const file = e.target.files?.[0]; if (file) upload.mutate(file); e.target.value = ''; }} />
          {present && <Button variant="danger" onClick={() => remove.mutate()}>Remove</Button>}
        </div>
      )}
      <p className="text-xs text-muted">PNG or JPEG, up to 2 MB.</p>
    </div>
  );
}

export function TaxRateSettings() {
  const editable = useAuth().can('company.manage');
  const rates = useQuery({ queryKey: ['tax-rates'], queryFn: () => unwrap(api.GET('/api/v1/tax-rates')) });
  const options = useSaved('tax-rates', 'Tax rates updated.');
  const add = useMutation({
    mutationFn: (body: { name: string; rate: string; is_default: boolean }) => unwrap(api.POST('/api/v1/tax-rates', { body })),
    ...options,
  });
  const makeDefault = useMutation({
    mutationFn: (r: { id: string; name: string; rate: string }) =>
      unwrap(api.PUT('/api/v1/tax-rates/{rate_id}', { params: { path: { rate_id: r.id } }, body: { name: r.name, rate: r.rate, is_default: true } })),
    ...options,
  });
  const remove = useMutation({
    mutationFn: (id: string) => unwrap(api.DELETE('/api/v1/tax-rates/{rate_id}', { params: { path: { rate_id: id } } })),
    ...options,
  });
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    add.mutate(
      { name: String(data.get('name')), rate: String(data.get('rate')), is_default: data.get('default') === 'on' },
      { onSuccess: () => form.reset() },
    );
  };
  return (
    <Card>
      <ErrorNote error={rates.error} />
      {rates.isPending && <Skeleton rows={2} />}
      <ul className="mb-4 divide-y divide-line">
        {rates.data?.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <span>{r.name}: {Number(r.rate)}% {r.is_default && <b>(default for new items)</b>}</span>
            {editable && (
              <span className="flex gap-2">
                {!r.is_default && <Button variant="secondary" onClick={() => makeDefault.mutate(r)}>Make default</Button>}
                <Button variant="danger" onClick={() => remove.mutate(r.id)}>Remove</Button>
              </span>
            )}
          </li>
        ))}
        {rates.data?.length === 0 && <li className="py-2 text-sm text-muted">No tax rates yet.</li>}
      </ul>
      {editable && (
        <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
          <Input label="Tax name" name="name" required maxLength={60} />
          <Input label="Rate %" name="rate" type="number" min="0" max="100" step="0.01" required />
          <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" name="default" /> Default</label>
          <Button type="submit" busy={add.isPending}>Add rate</Button>
        </form>
      )}
    </Card>
  );
}

export function NumberingSettings() {
  const editable = useAuth().can('company.manage');
  const formats = useQuery({ queryKey: ['number-formats'], queryFn: () => unwrap(api.GET('/api/v1/number-formats')) });
  const save = useMutation({
    mutationFn: (body: { doc_type: DocType; prefix: string }[]) => unwrap(api.PUT('/api/v1/number-formats', { body })),
    ...useSaved('number-formats', 'Numbering saved.'),
  });
  if (formats.error) return <ErrorNote error={formats.error} />;
  if (!formats.data) return <Skeleton />;
  return (
    <Card>
      <p className="mb-3 text-sm text-muted">Numbers look like INV-{new Date().getFullYear()}-0001. They are assigned on approval and restart each year.</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          save.mutate(formats.data.map((f) => ({ doc_type: f.doc_type, prefix: String(data.get(f.doc_type)) })));
        }}
      >
        <fieldset disabled={!editable} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {formats.data.map((f) => (
            <Input key={f.doc_type} name={f.doc_type} label={DOC_TYPES[f.doc_type].one} defaultValue={f.prefix} required maxLength={10} pattern="[A-Z0-9\-]+" />
          ))}
        </fieldset>
        {editable && <Button type="submit" className="mt-3" busy={save.isPending}>Save numbering</Button>}
      </form>
    </Card>
  );
}
