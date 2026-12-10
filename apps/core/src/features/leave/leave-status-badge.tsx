import { Badge } from '@/components/ui/badge';
import { leaveStatusLabel, type LeaveStatus } from './schema';

/** Approved is a solid block; the other three are outlined. The word carries the meaning, not the colour. */
export function LeaveStatusBadge({ status }: { status: LeaveStatus }) {
  return (
    <Badge variant={status === 'approved' ? 'solid' : 'outline'}>
      {leaveStatusLabel(status)}
    </Badge>
  );
}
