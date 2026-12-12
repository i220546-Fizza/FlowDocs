import { DOC_TYPES, STATUS_LABELS, formatMoney, unwrap, type DocumentOut } from '@flowdocs/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Linking } from 'react-native';

import { Button, Card, ErrorText, Field, Label, Screen } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { SendEmail } from '../email/SendEmail';
import { InvoicePayments } from '../payments/RecordPayment';

export function DocumentScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const document = useQuery({
    queryKey: ['document', id],
    queryFn: () =>
      unwrap(api.GET('/api/v1/documents/{document_id}', { params: { path: { document_id: id } } })),
  });
  return (
    <Screen>
      <ErrorText error={document.error} />
      {document.isPending && <Label muted>Loading…</Label>}
      {document.data && <Details document={document.data} />}
    </Screen>
  );
}

function Details({ document: d }: { document: DocumentOut }) {
  const { can } = useAuth();
  const queries = useQueryClient();
  const info = DOC_TYPES[d.doc_type];
  const path = { params: { path: { document_id: d.id } } };

  const act = useMutation({
    mutationFn: (run: () => Promise<DocumentOut>) => run(),
    onSuccess: (saved) => {
      queries.setQueryData(['document', saved.id], saved);
      void queries.invalidateQueries({ queryKey: ['documents'] });
      if (saved.id !== d.id) {
        router.replace({ pathname: '/documents/[id]', params: { id: saved.id } });
      }
    },
  });
  const openPdf = useMutation({
    mutationFn: async () => {
      const link = await unwrap(api.POST('/api/v1/documents/{document_id}/pdf-link', path));
      await Linking.openURL(link.url);
    },
  });
  const [comment, setComment] = useState('');
  const open = d.lifecycle === 'draft' || d.lifecycle === 'rejected';
  const pending = d.lifecycle === 'pending_approval';
  const approve = () =>
    Alert.alert('Approve this document?', 'It gets a number and can no longer be edited.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Approve',
        onPress: () =>
          act.mutate(() =>
            unwrap(
              api.POST('/api/v1/documents/{document_id}/approve', {
                ...path,
                body: { version: d.version },
              }),
            ),
          ),
      },
    ]);

  return (
    <>
      <Card>
        <Label bold>
          {info.one} {d.number ?? '(draft)'}
        </Label>
        <Label>{d.party_name}</Label>
        <Label muted>
          {STATUS_LABELS[d.status]} · {d.issue_date}
          {d.due_date ? ` · due ${d.due_date}` : ''}
        </Label>
      </Card>
      <Card>
        {d.items.map((item, index) => (
          <Label key={index}>
            {item.description}: {Number(item.quantity)} {item.unit}
            {info.priced ? ` × ${item.unit_price} = ${item.amount}` : ''}
          </Label>
        ))}
        {info.priced && (
          <>
            <Label muted>Tax {d.tax}</Label>
            <Label bold>Total {formatMoney(d.total, d.currency)}</Label>
          </>
        )}
      </Card>
      <ErrorText error={act.error ?? openPdf.error} />
      <Button title="Open PDF" busy={openPdf.isPending} onPress={() => openPdf.mutate()} />
      {d.lifecycle === 'draft' && can('documents.manage') && !can('documents.approve') && (
        <Button
          title="Submit for approval"
          busy={act.isPending}
          onPress={() =>
            act.mutate(() =>
              unwrap(
                api.POST('/api/v1/documents/{document_id}/submit', {
                  ...path,
                  body: { version: d.version },
                }),
              ),
            )
          }
        />
      )}
      {(d.lifecycle === 'draft' || pending) && can('documents.approve') && (
        <Button title="Approve" busy={act.isPending} onPress={approve} />
      )}
      {pending && can('documents.approve') && (
        <Card>
          <Field label="Reason for rejecting" value={comment} onChangeText={setComment} />
          <Button
            quiet
            title="Reject"
            onPress={() =>
              comment.trim().length >= 3 &&
              act.mutate(() =>
                unwrap(
                  api.POST('/api/v1/documents/{document_id}/reject', {
                    ...path,
                    body: { version: d.version, comment: comment.trim() },
                  }),
                ),
              )
            }
          />
        </Card>
      )}
      {open && can('documents.manage') && (
        <Button
          quiet
          title="Edit"
          onPress={() => router.push({ pathname: '/documents/edit', params: { id: d.id } })}
        />
      )}
      {d.doc_type === 'invoice' && d.lifecycle === 'approved' && can('payments.view') && (
        <InvoicePayments invoice={{ ...d, customer_id: d.customer_id! }} />
      )}
      {d.lifecycle === 'approved' && can('email.send') && <SendEmail documentId={d.id} />}
      {can('documents.manage') &&
        d.converts_to.map((type) => (
          <Button
            key={type}
            quiet
            title={`Create ${DOC_TYPES[type].one.toLowerCase()}`}
            onPress={() =>
              act.mutate(() =>
                unwrap(
                  api.POST('/api/v1/documents/{document_id}/convert', {
                    ...path,
                    body: { doc_type: type },
                  }),
                ),
              )
            }
          />
        ))}
    </>
  );
}
