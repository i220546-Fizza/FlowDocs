import { unwrap, type SendingRules as Rules } from '@flowdocs/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api } from '../../app/auth';
import { useToast } from '../../components/toast';
import { Card, ErrorNote } from '../../components/ui';

const CHOICES: { key: keyof Rules; label: string }[] = [
  { key: 'invoice_needs_approval', label: 'Invoices need approval before they are sent' },
  { key: 'invoice_auto_send', label: 'Email an invoice to the customer as soon as it is approved' },
  { key: 'quotation_needs_approval', label: 'Quotations need approval before they are sent' },
  { key: 'quotation_auto_send', label: 'Email a quotation to the customer as soon as it is approved' },
];

export function SendingRules({ editable }: { editable: boolean }) {
  const queries = useQueryClient();
  const toast = useToast();
  const rules = useQuery({ queryKey: ['sending-rules'], queryFn: () => unwrap(api.GET('/api/v1/email/rules')) });
  const save = useMutation({
    mutationFn: (body: Rules) => unwrap(api.PUT('/api/v1/email/rules', { body })),
    onSuccess: (saved) => {
      queries.setQueryData(['sending-rules'], saved);
      toast('Sending rules saved.');
    },
    onError: (error) => toast(error.message, true),
  });
  return (
    <Card>
      <h2 className="mb-2 font-semibold">When documents are sent</h2>
      <ErrorNote error={rules.error} />
      <fieldset disabled={!editable || save.isPending} className="space-y-2 text-sm">
        {rules.data &&
          CHOICES.map(({ key, label }) => (
            <label key={key} className="flex items-start gap-2">
              <input type="checkbox" className="mt-1" checked={rules.data[key]} onChange={(e) => save.mutate({ ...rules.data, [key]: e.target.checked })} />
              {label}
            </label>
          ))}
      </fieldset>
    </Card>
  );
}
