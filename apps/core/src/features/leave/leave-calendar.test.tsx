import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AxiosError } from 'axios';
import { coreApi } from '@/lib/core-api';
import { localToday } from '@/lib/format';
import { configEnvelope, configRow } from '@/test/fixtures/config';
import { holidayRows, holidaysEnvelope } from '@/test/fixtures/holidays';
import {
  leaveRows,
  leavesEnvelope,
  pendingLeaveRow,
  rejectedLeaveRow,
} from '@/test/fixtures/leaves';
import { projectRows, projectsEnvelope } from '@/test/fixtures/projects';
import { renderWithProviders } from '@/test/utils';
import { monthLabel } from './calendar';
import { LeaveCalendar } from './leave-calendar';

vi.mock('@/lib/core-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/core-api')>()),
  coreApi: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));

// December 2026: Grace has a first half on Monday the 14th (pending, against Website), Ada three days from Wednesday
// the 16th, a leave of Ada's was rejected, and Friday the 25th is Christmas.
const ada = { id: 1, name: 'Ada Lovelace' };
const adaThreeDays = {
  ...leaveRows[1],
  id: 20,
  startDate: '2026-12-16',
  endDate: '2026-12-18',
  days: 3,
};
const DECEMBER = [pendingLeaveRow, adaThreeDays, rejectedLeaveRow];

const serve = (leaves: unknown[] = DECEMBER) =>
  vi.mocked(coreApi.get).mockImplementation((async (path: string) => {
    if (path === '/leaves') return { data: leavesEnvelope(leaves) };
    if (path === '/holidays')
      return { data: holidaysEnvelope([holidayRows[1]]) };
    if (path === '/projects') return { data: projectsEnvelope() };
    if (path === '/config') return { data: configEnvelope(configRow) };
    throw new Error(`unexpected GET ${path}`);
  }) as never);

const grid = async () =>
  within(await screen.findByRole('table', { name: /leave calendar/i }));

afterEach(() => {
  vi.resetAllMocks();
});

beforeEach(() => {
  serve();
});

describe('LeaveCalendar', () => {
  it('shows the month in words and asks for the leaves and holidays of the visible weeks only', async () => {
    renderWithProviders(<LeaveCalendar initialMonth="2026-12" />);
    expect(
      await screen.findByRole('heading', { name: 'December 2026' })
    ).toBeInTheDocument();
    await grid();
    const window = { params: { from: '2026-11-30', to: '2027-01-03' } };
    expect(coreApi.get).toHaveBeenCalledWith('/leaves', window);
    expect(coreApi.get).toHaveBeenCalledWith('/holidays', window);
  });

  it('shows a leave on each day it takes, and names the person briefly with the type', async () => {
    renderWithProviders(<LeaveCalendar initialMonth="2026-12" />);
    const table = await grid();
    await waitFor(() =>
      expect(table.getAllByText('Ada L. · Casual')).toHaveLength(3)
    );
  });

  it('draws a pending leave dashed and says it is pending, and a half day as a half', async () => {
    renderWithProviders(<LeaveCalendar initialMonth="2026-12" />);
    const table = await grid();
    const chip = (await table.findByText(/Grace H\. · Casual · ½/)).closest(
      'li'
    ) as HTMLElement;
    expect(chip).toHaveClass('border-dashed');
    expect(within(chip).getByText('(pending)')).toBeInTheDocument();
  });

  it('draws an approved leave solid, with no pending note', async () => {
    renderWithProviders(<LeaveCalendar initialMonth="2026-12" />);
    const table = await grid();
    const chip = (await table.findAllByText('Ada L. · Casual'))[0].closest(
      'li'
    ) as HTMLElement;
    expect(chip).not.toHaveClass('border-dashed');
    expect(within(chip).queryByText('(pending)')).not.toBeInTheDocument();
  });

  it('does not show a rejected leave', async () => {
    renderWithProviders(<LeaveCalendar initialMonth="2026-12" />);
    const table = await grid();
    await table.findAllByText('Ada L. · Casual');
    // Ada's rejected leave on 21 and 22 December would make five, not three.
    expect(table.getAllByText('Ada L. · Casual')).toHaveLength(3);
  });

  it('names a holiday on its day', async () => {
    renderWithProviders(<LeaveCalendar initialMonth="2026-12" />);
    const table = await grid();
    expect(await table.findByText('Christmas')).toBeInTheDocument();
  });

  it('marks the days the company does not work: the weekends, here', async () => {
    renderWithProviders(<LeaveCalendar initialMonth="2026-12" />);
    const table = await grid();
    await waitFor(() =>
      // Five weeks, a Saturday and a Sunday in each.
      expect(table.getAllByText('Not a working day')).toHaveLength(10)
    );
  });

  it('follows the company’s working weekdays: Saturdays are worked when Config says so', async () => {
    vi.mocked(coreApi.get).mockImplementation((async (path: string) => {
      if (path === '/leaves') return { data: leavesEnvelope(DECEMBER) };
      if (path === '/holidays') return { data: holidaysEnvelope([]) };
      if (path === '/projects') return { data: projectsEnvelope() };
      if (path === '/config')
        return {
          data: configEnvelope({
            ...configRow,
            workingWeekdays: [1, 2, 3, 4, 5, 6],
          }),
        };
      throw new Error(`unexpected GET ${path}`);
    }) as never);
    renderWithProviders(<LeaveCalendar initialMonth="2026-12" />);
    const table = await grid();
    await waitFor(() =>
      expect(table.getAllByText('Not a working day')).toHaveLength(5)
    );
  });

  it('narrows to one project', async () => {
    const user = userEvent.setup();
    renderWithProviders(<LeaveCalendar initialMonth="2026-12" />);
    const table = await grid();
    await table.findAllByText('Ada L. · Casual');
    const select = screen.getByLabelText('Project');
    expect(
      within(select)
        .getAllByRole('option')
        .map((option) => option.textContent)
    ).toEqual([
      'All projects',
      ...projectRows
        .map((project) => project.name)
        .sort((a, b) => a.localeCompare(b)),
    ]);
    await user.selectOptions(select, 'Website');
    expect(table.queryByText('Ada L. · Casual')).not.toBeInTheDocument();
    expect(table.getByText(/Grace H\./)).toBeInTheDocument();
    await user.selectOptions(select, 'All projects');
    expect(table.getAllByText('Ada L. · Casual')).toHaveLength(3);
  });

  it('moves to the next month and asks for that month’s weeks', async () => {
    const user = userEvent.setup();
    renderWithProviders(<LeaveCalendar initialMonth="2026-12" />);
    await grid();
    await user.click(screen.getByRole('button', { name: 'Next month' }));
    expect(
      await screen.findByRole('heading', { name: 'January 2027' })
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(coreApi.get).toHaveBeenCalledWith('/leaves', {
        params: { from: '2026-12-28', to: '2027-01-31' },
      })
    );
    await user.click(screen.getByRole('button', { name: 'Previous month' }));
    await user.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(
      await screen.findByRole('heading', { name: 'November 2026' })
    ).toBeInTheDocument();
  });

  it('returns to this month with Today', async () => {
    const user = userEvent.setup();
    renderWithProviders(<LeaveCalendar initialMonth="2026-12" />);
    await grid();
    await user.click(screen.getByRole('button', { name: 'Today' }));
    expect(
      await screen.findByRole('heading', {
        name: monthLabel(localToday().slice(0, 7)),
      })
    ).toBeInTheDocument();
  });

  it('shows three people a day and says how many more, with their names for anyone who hovers', async () => {
    const five = ['Ann A', 'Bob B', 'Cy C', 'Di D', 'Ed E'].map(
      (name, index) => ({
        ...leaveRows[1],
        id: 30 + index,
        personId: 30 + index,
        person: { id: 30 + index, name },
        startDate: '2026-12-08',
        endDate: '2026-12-08',
        days: 1,
      })
    );
    serve(five);
    renderWithProviders(<LeaveCalendar initialMonth="2026-12" />);
    const table = await grid();
    const more = await table.findByText('+2 more');
    expect(more).toHaveAttribute('title', 'Di D, Ed E');
    expect(table.getAllByText(/ · Casual/)).toHaveLength(3);
  });

  it('names the people past three in words too, with whether they are pending, for anyone who cannot hover', async () => {
    const four = ['Ann A', 'Bob B', 'Cy C', 'Di D'].map((name, index) => ({
      ...leaveRows[1],
      id: 40 + index,
      personId: 40 + index,
      person: { id: 40 + index, name },
      startDate: '2026-12-08',
      endDate: '2026-12-08',
      days: 1,
      leaveStatus: index === 3 ? 'pending' : 'approved',
    }));
    serve(four);
    renderWithProviders(<LeaveCalendar initialMonth="2026-12" />);
    const table = await grid();
    const more = (await table.findByText('+1 more')).closest(
      'li'
    ) as HTMLElement;
    expect(more).toHaveTextContent('Di D (pending)');
  });

  it('says in words what a dashed chip and a shaded day mean', async () => {
    renderWithProviders(<LeaveCalendar initialMonth="2026-12" />);
    await grid();
    expect(
      screen.getByText('Dashed: pending. Shaded: not a working day.')
    ).toBeInTheDocument();
  });

  it('shows an error with a retry when the leaves cannot be read', async () => {
    vi.mocked(coreApi.get).mockImplementation((async (path: string) => {
      if (path === '/leaves')
        throw new AxiosError('failed', 'ERR_BAD_RESPONSE', undefined, null, {
          status: 500,
          data: {},
          statusText: '500',
          headers: {},
          config: {} as never,
        });
      if (path === '/holidays') return { data: holidaysEnvelope([]) };
      if (path === '/projects') return { data: projectsEnvelope() };
      if (path === '/config') return { data: configEnvelope() };
      throw new Error(`unexpected GET ${path}`);
    }) as never);
    renderWithProviders(<LeaveCalendar initialMonth="2026-12" />);
    expect(
      await screen.findByRole('button', { name: /try again/i })
    ).toBeInTheDocument();
  });

  it('is a month of the present when no month is given', async () => {
    renderWithProviders(<LeaveCalendar />);
    expect(
      await screen.findByRole('heading', {
        name: monthLabel(localToday().slice(0, 7)),
      })
    ).toBeInTheDocument();
    void ada;
  });
});
