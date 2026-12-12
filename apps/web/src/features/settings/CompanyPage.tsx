import { unwrap, type CompanyProfile } from '@flowdocs/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api, useAuth } from '../../app/auth';
import { useToast } from '../../components/toast';
import { Button, Card, ErrorNote, Input, PageHeader, Skeleton, Textarea } from '../../components/ui';

const FIELDS: { key: keyof CompanyProfile; label: string; hint?: string }[] = [
  { key: 'name', label: 'Company name' },
  { key: 'legal_name', label: 'Legal name', hint: 'Printed on documents.' },
  { key: 'tax_number', label: 'Tax number (NTN or STRN)' },
  { key: 'email', label: 'Company email' },
  { key: 'phone', label: 'Phone' },
  { key: 'city', label: 'City' },
  { key: 'country', label: 'Country' },
  { key: 'currency', label: 'Currency', hint: 'Three-letter code such as PKR.' },
  { key: 'timezone', label: 'Time zone', hint: 'For example Asia/Karachi.' },
];

export function CompanyPage() {
  const { can, reload } = useAuth();
  const queries = useQueryClient();
  const toast = useToast();
  const company = useQuery({ queryKey: ['company'], queryFn: () => unwrap(api.GET('/api/v1/company')) });
  const save = useMutation({
    mutationFn: (body: CompanyProfile) => unwrap(api.PUT('/api/v1/company', { body })),
    onSuccess: (data) => {
      queries.setQueryData(['company'], data);
      void reload();
      toast('Company settings saved.');
    },
  });
  const editable = can('company.manage');

  return (
    <>
      <PageHeader title="Company settings" description={editable ? 'Used across your documents.' : 'You can view these settings.'} />
      <ErrorNote error={company.error} />
      {company.isPending && <Skeleton />}
      {company.data && (
        <Card>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate(Object.fromEntries(new FormData(e.currentTarget)) as unknown as CompanyProfile);
            }}
          >
            <fieldset disabled={!editable} className="grid gap-4 sm:grid-cols-2">
              {FIELDS.map((f) => (
                <Input key={f.key} name={f.key} label={f.label} hint={f.hint} defaultValue={company.data[f.key] ?? ''} required={f.key === 'name'} />
              ))}
              <div className="sm:col-span-2">
                <Textarea name="address" label="Address" defaultValue={company.data.address} />
              </div>
            </fieldset>
            <ErrorNote error={save.error} />
            {editable && <Button type="submit" busy={save.isPending}>Save changes</Button>}
          </form>
        </Card>
      )}
    </>
  );
}
