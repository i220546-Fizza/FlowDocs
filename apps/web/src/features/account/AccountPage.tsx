import { unwrap } from '@flowdocs/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import QRCode from 'qrcode';
import { useState, type FormEvent } from 'react';

import { api, useAuth } from '../../app/auth';
import { useToast } from '../../components/toast';
import { Badge, Button, Card, DataTable, ErrorNote, Input, PageHeader, Skeleton } from '../../components/ui';

export function AccountPage() {
  const { user } = useAuth();
  const queries = useQueryClient();
  const toast = useToast();
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: () => unwrap(api.GET('/api/v1/auth/sessions')) });
  const revoke = useMutation({
    mutationFn: (id: string) =>
      unwrap(api.DELETE('/api/v1/auth/sessions/{session_id}', { params: { path: { session_id: id } } })),
    onSuccess: () => {
      void queries.invalidateQueries({ queryKey: ['sessions'] });
      toast('That device has been signed out.');
    },
    onError: (error) => toast(error.message, true),
  });
  return (
    <>
      <PageHeader title="My account" description={user?.email} />
      <Card>
        <h2 className="mb-2 font-semibold">Signed-in devices</h2>
        <ErrorNote error={sessions.error} />
        {sessions.isPending && <Skeleton rows={2} />}
        {sessions.data && (
          <DataTable
            rows={sessions.data}
            rowKey={(s) => s.id}
            columns={[
              { header: 'Device', cell: (s) => s.device_name || (s.client === 'web' ? 'Web browser' : 'Mobile app') },
              { header: 'Last active', cell: (s) => new Date(s.last_used_at).toLocaleString() },
              {
                header: '',
                cell: (s) =>
                  s.current ? <Badge tone="good">This device</Badge> : <Button variant="danger" onClick={() => revoke.mutate(s.id)}>Sign out</Button>,
              },
            ]}
          />
        )}
      </Card>
      <TwoStep />
      <PushPreferences />
      <DeleteAccount />
    </>
  );
}

function PushPreferences() {
  const queries = useQueryClient();
  const toast = useToast();
  const preferences = useQuery({ queryKey: ['preferences'], queryFn: () => unwrap(api.GET('/api/v1/notification-preferences')) });
  const set = useMutation({
    mutationFn: (v: { kind: string; push: boolean }) =>
      unwrap(api.PUT('/api/v1/notification-preferences/{kind}', { params: { path: { kind: v.kind } }, body: { push: v.push } })),
    onSuccess: () => void queries.invalidateQueries({ queryKey: ['preferences'] }),
    onError: (error) => toast(error.message, true),
  });
  return (
    <Card className="mt-4">
      <h2 className="mb-1 font-semibold">Phone notifications</h2>
      <p className="mb-2 text-sm text-muted">Everything also appears under the bell.</p>
      <ErrorNote error={preferences.error} />
      {preferences.data?.map((p) => (
        <label key={p.kind} className="flex items-center gap-2 py-1 text-sm">
          <input type="checkbox" checked={p.push} onChange={(e) => set.mutate({ kind: p.kind, push: e.target.checked })} />
          {p.label}
        </label>
      ))}
    </Card>
  );
}

const field = (event: FormEvent<HTMLFormElement>, name: string) => {
  event.preventDefault();
  return String(new FormData(event.currentTarget).get(name) ?? '');
};

function TwoStep() {
  const { user, reload } = useAuth();
  const toast = useToast();
  const [codes, setCodes] = useState<string[]>([]);
  const setup = useMutation({
    mutationFn: async (password: string) => {
      const made = await unwrap(api.POST('/api/v1/auth/mfa/setup', { body: { password } }));
      return { ...made, image: await QRCode.toDataURL(made.uri, { margin: 1, width: 200 }) };
    },
  });
  const enable = useMutation({
    mutationFn: (code: string) => unwrap(api.POST('/api/v1/auth/mfa/enable', { body: { code } })),
    onSuccess: async (result) => {
      setCodes(result.codes);
      setup.reset();
      await reload();
    },
  });
  const disable = useMutation({
    mutationFn: (body: { password: string; code: string }) => unwrap(api.POST('/api/v1/auth/mfa/disable', { body })),
    onSuccess: async () => {
      setCodes([]);
      await reload();
      toast('Two-step sign-in is off.');
    },
  });
  return (
    <Card className="mt-4 space-y-3">
      <h2 className="font-semibold">Two-step sign-in</h2>
      {codes.length > 0 && (
        <div className="text-sm">
          <p>It is on. Save these recovery codes now; each works once if you lose your phone.</p>
          <ul aria-label="Recovery codes" className="mt-2 grid grid-cols-2 gap-1 font-mono sm:grid-cols-4">
            {codes.map((c) => <li key={c}>{c}</li>)}
          </ul>
        </div>
      )}
      {user?.mfa_enabled ? (
        <form
          className="max-w-sm space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            disable.mutate({ password: String(form.get('password')), code: String(form.get('code')) });
          }}
        >
          <p className="text-sm text-muted">On. Signing in asks for a code from your authenticator app.</p>
          <Input label="Your password" name="password" type="password" required />
          <Input label="Sign-in code" name="code" required />
          <ErrorNote error={disable.error} />
          <Button type="submit" variant="danger" busy={disable.isPending}>Turn off</Button>
        </form>
      ) : setup.data ? (
        <form className="max-w-sm space-y-3" onSubmit={(e) => enable.mutate(field(e, 'code'))}>
          <p className="text-sm">Scan this with an authenticator app, or type the key, then enter the code it shows.</p>
          <img src={setup.data.image} alt="Code to scan with an authenticator app" className="rounded" />
          <p className="font-mono text-sm wrap-anywhere" data-testid="mfa-secret">{setup.data.secret}</p>
          <Input label="Code from the app" name="code" inputMode="numeric" required />
          <ErrorNote error={enable.error} />
          <Button type="submit" busy={enable.isPending}>Turn on</Button>
        </form>
      ) : (
        <form className="max-w-sm space-y-3" onSubmit={(e) => setup.mutate(field(e, 'password'))}>
          <p className="text-sm text-muted">Ask for a code from your phone as well as your password.</p>
          <Input label="Your password" name="password" type="password" required />
          <ErrorNote error={setup.error} />
          <Button type="submit" variant="secondary" busy={setup.isPending}>Set up</Button>
        </form>
      )}
    </Card>
  );
}

function DeleteAccount() {
  const { signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const remove = useMutation({
    mutationFn: (password: string) => unwrap(api.POST('/api/v1/auth/account/delete', { body: { password } })),
    onSuccess: signOut,
  });
  return (
    <Card className="mt-4 space-y-3">
      <h2 className="font-semibold">Delete my account</h2>
      <p className="text-sm text-muted">
        Removes your name, email address and sign-in. Records you created stay with the company, shown as “Deleted user”. This cannot be undone.
      </p>
      {open ? (
        <form className="max-w-sm space-y-3" onSubmit={(e) => remove.mutate(field(e, 'password'))}>
          <Input label="Confirm with your password" name="password" type="password" required />
          <ErrorNote error={remove.error} />
          <div className="flex gap-2">
            <Button type="submit" variant="danger" busy={remove.isPending}>Delete permanently</Button>
            <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
          </div>
        </form>
      ) : (
        <Button variant="danger" onClick={() => setOpen(true)}>Delete my account…</Button>
      )}
    </Card>
  );
}
