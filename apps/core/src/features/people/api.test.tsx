import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { coreApi } from '@/lib/core-api';
import { queryDefaults } from '@/lib/query-client';
import { fakeAdapter, type FakeReply } from '@/test/fake-adapter';
import { useDeletePerson, useSavePerson } from './api';
import { emptyPersonForm, toPersonBody } from './schema';

const originalAdapter = coreApi.defaults.adapter;

function serve(reply: FakeReply) {
  coreApi.defaults.adapter = fakeAdapter(() => reply);
}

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

const staleKeys = (invalidate: { mock: { calls: unknown[][] } }) =>
  invalidate.mock.calls.map(
    (call) => (call[0] as { queryKey: unknown }).queryKey
  );

describe('a person’s writes and the leave balances', () => {
  it('mark every balance stale when a person is saved: an opening balance or a date changes it', async () => {
    serve({ status: 200, data: { statusCode: 200, message: 'ok', data: {} } });
    const { client, result } = setup(() => useSavePerson());
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    await act(() =>
      result.current.mutateAsync({
        id: 1,
        body: toPersonBody({ ...emptyPersonForm, name: 'Ada' }),
      })
    );
    expect(staleKeys(invalidate)).toContainEqual(['leave-balances']);
  });

  it('mark every balance stale when a person is deleted: they leave the list', async () => {
    serve({ status: 200, data: { statusCode: 200, message: 'ok', data: {} } });
    const { client, result } = setup(() => useDeletePerson());
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    await act(() => result.current.mutateAsync(1));
    expect(staleKeys(invalidate)).toContainEqual(['leave-balances']);
  });
});
