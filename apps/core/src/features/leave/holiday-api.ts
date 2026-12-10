import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { coreApi, statusOf, unwrap } from '@/lib/core-api';
import { holidayRowsSchema, type HolidayBody } from './holiday-schema';

// Every list sits under this prefix, so a write refreshes them all: the Holidays tab reads every holiday and the
// calendar only the month it shows.
const HOLIDAYS = ['holidays'] as const;

export interface HolidayFilter {
  /** A window, both days included. `YYYY-MM-DD`. */
  from?: string;
  to?: string;
}

/** The holidays by date, oldest first as the service sends them: all of them, or only a window's. */
export function useHolidays(filter?: HolidayFilter) {
  return useQuery({
    queryKey: [...HOLIDAYS, filter ?? {}] as const,
    queryFn: async () =>
      unwrap(
        (await coreApi.get('/holidays', { params: filter })).data,
        holidayRowsSchema
      ),
  });
}

function useRefreshHolidays() {
  const client = useQueryClient();
  return () => client.invalidateQueries({ queryKey: HOLIDAYS });
}

/**
 * Adds the holiday (no id) or edits it. The answer is not read: once the service has saved, a schema mismatch on the
 * returned row must not look like a failed save, and a retry would be refused as a second holiday on the day.
 */
export function useSaveHoliday() {
  const refresh = useRefreshHolidays();
  return useMutation({
    mutationFn: async ({ id, body }: { id?: number; body: HolidayBody }) => {
      if (id === undefined) await coreApi.post('/holidays', body);
      else await coreApi.patch(`/holidays/${id}`, body);
    },
    onSuccess: refresh,
  });
}

/** A delete that finds the holiday already gone has reached the state the person asked for, so it is not a failure. */
export function useDeleteHoliday() {
  const refresh = useRefreshHolidays();
  return useMutation({
    mutationFn: async (id: number) => {
      try {
        await coreApi.delete(`/holidays/${id}`);
      } catch (error) {
        if (statusOf(error) !== 404) throw error;
      }
    },
    onSuccess: refresh,
  });
}
