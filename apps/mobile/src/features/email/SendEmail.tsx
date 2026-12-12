import { unwrap } from '@flowdocs/api-client';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';

import { Button, Card, ErrorText, Field, Label } from '../../components/ui';
import { api } from '../../lib/api';

const split = (value: string) => value.split(/[,;\s]+/).filter(Boolean);
type Draft = { to: string[]; cc: string[]; subject: string; body: string };

export function SendEmail({ documentId }: { documentId: string }) {
  const draft = useQuery({
    queryKey: ['email-draft', documentId],
    queryFn: () =>
      unwrap(api.GET('/api/v1/email/draft', { params: { query: { document_id: documentId } } })),
  });
  const logs = useQuery({
    queryKey: ['emails', documentId],
    queryFn: () =>
      unwrap(api.GET('/api/v1/email/logs', { params: { query: { document_id: documentId } } })),
    refetchInterval: 10_000,
  });
  return (
    <Card>
      <Label bold>Email</Label>
      <ErrorText error={draft.error ?? logs.error} />
      {draft.data && !draft.data.account_ready && (
        <Label muted>Set up a sending account in the web app first.</Label>
      )}
      {draft.data?.account_ready && <Form documentId={documentId} draft={draft.data} onSent={() => void logs.refetch()} />}
      {logs.data?.items.map((log) => (
        <Label key={log.id} muted>
          {log.recipients.join(', ')}: {log.status === 'sent' ? 'accepted by mail server' : log.status}
          {log.error ? ` (${log.error})` : ''}
        </Label>
      ))}
    </Card>
  );
}

function Form({ documentId, draft, onSent }: { documentId: string; draft: Draft; onSent: () => void }) {
  const [to, setTo] = useState(draft.to.join(', '));
  const [subject, setSubject] = useState(draft.subject);
  const [body, setBody] = useState(draft.body);
  const key = useRef(`m-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const send = useMutation({
    mutationFn: () =>
      unwrap(
        api.POST('/api/v1/email/send', {
          body: { document_id: documentId, to: split(to), cc: draft.cc, subject, body },
          params: { header: { 'idempotency-key': key.current } },
        }),
      ),
    onSuccess: () => {
      // A later, deliberate send is a new request.
      key.current = `m-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      onSent();
    },
  });
  return (
    <>
      <Field label="To" value={to} onChangeText={setTo} autoCapitalize="none" keyboardType="email-address" />
      <Field label="Subject" value={subject} onChangeText={setSubject} />
      <Field label="Message" value={body} onChangeText={setBody} multiline />
      <ErrorText error={send.error} />
      {send.isSuccess && <Label>Queued. The PDF is attached automatically.</Label>}
      <Button title="Send email" busy={send.isPending} onPress={() => send.mutate()} />
    </>
  );
}
