import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { coreApi } from '@/lib/core-api';
import { queryDefaults } from '@/lib/query-client';
import { fakeAdapter } from '@/test/fake-adapter';
import { configEnvelope } from '@/test/fixtures/config';
import { useUpdateConfig } from './api';

const originalAdapter = coreApi.defaults.adapter;

afterEach(() => {
  coreApi.defaults.adapter = originalAdapter;
});

describe('useUpdateConfig and the leave balances', () => {
  it('marks every balance stale: a new rate, start date or working day changes them', async () => {
    coreApi.defaults.adapter = fakeAdapter(() => ({
      status: 200,
      data: configEnvelope(),
    }));
    const client = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
          networkMode: queryDefaults.queries.networkMode,
        },
        mutations: {
          retry: false,
          networkMode: queryDefaults.mutations.networkMode,
        },
      },
    });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useUpdateConfig(), { wrapper });
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    await act(() => result.current.mutateAsync({ casualLeavePerMonth: '2' }));
    expect(
      invalidate.mock.calls.map(
        (call) => (call[0] as { queryKey: unknown }).queryKey
      )
    ).toContainEqual(['leave-balances']);
  });
});
