import { unwrap } from '@flowdocs/api-client';
import { useQuery } from '@tanstack/react-query';
import { Bell as BellIcon } from 'lucide-react';
import { Link } from 'react-router';

import { api } from '../../app/auth';

export const useNotifications = () =>
  useQuery({
    queryKey: ['notifications'],
    queryFn: () => unwrap(api.GET('/api/v1/notifications', { params: { query: { limit: 50 } } })),
    refetchInterval: 30_000,
    refetchOnMount: 'always',
  });

export function Bell() {
  const unread = useNotifications().data?.unread ?? 0;
  return (
    <Link to="/notifications" aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'} className="relative rounded p-2 hover:bg-hover">
      <BellIcon size={18} aria-hidden />
      {unread > 0 && (
        <span className="absolute -top-0.5 -right-0.5 min-w-4 rounded-full bg-primary px-1 text-center text-[10px] leading-4 text-on-primary">{unread > 99 ? '99+' : unread}</span>
      )}
    </Link>
  );
}
