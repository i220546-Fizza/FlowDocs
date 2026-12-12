import {
  ACTIONS,
  DOC_TYPES,
  describeTrigger,
  unwrap,
  type ExecutionOut,
  type WorkflowOut,
} from '@flowdocs/api-client';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';

import { api, useAuth } from '../../app/auth';
import { Pager } from '../../components/Pager';
import { useToast } from '../../components/toast';
import { Badge, Button, Card, DataTable, EmptyState, ErrorNote, PageHeader, Skeleton } from '../../components/ui';

const RUN = { pending: 'Waiting', succeeded: 'Done', skipped: 'Skipped', failed: 'Failed' } as const;
type RunStatus = keyof typeof RUN;

export function WorkflowsPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'runs' ? 'runs' : 'list';
  const manage = useAuth().can('workflows.manage');
  return (
    <>
      <PageHeader
        title="Automations"
        description="When something happens, check conditions, then act."
        actions={manage && <Link to="/workflows/new" className="rounded-lg bg-primary px-3.5 py-2 text-sm font-medium text-on-primary">New automation</Link>}
      />
      <div role="tablist" className="mb-4 flex gap-1">
        {([['list', 'Automations'], ['runs', 'Run history']] as const).map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setParams(key === 'list' ? {} : { tab: key }, { replace: true })} className={`rounded-lg px-4 py-2 text-sm font-medium ${tab === key ? 'bg-primary text-on-primary' : 'hover:bg-hover'}`}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'list' ? <List manage={manage} /> : <Runs manage={manage} />}
    </>
  );
}

function List({ manage }: { manage: boolean }) {
  const queries = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const workflows = useQuery({ queryKey: ['workflows'], queryFn: () => unwrap(api.GET('/api/v1/workflows')) });
  const examples = useQuery({ queryKey: ['workflow-examples'], queryFn: () => unwrap(api.GET('/api/v1/workflows/examples')), enabled: manage });
  const refresh = () => queries.invalidateQueries({ queryKey: ['workflows'] });
  const toggle = useMutation({
    mutationFn: (w: WorkflowOut) => unwrap(api.POST('/api/v1/workflows/{workflow_id}/enabled', { params: { path: { workflow_id: w.id } }, body: { enabled: !w.enabled } })),
    onSuccess: (w) => {
      void refresh();
      toast(w.enabled ? `${w.name} is on.` : `${w.name} is off.`);
    },
    onError: (error) => toast(error.message, true),
  });

  if (workflows.error) return <ErrorNote error={workflows.error} />;
  if (!workflows.data) return <Skeleton />;
  return (
    <div className="space-y-4">
      {workflows.data.length === 0 && (
        <Card>
          <EmptyState title="No automations yet">Start from an example below, or build your own.</EmptyState>
        </Card>
      )}
      {workflows.data.map((w) => (
        <Card key={w.id} className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-semibold">
              {manage ? <Link className="underline" to={`/workflows/${w.id}`}>{w.name}</Link> : w.name}
            </h2>
            <p className="text-sm text-muted">
              {describeTrigger(w.definition.trigger)} → {w.definition.actions.map((a) => ACTIONS[a.type]).join(', then ')}
            </p>
            <p className="text-xs text-muted">
              {w.runs} run{w.runs === 1 ? '' : 's'}
              {w.last_run_at && `, last ${new Date(w.last_run_at).toLocaleString()}`}
            </p>
          </div>
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" role="switch" aria-label={`${w.name} enabled`} checked={w.enabled} disabled={!manage || toggle.isPending} onChange={() => toggle.mutate(w)} />
            {w.enabled ? 'On' : 'Off'}
          </label>
        </Card>
      ))}
      {manage && !!examples.data?.length && (
        <section>
          <h2 className="mb-2 font-semibold">Examples</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {examples.data.map((e) => (
              <Card key={e.key} className="space-y-2">
                <h3 className="font-medium">{e.name}</h3>
                <p className="text-sm text-muted">{e.description}</p>
                <Button variant="secondary" onClick={() => navigate(`/workflows/new?example=${e.key}`)}>Use this</Button>
              </Card>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function Runs({ manage }: { manage: boolean }) {
  const queries = useQueryClient();
  const toast = useToast();
  const [status, setStatus] = useState<RunStatus | ''>('');
  const [page, setPage] = useState(1);
  const runs = useQuery({
    queryKey: ['workflow-runs', status, page],
    queryFn: () => unwrap(api.GET('/api/v1/workflows/executions', { params: { query: { status: status || undefined, page } } })),
    placeholderData: keepPreviousData,
    refetchInterval: 5000,
  });
  const retry = useMutation({
    mutationFn: (id: string) => unwrap(api.POST('/api/v1/workflows/executions/{execution_id}/retry', { params: { path: { execution_id: id } } })),
    onSuccess: () => {
      void queries.invalidateQueries({ queryKey: ['workflow-runs'] });
      toast('Trying again.');
    },
    onError: (error) => toast(error.message, true),
  });
  const subject = (r: ExecutionOut) =>
    r.incoming_id ? (
      <Link className="underline" to={`/storage/${r.incoming_id}`}>{r.filename}</Link>
    ) : (
      <Link className="underline" to={`/documents/${r.document_id}`}>
        {DOC_TYPES[r.doc_type as keyof typeof DOC_TYPES].one} {r.document_number ?? '(draft)'}
      </Link>
    );
  return (
    <Card>
      <select className="input mb-3 max-w-56" aria-label="Run status" value={status} onChange={(e) => { setStatus(e.target.value as RunStatus | ''); setPage(1); }}>
        <option value="">All results</option>
        {Object.entries(RUN).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
      <ErrorNote error={runs.error} />
      {runs.isPending && <Skeleton />}
      {runs.data?.items.length === 0 && <EmptyState title="Nothing has run yet" />}
      {!!runs.data?.items.length && (
        <DataTable
          rows={runs.data.items}
          rowKey={(r) => r.id}
          columns={[
            { header: 'When', cell: (r) => new Date(r.created_at).toLocaleString() },
            { header: 'Automation', cell: (r) => r.workflow_name },
            { header: 'Document', cell: subject },
            {
              header: 'Result',
              cell: (r) => (
                <span>
                  <Badge tone={r.status === 'failed' ? 'bad' : r.status === 'succeeded' ? 'good' : 'neutral'}>{RUN[r.status]}</Badge>
                  <span className="block text-xs text-muted">{r.steps.map((s) => s.detail).join(' ') || r.detail}</span>
                </span>
              ),
            },
            { header: '', cell: (r) => manage && r.status === 'failed' && <Button variant="secondary" onClick={() => retry.mutate(r.id)}>Retry</Button> },
          ]}
        />
      )}
      {runs.data && <Pager page={page} size={25} total={runs.data.total} onPage={setPage} />}
    </Card>
  );
}
