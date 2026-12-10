import {
  gridWindow,
  leavesOn,
  monthGrid,
  monthLabel,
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
