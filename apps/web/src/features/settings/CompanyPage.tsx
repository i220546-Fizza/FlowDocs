import { unwrap, type CompanyProfile } from '@flowdocs/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { useSearchParams } from 'react-router';

import { api, useAuth } from '../../app/auth';
import { useToast } from '../../components/toast';
import { Button, Card, ErrorNote, Input, PageHeader, Skeleton, Textarea } from '../../components/ui';
import { BrandingSettings, NumberingSettings, TaxRateSettings } from './DocumentSettings';
import { YourData } from './YourData';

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

const TABS = { profile: 'Profile', branding: 'Branding', taxes: 'Tax rates', numbering: 'Numbering', data: 'Your data' } as const;

export function CompanyPage() {
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') ?? 'profile') as keyof typeof TABS;
  const isAdmin = useAuth().user?.roles.some((r) => r.name === 'Company Admin') ?? false;
  return (
    <>
      <PageHeader title="Company settings" description="Used across your documents." />
      <div role="tablist" className="mb-4 flex flex-wrap gap-1">
        {Object.entries(TABS).filter(([key]) => key !== 'data' || isAdmin).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setParams(key === 'profile' ? {} : { tab: key }, { replace: true })}
            className={`rounded-lg px-4 py-2 text-sm font-medium ${tab === key ? 'bg-primary text-on-primary' : 'hover:bg-hover'}`}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === 'profile' && <Profile />}
      {tab === 'branding' && <BrandingSettings />}
      {tab === 'taxes' && <TaxRateSettings />}
      {tab === 'numbering' && <NumberingSettings />}
      {tab === 'data' && <YourData />}
    </>
  );
}

function Profile() {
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
      {!editable && <p className="mb-3 text-sm text-muted">You can view these settings.</p>}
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
