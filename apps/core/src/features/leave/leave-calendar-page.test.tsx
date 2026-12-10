import { screen } from '@testing-library/react';
import { coreApi } from '@/lib/core-api';
import { configEnvelope } from '@/test/fixtures/config';
import { holidaysEnvelope } from '@/test/fixtures/holidays';
import { leavesEnvelope } from '@/test/fixtures/leaves';
import { projectsEnvelope } from '@/test/fixtures/projects';
import { renderWithProviders } from '@/test/utils';
import { LeaveCalendarPage } from './leave-calendar-page';

vi.mock('@/lib/core-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/core-api')>()),
  coreApi: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));

beforeEach(() => {
  vi.mocked(coreApi.get).mockImplementation((async (path: string) => {
    if (path === '/leaves') return { data: leavesEnvelope() };
    if (path === '/holidays') return { data: holidaysEnvelope() };
    if (path === '/projects') return { data: projectsEnvelope() };
    if (path === '/config') return { data: configEnvelope() };
    throw new Error(`unexpected GET ${path}`);
  }) as never);
});

afterEach(() => {
  vi.resetAllMocks();
});

describe('LeaveCalendarPage', () => {
  it('is titled Calendar and shows the month of leave, with no tabs', async () => {
    renderWithProviders(<LeaveCalendarPage />);
    expect(
      screen.getByRole('heading', { level: 1, name: 'Calendar' })
    ).toBeInTheDocument();
    expect(
      await screen.findByRole('table', { name: /leave calendar/i })
    ).toBeInTheDocument();
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
  });

  it('has the month controls and the projects at its right', async () => {
    renderWithProviders(<LeaveCalendarPage />);
    await screen.findByRole('table', { name: /leave calendar/i });
    for (const name of ['Previous month', 'Next month', 'Today']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
    expect(
      screen.getByRole('complementary', { name: 'Projects' })
    ).toBeInTheDocument();
  });
});
