import { useQuery } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { z } from 'zod';
import { coreApi, statusOf, unwrap } from '@/lib/core-api';

// Every balance read sits under this prefix, so a write of a leave (which changes the days taken) refreshes them all.
export const LEAVE_BALANCES = ['leave-balances'] as const;

// One leave type's figures, in days. The service computes them (opening balance + a credit on each 1st of the month -
// approved days); `balance` may be negative, and `available` also takes off what still waits for a decision.
const figuresSchema = z.object({
  opening: z.number(),
  accrued: z.number(),
  used: z.number(),
  pending: z.number(),
  balance: z.number(),
  available: z.number(),
});

export type LeaveFigures = z.infer<typeof figuresSchema>;

export const leaveBalanceSchema = z.object({
  personId: z.number().int(),
  person: z.object({ id: z.number().int(), name: z.string() }),
  asOf: z.iso.date(),
  casual: figuresSchema,
  sick: figuresSchema,
});

export const leaveBalancesSchema = z.array(leaveBalanceSchema);

export type LeaveBalance = z.output<typeof leaveBalanceSchema>;

/**
 * What the service says when balances are not set up yet (a 503: the leave start date is empty in Config), or nothing
 * for any other failure. The page shows it in place of the table.
 */
export function balanceSetupMessage(error: unknown): string | undefined {
  if (statusOf(error) !== 503) return undefined;
  const data = isAxiosError(error)
    ? (error.response?.data as { message?: unknown } | undefined)
    : undefined;
  return typeof data?.message === 'string' ? data.message : undefined;
}

// Asking again cannot fix a missing setting, so a 503 is not retried; anything else gets the app's one retry.
const retryUnlessSetup = (failures: number, error: unknown) =>
  statusOf(error) !== 503 && failures < 1;

/** Everyone on staff on `asOf` (a `YYYY-MM-DD` day; today when left out), by name. */
export function useLeaveBalances(asOf?: string) {
  return useQuery({
    queryKey: [...LEAVE_BALANCES, 'all', asOf ?? 'today'] as const,
    queryFn: async () =>
      unwrap(
        (
          await coreApi.get('/leaves/balances', {
            params: asOf === undefined ? undefined : { asOf },
          })
        ).data,
        leaveBalancesSchema
      ),
    retry: retryUnlessSetup,
  });
}

/** One person's balance, for their own page. */
export function useLeaveBalance(personId: number) {
  return useQuery({
    queryKey: [...LEAVE_BALANCES, 'person', personId] as const,
    queryFn: async () =>
      unwrap(
        (await coreApi.get(`/leaves/balances/${personId}`)).data,
        leaveBalanceSchema
      ),
    retry: retryUnlessSetup,
  });
}
