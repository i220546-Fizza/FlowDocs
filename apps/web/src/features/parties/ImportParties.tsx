import { unwrap } from '@flowdocs/api-client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { api } from '../../app/auth';
import { useToast } from '../../components/toast';
import { Button, ErrorNote, Modal } from '../../components/ui';
import type { PartyKind } from './partyApi';

const send = (kind: PartyKind, file: File, dryRun: boolean) => {
  const form = new FormData();
  form.append('file', file);
  return unwrap(
    api.POST(kind === 'customers' ? '/api/v1/customers/import' : '/api/v1/vendors/import', {
      params: { query: { dry_run: dryRun } },
      body: form as never,
      bodySerializer: (body) => body as never,
    }),
  );
};

/** Checks the file first; nothing is added until the second button. */
export function ImportParties({ kind, open, onClose }: { kind: PartyKind; open: boolean; onClose: () => void }) {
  const queries = useQueryClient();
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const check = useMutation({ mutationFn: (chosen: File) => send(kind, chosen, true) });
  const run = useMutation({
    mutationFn: () => send(kind, file!, false),
    onSuccess: (result) => {
      void queries.invalidateQueries({ queryKey: [kind] });
      toast(`${result.added} added.`);
      close();
    },
  });
  const close = () => {
    setFile(null);
    check.reset();
    run.reset();
    onClose();
  };
  const found = check.data;
  return (
    <Modal title={`Import ${kind}`} open={open} onClose={close}>
      <div className="space-y-3 text-sm">
        <p className="text-muted">
          A CSV file whose first line names the columns: name, email, phone, tax_number, address, shipping_address, city, country, notes. Only name is required.
        </p>
        <input
          type="file"
          accept=".csv,text/csv"
          aria-label="CSV file"
          onChange={(e) => {
            const chosen = e.target.files?.[0] ?? null;
            setFile(chosen);
            run.reset();
            if (chosen) check.mutate(chosen);
            else check.reset();
          }}
        />
        <ErrorNote error={check.error ?? run.error} />
        {found && (
          <div role="status">
            <p>{found.errors.length ? 'Fix these rows and choose the file again. Nothing will be added until all rows are right.' : `${found.added} ready to add.`}</p>
            {found.errors.map((e) => <p key={e.row} className="text-danger">Row {e.row}: {e.message}</p>)}
            {found.skipped.length > 0 && <p className="text-muted">Already in your list, so left out: {found.skipped.join(', ')}</p>}
          </div>
        )}
        <Button busy={run.isPending} disabled={!found?.added} onClick={() => run.mutate()}>Import</Button>
      </div>
    </Modal>
  );
}
