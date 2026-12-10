import type { LeaveRow } from './schema';

const pad = (value: number) => String(value).padStart(2, '0');

// Dates are built from their parts at local midnight and written back from their parts, so a day never shifts with
// the time zone (the same rule as lib/format.ts).
const isoOf = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

const partsOf = (month: string): [number, number] => {
  const [year, number] = month.split('-').map(Number);
  return [year, number];
};

export interface CalendarDay {
  /** `YYYY-MM-DD`. */
  date: string;
  /** Whether the day is in the month shown, or only fills out its first or last week. */
  inMonth: boolean;
}

/**
 * The weeks of a month (`YYYY-MM`), Monday to Sunday, from the Monday on or before its first day to the Sunday on or
 * after its last: four to six weeks, every day once.
 */
export function monthGrid(month: string): CalendarDay[][] {
  const [year, number] = partsOf(month);
  const first = new Date(year, number - 1, 1);
  const lead = (first.getDay() + 6) % 7; // Monday is 0
  const days = new Date(year, number, 0).getDate();
  const weeks = Math.ceil((lead + days) / 7);
  return Array.from({ length: weeks }, (_, week) =>
    Array.from({ length: 7 }, (_, day) => {
      const date = new Date(year, number - 1, 1 - lead + week * 7 + day);
      return {
        date: isoOf(date),
        inMonth: date.getFullYear() === year && date.getMonth() === number - 1,
      };
    })
  );
}

/** The first and last day shown for a month: what to ask the service for. */
export function gridWindow(month: string): { from: string; to: string } {
  const weeks = monthGrid(month);
  return { from: weeks[0][0].date, to: weeks[weeks.length - 1][6].date };
}

/** The month `by` months from this one (negative for earlier): `YYYY-MM`. */
export function shiftMonth(month: string, by: number): string {
  const [year, number] = partsOf(month);
  const moved = new Date(year, number - 1 + by, 1);
  return `${moved.getFullYear()}-${pad(moved.getMonth() + 1)}`;
}

const monthName = new Intl.DateTimeFormat('en-GB', {
  month: 'long',
  year: 'numeric',
});

/** "December 2026". */
export function monthLabel(month: string): string {
  const [year, number] = partsOf(month);
  return monthName.format(new Date(year, number - 1, 1));
}

/** The ISO weekday of a day: 1 Monday to 7 Sunday, as the service's `workingWeekdays` counts them. */
export function weekdayOf(iso: string): number {
  const [year, month, day] = iso.split('-').map(Number);
  return ((new Date(year, month - 1, day).getDay() + 6) % 7) + 1;
}

/** "Ada L.": the first name and the first letter of the last, so a day's cell stays narrow. */
export function shortName(name: string): string {
  const words = name.trim().split(/\s+/);
  if (words.length < 2) return words[0] ?? '';
  return `${words[0]} ${words[words.length - 1][0]}.`;
}

/**
 * The leaves that take a day: pending and approved ones whose first and last day include it (a half day too). A
 * rejected or cancelled leave holds no day, so it is not on the calendar.
 */
export function leavesOn(
  date: string,
  leaves: readonly LeaveRow[]
): LeaveRow[] {
  return leaves.filter(
    (leave) =>
      (leave.leaveStatus === 'pending' || leave.leaveStatus === 'approved') &&
      leave.startDate <= date &&
      date <= leave.endDate
  );
}
