import { useSearchParams } from 'react-router-dom';
import { PageHeader } from '@/components/page-header';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { HolidaysTable } from './holidays-table';
import { LeaveBalances } from './leave-balances';
import { LeaveCalendar } from './leave-calendar';
import { LeaveTable } from './leave-table';

// The page's tabs, in order. The chosen one is the `tab` in the address, so a reload, Back or a link lands on it.
const TABS = ['requests', 'calendar', 'balances', 'holidays'] as const;
type Tab = (typeof TABS)[number];
const tabOf = (value: string | null): Tab =>
  TABS.find((tab) => tab === value) ?? 'requests';

/** Who is away and when: the requests an admin decides, and the record of every leave. */
export function LeavePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = tabOf(searchParams.get('tab'));

  // Requests is the bare address; every other tab is `?tab=`. Replacing the entry keeps Back for leaving the page.
  function showTab(next: string) {
    setSearchParams(next === 'requests' ? {} : { tab: next }, {
      replace: true,
    });
  }

  return (
    <>
      <PageHeader title="Leave" />
      <Tabs value={tab} onValueChange={showTab}>
        <TabsList aria-label="Leave sections">
          <TabsTrigger value="requests">Requests</TabsTrigger>
          <TabsTrigger value="calendar">Calendar</TabsTrigger>
          <TabsTrigger value="balances">Balances</TabsTrigger>
          <TabsTrigger value="holidays">Holidays</TabsTrigger>
        </TabsList>
        <TabsContent value="requests">
          <LeaveTable />
        </TabsContent>
        <TabsContent value="calendar">
          <LeaveCalendar />
        </TabsContent>
        <TabsContent value="balances">
          <LeaveBalances />
        </TabsContent>
        <TabsContent value="holidays">
          <HolidaysTable />
        </TabsContent>
      </Tabs>
    </>
  );
}
