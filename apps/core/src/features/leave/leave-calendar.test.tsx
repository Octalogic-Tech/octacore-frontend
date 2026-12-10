import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AxiosError } from 'axios';
import { coreApi } from '@/lib/core-api';
import { localToday } from '@/lib/format';
import { configEnvelope, configRow } from '@/test/fixtures/config';
import {
  holidayRows,
  holidaysEnvelope,
  optionalHolidayRow,
} from '@/test/fixtures/holidays';
import {
  leaveRows,
  leavesEnvelope,
  pendingLeaveRow,
  rejectedLeaveRow,
} from '@/test/fixtures/leaves';
import { projectRows, projectsEnvelope } from '@/test/fixtures/projects';
import { renderWithProviders } from '@/test/utils';
import { monthLabel } from './calendar';
import { HOLIDAY_COLOURS } from './holiday-colours';
import {
  OTHER_COLOUR,
  PROJECT_COLOURS,
  approvedFill,
  highlightFill,
} from './project-colours';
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

const serve = (leaves: unknown[] = DECEMBER, projects?: unknown[]) =>
  vi.mocked(coreApi.get).mockImplementation((async (path: string) => {
    if (path === '/leaves') return { data: leavesEnvelope(leaves) };
    if (path === '/holidays')
      return { data: holidaysEnvelope([holidayRows[1]]) };
    if (path === '/projects') return { data: projectsEnvelope(projects) };
    if (path === '/config') return { data: configEnvelope(configRow) };
    throw new Error(`unexpected GET ${path}`);
  }) as never);

const grid = async () =>
  within(await screen.findByRole('table', { name: /leave calendar/i }));

/** What `grid()` answers: the queries of the calendar's table. */
type Grid = Awaited<ReturnType<typeof grid>>;

afterEach(() => {
  vi.resetAllMocks();
});

beforeEach(() => {
  serve();
});

describe('LeaveCalendar', () => {
  it('shows the month in words and asks for the leaves of the visible weeks and the holidays from a year before them', async () => {
    renderWithProviders(<LeaveCalendar initialMonth="2026-12" />);
    expect(
      await screen.findByRole('heading', { name: 'December 2026' })
    ).toBeInTheDocument();
    await grid();
    const window = { params: { from: '2026-11-30', to: '2027-01-03' } };
    expect(coreApi.get).toHaveBeenCalledWith('/leaves', window);
    // The holidays from a year before the first day shown: a leave of up to a year may have started that long ago, and
    // its day numbers count the holidays since.
    expect(coreApi.get).toHaveBeenCalledWith('/holidays', {
      params: { from: '2025-11-30', to: '2027-01-03' },
    });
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

  it('says in words what a filled chip, a dashed chip and a shaded day mean', async () => {
    renderWithProviders(<LeaveCalendar initialMonth="2026-12" />);
    await grid();
    expect(
      screen.getByText(
        'Coloured fill: approved. Dashed, no fill: pending. Shaded: not a working day. Outlined: today.'
      )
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

// Two active projects, one on hold: Billing (4, BIL) and Website (1, WEB) are in the legend; Mobile app is not.
const BILLING = { ...projectRows[0], id: 4, name: 'Billing', key: 'BIL' };
const THREE = [projectRows[0], BILLING, projectRows[1]];
const billingLeave = {
  ...leaveRows[1],
  id: 50,
  personId: 50,
  person: { id: 50, name: 'Bea Cole' },
  startDate: '2026-12-09',
  endDate: '2026-12-09',
  days: 1,
  projectId: 4,
  project: { id: 4, name: 'Billing' },
};
const onHoldLeave = {
  ...billingLeave,
  id: 51,
  personId: 51,
  person: { id: 51, name: 'Dan Fox' },
  projectId: 2,
  project: { id: 2, name: 'Mobile app' },
};
const PROJECT_LEAVES = [...DECEMBER, billingLeave, onHoldLeave];

const legend = () => screen.getByRole('complementary', { name: 'Projects' });
const entry = (name: RegExp | string) =>
  within(legend()).getByRole('button', { name });

describe('LeaveCalendar: the projects at its right', () => {
  beforeEach(() => {
    serve(PROJECT_LEAVES, THREE);
  });

  it('lists the active projects, A to Z, each with its code, and leaves out the ones on hold', async () => {
    renderWithProviders(<LeaveCalendar initialMonth="2026-12" />);
    await grid();
    await within(legend()).findByRole('button', { name: /Website/ });
    expect(
      within(legend())
        .getAllByRole('button')
        .map((button) => button.textContent)
    ).toEqual(['BIL Billing', 'WEB Website', 'No active project']);
    expect(within(legend()).queryByText('Mobile app')).not.toBeInTheDocument();
  });

  it('gives each project its own colour, in the legend', async () => {
    renderWithProviders(<LeaveCalendar initialMonth="2026-12" />);
    await grid();
    await within(legend()).findByRole('button', { name: /Website/ });
    // By id: Website (1) first, Billing (4) second. "No active project" has the neutral one.
    expect(entry(/Website/).querySelector('[data-swatch]')).toHaveStyle({
      backgroundColor: PROJECT_COLOURS[0],
    });
    expect(entry(/Billing/).querySelector('[data-swatch]')).toHaveStyle({
      backgroundColor: PROJECT_COLOURS[1],
    });
    expect(
      entry('No active project').querySelector('[data-swatch]')
    ).toHaveStyle({
      backgroundColor: OTHER_COLOUR,
    });
  });

  it('marks each person on the calendar with their project’s colour and name', async () => {
    renderWithProviders(<LeaveCalendar initialMonth="2026-12" />);
    const table = await grid();
    const chipOf = async (text: RegExp) =>
      (await table.findByText(text)).closest('li') as HTMLElement;

    const grace = await chipOf(/Grace H\./);
    expect(grace.querySelector('[data-colour-bar]')).toHaveStyle({
      backgroundColor: PROJECT_COLOURS[0],
    });
    expect(within(grace).getByText('Website')).toBeInTheDocument();

    const bea = await chipOf(/Bea C\./);
    expect(bea.querySelector('[data-colour-bar]')).toHaveStyle({
      backgroundColor: PROJECT_COLOURS[1],
    });
    expect(within(bea).getByText('Billing')).toBeInTheDocument();
  });

  it('fills an approved leave with its project’s colour, and leaves a pending one unfilled and dashed', async () => {
    renderWithProviders(<LeaveCalendar initialMonth="2026-12" />);
    const table = await grid();
    const chipOf = async (text: RegExp) =>
      (await table.findByText(text)).closest('li') as HTMLElement;

    const bea = await chipOf(/Bea C\./);
    expect(bea).toHaveStyle({
      backgroundColor: approvedFill(PROJECT_COLOURS[1]),
    });
    const grace = await chipOf(/Grace H\./);
    expect(grace.style.backgroundColor).toBe('');
    expect(grace).toHaveClass('border-dashed');
  });

  it('fills an approved leave on no active project with the neutral colour', async () => {
    renderWithProviders(<LeaveCalendar initialMonth="2026-12" />);
    const table = await grid();
    const ada = (await table.findAllByText('Ada L. · Casual'))[0].closest(
      'li'
    ) as HTMLElement;
    expect(ada).toHaveStyle({ backgroundColor: approvedFill(OTHER_COLOUR) });
  });

  it('says the project in words too, for anyone who cannot tell the colours apart', async () => {
    renderWithProviders(<LeaveCalendar initialMonth="2026-12" />);
    const table = await grid();
    const grace = (await table.findByText(/Grace H\./)).closest(
      'li'
    ) as HTMLElement;
    expect(grace).toHaveTextContent('Website');
    expect(grace.getAttribute('title')).toContain('Project: Website');
  });

  it('highlights the project name on a card, and nothing else', async () => {
    renderWithProviders(<LeaveCalendar initialMonth="2026-12" />);
    const table = await grid();
    const bea = (await table.findByText(/Bea C\./)).closest(
      'li'
    ) as HTMLElement;

    const names = bea.querySelectorAll('[data-project-name]');
    expect(names).toHaveLength(1);
    expect(names[0]).toHaveTextContent('Billing');
    expect(names[0]).toHaveStyle({
      backgroundColor: highlightFill(PROJECT_COLOURS[1]),
    });
    // Bold is the project name's alone: the person, the kind of leave and the day count are plain.
    expect(bea.querySelectorAll('.font-semibold')).toHaveLength(1);
    expect(bea.querySelector('.font-semibold')).toBe(names[0]);
  });

  it('shows the reason, and the project, when the mouse rests on a leave', async () => {
    serve([
      pendingLeaveRow,
      { ...adaThreeDays, reason: null },
      {
        ...adaThreeDays,
        id: 21,
        personId: 3,
        person: { id: 3, name: 'Eve R' },
      },
    ]);
    renderWithProviders(<LeaveCalendar initialMonth="2026-12" />);
    const table = await grid();
    const titleOf = async (text: RegExp | string, at = 0) =>
      (await table.findAllByText(text))[at]
        .closest('li')
        ?.getAttribute('title');

    expect(await titleOf(/Grace H\./)).toBe(
      'Reason: Dentist\nProject: Website'
    );
    expect(await titleOf(/Eve R\./)).toBe('Reason: Family wedding');
    expect(await titleOf('Ada L. · Casual')).toBe('Reason: none given');
  });

  it('marks a leave on a project that is not active, or on none, in the neutral colour', async () => {
    renderWithProviders(<LeaveCalendar initialMonth="2026-12" />);
    const table = await grid();
    const dan = (await table.findByText(/Dan F\./)).closest(
      'li'
    ) as HTMLElement;
    expect(dan.querySelector('[data-colour-bar]')).toHaveStyle({
      backgroundColor: OTHER_COLOUR,
    });
    // It still says which project, by its name.
    expect(within(dan).getByText('Mobile app')).toBeInTheDocument();
    const ada = (await table.findAllByText('Ada L. · Casual'))[0].closest(
      'li'
    ) as HTMLElement;
    expect(ada.querySelector('[data-colour-bar]')).toHaveStyle({
      backgroundColor: OTHER_COLOUR,
    });
    expect(ada.querySelector('[data-project-name]')).toBeNull();
  });

  it('shows only a project’s people when it is chosen in the legend, and everyone again when it is let go', async () => {
    const user = userEvent.setup();
    renderWithProviders(<LeaveCalendar initialMonth="2026-12" />);
    const table = await grid();
    await table.findByText(/Bea C\./);
    expect(entry(/Billing/)).toHaveAttribute('aria-pressed', 'false');

    await user.click(entry(/Billing/));

    expect(entry(/Billing/)).toHaveAttribute('aria-pressed', 'true');
    expect(table.getByText(/Bea C\./)).toBeInTheDocument();
    expect(table.queryByText(/Grace H\./)).not.toBeInTheDocument();
    expect(table.queryByText('Ada L. · Casual')).not.toBeInTheDocument();

    await user.click(entry(/Billing/));

    expect(entry(/Billing/)).toHaveAttribute('aria-pressed', 'false');
    expect(table.getByText(/Grace H\./)).toBeInTheDocument();
    expect(table.getAllByText('Ada L. · Casual')).toHaveLength(3);
  });

  it('shows the people of several chosen projects together', async () => {
    const user = userEvent.setup();
    renderWithProviders(<LeaveCalendar initialMonth="2026-12" />);
    const table = await grid();
    await table.findByText(/Bea C\./);
    await user.click(entry(/Billing/));
    await user.click(entry(/Website/));
    expect(table.getByText(/Bea C\./)).toBeInTheDocument();
    expect(table.getByText(/Grace H\./)).toBeInTheDocument();
    expect(table.queryByText(/Dan F\./)).not.toBeInTheDocument();
    expect(table.queryByText('Ada L. · Casual')).not.toBeInTheDocument();
  });

  it('can show only the leave that is on no active project', async () => {
    const user = userEvent.setup();
    renderWithProviders(<LeaveCalendar initialMonth="2026-12" />);
    const table = await grid();
    await table.findByText(/Bea C\./);
    await user.click(entry('No active project'));
    expect(table.getAllByText('Ada L. · Casual')).toHaveLength(3);
    expect(table.getByText(/Dan F\./)).toBeInTheDocument();
    expect(table.queryByText(/Bea C\./)).not.toBeInTheDocument();
    expect(table.queryByText(/Grace H\./)).not.toBeInTheDocument();
  });

  it('offers Show all projects once something is chosen, and it clears the choice', async () => {
    const user = userEvent.setup();
    renderWithProviders(<LeaveCalendar initialMonth="2026-12" />);
    const table = await grid();
    await table.findByText(/Bea C\./);
    expect(
      within(legend()).queryByRole('button', { name: 'Show all projects' })
    ).not.toBeInTheDocument();
    await user.click(entry(/Billing/));
    await user.click(
      within(legend()).getByRole('button', { name: 'Show all projects' })
    );
    expect(entry(/Billing/)).toHaveAttribute('aria-pressed', 'false');
    expect(table.getByText(/Grace H\./)).toBeInTheDocument();
    expect(
      within(legend()).queryByRole('button', { name: 'Show all projects' })
    ).not.toBeInTheDocument();
  });

  it('keeps the choice when the month changes', async () => {
    const user = userEvent.setup();
    renderWithProviders(<LeaveCalendar initialMonth="2026-12" />);
    await grid();
    await user.click(entry(/Billing/));
    await user.click(screen.getByRole('button', { name: 'Next month' }));
    expect(
      await screen.findByRole('heading', { name: 'January 2027' })
    ).toBeInTheDocument();
    expect(entry(/Billing/)).toHaveAttribute('aria-pressed', 'true');
  });

  it('no longer has a project select in the header: the legend is the filter', async () => {
    renderWithProviders(<LeaveCalendar initialMonth="2026-12" />);
    await grid();
    expect(screen.queryByLabelText('Project')).not.toBeInTheDocument();
  });

  it('says so when there is no active project', async () => {
    serve(DECEMBER, [projectRows[1], projectRows[2]]);
    renderWithProviders(<LeaveCalendar initialMonth="2026-12" />);
    await grid();
    expect(
      await within(legend()).findByText('No active projects.')
    ).toBeInTheDocument();
  });

  it('explains the colour mark in its key', async () => {
    renderWithProviders(<LeaveCalendar initialMonth="2026-12" />);
    await grid();
    expect(
      screen.getByText(
        /the bar, fill and highlighted name on each card are the project/i
      )
    ).toBeInTheDocument();
  });
});

describe('LeaveCalendar: public and optional holidays', () => {
  const boxingDay = {
    ...holidayRows[1],
    id: 70,
    holidayDate: '2026-12-26',
    name: 'Boxing Day',
  };

  const serveHolidays = (holidays: unknown[]) =>
    vi.mocked(coreApi.get).mockImplementation((async (path: string) => {
      if (path === '/leaves') return { data: leavesEnvelope(DECEMBER) };
      if (path === '/holidays') return { data: holidaysEnvelope(holidays) };
      if (path === '/projects') return { data: projectsEnvelope() };
      if (path === '/config') return { data: configEnvelope(configRow) };
      throw new Error(`unexpected GET ${path}`);
    }) as never);

  const dayBox = async (name: string | RegExp) => {
    const table = await grid();
    return (await table.findByText(name)).closest('td') as HTMLElement;
  };

  it('fills the whole box of a public holiday in a soft orange', async () => {
    serveHolidays([holidayRows[1], optionalHolidayRow]);
    renderWithProviders(<LeaveCalendar initialMonth="2026-12" />);
    expect(await dayBox('Christmas')).toHaveStyle({
      backgroundColor: HOLIDAY_COLOURS.public,
    });
  });

  it('puts the holiday name on the same line as the date number, and the word optional after it', async () => {
    serveHolidays([holidayRows[1], optionalHolidayRow]);
    renderWithProviders(<LeaveCalendar initialMonth="2026-12" />);
    const box = await dayBox('Christmas Eve');

    const line = within(box).getByText('24').parentElement as HTMLElement;
    expect(line).toContainElement(within(box).getByText('Christmas Eve'));
    expect(line).toContainElement(within(box).getByText('optional'));
    // Its whole name and kind are on hover, though a narrow box cuts the end of the line.
    expect(within(box).getByText('Christmas Eve').getAttribute('title')).toBe(
      'Christmas Eve (optional)'
    );
    const christmas = await dayBox('Christmas');
    expect(within(christmas).getByText('25').parentElement).toContainElement(
      within(christmas).getByText('Christmas')
    );
  });

  it('keeps a long holiday name to its line, and its full name on hover', async () => {
    serveHolidays([
      {
        ...holidayRows[1],
        name: 'Christmas Day, a public holiday of the company',
      },
    ]);
    renderWithProviders(<LeaveCalendar initialMonth="2026-12" />);
    const name = await (
      await grid()
    ).findByText('Christmas Day, a public holiday of the company');

    expect(name).toHaveClass('truncate');
    expect(name).toHaveAttribute(
      'title',
      'Christmas Day, a public holiday of the company'
    );
  });

  it('fills the box of an optional holiday in another tint, and says in words that it is optional', async () => {
    serveHolidays([holidayRows[1], optionalHolidayRow]);
    renderWithProviders(<LeaveCalendar initialMonth="2026-12" />);
    const box = await dayBox('Christmas Eve');
    expect(box).toHaveStyle({ backgroundColor: HOLIDAY_COLOURS.optional });
    expect(within(box).getByText('optional')).toBeInTheDocument();
  });

  it('keeps the tint on a holiday that falls on a weekend, over the shading of a day not worked', async () => {
    serveHolidays([boxingDay]);
    renderWithProviders(<LeaveCalendar initialMonth="2026-12" />);
    const box = await dayBox('Boxing Day');
    expect(box).toHaveStyle({ backgroundColor: HOLIDAY_COLOURS.public });
    expect(within(box).getByText('Not a working day')).toBeInTheDocument();
  });

  it('tints no other day, and no day when there is no holiday', async () => {
    serveHolidays([holidayRows[1]]);
    renderWithProviders(<LeaveCalendar initialMonth="2026-12" />);
    const table = await grid();
    await table.findByText('Christmas');
    const tinted = [...table.getAllByRole('cell')].filter(
      (cell) => (cell as HTMLElement).style.backgroundColor !== ''
    );
    expect(tinted).toHaveLength(1);
  });

  it('says in its key what the two tints are', async () => {
    serveHolidays([]);
    renderWithProviders(<LeaveCalendar initialMonth="2026-12" />);
    await grid();
    expect(screen.getByText('Public holiday')).toBeInTheDocument();
    expect(
      screen.getByText('Optional holiday: people may be away')
    ).toBeInTheDocument();
  });
});

describe('LeaveCalendar: day X of Y', () => {
  const dayMarks = (table: Grid) =>
    table.queryAllByText(/^Day \d+\/\d+$/).map((mark) => mark.textContent);

  it('numbers each day of a leave of several days, and leaves a half day alone', async () => {
    renderWithProviders(<LeaveCalendar initialMonth="2026-12" />);
    const table = await grid();
    await table.findAllByText('Ada L. · Casual');

    // Ada's three days from Wednesday the 16th; Grace's half day has no day to count.
    expect(dayMarks(table)).toEqual(['Day 1/3', 'Day 2/3', 'Day 3/3']);
    const grace = (await table.findByText(/Grace H\./)).closest(
      'li'
    ) as HTMLElement;
    expect(within(grace).queryByText(/^Day /)).not.toBeInTheDocument();
  });

  it('numbers the working days only: not a weekend, nor a public holiday, inside the leave', async () => {
    // Thursday the 24th to Tuesday the 29th, over Christmas (Friday) and a weekend: six boxes, three working days.
    serve([
      {
        ...adaThreeDays,
        startDate: '2026-12-24',
        endDate: '2026-12-29',
        days: 3,
      },
    ]);
    renderWithProviders(<LeaveCalendar initialMonth="2026-12" />);
    const table = await grid();
    await waitFor(() =>
      expect(table.getAllByText('Ada L. · Casual')).toHaveLength(6)
    );

    expect(dayMarks(table)).toEqual(['Day 1/3', 'Day 2/3', 'Day 3/3']);
  });

  it('counts a holiday from before the weeks shown, when the leave began earlier', async () => {
    // Wednesday 25 November to Wednesday 2 December, the Thursday a holiday: five working days, and the chips on the
    // 30th, 1st and 2nd are the 3rd, 4th and 5th. Without that Thursday they would read 4, 5 and 6.
    vi.mocked(coreApi.get).mockImplementation((async (path: string) => {
      if (path === '/leaves')
        return {
          data: leavesEnvelope([
            {
              ...adaThreeDays,
              startDate: '2026-11-25',
              endDate: '2026-12-02',
              days: 5,
            },
          ]),
        };
      if (path === '/holidays')
        return {
          data: holidaysEnvelope([
            {
              ...holidayRows[1],
              holidayDate: '2026-11-26',
              name: 'Founders Day',
            },
          ]),
        };
      if (path === '/projects') return { data: projectsEnvelope() };
      if (path === '/config') return { data: configEnvelope(configRow) };
      throw new Error(`unexpected GET ${path}`);
    }) as never);
    renderWithProviders(<LeaveCalendar initialMonth="2026-12" />);
    const table = await grid();
    await waitFor(() =>
      expect(dayMarks(table)).toEqual(['Day 3/5', 'Day 4/5', 'Day 5/5'])
    );
  });
});

describe('LeaveCalendar: today', () => {
  // Only the date is faked: the queries and their timers stay real.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 16, 12, 0, 0));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const todayBoxes = (table: Grid) =>
    table
      .getAllByRole('cell')
      .filter((cell) => cell.getAttribute('aria-current') === 'date');

  it('outlines the box of today, marks its number and says so in words', async () => {
    renderWithProviders(<LeaveCalendar initialMonth="2026-12" />);
    const table = await grid();

    const boxes = todayBoxes(table);
    expect(boxes).toHaveLength(1);
    expect(boxes[0]).toHaveClass('outline-2');
    expect(within(boxes[0]).getByText('16')).toHaveClass('bg-navy');
    expect(within(boxes[0]).getByText('Today')).toHaveClass('sr-only');
  });

  it('marks no box in a month that does not show today', async () => {
    renderWithProviders(<LeaveCalendar initialMonth="2027-03" />);
    const table = await grid();

    expect(todayBoxes(table)).toHaveLength(0);
  });
});
