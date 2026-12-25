import { DOC_TYPES, unwrap, type AccountIn, type DocType } from '@flowdocs/api-client';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';

import { api, useAuth } from '../../app/auth';
import { Pager } from '../../components/Pager';
import { useToast } from '../../components/toast';
import { Badge, Button, Card, DataTable, EmptyState, ErrorNote, Field, Input, PageHeader, Skeleton, Textarea } from '../../components/ui';
import { SendingRules } from './SendingRules';
import { EMAIL_STATUS as STATUS, emailTone, type EmailStatus as Status } from './status';

const TABS = { logs: 'Delivery log', templates: 'Templates', account: 'Sending account' } as const;

export function EmailPage() {
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') ?? 'logs') as keyof typeof TABS;
  return (
    <>
      <PageHeader title="Email" description="Send documents and see what happened to them." />
      {params.get('gmail') === 'failed' && <ErrorNote error={new Error('Gmail could not be connected.')} />}
      <div role="tablist" className="mb-4 flex flex-wrap gap-1">
        {Object.entries(TABS).map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setParams(key === 'logs' ? {} : { tab: key }, { replace: true })} className={`rounded-lg px-4 py-2 text-sm font-medium ${tab === key ? 'bg-primary text-on-primary' : 'hover:bg-hover'}`}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'logs' && <Logs />}
      {tab === 'templates' && <Templates />}
      {tab === 'account' && <Account />}
    </>
  );
}

function Logs() {
  const queries = useQueryClient();
  const toast = useToast();
  const [status, setStatus] = useState<Status | ''>('');
  const [page, setPage] = useState(1);
  const logs = useQuery({
    queryKey: ['emails', status, page],
    queryFn: () => unwrap(api.GET('/api/v1/email/logs', { params: { query: { status: status || undefined, page } } })),
    placeholderData: keepPreviousData,
    // Delivery happens in the background, so keep looking while anything is on its way.
    refetchInterval: (query) => (query.state.data?.items.some((l) => l.status === 'queued' || l.status === 'sending') ? 4000 : false),
  });
  const retry = useMutation({
    mutationFn: (id: string) => unwrap(api.POST('/api/v1/email/logs/{log_id}/retry', { params: { path: { log_id: id } } })),
    onSuccess: () => {
      void queries.invalidateQueries({ queryKey: ['emails'] });
      toast('Queued again.');
    },
    onError: (error) => toast(error.message, true),
  });
  return (
    <Card>
      <select className="input mb-3 max-w-56" aria-label="Delivery status" value={status} onChange={(e) => { setStatus(e.target.value as Status | ''); setPage(1); }}>
        <option value="">All statuses</option>
        {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
      <ErrorNote error={logs.error} />
      {logs.isPending && <Skeleton />}
      {logs.data?.items.length === 0 && <EmptyState title="No emails yet">Approve an invoice, or send a quotation, and it appears here.</EmptyState>}
      {!!logs.data?.items.length && (
        <DataTable
          rows={logs.data.items}
          rowKey={(l) => l.id}
          columns={[
            { header: 'Created', cell: (l) => new Date(l.created_at).toLocaleString() },
            { header: 'To', cell: (l) => l.recipients.join(', ') },
            { header: 'Subject', cell: (l) => (l.document_id ? <Link className="underline" to={`/documents/${l.document_id}`}>{l.subject}</Link> : l.subject) },
            {
              header: 'Status',
              cell: (l) => (
                <span>
                  <Badge tone={emailTone(l.status)}>{STATUS[l.status]}</Badge>
                  {l.error && <span className="block text-xs text-danger">{l.error}</span>}
                </span>
              ),
            },
            { header: '', cell: (l) => l.status === 'failed' && <Button variant="secondary" onClick={() => retry.mutate(l.id)}>Retry</Button> },
          ]}
        />
      )}
      {logs.data && <Pager page={page} size={25} total={logs.data.total} onPage={setPage} />}
    </Card>
  );
}

function Templates() {
  const editable = useAuth().can('company.manage');
  const queries = useQueryClient();
  const toast = useToast();
  const [type, setType] = useState<DocType>('invoice');
  const templates = useQuery({ queryKey: ['email-templates'], queryFn: () => unwrap(api.GET('/api/v1/email/templates')) });
  const save = useMutation({
    mutationFn: (v: { subject: string; body: string }) => unwrap(api.PUT('/api/v1/email/templates', { body: { doc_type: type, ...v } })),
    onSuccess: () => {
      void queries.invalidateQueries({ queryKey: ['email-templates'] });
      toast('Template saved.');
    },
  });
  const current = templates.data?.find((t) => t.doc_type === type);
  return (
    <Card className="space-y-3">
      <select className="input max-w-60" aria-label="Document type" value={type} onChange={(e) => setType(e.target.value as DocType)}>
        {Object.entries(DOC_TYPES).map(([k, v]) => <option key={k} value={k}>{v.one}</option>)}
      </select>
      <ErrorNote error={templates.error} />
      {templates.isPending && <Skeleton />}
      {current && (
        <form
          key={type}
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate(Object.fromEntries(new FormData(e.currentTarget)) as { subject: string; body: string });
          }}
        >
          <fieldset disabled={!editable} className="space-y-3">
            <Input label="Subject" name="subject" required defaultValue={current.subject} />
            <Textarea label="Message" name="body" required rows={8} defaultValue={current.body} />
          </fieldset>
          <p className="text-xs text-muted">You can use {'{party}, {type}, {number}, {total}, {due_date} and {company}'}.</p>
          <ErrorNote error={save.error} />
          {editable && <Button type="submit" busy={save.isPending}>Save template</Button>}
        </form>
      )}
    </Card>
  );
}

function Account() {
  const editable = useAuth().can('company.manage');
  const queries = useQueryClient();
  const toast = useToast();
  const account = useQuery({ queryKey: ['email-account'], queryFn: () => unwrap(api.GET('/api/v1/email/account')) });
  const done = (message: string) => () => {
    void queries.invalidateQueries({ queryKey: ['email-account'] });
    toast(message);
  };
  const save = useMutation({ mutationFn: (body: AccountIn) => unwrap(api.PUT('/api/v1/email/account', { body })), onSuccess: done('Sending account saved.') });
  const [removing, setRemoving] = useState(false);
  const [useGmail, setUseGmail] = useState(false);
  const remove = useMutation({
    mutationFn: () => unwrap(api.DELETE('/api/v1/email/account')),
    onSuccess: () => {
      setRemoving(false);
      setUseGmail(false);
      done('Sending account removed.')();
    },
    onError: (error) => toast(`Could not remove the sending account. ${error.message}`, true),
  });
  const gmail = useMutation({
    mutationFn: () => unwrap(api.POST('/api/v1/email/google/connect')),
    onSuccess: ({ url }) => window.location.assign(url),
    onError: (error) => toast(error.message, true),
  });

  const test = useMutation({
    mutationFn: () => unwrap(api.POST('/api/v1/email/account/test')),
    onSuccess: (result) => toast(result.detail, !result.sent),
    onError: (error) => toast(error.message, true),
  });
  if (account.error) return <ErrorNote error={account.error} />;
  if (!account.data) return <Skeleton />;
  const a = account.data;
  const shown = useGmail ? { ...a, host: 'smtp.gmail.com', port: 587, security: 'starttls' } : a;
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const text = (name: string) => String(form.get(name) ?? '');
    save.mutate({
      from_email: text('from_email'),
      from_name: text('from_name'),
      host: text('host'),
      port: Number(text('port')),
      security: text('security') as AccountIn['security'],
      username: text('username'),
      password: text('password') || null,
      default_cc: text('default_cc').split(/[,;\s]+/).filter(Boolean),
    });
  };
  return (
    <div className="space-y-4">
      <Card className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm">
          {a.provider === 'gmail' ? `Connected to Gmail as ${a.from_email}.` : a.provider === 'smtp' ? `Sending through ${a.host} as ${a.from_email}.` : 'No sending account yet.'}
        </p>
        <div className="flex gap-2">
          {editable && a.gmail_available && <Button variant="secondary" busy={gmail.isPending} onClick={() => gmail.mutate()}>Connect Gmail</Button>}
          {editable && a.provider && <Button variant="secondary" busy={test.isPending} onClick={() => test.mutate()}>Send test email</Button>}
          {editable && a.provider && !removing && <Button variant="danger" onClick={() => setRemoving(true)}>Remove</Button>}
          {editable && a.provider && removing && (
            <>
              <Button variant="danger" busy={remove.isPending} onClick={() => remove.mutate()}>Yes, remove it</Button>
              <Button variant="secondary" onClick={() => setRemoving(false)}>Keep it</Button>
            </>
          )}
        </div>
        {!a.gmail_available && <p className="w-full text-xs text-muted">Gmail sign-in is not configured on this server. Use SMTP below.</p>}
        {test.data && <p role="status" className={`w-full text-sm ${test.data.sent ? '' : 'text-danger'}`}>{test.data.detail}</p>}
      </Card>
      <SendingRules editable={editable} />
      {editable && <InboundMail />}
      {editable && (
        <Card>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">SMTP server</h2>
            <Button variant="secondary" onClick={() => setUseGmail(true)}>Fill in Gmail settings</Button>
          </div>
          {(useGmail || a.host === 'smtp.gmail.com') && (
            <p className="mb-3 rounded-md bg-subtle px-3 py-2 text-sm">
              Use your full Gmail address for the From address and Username. The password must be a Google <b>App Password</b>, not your normal one:
              turn on 2-Step Verification in your Google Account, then create one under App passwords.
            </p>
          )}
          <form key={`${a.provider ?? 'none'}${useGmail}`} className="space-y-3" onSubmit={submit}>
            <div className="grid gap-3 sm:grid-cols-2">
              <Input label="From address" name="from_email" type="email" required defaultValue={a.from_email} />
              <Input label="From name" name="from_name" defaultValue={a.from_name} />
              <Input label="Server" name="host" required defaultValue={shown.host} />
              <Input label="Port" name="port" type="number" required defaultValue={shown.port} />
              <Field label="Security">
                <select name="security" className="input" defaultValue={shown.security}>
                  <option value="starttls">STARTTLS</option>
                  <option value="tls">TLS</option>
                  <option value="none">None (local testing only)</option>
                </select>
              </Field>
              <Input label="Username" name="username" autoComplete="off" defaultValue={a.username} />
              <Input label="Password" name="password" type="password" autoComplete="new-password" hint={a.has_password ? 'Leave empty to keep the saved password.' : undefined} />
              <Input label="Always CC" name="default_cc" defaultValue={a.default_cc?.join(', ')} />
            </div>
            <ErrorNote error={save.error} />
            <Button type="submit" busy={save.isPending}>Save account</Button>
          </form>
        </Card>
      )}
    </div>
  );
}

/** The secret a mail provider uses to hand received bills to FlowDocs. */
function InboundMail() {
  const queries = useQueryClient();
  const toast = useToast();
  const inbound = useQuery({ queryKey: ['inbound'], queryFn: () => unwrap(api.GET('/api/v1/inbound-address')) });
  const [token, setToken] = useState('');
  const create = useMutation({
    mutationFn: () => unwrap(api.POST('/api/v1/inbound-address')),
    onSuccess: (result) => {
      setToken(result.token ?? '');
      void queries.invalidateQueries({ queryKey: ['inbound'] });
    },
    onError: (error) => toast(error.message, true),
  });
  return (
    <Card className="space-y-2 text-sm">
      <h2 className="font-semibold">Receiving documents by email</h2>
      <p className="text-muted">
        A mail provider can post each received message to <code className="wrap-anywhere">/api/v1/inbound</code> with your secret token. Attached PDFs and images appear in Document storage. This needs setting up with your mail provider.
      </p>
      {token && (
        <p>
          Copy this token now, it is not shown again: <code className="wrap-anywhere">{token}</code>
        </p>
      )}
      <Button variant="secondary" busy={create.isPending} onClick={() => create.mutate()}>
        {inbound.data?.configured ? 'Replace token' : 'Create token'}
      </Button>
    </Card>
  );
}
