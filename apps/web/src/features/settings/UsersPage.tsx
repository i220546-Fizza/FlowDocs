import { unwrap, type RoleOut, type UserOut } from '@flowdocs/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';

import { api, useAuth } from '../../app/auth';
import { useToast } from '../../components/toast';
import { Badge, Button, Card, DataTable, ErrorNote, Input, Modal, PageHeader, Select, Skeleton } from '../../components/ui';

const useRoles = () => useQuery({ queryKey: ['roles'], queryFn: () => unwrap(api.GET('/api/v1/roles')) });

/** Runs a change, reports it and refreshes the lists on this page. */
function useChange<V>(run: (value: V) => Promise<unknown>, done: string, after?: () => void) {
  const queries = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: run,
    onSuccess: () => {
      for (const key of ['users', 'roles', 'invitations']) void queries.invalidateQueries({ queryKey: [key] });
      toast(done);
      after?.();
    },
    onError: (error) => toast(error.message, true),
  });
}

export function UsersPage() {
  const [tab, setTab] = useState<'people' | 'roles'>('people');
  return (
    <>
      <PageHeader title="Users and roles" description="Who can sign in, and what they can do." />
      <div role="tablist" className="mb-4 flex gap-1">
        {(['people', 'roles'] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={`rounded-lg px-4 py-2 text-sm font-medium capitalize ${tab === t ? 'bg-primary text-on-primary' : 'hover:bg-hover'}`}
          >
            {t}
          </button>
        ))}
      </div>
      {tab === 'people' ? <People /> : <Roles />}
    </>
  );
}

function People() {
  const { can, user: self } = useAuth();
  const manage = can('users.manage');
  const users = useQuery({ queryKey: ['users'], queryFn: () => unwrap(api.GET('/api/v1/users')) });
  const invitations = useQuery({ queryKey: ['invitations'], queryFn: () => unwrap(api.GET('/api/v1/invitations')) });
  const roles = useRoles();
  const [inviting, setInviting] = useState(false);
  const [editing, setEditing] = useState<UserOut | null>(null);
  const [search, setSearch] = useState('');

  const revoke = useChange(
    (id: string) => unwrap(api.DELETE('/api/v1/invitations/{invitation_id}', { params: { path: { invitation_id: id } } })),
    'Invitation withdrawn.',
  );
  const invite = useChange(
    (v: { email: string; role_id: string }) => unwrap(api.POST('/api/v1/invitations', { body: v })),
    'Invitation sent.',
    () => setInviting(false),
  );
  const update = useChange(
    (v: { id: string; name: string; role_ids: string[]; is_active: boolean }) =>
      unwrap(
        api.PATCH('/api/v1/users/{user_id}', {
          params: { path: { user_id: v.id } },
          body: { name: v.name, role_ids: v.role_ids, is_active: v.is_active },
        }),
      ),
    'User updated.',
    () => setEditing(null),
  );

  const shown = users.data?.filter((u) => `${u.name} ${u.email}`.toLowerCase().includes(search.toLowerCase()));

  const submitEdit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    update.mutate({
      id: editing!.id,
      name: String(form.get('name')),
      role_ids: form.getAll('role').map(String),
      is_active: form.get('active') === 'on',
    });
  };

  return (
    <div className="space-y-4">
      <Card>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <input className="input max-w-xs" placeholder="Search name or email" aria-label="Search users" value={search} onChange={(e) => setSearch(e.target.value)} />
          {manage && <Button onClick={() => setInviting(true)}>Invite user</Button>}
        </div>
        <ErrorNote error={users.error} />
        {users.isPending && <Skeleton />}
        {shown && (
          <DataTable
            rows={shown}
            rowKey={(u) => u.id}
            onRowClick={manage ? setEditing : undefined}
            columns={[
              { header: 'Name', cell: (u) => u.name },
              { header: 'Email', cell: (u) => u.email },
              { header: 'Role', cell: (u) => u.roles.map((r) => r.name).join(', ') },
              { header: 'Status', cell: (u) => <Badge tone={u.is_active ? 'good' : 'bad'}>{u.is_active ? 'Active' : 'Disabled'}</Badge> },
            ]}
          />
        )}
      </Card>

      {!!invitations.data?.length && (
        <Card>
          <h2 className="mb-2 font-semibold">Pending invitations</h2>
          <DataTable
            rows={invitations.data}
            rowKey={(i) => i.id}
            columns={[
              { header: 'Email', cell: (i) => i.email },
              { header: 'Role', cell: (i) => i.role.name },
              { header: 'Expires', cell: (i) => new Date(i.expires_at).toLocaleDateString() },
              { header: '', cell: (i) => manage && <Button variant="danger" onClick={() => revoke.mutate(i.id)}>Withdraw</Button> },
            ]}
          />
        </Card>
      )}

      <Modal title="Invite user" open={inviting} onClose={() => setInviting(false)}>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            invite.mutate({ email: String(form.get('email')), role_id: String(form.get('role_id')) });
          }}
        >
          <Input label="Email" name="email" type="email" required />
          <Select label="Role" name="role_id" required>
            {roles.data?.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </Select>
          <Button type="submit" busy={invite.isPending}>Send invitation</Button>
        </form>
      </Modal>

      <Modal title="Edit user" open={!!editing} onClose={() => setEditing(null)}>
        {editing && (
          <form className="space-y-4" onSubmit={submitEdit}>
            <Input label="Name" name="name" defaultValue={editing.name} required />
            <fieldset>
              <legend className="mb-1 text-sm font-medium">Roles</legend>
              {roles.data?.map((r) => (
                <label key={r.id} className="flex items-center gap-2 py-1 text-sm">
                  <input type="checkbox" name="role" value={r.id} defaultChecked={editing.roles.some((x) => x.id === r.id)} />
                  {r.name}
                </label>
              ))}
            </fieldset>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="active" defaultChecked={editing.is_active} disabled={editing.id === self?.id} />
              Account is active
              {editing.id === self?.id && <input type="hidden" name="active" value="on" />}
            </label>
            <Button type="submit" busy={update.isPending}>Save</Button>
          </form>
        )}
      </Modal>
    </div>
  );
}

function Roles() {
  const { can } = useAuth();
  const manage = can('roles.manage');
  const roles = useRoles();
  const permissions = useQuery({ queryKey: ['permissions'], queryFn: () => unwrap(api.GET('/api/v1/permissions')) });
  const [editing, setEditing] = useState<RoleOut | 'new' | null>(null);
  const role = editing === 'new' ? null : editing;

  const save = useChange(
    (body: { name: string; description: string; permissions: string[] }) =>
      role
        ? unwrap(api.PUT('/api/v1/roles/{role_id}', { params: { path: { role_id: role.id } }, body }))
        : unwrap(api.POST('/api/v1/roles', { body })),
    'Role saved.',
    () => setEditing(null),
  );
  const remove = useChange(
    (id: string) => unwrap(api.DELETE('/api/v1/roles/{role_id}', { params: { path: { role_id: id } } })),
    'Role deleted.',
    () => setEditing(null),
  );

  return (
    <Card>
      <div className="mb-3 flex justify-end">{manage && <Button onClick={() => setEditing('new')}>New role</Button>}</div>
      <ErrorNote error={roles.error} />
      {roles.isPending && <Skeleton />}
      {roles.data && (
        <DataTable
          rows={roles.data}
          rowKey={(r) => r.id}
          onRowClick={manage ? (r) => !r.locked && setEditing(r) : undefined}
          columns={[
            { header: 'Role', cell: (r) => r.name },
            { header: 'Description', cell: (r) => r.description },
            { header: 'Permissions', cell: (r) => (r.locked ? 'Everything' : r.permissions.length) },
            { header: 'Type', cell: (r) => <Badge>{r.locked ? 'Built-in, locked' : r.is_system ? 'Built-in' : 'Custom'}</Badge> },
          ]}
        />
      )}
      <Modal title={role ? `Edit ${role.name}` : 'New role'} open={!!editing} onClose={() => setEditing(null)}>
        {editing && (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              save.mutate({
                name: role?.is_system ? role.name : String(form.get('name')),
                description: String(form.get('description')),
                permissions: form.getAll('permission').map(String),
              });
            }}
          >
            <Input label="Name" name="name" defaultValue={role?.name} disabled={role?.is_system} required />
            <Input label="Description" name="description" defaultValue={role?.description} maxLength={300} />
            <fieldset>
              <legend className="mb-1 text-sm font-medium">Permissions</legend>
              {permissions.data?.map((p) => (
                <label key={p.code} className="flex items-center gap-2 py-1 text-sm">
                  <input type="checkbox" name="permission" value={p.code} defaultChecked={role?.permissions.includes(p.code)} />
                  {p.label}
                </label>
              ))}
            </fieldset>
            <div className="flex justify-between">
              <Button type="submit" busy={save.isPending}>Save role</Button>
              {role && !role.is_system && <Button variant="danger" onClick={() => remove.mutate(role.id)}>Delete role</Button>}
            </div>
          </form>
        )}
      </Modal>
    </Card>
  );
}
