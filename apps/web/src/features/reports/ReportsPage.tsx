import { unwrap } from '@flowdocs/api-client';
import { useQuery } from '@tanstack/react-query';

import { api } from '../../app/auth';
import { useToast } from '../../components/toast';
import { Button, Card, EmptyState, ErrorNote, PageHeader, Skeleton } from '../../components/ui';
import { ReceivablesTable } from './ReceivablesTable';

function save(name: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  link.click();
  URL.revokeObjectURL(url);
}

export function ReportsPage() {
  const toast = useToast();
  const rows = useQuery({ queryKey: ['receivables'], queryFn: () => unwrap(api.GET('/api/v1/reports/receivables')) });
  const download = async (name: 'receivables' | 'revenue') => {
    try {
      const csv = await unwrap(
        name === 'receivables'
          ? api.GET('/api/v1/reports/receivables.csv', { parseAs: 'text' })
          : api.GET('/api/v1/reports/revenue.csv', { parseAs: 'text' }),
      );
      save(`${name}.csv`, csv as string);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not download.', true);
    }
  };
  return (
    <>
      <PageHeader
        title="Reports"
        description="Who owes what, and what came in."
        actions={
          <>
            <Button variant="secondary" onClick={() => void download('receivables')}>Outstanding (CSV)</Button>
            <Button variant="secondary" onClick={() => void download('revenue')}>Monthly revenue (CSV)</Button>
          </>
        }
      />
      <Card>
        <h2 className="mb-3 font-semibold">Outstanding by age</h2>
        <ErrorNote error={rows.error} />
        {rows.isPending && <Skeleton />}
        {rows.data?.length === 0 && <EmptyState title="Nothing is outstanding" />}
        {!!rows.data?.length && <ReceivablesTable rows={rows.data} />}
      </Card>
    </>
  );
}
