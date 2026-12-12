import { getReadiness, type Readiness } from '@flowdocs/api-client';
import { useCallback, useEffect, useState } from 'react';

import { api } from '../lib/api';

type State = { kind: 'loading' } | { kind: 'error' } | { kind: 'done'; data: Readiness };

export function SystemStatus() {
  const [state, setState] = useState<State>({ kind: 'loading' });

  const check = useCallback(async () => {
    setState({ kind: 'loading' });
    try {
      setState({ kind: 'done', data: await getReadiness(api) });
    } catch {
      setState({ kind: 'error' });
    }
  }, []);

  useEffect(() => {
    void check();
  }, [check]);

  return (
    <section className="w-full max-w-md rounded-2xl bg-surface p-6 shadow-sm">
      <h2 className="text-lg font-semibold">System status</h2>
      <div role="status" className="mt-4 space-y-2">
        {state.kind === 'loading' && <p className="text-muted">Checking…</p>}
        {state.kind === 'error' && <p className="text-danger">Cannot reach the FlowDocs API.</p>}
        {state.kind === 'done' && (
          <>
            <Row label="Database" ok={state.data.database} />
            <Row label="Job queue" ok={state.data.queue} />
          </>
        )}
      </div>
      <button
        type="button"
        onClick={() => void check()}
        disabled={state.kind === 'loading'}
        className="mt-5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-on-primary disabled:opacity-60"
      >
        Check again
      </button>
    </section>
  );
}

function Row({ label, ok }: { label: string; ok: boolean }) {
  return (
    <p className="flex justify-between">
      <span>{label}</span>
      <span className={ok ? 'text-primary' : 'text-danger'}>{ok ? 'Connected' : 'Unavailable'}</span>
    </p>
  );
}
