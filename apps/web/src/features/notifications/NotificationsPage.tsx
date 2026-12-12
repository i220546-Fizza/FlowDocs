import { unwrap } from '@flowdocs/api-client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';

import { api } from '../../app/auth';
import { Button, Card, EmptyState, ErrorNote, PageHeader, Skeleton } from '../../components/ui';
import { useNotifications } from './Bell';

export function NotificationsPage() {
  const notifications = useNotifications();
  const queries = useQueryClient();
  const navigate = useNavigate();
  const refresh = () => queries.invalidateQueries({ queryKey: ['notifications'] });
  const readAll = useMutation({ mutationFn: () => unwrap(api.POST('/api/v1/notifications/read-all')), onSuccess: refresh });
  const readOne = useMutation({
    mutationFn: (id: string) => unwrap(api.POST('/api/v1/notifications/{notification_id}/read', { params: { path: { notification_id: id } } })),
    onSuccess: refresh,
  });
  return (
    <>
      <PageHeader title="Notifications" actions={!!notifications.data?.unread && <Button variant="secondary" onClick={() => readAll.mutate()}>Mark all as read</Button>} />
      <Card>
        <ErrorNote error={notifications.error} />
        {notifications.isPending && <Skeleton />}
        {notifications.data?.items.length === 0 && <EmptyState title="Nothing yet" />}
        <ul className="divide-y divide-line">
          {notifications.data?.items.map((n) => (
            <li key={n.id}>
              <button
                type="button"
                className={`w-full px-2 py-3 text-left hover:bg-hover ${n.read_at ? 'text-muted' : ''}`}
                onClick={() => {
                  if (!n.read_at) readOne.mutate(n.id);
                  if (n.document_id) void navigate(`/documents/${n.document_id}`);
                }}
              >
                <span className={n.read_at ? '' : 'font-semibold'}>{n.title}</span>
                <span className="block text-sm">{n.body}</span>
                <span className="block text-xs text-muted">{new Date(n.created_at).toLocaleString()}</span>
              </button>
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
