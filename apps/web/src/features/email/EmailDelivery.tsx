import { unwrap } from '@flowdocs/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { api } from '../../app/auth';
import { useToast } from '../../components/toast';
import { Badge, Button, Card, ErrorNote } from '../../components/ui';
import { EMAIL_STATUS, emailTone } from './status';

/** What happened to the emails of one document, updated while any is still on its way. */
export function EmailDelivery({ documentId }: { documentId: string }) {
  const queries = useQueryClient();
  const toast = useToast();
  const logs = useQuery({
    queryKey: ['emails', 'document', documentId],
    queryFn: () => unwrap(api.GET('/api/v1/email/logs', { params: { query: { document_id: documentId, page_size: 3 } } })),
    refetchInterval: (query) => (query.state.data?.items.some((l) => l.status === 'queued' || l.status === 'sending') ? 3000 : false),
  });
  const latest = logs.data?.items[0]?.status;
  // The document's own status changes when the delivery finishes.
  useEffect(() => {
    if (latest === 'sent' || latest === 'failed') {
      for (const key of ['document', 'timeline']) void queries.invalidateQueries({ queryKey: [key, documentId] });
    }
  }, [latest, documentId, queries]);
  const retry = useMutation({
    mutationFn: (id: string) => unwrap(api.POST('/api/v1/email/logs/{log_id}/retry', { params: { path: { log_id: id } } })),
    onSuccess: () => void queries.invalidateQueries({ queryKey: ['emails'] }),
    onError: (error) => toast(error.message, true),
  });

  return (
    <Card>
      <h2 className="mb-2 font-semibold">Email delivery</h2>
      <ErrorNote error={logs.error} />
      {logs.data && !logs.data.items.length && <p className="text-sm text-muted">This has not been emailed.</p>}
      <ul className="space-y-3 text-sm">
        {logs.data?.items.map((l) => (
          <li key={l.id}>
            <Badge tone={emailTone(l.status)}>{EMAIL_STATUS[l.status]}</Badge>
            <span className="block text-muted wrap-anywhere">{l.recipients.join(', ')} · {new Date(l.created_at).toLocaleString()}</span>
            {l.error && <span className="block text-danger wrap-anywhere">{l.error}</span>}
            {l.status === 'queued' && <span className="block text-muted">If this does not change within a minute, the background worker is not running.</span>}
            {l.status === 'failed' && <Button variant="secondary" className="mt-1" busy={retry.isPending} onClick={() => retry.mutate(l.id)}>Retry</Button>}
          </li>
        ))}
      </ul>
    </Card>
  );
}
