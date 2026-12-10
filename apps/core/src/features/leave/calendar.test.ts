import {
  dayOfLeave,
  gridWindow,
  leavesOn,
  monthGrid,
  monthLabel,
  shiftDays,
  shiftMonth,
  shortName,
  weekdayOf,
} from './calendar';
import {
  leaveRows,
  pendingLeaveRow,
  rejectedLeaveRow,
} from '@/test/fixtures/leaves';
import { leaveRowsSchema } from './schema';

const flat = (month: string) => monthGrid(month).flat();

describe('monthGrid', () => {
  it('lays December 2026 out in five weeks, Monday to Sunday, from 30 November to 3 January', () => {
    const weeks = monthGrid('2026-12');
    expect(weeks).toHaveLength(5);
    expect(weeks.every((week) => week.length === 7)).toBe(true);
    expect(weeks[0][0]).toEqual({ date: '2026-11-30', inMonth: false });
    expect(weeks[0][1]).toEqual({ date: '2026-12-01', inMonth: true });
    expect(weeks[4][6]).toEqual({ date: '2027-01-03', inMonth: false });
  });

  it('has exactly the days of the month marked as in it', () => {
    expect(flat('2026-12').filter((day) => day.inMonth)).toHaveLength(31);
    expect(flat('2028-02').filter((day) => day.inMonth)).toHaveLength(29);
  });

  it('is four weeks when the month starts on a Monday and has 28 days, and six when it needs them', () => {
    expect(monthGrid('2027-02')).toHaveLength(4);
    expect(monthGrid('2026-08')).toHaveLength(6);
  });

  it('starts a month that begins on a Sunday on the Monday before', () => {
    expect(monthGrid('2026-02')[0][0].date).toBe('2026-01-26');
  });

  it('is every day once, in order', () => {
    const dates = flat('2026-12').map((day) => day.date);
    expect([...dates].sort()).toEqual(dates);
    expect(new Set(dates).size).toBe(dates.length);
  });
});

describe('gridWindow', () => {
  it('is the first day of the first week to the last day of the last', () => {
    expect(gridWindow('2026-12')).toEqual({
      from: '2026-11-30',
      to: '2027-01-03',
    });
    expect(gridWindow('2027-01')).toEqual({
      from: '2026-12-28',
      to: '2027-01-31',
    });
  });
});

describe('shiftMonth', () => {
  it.each([
    ['2026-12', 1, '2027-01'],
    ['2026-01', -1, '2025-12'],
    ['2026-06', 0, '2026-06'],
    ['2026-11', 14, '2028-01'],
  ])('moves %s by %i to %s', (month, by, expected) => {
    expect(shiftMonth(month, by)).toBe(expected);
  });
});

describe('monthLabel and weekdayOf', () => {
  it('names a month in words', () => {
    expect(monthLabel('2026-12')).toBe('December 2026');
    expect(monthLabel('2027-01')).toBe('January 2027');
  });

  it('gives the ISO weekday of a day: 1 Monday to 7 Sunday', () => {
    expect(weekdayOf('2026-12-14')).toBe(1);
    expect(weekdayOf('2026-12-18')).toBe(5);
    expect(weekdayOf('2026-12-19')).toBe(6);
    expect(weekdayOf('2026-12-20')).toBe(7);
  });
});

describe('shortName', () => {
  it.each([
    ['Ada Lovelace', 'Ada L.'],
    ['Linus', 'Linus'],
    ['Grace Murray Hopper', 'Grace H.'],
    ['  Ada   Lovelace ', 'Ada L.'],
  ])('writes %j as %j', (name, expected) => {
    expect(shortName(name)).toBe(expected);
  });
});

describe('leavesOn', () => {
  const rows = leaveRowsSchema.parse([
    ...leaveRows,
    pendingLeaveRow,
    rejectedLeaveRow,
  ]);

  it('takes a leave on each day of its range, both ends included', () => {
    // The second fixture row: Ada's long weekend, 12 to 14 March 2026.
    const wedding = rows[1];
    expect(leavesOn('2026-03-11', rows)).toEqual([]);
    expect(leavesOn('2026-03-12', rows)).toEqual([wedding]);
    expect(leavesOn('2026-03-13', rows)).toEqual([wedding]);
    expect(leavesOn('2026-03-14', rows)).toEqual([wedding]);
    expect(leavesOn('2026-03-15', rows)).toEqual([]);
  });

  it('takes a pending leave and a half day, as they hold their day', () => {
    expect(leavesOn('2026-12-14', rows).map((row) => row.id)).toEqual([5]);
  });

  it('leaves out a rejected leave, and a cancelled one', () => {
    expect(leavesOn('2026-12-21', rows)).toEqual([]);
    const cancelled = leaveRowsSchema.parse([
      { ...leaveRows[1], leaveStatus: 'cancelled' },
    ]);
    expect(leavesOn('2026-03-12', cancelled)).toEqual([]);
  });
});

describe('shiftDays', () => {
  it('moves a day by days, over month and year ends and back, as the calendar writes it', () => {
    expect(shiftDays('2026-11-30', -365)).toBe('2025-11-30');
    expect(shiftDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(shiftDays('2027-03-01', -1)).toBe('2027-02-28');
    expect(shiftDays('2026-12-16', 0)).toBe('2026-12-16');
  });
});

describe('dayOfLeave', () => {
  const MON_TO_FRI = [1, 2, 3, 4, 5];
  const none = new Set<string>();

  it('says which of its days a date is: day 1 of 3 to day 3 of 3', () => {
    const leave = { startDate: '2026-12-16', days: 3 };
    expect(dayOfLeave(leave, '2026-12-16', MON_TO_FRI, none)).toEqual({
      day: 1,
      of: 3,
    });
    expect(dayOfLeave(leave, '2026-12-17', MON_TO_FRI, none)).toEqual({
      day: 2,
      of: 3,
    });
    expect(dayOfLeave(leave, '2026-12-18', MON_TO_FRI, none)).toEqual({
      day: 3,
      of: 3,
    });
  });

  it('says nothing for a leave of one day or a half day: there is no day to count', () => {
    expect(
      dayOfLeave(
        { startDate: '2026-12-16', days: 1 },
        '2026-12-16',
        MON_TO_FRI,
        none
      )
    ).toBeNull();
    expect(
      dayOfLeave(
        { startDate: '2026-12-16', days: 0.5 },
        '2026-12-16',
        MON_TO_FRI,
        none
      )
    ).toBeNull();
  });

  it('counts working days only: a weekend inside the leave has no number and takes none', () => {
    // Friday the 18th to Tuesday the 22nd: three working days, with a Saturday and a Sunday between.
    const leave = { startDate: '2026-12-18', days: 3 };
    expect(dayOfLeave(leave, '2026-12-18', MON_TO_FRI, none)?.day).toBe(1);
    expect(dayOfLeave(leave, '2026-12-19', MON_TO_FRI, none)).toBeNull();
    expect(dayOfLeave(leave, '2026-12-20', MON_TO_FRI, none)).toBeNull();
    expect(dayOfLeave(leave, '2026-12-21', MON_TO_FRI, none)?.day).toBe(2);
    expect(dayOfLeave(leave, '2026-12-22', MON_TO_FRI, none)?.day).toBe(3);
  });

  it('follows the company’s working days: a Saturday counts when it is worked', () => {
    const leave = { startDate: '2026-12-18', days: 3 };
    const sixDays = [1, 2, 3, 4, 5, 6];
    expect(dayOfLeave(leave, '2026-12-19', sixDays, none)?.day).toBe(2);
    expect(dayOfLeave(leave, '2026-12-20', sixDays, none)).toBeNull();
  });

  it('leaves a public holiday out, as the service does when it counts the days', () => {
    // Thursday the 24th to Tuesday the 29th with Christmas on the Friday: the 24th, the 28th and the 29th.
    const leave = { startDate: '2026-12-24', days: 3 };
    const christmas = new Set(['2026-12-25']);
    expect(dayOfLeave(leave, '2026-12-24', MON_TO_FRI, christmas)?.day).toBe(1);
    expect(dayOfLeave(leave, '2026-12-25', MON_TO_FRI, christmas)).toBeNull();
    expect(dayOfLeave(leave, '2026-12-28', MON_TO_FRI, christmas)?.day).toBe(2);
    expect(dayOfLeave(leave, '2026-12-29', MON_TO_FRI, christmas)?.day).toBe(3);
  });

  it('never numbers past the days the leave was saved with', () => {
    // Saved as two days, since a holiday was on the 30th then; the holiday is gone, so the count reaches three.
    const leave = { startDate: '2026-12-28', days: 2 };
    expect(dayOfLeave(leave, '2026-12-30', MON_TO_FRI, none)).toEqual({
      day: 2,
      of: 2,
    });
  });
});
