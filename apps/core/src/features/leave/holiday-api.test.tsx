import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { coreApi } from '@/lib/core-api';
import { queryDefaults } from '@/lib/query-client';
import {
  fakeAdapter,
  type FakeAdapter,
  type FakeReply,
} from '@/test/fake-adapter';
import { holidayEnvelope, holidaysEnvelope } from '@/test/fixtures/holidays';
import { useDeleteHoliday, useHolidays, useSaveHoliday } from './holiday-api';

const originalAdapter = coreApi.defaults.adapter;

function serve(
  reply: FakeReply | ((method: string, url: string) => FakeReply)
): FakeAdapter {
  const adapter = fakeAdapter((config) =>
    typeof reply === 'function'
      ? reply(config.method ?? '', config.url ?? '')
      : reply
  );
  coreApi.defaults.adapter = adapter;
  return adapter;
}

const sentBody = (adapter: FakeAdapter) =>
  JSON.parse(adapter.calls[0].data as string);

function setup<T>(useHook: () => T) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, networkMode: queryDefaults.queries.networkMode },
      mutations: {
        retry: false,
        networkMode: queryDefaults.mutations.networkMode,
      },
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

describe('useHolidays', () => {
  it('lists the holidays as the service sends them: by date', async () => {
    const adapter = serve({ status: 200, data: holidaysEnvelope() });
    const { result } = setup(() => useHolidays());
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.map((row) => row.id)).toEqual([3, 1, 2]);
    expect(adapter.calls[0]).toMatchObject({ method: 'get', url: '/holidays' });
    expect(adapter.calls[0].params).toBeUndefined();
  });

  it('asks for a window when given one, under its own key below the one prefix every write refreshes', async () => {
    const adapter = serve({ status: 200, data: holidaysEnvelope() });
    const { client, result } = setup(() => ({
      all: useHolidays(),
      window: useHolidays({ from: '2026-12-01', to: '2026-12-31' }),
    }));
    await waitFor(() =>
      expect(
        result.current.all.isSuccess && result.current.window.isSuccess
      ).toBe(true)
    );
    expect(adapter.calls.map((call) => call.params)).toContainEqual({
      from: '2026-12-01',
      to: '2026-12-31',
    });
    const keys = client
      .getQueryCache()
      .getAll()
      .map((query) => query.queryKey);
    expect(keys.every((key) => key[0] === 'holidays')).toBe(true);
    expect(keys[0]).not.toEqual(keys[1]);
  });

  it('is an error, not a broken list, when a holiday has a date that is not a day', async () => {
    serve({
      status: 200,
      data: holidaysEnvelope([{ id: 1, holidayDate: 'soon', name: 'X' }]),
    });
    const { result } = setup(() => useHolidays());
    await waitFor(() => expect(result.current.isError).toBe(true));
  });
});

describe('useSaveHoliday', () => {
  const body = {
    holidayDate: '2026-12-25',
    name: 'Christmas',
    holidayType: 'public' as const,
  };

  it('adds with POST, whole', async () => {
    const adapter = serve({
      status: 201,
      data: holidayEnvelope(undefined, 201),
    });
    const { result } = setup(() => useSaveHoliday());
    await act(() => result.current.mutateAsync({ id: undefined, body }));
    expect(adapter.calls[0]).toMatchObject({
      method: 'post',
      url: '/holidays',
    });
    expect(sentBody(adapter)).toEqual(body);
  });

  it('changes with PATCH under the id', async () => {
    const adapter = serve({ status: 200, data: holidayEnvelope() });
    const { result } = setup(() => useSaveHoliday());
    await act(() => result.current.mutateAsync({ id: 1, body }));
    expect(adapter.calls[0]).toMatchObject({
      method: 'patch',
      url: '/holidays/1',
    });
    expect(sentBody(adapter)).toEqual(body);
  });

  it('does not read the answer, so one it does not know cannot look like a failed save', async () => {
    serve({ status: 201, data: { surprise: true } });
    const { result } = setup(() => useSaveHoliday());
    await act(() => result.current.mutateAsync({ id: undefined, body }));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
  });

  it('marks every holiday list stale', async () => {
    serve({ status: 201, data: holidayEnvelope() });
    const { client, result } = setup(() => useSaveHoliday());
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    await act(() => result.current.mutateAsync({ id: undefined, body }));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['holidays'] });
  });
});

describe('useDeleteHoliday', () => {
  it('deletes with DELETE under the id', async () => {
    const adapter = serve({ status: 200, data: holidayEnvelope() });
    const { result } = setup(() => useDeleteHoliday());
    await act(() => result.current.mutateAsync(1));
    expect(adapter.calls[0]).toMatchObject({
      method: 'delete',
      url: '/holidays/1',
    });
  });

  it('counts a holiday that is already gone as deleted', async () => {
    serve({ status: 404, data: { statusCode: 404, message: 'gone' } });
    const { result } = setup(() => useDeleteHoliday());
    await act(() => result.current.mutateAsync(1));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
  });

  it('is a failure for anything else', async () => {
    serve({ status: 500, data: { statusCode: 500, message: 'Boom' } });
    const { result } = setup(() => useDeleteHoliday());
    await expect(act(() => result.current.mutateAsync(1))).rejects.toBeTruthy();
  });
});
