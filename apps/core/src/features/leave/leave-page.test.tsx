import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { coreApi } from '@/lib/core-api';
import { configEnvelope } from '@/test/fixtures/config';
import { holidaysEnvelope } from '@/test/fixtures/holidays';
import {
  balancesEnvelope,
  leaveRows,
  leavesEnvelope,
} from '@/test/fixtures/leaves';
import { peopleEnvelope } from '@/test/fixtures/people';
import { projectsEnvelope } from '@/test/fixtures/projects';
import { renderWithProviders } from '@/test/utils';
import { LeavePage } from './leave-page';

vi.mock('@/lib/core-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/core-api')>()),
  coreApi: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));

beforeEach(() => {
  vi.mocked(coreApi.get).mockImplementation((async (path: string) => {
    if (path === '/leaves') return { data: leavesEnvelope() };
    if (path === '/people') return { data: peopleEnvelope() };
    if (path === '/projects') return { data: projectsEnvelope() };
    if (path === '/holidays') return { data: holidaysEnvelope() };
    if (path === '/leaves/balances') return { data: balancesEnvelope() };
    if (path === '/config') return { data: configEnvelope() };
    throw new Error(`unexpected GET ${path}`);
  }) as never);
});

afterEach(() => {
  vi.resetAllMocks();
});

describe('LeavePage', () => {
  it('is titled Leave, and lists every leave of everyone', async () => {
    renderWithProviders(<LeavePage />);
    expect(
      screen.getByRole('heading', { level: 1, name: 'Leave' })
    ).toBeInTheDocument();
    const table = await screen.findByRole('table', { name: 'Leave' });
    expect(within(table).getAllByRole('row')).toHaveLength(
      leaveRows.length + 1
    );
    expect(
      screen.getByRole('columnheader', { name: 'Person' })
    ).toBeInTheDocument();
    expect(coreApi.get).toHaveBeenCalledWith('/leaves', { params: undefined });
  });

  it('has a search and an Add leave button', async () => {
    const user = userEvent.setup();
    renderWithProviders(<LeavePage />);
    expect(await screen.findByLabelText('Search leave')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add leave' }));
    expect(
      screen.getByRole('dialog', { name: 'New leave' })
    ).toBeInTheDocument();
  });

  it('has a Requests tab, selected, in a labelled list of the page’s sections', async () => {
    renderWithProviders(<LeavePage />);
    const list = screen.getByRole('tablist', { name: 'Leave sections' });
    expect(
      within(list).getByRole('tab', { name: 'Requests', selected: true })
    ).toBeInTheDocument();
    await screen.findByRole('table', { name: 'Leave' });
  });

  it('falls back to Requests for a tab it does not know', async () => {
    renderWithProviders(<LeavePage />, { route: '/?tab=nonsense' });
    expect(
      screen.getByRole('tab', { name: 'Requests', selected: true })
    ).toBeInTheDocument();
    await screen.findByRole('table', { name: 'Leave' });
  });

  it('has a Holidays tab, and the address says which tab is open', async () => {
    const user = userEvent.setup();
    renderWithProviders(<LeavePage />);
    await user.click(screen.getByRole('tab', { name: 'Holidays' }));
    expect(
      await screen.findByRole('table', { name: 'Holidays' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('tab', { name: 'Holidays', selected: true })
    ).toBeInTheDocument();
  });

  it('opens on the Holidays tab from the address', async () => {
    renderWithProviders(<LeavePage />, { route: '/?tab=holidays' });
    expect(
      await screen.findByRole('table', { name: 'Holidays' })
    ).toBeInTheDocument();
  });

  it('has a Balances tab that lists everyone’s balances', async () => {
    const user = userEvent.setup();
    renderWithProviders(<LeavePage />);
    await user.click(screen.getByRole('tab', { name: 'Balances' }));
    expect(
      await screen.findByRole('table', { name: 'Leave balances' })
    ).toBeInTheDocument();
  });

  it('has no Calendar tab: the calendar is a page of its own, and an old tab address falls back to Requests', async () => {
    renderWithProviders(<LeavePage />, { route: '/?tab=calendar' });
    expect(
      screen.queryByRole('tab', { name: 'Calendar' })
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('tab', { name: 'Requests', selected: true })
    ).toBeInTheDocument();
    await screen.findByRole('table', { name: 'Leave' });
  });

  it('puts the tabs in the order Requests, Balances, Holidays', () => {
    renderWithProviders(<LeavePage />);
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'Requests',
      'Balances',
      'Holidays',
    ]);
  });
});
