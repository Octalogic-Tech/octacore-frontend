import { useState } from 'react';
import { LuPencil, LuTrash2 } from 'react-icons/lu';
import { QueryBoundary } from '@/components/query-boundary';
import { TablePager } from '@/components/table-pager';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { IconButton } from '@/components/ui/icon-button';
import { Panel } from '@/components/ui/panel';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { usePagedRows } from '@/hooks/use-paged-rows';
import { formatDate } from '@/lib/format';
import { useDeleteHoliday, useHolidays } from './holiday-api';
import { HolidayFormDialog } from './holiday-form-dialog';
import { holidayTypeLabel, type HolidayRow } from './holiday-schema';

/**
 * The days the company is closed, by date. A leave leaves them out when it counts its working days. Holidays are
 * added, edited and deleted here.
 */
export function HolidaysTable() {
  const holidays = useHolidays();
  const remove = useDeleteHoliday();
  const [form, setForm] = useState<{ open: boolean; holiday?: HolidayRow }>({
    open: false,
  });
  const [toDelete, setToDelete] = useState<HolidayRow | null>(null);
  const paging = usePagedRows(holidays.data ?? []);

  const rowName = (holiday: HolidayRow) =>
    `${holiday.name}, ${formatDate(holiday.holidayDate)}`;

  return (
    <>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <p className="max-w-prose text-body">
          A public holiday is a day everyone is off: a leave leaves it out when
          it counts its working days. An optional holiday is one people may
          take: it is not left out, and the calendar shows it so a project
          manager can expect people to be away. Adding or deleting a holiday
          does not change the days of a leave already saved: edit the leave to
          count it again.
        </p>
        <Button
          id="add-holiday"
          variant="quiet"
          onClick={() => setForm({ open: true })}
        >
          Add holiday
        </Button>
      </div>

      <Panel>
        <QueryBoundary
          isLoading={holidays.isLoading}
          isError={holidays.isError}
          onRetry={() => void holidays.refetch()}
          isEmpty={!holidays.data?.length}
          empty={
            <div className="grid justify-items-start gap-1">
              <p className="text-body">No holidays yet.</p>
              <Button variant="quiet" onClick={() => setForm({ open: true })}>
                Add the first holiday
              </Button>
            </div>
          }
        >
          <Table aria-label="Holidays">
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Name</TableHead>
                <TableHead>Kind</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paging.pageRows.map((holiday) => (
                <TableRow key={holiday.id}>
                  <TableCell className="tabular whitespace-nowrap">
                    {formatDate(holiday.holidayDate)}
                  </TableCell>
                  <TableCell className="font-semibold">
                    {holiday.name}
                  </TableCell>
                  <TableCell>{holidayTypeLabel(holiday.holidayType)}</TableCell>
                  <TableCell className="whitespace-nowrap text-right">
                    <IconButton
                      label={`Edit ${rowName(holiday)}`}
                      icon={LuPencil}
                      onClick={() => setForm({ open: true, holiday })}
                    />
                    <IconButton
                      label={`Delete ${rowName(holiday)}`}
                      icon={LuTrash2}
                      onClick={() => setToDelete(holiday)}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <TablePager
            page={paging.page}
            pageCount={paging.pageCount}
            pageSize={paging.pageSize}
            total={paging.total}
            onPageChange={paging.setPage}
            onPageSizeChange={paging.setPageSize}
          />
        </QueryBoundary>
      </Panel>

      <HolidayFormDialog
        open={form.open}
        onOpenChange={(open) => setForm((current) => ({ ...current, open }))}
        holiday={form.holiday}
        fallbackFocusId="add-holiday"
      />

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(open) => {
          if (!open) setToDelete(null);
        }}
        title={`Delete the holiday “${toDelete?.name ?? ''}”, ${
          toDelete ? formatDate(toDelete.holidayDate) : ''
        }?`}
        description="Leaves already saved keep the days they counted. This cannot be undone."
        confirmLabel="Delete holiday"
        fallbackFocusId="add-holiday"
        onConfirm={async () => {
          if (toDelete) await remove.mutateAsync(toDelete.id);
        }}
      />
    </>
  );
}
