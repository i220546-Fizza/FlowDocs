import { unwrap } from '@flowdocs/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, type FormEvent } from 'react';
import { Link } from 'react-router';

import { api } from '../../app/auth';
import { useToast } from '../../components/toast';
import { Button, ErrorNote, Input, Skeleton, Textarea } from '../../components/ui';

const split = (value: string) => value.split(/[,;\s]+/).filter(Boolean);

export function SendEmail({ documentId, onDone }: { documentId: string; onDone: () => void }) {
  const queries = useQueryClient();
  const toast = useToast();
  const key = useRef(crypto.randomUUID());
  const draft = useQuery({
    queryKey: ['email-draft', documentId],
    queryFn: () => unwrap(api.GET('/api/v1/email/draft', { params: { query: { document_id: documentId } } })),
    gcTime: 0,
  });
  const send = useMutation({
    mutationFn: (v: { to: string[]; cc: string[]; bcc: string[]; subject: string; body: string }) =>
      unwrap(api.POST('/api/v1/email/send', { body: { document_id: documentId, ...v }, params: { header: { 'idempotency-key': key.current } } })),
    onSuccess: () => {
      for (const k of ['emails', 'timeline', 'document']) void queries.invalidateQueries({ queryKey: [k] });
      toast('Email queued. Check the Email page for delivery status.');
      onDone();
    },
  });

  if (draft.error) return <ErrorNote error={draft.error} />;
  if (!draft.data) return <Skeleton />;
  if (!draft.data.account_ready) {
    return (
      <p className="text-sm">
        No sending account is set up yet. <Link className="text-primary underline" to="/email?tab=account">Set one up</Link>
      </p>
    );
  }
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    send.mutate({ to: split(String(form.get('to'))), cc: split(String(form.get('cc'))), bcc: split(String(form.get('bcc'))), subject: String(form.get('subject')), body: String(form.get('body')) });
  };
  return (
    <form className="space-y-3" onSubmit={submit}>
      <Input label="To" name="to" required defaultValue={draft.data.to.join(', ')} hint="Separate several addresses with commas." />
      <Input label="CC" name="cc" defaultValue={draft.data.cc.join(', ')} />
      <Input label="BCC" name="bcc" hint="Hidden from the other recipients." />
      <Input label="Subject" name="subject" required defaultValue={draft.data.subject} />
      <Textarea label="Message" name="body" required defaultValue={draft.data.body} />
      <p className="text-xs text-muted">The PDF is attached automatically.</p>
      <ErrorNote error={send.error} />
      <Button type="submit" busy={send.isPending}>Send</Button>
    </form>
  );
}
