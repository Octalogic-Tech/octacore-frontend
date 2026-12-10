import { useFullWidthPage } from '@/app/page-width';
import { PageHeader } from '@/components/page-header';
import { LeaveCalendar } from './leave-calendar';

/**
 * Who is out, a month at a time: its own page in Resources, beside Leave, which holds the requests behind it. It takes
 * the whole width beside the sidebar, not the usual capped column: seven days across want the room.
 */
export function LeaveCalendarPage() {
  useFullWidthPage();
  return (
    <>
      <PageHeader title="Calendar" />
      <LeaveCalendar />
    </>
  );
}
