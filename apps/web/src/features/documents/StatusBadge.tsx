import { STATUS_LABELS, type DocStatus } from '@flowdocs/api-client';

import { Badge } from '../../components/ui';

export function StatusBadge({ status }: { status: DocStatus }) {
  const tone = status === 'overdue' || status === 'rejected' || status === 'void' ? 'bad' : status === 'draft' ? 'neutral' : 'good';
  return <Badge tone={tone}>{STATUS_LABELS[status]}</Badge>;
}
