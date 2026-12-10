import { useMemo, useState } from 'react';
import { LuBan, LuCheck, LuPencil, LuTrash2, LuX } from 'react-icons/lu';
import { QueryBoundary } from '@/components/query-boundary';
import { SearchField } from '@/components/search-field';
import { TablePager } from '@/components/table-pager';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { IconButton } from '@/components/ui/icon-button';
import { Field } from '@/components/ui/field';
import { Panel } from '@/components/ui/panel';
import { Select } from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { usePagedRows } from '@/hooks/use-paged-rows';
import { serviceMessage } from '@/lib/core-api';
import { formatDate } from '@/lib/format';
import {
  useDeleteLeave,
  useLeaveAction,
  useLeaves,
  type LeaveAction,
} from './api';
import { formatDays } from './format';
import { LeaveFormDialog } from './leave-form-dialog';
import { LeaveStatusBadge } from './leave-status-badge';
import {
  DAY_PARTS,
  LEAVE_STATUSES,
  LEAVE_TYPES,
  leaveDates,
  leaveMatches,
  leaveStatusLabel,
  type LeaveRow,
  type LeaveStatus,
} from './schema';

const NONE = '—';

const typeLabel = (row: LeaveRow) =>
  LEAVE_TYPES.find((type) => type.value === row.leaveType)?.label ??
  row.leaveType;

const dayPartLabel = (row: LeaveRow) =>
  DAY_PARTS.find((part) => part.value === row.dayPart)?.label ?? row.dayPart;

const GENERAL_FAILURE = 'That did not work. Try again.';

/** What each decision that asks first says: the question's end, and the button. */
const QUESTIONS: Record<
  Exclude<LeaveAction, 'approve'>,
  { verb: string; description: string; confirm: string }
> = {
  reject: {
    verb: 'Reject',
    description: 'Its days are free again. This cannot be undone.',
    confirm: 'Reject leave',
  },
  cancel: {
    verb: 'Cancel',
    description:
      'Its days are free again and, if it was approved, its days come back to the balance. This cannot be undone.',
    confirm: 'Cancel leave',
  },
};

interface LeaveTableProps {
  /** Only this person's leaves, on their own page: the Person column and the Person field are left out. */
  personId?: number;
}

/**
 * The leave register: every leave, newest first, with its first and last day, who took it, what kind it was, the
 * working days it takes, its project, where it stands and why. A pending request is approved or rejected here, an
 * approved leave can be cancelled; leaves are added, edited and deleted too.
 */
export function LeaveTable({ personId }: LeaveTableProps) {
  const leaves = useLeaves(personId === undefined ? undefined : { personId });
  const remove = useDeleteLeave();
  const decide = useLeaveAction();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<LeaveStatus | ''>('');
  // Approving is one click; rejecting and cancelling ask first, and cannot be undone.
  const [toDecide, setToDecide] = useState<{
    leave: LeaveRow;
    action: 'reject' | 'cancel';
  } | null>(null);
  // The service's words when a decision is refused (a leave already decided elsewhere), or ours.
  const [failure, setFailure] = useState<string | null>(null);
  // What a decision that went through says, for whoever cannot see the row change ("Approved the leave of ...").
  const [announcement, setAnnouncement] = useState<string | null>(null);
  const [form, setForm] = useState<{ open: boolean; leave?: LeaveRow }>({
    open: false,
  });
  const [toDelete, setToDelete] = useState<LeaveRow | null>(null);

  const filtered = useMemo(
    () =>
      (leaves.data ?? []).filter(
        (leave) =>
          (status === '' || leave.leaveStatus === status) &&
          leaveMatches(leave, search)
      ),
    [leaves.data, search, status]
  );
  const paging = usePagedRows(filtered);

  // Names the row by what it says, since a person may have many. Their live leaves cannot overlap, so a first day is
  // unique among them; a half day, or a leave that is not approved, says so, as it may share its first day with one.
  const rowName = (leave: LeaveRow) =>
    `${leave.person.name} from ${formatDate(leave.startDate)}${
      leave.dayPart === 'full' ? '' : `, ${dayPartLabel(leave).toLowerCase()}`
    }${leave.leaveStatus === 'approved' ? '' : ` (${leave.leaveStatus})`}`;

  const decided = (leave: LeaveRow, past: string) =>
    setAnnouncement(
      `${past} the leave of ${leave.person.name}, ${leaveDates(leave)}.`
    );

  async function approve(leave: LeaveRow) {
    setFailure(null);
    setAnnouncement(null);
    try {
      await decide.mutateAsync({ id: leave.id, action: 'approve' });
      decided(leave, 'Approved');
      // The Approve button is gone once the row is decided: keep keyboard focus on something that stays.
      document.getElementById('leave-search')?.focus();
    } catch (error) {
      setFailure(serviceMessage(error) ?? GENERAL_FAILURE);
    }
  }

  return (
    <>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <SearchField
          id="leave-search"
          label="Search leave"
          value={search}
          onChange={(value) => {
            setSearch(value);
            paging.setPage(0);
          }}
        />
        <Field label="Status" htmlFor="leave-status-filter">
          <Select
            id="leave-status-filter"
            value={status}
            onChange={(event) => {
              setStatus(event.target.value as LeaveStatus | '');
              paging.setPage(0);
            }}
          >
            <option value="">All</option>
            {LEAVE_STATUSES.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </Field>
        <Button
          id="add-leave"
          variant="quiet"
          onClick={() => setForm({ open: true })}
        >
          Add leave
        </Button>
      </div>

      {failure ? (
        <p
          role="alert"
          className="mb-4 text-small font-semibold text-foreground"
        >
          {failure}
        </p>
      ) : null}
      {announcement ? (
        <p
          role="status"
          className="mb-4 text-small font-semibold text-foreground"
        >
          {announcement}
        </p>
      ) : null}

      <Panel>
        <QueryBoundary
          isLoading={leaves.isLoading}
          isError={leaves.isError}
          onRetry={() => void leaves.refetch()}
          isEmpty={!leaves.data?.length}
          empty={
            <div className="grid justify-items-start gap-1">
              <p className="text-body">
                {personId === undefined
                  ? 'No leave recorded yet.'
                  : 'No leave recorded for this person yet.'}
              </p>
              <Button variant="quiet" onClick={() => setForm({ open: true })}>
                Add the first leave
              </Button>
            </div>
          }
        >
          {filtered.length === 0 ? (
            <p className="p-6 text-body">
              {search.trim()
                ? `No leave matches “${search.trim()}”.`
                : status
                ? `No ${leaveStatusLabel(status).toLowerCase()} leave.`
                : 'No leave.'}
            </p>
          ) : (
            <>
              <Table aria-label="Leave">
                <TableHeader>
                  <TableRow>
                    <TableHead>Dates</TableHead>
                    {personId === undefined ? (
                      <TableHead>Person</TableHead>
                    ) : null}
                    <TableHead>Type</TableHead>
                    <TableHead>Days</TableHead>
                    <TableHead>Project</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Reason</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paging.pageRows.map((leave) => (
                    <TableRow key={leave.id}>
                      <TableCell className="tabular whitespace-nowrap">
                        {leaveDates(leave)}
                      </TableCell>
                      {personId === undefined ? (
                        <TableCell className="font-semibold">
                          {leave.person.name}
                        </TableCell>
                      ) : null}
                      <TableCell>{typeLabel(leave)}</TableCell>
                      <TableCell className="tabular whitespace-nowrap">
                        {formatDays(leave.days)}
                        {leave.dayPart === 'full'
                          ? ''
                          : ` · ${dayPartLabel(leave).toLowerCase()}`}
                      </TableCell>
                      <TableCell>{leave.project?.name ?? NONE}</TableCell>
                      <TableCell>
                        <LeaveStatusBadge status={leave.leaveStatus} />
                        {leave.decidedBy ? (
                          <>
                            {' '}
                            <span className="block text-small">
                              by {leave.decidedBy.name}
                            </span>
                          </>
                        ) : null}
                      </TableCell>
                      <TableCell className="min-w-[10rem]">
                        {leave.reason || NONE}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right">
                        {leave.leaveStatus === 'pending' ||
                        leave.leaveStatus === 'approved' ? (
                          <IconButton
                            label={`Edit ${rowName(leave)}`}
                            icon={LuPencil}
                            onClick={() => setForm({ open: true, leave })}
                          />
                        ) : null}
                        {leave.leaveStatus === 'pending' ? (
                          <>
                            <IconButton
                              label={`Approve ${rowName(leave)}`}
                              icon={LuCheck}
                              disabled={decide.isPending}
                              onClick={() => void approve(leave)}
                            />
                            <IconButton
                              label={`Reject ${rowName(leave)}`}
                              icon={LuX}
                              onClick={() => {
                                setFailure(null);
                                setAnnouncement(null);
                                setToDecide({ leave, action: 'reject' });
                              }}
                            />
                          </>
                        ) : null}
                        {leave.leaveStatus === 'approved' ? (
                          <IconButton
                            label={`Cancel ${rowName(leave)}`}
                            icon={LuBan}
                            onClick={() => {
                              setFailure(null);
                              setAnnouncement(null);
                              setToDecide({ leave, action: 'cancel' });
                            }}
                          />
                        ) : null}
                        <IconButton
                          label={`Delete ${rowName(leave)}`}
                          icon={LuTrash2}
                          onClick={() => setToDelete(leave)}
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
            </>
          )}
        </QueryBoundary>
      </Panel>

      <LeaveFormDialog
        open={form.open}
        onOpenChange={(open) => setForm((current) => ({ ...current, open }))}
        leave={form.leave}
        personId={personId}
        fallbackFocusId="leave-search"
      />

      <ConfirmDialog
        open={toDecide !== null}
        onOpenChange={(open) => {
          if (!open) setToDecide(null);
        }}
        title={`${
          toDecide ? QUESTIONS[toDecide.action].verb : ''
        } the leave of “${toDecide?.leave.person.name ?? ''}”, ${
          toDecide ? leaveDates(toDecide.leave) : ''
        }?`}
        description={toDecide ? QUESTIONS[toDecide.action].description : ''}
        confirmLabel={toDecide ? QUESTIONS[toDecide.action].confirm : ''}
        failureMessage={serviceMessage}
        fallbackFocusId="leave-search"
        onConfirm={async () => {
          if (!toDecide) return;
          await decide.mutateAsync({
            id: toDecide.leave.id,
            action: toDecide.action,
          });
          decided(
            toDecide.leave,
            toDecide.action === 'reject' ? 'Rejected' : 'Cancelled'
          );
        }}
      />

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(open) => {
          if (!open) setToDelete(null);
        }}
        title={`Delete the leave of “${toDelete?.person.name ?? ''}”, ${
          toDelete ? leaveDates(toDelete) : ''
        }?`}
        description="This cannot be undone."
        confirmLabel="Delete leave"
        fallbackFocusId="leave-search"
        onConfirm={async () => {
          if (toDelete) await remove.mutateAsync(toDelete.id);
        }}
      />
    </>
  );
}
