import {
  ACTIONS,
  DOC_TYPES,
  RECEIVABLE_TYPES,
  TRIGGERS,
  actionsFor,
  isTimed,
  newAction,
  unwrap,
  type DocType,
  type WorkflowAction,
  type WorkflowCondition,
  type WorkflowDefinition,
  type WorkflowTrigger,
} from '@flowdocs/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';

import { api } from '../../app/auth';
import { useToast } from '../../components/toast';
import { Button, Card, EmptyState, ErrorNote, Input, PageHeader, Select, Skeleton, Textarea } from '../../components/ui';

const blank: WorkflowDefinition = {
  trigger: { type: 'document.created', doc_type: 'invoice', days: 3 },
  conditions: [],
  actions: [newAction('request_approval')],
};

const OPERATORS = { gt: 'is more than', gte: 'is at least', lt: 'is less than', lte: 'is at most', eq: 'is', ne: 'is not' } as const;

export function BuilderPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const workflows = useQuery({ queryKey: ['workflows'], queryFn: () => unwrap(api.GET('/api/v1/workflows')), enabled: !!id });
  const examples = useQuery({ queryKey: ['workflow-examples'], queryFn: () => unwrap(api.GET('/api/v1/workflows/examples')), enabled: !id && !!params.get('example') });
  const error = workflows.error ?? examples.error;
  if (error) return <ErrorNote error={error} />;
  if (id) {
    if (!workflows.data) return <Skeleton />;
    const found = workflows.data.find((w) => w.id === id);
    return found ? <Builder key={id} id={id} name={found.name} start={found.definition} /> : <EmptyState title="Automation not found" />;
  }
  if (params.get('example')) {
    if (!examples.data) return <Skeleton />;
    const example = examples.data.find((e) => e.key === params.get('example'));
    return <Builder name={example?.name ?? ''} start={example?.definition ?? blank} />;
  }
  return <Builder name="" start={blank} />;
}

function Node({ step, title, children, tools }: { step: string; title?: string; children: ReactNode; tools?: ReactNode }) {
  return (
    <li className="relative pb-6 last:pb-0 before:absolute before:top-full before:left-8 before:-mt-6 before:h-6 before:border-l-2 before:border-line last:before:hidden">
      <Card className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold">
            <span className="mr-2 rounded-md bg-hover px-2 py-0.5 text-xs uppercase">{step}</span>
            {title}
          </h2>
          <div className="flex gap-1">{tools}</div>
        </div>
        {children}
      </Card>
    </li>
  );
}

function IconButton({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick} className="rounded p-1.5 hover:bg-hover disabled:opacity-30">
      {children}
    </button>
  );
}

function Builder({ id, name: initialName, start }: { id?: string; name: string; start: WorkflowDefinition }) {
  const navigate = useNavigate();
  const toast = useToast();
  const queries = useQueryClient();
  const [name, setName] = useState(initialName);
  const [trigger, setTrigger] = useState<WorkflowTrigger>(start.trigger);
  const [conditions, setConditions] = useState<WorkflowCondition[]>(start.conditions ?? []);
  const [actions, setActions] = useState<WorkflowAction[]>(start.actions);
  const roles = useQuery({ queryKey: ['workflow-roles'], queryFn: () => unwrap(api.GET('/api/v1/workflows/roles')) });
  const done = (message: string) => () => {
    void queries.invalidateQueries({ queryKey: ['workflows'] });
    toast(message);
    navigate('/workflows');
  };
  const save = useMutation({
    mutationFn: () => {
      const body = { name, definition: { trigger, conditions, actions } };
      return id
        ? unwrap(api.PUT('/api/v1/workflows/{workflow_id}', { params: { path: { workflow_id: id } }, body }))
        : unwrap(api.POST('/api/v1/workflows', { body }));
    },
    onSuccess: done(id ? 'Saved.' : 'Saved. Switch it on when you are ready.'),
  });
  const remove = useMutation({
    mutationFn: () => unwrap(api.DELETE('/api/v1/workflows/{workflow_id}', { params: { path: { workflow_id: id! } } })),
    onSuccess: done('Deleted.'),
    onError: (error) => toast(error.message, true),
  });

  const changeTrigger = (next: WorkflowTrigger) => {
    setTrigger(next);
    // Keep only the actions that make sense for the new trigger.
    const allowed = actionsFor(next.type);
    setActions((list) => list.filter((a) => allowed.includes(a.type)));
  };
  const editCondition = (i: number, change: Partial<WorkflowCondition>) =>
    setConditions((list) => list.map((c, n) => (n === i ? { ...c, ...change } : c)));
  const editAction = (i: number, change: Partial<WorkflowAction>) =>
    setActions((list) => list.map((a, n) => (n === i ? { ...a, ...change } : a)));
  const move = (i: number, by: number) =>
    setActions((list) => {
      const next = [...list];
      [next[i], next[i + by]] = [next[i + by], next[i]];
      return next;
    });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };

  return (
    <form onSubmit={submit} className="mx-auto max-w-2xl space-y-4">
      <PageHeader title={id ? 'Edit automation' : 'New automation'} />
      <Input label="Name" required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
      <ol>
        <Node step="When">
          <Select label="Trigger" value={trigger.type} onChange={(e) => changeTrigger({ ...trigger, type: e.target.value as WorkflowTrigger['type'] })}>
            {Object.entries(TRIGGERS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
          {isTimed(trigger.type) ? (
            <Input label="Days" type="number" min={0} max={365} required value={trigger.days} onChange={(e) => setTrigger({ ...trigger, days: Number(e.target.value) })} hint="Only documents that were approved and sent are included." />
          ) : (
            <Select label="Document type" value={trigger.doc_type ?? ''} onChange={(e) => setTrigger({ ...trigger, doc_type: (e.target.value || null) as DocType | null })}>
              <option value="">Any document</option>
              {(trigger.type === 'incoming.received' ? RECEIVABLE_TYPES : (Object.keys(DOC_TYPES) as DocType[])).map((k) => <option key={k} value={k}>{DOC_TYPES[k].one}</option>)}
            </Select>
          )}
        </Node>

        <Node step="Only if" title={conditions.length ? 'All of these are true' : 'No conditions'}>
          {conditions.map((c, i) => (
            <div key={i} className="flex flex-wrap items-end gap-2">
              <Select label="Field" value={c.field} onChange={(e) => editCondition(i, e.target.value === 'currency' ? { field: 'currency', op: 'eq', value: 'PKR' } : { field: 'total', op: 'gt', value: '100000' })}>
                <option value="total">Total amount</option>
                <option value="currency">Currency</option>
              </Select>
              <Select label="Comparison" value={c.op} onChange={(e) => editCondition(i, { op: e.target.value as WorkflowCondition['op'] })}>
                {Object.entries(OPERATORS)
                  .filter(([op]) => c.field === 'total' || op === 'eq' || op === 'ne')
                  .map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select>
              <Input label="Value" required value={c.value} inputMode={c.field === 'total' ? 'decimal' : 'text'} onChange={(e) => editCondition(i, { value: e.target.value })} />
              <IconButton label="Remove condition" onClick={() => setConditions(conditions.filter((_, n) => n !== i))}><Trash2 size={16} /></IconButton>
            </div>
          ))}
          <Button variant="ghost" onClick={() => setConditions([...conditions, { field: 'total', op: 'gt', value: '100000' }])}><Plus size={16} /> Add condition</Button>
        </Node>

        {actions.map((a, i) => (
          <Node
            key={i}
            step={i === 0 ? 'Then' : 'And then'}
            title={ACTIONS[a.type]}
            tools={
              <>
                <IconButton label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={16} /></IconButton>
                <IconButton label="Move down" disabled={i === actions.length - 1} onClick={() => move(i, 1)}><ArrowDown size={16} /></IconButton>
                <IconButton label="Remove action" onClick={() => setActions(actions.filter((_, n) => n !== i))}><Trash2 size={16} /></IconButton>
              </>
            }
          >
            {a.type !== 'email_party' && (
              <Select label={a.type === 'request_approval' ? 'Ask which role' : a.type === 'notify' ? 'Who to notify' : 'Which role receives it'} required={a.type !== 'request_approval'} value={a.role_id ?? ''} onChange={(e) => editAction(i, { role_id: e.target.value || null })}>
                <option value="">{a.type === 'request_approval' ? 'Everyone who can approve' : 'Choose a role'}</option>
                {roles.data?.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </Select>
            )}
            {a.type === 'notify' && <Input label="Message" maxLength={300} value={a.message ?? ''} onChange={(e) => editAction(i, { message: e.target.value })} />}
            {a.type === 'email_party' && (
              <>
                <Input label="Subject" maxLength={300} value={a.subject ?? ''} placeholder="Leave empty for the standard subject" onChange={(e) => editAction(i, { subject: e.target.value })} />
                <Textarea label="Message" rows={5} value={a.body ?? ''} placeholder="Leave empty for the standard message" onChange={(e) => editAction(i, { body: e.target.value })} />
                <p className="text-xs text-muted">The PDF is attached. You can use {'{party}, {number}, {total}, {balance}, {due_date} and {company}'}.</p>
              </>
            )}
          </Node>
        ))}
      </ol>
      <div className="flex flex-wrap gap-2">
        {actionsFor(trigger.type).map((type) => (
          <Button key={type} variant="secondary" onClick={() => setActions([...actions, newAction(type)])}><Plus size={16} /> {ACTIONS[type]}</Button>
        ))}
      </div>
      <ErrorNote error={save.error} />
      <div className="flex justify-between gap-2">
        {id ? <Button variant="danger" busy={remove.isPending} onClick={() => remove.mutate()}>Delete</Button> : <span />}
        <Button type="submit" busy={save.isPending} disabled={!actions.length}>Save automation</Button>
      </div>
    </form>
  );
}
