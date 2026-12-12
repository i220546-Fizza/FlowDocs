import { unwrap } from '@flowdocs/api-client';
import { useQuery } from '@tanstack/react-query';

import { api } from '../../app/auth';
import { Card, DataTable, EmptyState, ErrorNote, PageHeader, Skeleton } from '../../components/ui';

export function ActivityPage() {
  const log = useQuery({
    queryKey: ['audit'],
    queryFn: () => unwrap(api.GET('/api/v1/audit-logs', { params: { query: { limit: 100 } } })),
  });
  return (
    <>
      <PageHeader title="Activity log" description="The latest 100 recorded actions." />
      <Card>
        <ErrorNote error={log.error} />
        {log.isPending && <Skeleton />}
        {log.data?.length === 0 && <EmptyState title="No activity yet" />}
        {!!log.data?.length && (
          <DataTable
            rows={log.data}
            rowKey={(a) => a.id}
            columns={[
              { header: 'When', cell: (a) => new Date(a.created_at).toLocaleString() },
              { header: 'Who', cell: (a) => a.actor_name ?? 'System' },
              { header: 'Action', cell: (a) => a.action.replace(/[._]/g, ' ') },
            ]}
          />
        )}
      </Card>
    </>
  );
}
