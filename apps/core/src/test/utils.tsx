import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { queryDefaults } from '@/lib/query-client';

/**
 * Renders with a fresh query client (no retries) and a router, so pages can be tested whole. `prime` runs on the client
 * before anything renders, to put data in the cache: what a page that already loaded it would hand a dialog.
 */
export function renderWithProviders(
  ui: ReactElement,
  {
    route = '/',
    prime,
  }: { route?: string; prime?: (client: QueryClient) => void } = {}
) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, networkMode: queryDefaults.queries.networkMode },
      mutations: {
        retry: false,
        networkMode: queryDefaults.mutations.networkMode,
      },
    },
  });
  prime?.(client);
  return {
    client,
    ...render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>
      </QueryClientProvider>
    ),
  };
}
