import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { coreApi, statusOf, unwrap } from '@/lib/core-api';
import { LEAVE_BALANCES } from './balance';
import { leaveRowsSchema, type LeaveBody, type LeaveStatus } from './schema';

// Every list sits under this prefix, so a write refreshes them all: the register reads every leave, and a person's page
// reads only theirs. The people page marks this key stale too (features/people/api.ts).
const LEAVES = ['leaves'] as const;

export interface LeaveFilter {
  personId?: number;
  projectId?: number;
  leaveStatus?: LeaveStatus;
  /** A window: the leaves that overlap it, both days included. `YYYY-MM-DD`. */
  from?: string;
  to?: string;
}

/**
 * The leaves, newest first as the service sends them: all of them for the register, or only one person's, one
 * project's, one status's, or the ones in a window (the calendar's month). The service filters, so a page never loads
 * what it does not show.
 */
export function useLeaves(filter?: LeaveFilter) {
  return useQuery({
    queryKey: [...LEAVES, filter ?? {}] as const,
    queryFn: async () =>
      unwrap(
        (await coreApi.get('/leaves', { params: filter })).data,
        leaveRowsSchema
      ),
  });
}

// A leave changes the days taken, so every balance is stale as well.
function useRefreshLeaves() {
  const client = useQueryClient();
  return () =>
    Promise.all([
      client.invalidateQueries({ queryKey: LEAVES }),
      client.invalidateQueries({ queryKey: LEAVE_BALANCES }),
    ]);
}

/**
 * A refusal that says the leave is not as the page shows it (409: already decided, or no longer editable; 404: gone)
 * is read again, so the row shows what it really is instead of staying wrong until a reload. Any other failure says
 * nothing about the leave.
 */
function useRefreshWhenRefused() {
  const refresh = useRefreshLeaves();
  return (error: unknown) => {
    const status = statusOf(error);
    if (status === 409 || status === 404) void refresh();
  };
}

/**
 * Adds the leave (no id) or edits it. The answer is not read: once the service has saved, a schema mismatch on the
 * returned row must not look like a failed save (a retry would add the leave twice, and the service would refuse the
 * second as overlapping the first). An edit leaves the person out: the person of a leave cannot change, and the
 * service refuses a body that names one.
 */
export function useSaveLeave() {
  const refresh = useRefreshLeaves();
  const refreshWhenRefused = useRefreshWhenRefused();
  return useMutation({
    mutationFn: async ({
      id,
      body,
      keepProject,
    }: {
      id?: number;
      body: LeaveBody;
      /**
       * An edit that leaves the project as it was does not send it: the service refuses a project that is deleted,
       * so naming one again would stop a leave that was made against it from being edited at all.
       */
      keepProject?: boolean;
    }) => {
      if (id === undefined) await coreApi.post('/leaves', body);
      else {
        const { startDate, endDate, leaveType, dayPart, projectId, reason } =
          body;
        await coreApi.patch(`/leaves/${id}`, {
          startDate,
          endDate,
          leaveType,
          dayPart,
          ...(keepProject ? {} : { projectId }),
          reason,
        });
      }
    },
    onSuccess: refresh,
    // Only an edit: a new leave refused for overlapping days leaves everything on the page as it was.
    onError: (error, { id }) => {
      if (id !== undefined) refreshWhenRefused(error);
    },
  });
}

/** A delete that finds the leave already gone has reached the state the person asked for, so it is not a failure. */
export function useDeleteLeave() {
  const refresh = useRefreshLeaves();
  return useMutation({
    mutationFn: async (id: number) => {
      try {
        await coreApi.delete(`/leaves/${id}`);
      } catch (error) {
        if (statusOf(error) !== 404) throw error;
      }
    },
    onSuccess: refresh,
  });
}

export type LeaveAction = 'approve' | 'reject' | 'cancel';

/**
 * Approves or rejects a pending leave, or cancels a pending or approved one. The answer is not read, as with a save:
 * once the service has recorded the decision, a schema mismatch must not look like a failure. A second click on a leave
 * already decided is a 409 with the service's own words, which the page shows.
 */
export function useLeaveAction() {
  const refresh = useRefreshLeaves();
  const refreshWhenRefused = useRefreshWhenRefused();
  return useMutation({
    mutationFn: async ({ id, action }: { id: number; action: LeaveAction }) => {
      await coreApi.post(`/leaves/${id}/${action}`);
    },
    onSuccess: refresh,
    onError: refreshWhenRefused,
  });
}
