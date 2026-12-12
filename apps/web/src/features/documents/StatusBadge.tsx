import { STATUS_LABELS, type DocStatus } from '@flowdocs/api-client';

import { Badge } from '../../components/ui';

const TONES = {
  draft: 'neutral',
  pending_approval: 'wait',
  approved: 'good',
  sent: 'good',
  partially_paid: 'part',
  paid: 'good',
  overdue: 'bad',
  rejected: 'bad',
  void: 'neutral',
} as const;

export function StatusBadge({ status }: { status: DocStatus }) {
  return <Badge tone={TONES[status]}>{STATUS_LABELS[status]}</Badge>;
}
