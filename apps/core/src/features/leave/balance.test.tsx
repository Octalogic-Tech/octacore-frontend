import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { coreApi } from '@/lib/core-api';
import { queryDefaults } from '@/lib/query-client';
import { fakeAdapter, type FakeReply } from '@/test/fake-adapter';
import {
  balanceEnvelope,
  balanceSetupReply,
  balancesEnvelope,
  leaveBalanceRows,
} from '@/test/fixtures/leaves';
import {
  balanceSetupMessage,
  leaveBalancesSchema,
  useLeaveBalance,
  useLeaveBalances,
} from './balance';

const originalAdapter = coreApi.defaults.adapter;

function serve(reply: FakeReply) {
  const adapter = fakeAdapter(() => reply);
  coreApi.defaults.adapter = adapter;
  return adapter;
}

function setup<T>(useHook: () => T) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, networkMode: queryDefaults.queries.networkMode },
    },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, ...renderHook(useHook, { wrapper }) };
}

afterEach(() => {
  coreApi.defaults.adapter = originalAdapter;
});

describe('leaveBalancesSchema', () => {
  it('reads each person with the six figures of both types, negative ones included', () => {
    const rows = leaveBalancesSchema.parse(leaveBalanceRows);
    expect(rows[1].sick.balance).toBe(-1.5);
    expect(rows[0].casual).toEqual({
      opening: 3,
      accrued: 1,
      used: 2,
      pending: 1,
      balance: 2,
      available: 1,
    });
  });

  it.each([
    ['a figure that is missing', { casual: { opening: 3 } }],
    ['a person without a name', { person: { id: 1 } }],
    ['an as-of day that is not a day', { asOf: 'today' }],
  ])('rejects a balance with %s', (_label, change) => {
    expect(
      leaveBalancesSchema.safeParse([{ ...leaveBalanceRows[0], ...change }])
        .success
    ).toBe(false);
  });
});

describe('useLeaveBalances', () => {
  it('lists the balances, for today when no day is given', async () => {
    const adapter = serve({ status: 200, data: balancesEnvelope() });
    const { result } = setup(() => useLeaveBalances());
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toHaveLength(2);
    expect(adapter.calls[0]).toMatchObject({
      method: 'get',
      url: '/leaves/balances',
    });
    expect(adapter.calls[0].params).toBeUndefined();
  });

  it('asks for the day it is given, and keeps each day under its own key below the balances prefix', async () => {
    const adapter = serve({ status: 200, data: balancesEnvelope() });
    const { client, result } = setup(() => ({
      today: useLeaveBalances(),
      later: useLeaveBalances('2027-01-31'),
    }));
    await waitFor(() =>
      expect(
        result.current.today.isSuccess && result.current.later.isSuccess
      ).toBe(true)
    );
    expect(adapter.calls.map((call) => call.params)).toContainEqual({
      asOf: '2027-01-31',
    });
    const keys = client
      .getQueryCache()
      .getAll()
      .map((query) => query.queryKey);
    expect(keys.every((key) => key[0] === 'leave-balances')).toBe(true);
    expect(keys[0]).not.toEqual(keys[1]);
  });

  it('is an error with the setup message to show when the leave start date is not set', async () => {
    serve(balanceSetupReply);
    const { result } = setup(() => useLeaveBalances());
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(balanceSetupMessage(result.current.error)).toBe(
      'Set the leave start date under Admin, Config first'
    );
  });

  it('is an error, but not a setup one, when the service fails otherwise', async () => {
    serve({ status: 500, data: { statusCode: 500, message: 'Boom' } });
    const { result } = setup(() => useLeaveBalances());
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(balanceSetupMessage(result.current.error)).toBeUndefined();
  });
});

describe('useLeaveBalance', () => {
  it('reads one person’s balance', async () => {
    const adapter = serve({ status: 200, data: balanceEnvelope() });
    const { result } = setup(() => useLeaveBalance(1));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.casual.available).toBe(1);
    expect(adapter.calls[0]).toMatchObject({
      method: 'get',
      url: '/leaves/balances/1',
    });
    expect(adapter.calls[0].params).toBeUndefined();
  });

  it('asks as of a day when given one, under its own key', async () => {
    const adapter = serve({ status: 200, data: balanceEnvelope() });
    const { client, result } = setup(() => useLeaveBalance(1, '2026-12-11'));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(adapter.calls[0].params).toEqual({ asOf: '2026-12-11' });
    expect(client.getQueryCache().getAll()[0].queryKey).toEqual([
      'leave-balances',
      'person',
      1,
      '2026-12-11',
    ]);
  });

  it('shares the balances prefix, so one write refreshes the list and the person', async () => {
    serve({ status: 200, data: balanceEnvelope() });
    const { client, result } = setup(() => useLeaveBalance(1));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(client.getQueryCache().getAll()[0].queryKey[0]).toBe(
      'leave-balances'
    );
  });

  it('says the setup message when the start date is not set', async () => {
    serve(balanceSetupReply);
    const { result } = setup(() => useLeaveBalance(1));
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(balanceSetupMessage(result.current.error)).toMatch(/start date/);
  });
});
