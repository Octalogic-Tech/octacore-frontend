import { useMemo, useState } from 'react';
import { QueryBoundary } from '@/components/query-boundary';
import { Button } from '@/components/ui/button';
import { useConfig } from '@/features/config/api';
import { useProjects } from '@/features/projects/api';
import { localToday } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useLeaves } from './api';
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
import { useHolidays } from './holiday-api';
import { HOLIDAY_COLOURS } from './holiday-colours';
import {
  NO_ACTIVE_PROJECT,
  OTHER_COLOUR,
  approvedFill,
  highlightFill,
  legendKeyOf,
  legendOf,
  type LegendEntry,
} from './project-colours';
import { LEAVE_TYPES, type LeaveRow } from './schema';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
// Until Config answers: Monday to Friday, which is also the service's default.
const DEFAULT_WORKING_WEEKDAYS = [1, 2, 3, 4, 5];
// More people than this on one day are folded into "+n more".
const PER_DAY = 3;
// The longest a leave can run, first day to last (the service refuses more): how far back from the first day shown a
// leave in view may have started.
const LONGEST_LEAVE_DAYS = 365;

const typeLabel = (leave: LeaveRow) =>
  LEAVE_TYPES.find((type) => type.value === leave.leaveType)?.label ??
  leave.leaveType;

/** "Ada L. · Casual", with " · ½" for a half day. */
const chipText = (leave: LeaveRow) =>
  `${shortName(leave.person.name)} ·\u00a0${typeLabel(leave)}${
    leave.dayPart === 'full' ? '' : ' ·\u00a0½'
  }`;

/** What a chip says when the mouse rests on it: the reason, then the project. "Reason: Dentist\nProject: Website". */
const hoverOf = (leave: LeaveRow, projectName: string | null) =>
  [
    `Reason: ${leave.reason || 'none given'}`,
    projectName ? `Project: ${projectName}` : null,
  ]
    .filter(Boolean)
    .join('\n');

interface LeaveCalendarProps {
  /** The month to open on, `YYYY-MM`; this month by default. */
  initialMonth?: string;
}

/**
 * Who is out, a month at a time: every pending and approved leave on each day it takes, the holidays, and the days the
 * company does not work. Pending leave is drawn dashed and says so in words. At its right the active projects are
 * listed, each with its colour and code: every name on the calendar carries its project's, and choosing projects there
 * narrows the calendar to their people. It asks the service for the visible weeks only.
 */
export function LeaveCalendar({ initialMonth }: LeaveCalendarProps) {
  const [month, setMonth] = useState(
    () => initialMonth ?? localToday().slice(0, 7)
  );
  // The projects chosen in the legend (their ids as text, or "no active project"); none chosen shows everyone.
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set());
  const window = useMemo(() => gridWindow(month), [month]);
  const weeks = useMemo(() => monthGrid(month), [month]);
  const leaves = useLeaves(window);
  // The holidays from as far back as a leave in view may have started: its "day 3/5" counts the holidays since.
  const holidays = useHolidays(
    useMemo(
      () => ({
        from: shiftDays(window.from, -LONGEST_LEAVE_DAYS),
        to: window.to,
      }),
      [window]
    )
  );
  const projects = useProjects();
  const config = useConfig();

  const working = config.data?.workingWeekdays ?? DEFAULT_WORKING_WEEKDAYS;
  const today = localToday();
  const holidayOn = useMemo(
    () =>
      new Map(
        (holidays.data ?? []).map((holiday) => [holiday.holidayDate, holiday])
      ),
    [holidays.data]
  );
  // The days a leave leaves out when it counts its days: the public holidays only, an optional one is taken as leave.
  const publicHolidays = useMemo(
    () =>
      new Set(
        (holidays.data ?? [])
          .filter((holiday) => holiday.holidayType === 'public')
          .map((holiday) => holiday.holidayDate)
      ),
    [holidays.data]
  );
  const legend = useMemo(() => legendOf(projects.data ?? []), [projects.data]);
  const shown = useMemo(
    () =>
      (leaves.data ?? []).filter(
        (leave) =>
          chosen.size === 0 || chosen.has(legendKeyOf(leave.projectId, legend))
      ),
    [leaves.data, chosen, legend]
  );
  const toggle = (key: string) =>
    setChosen((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  /** The colour of a leave's project, and its name, for the card on the calendar. */
  const markOf = (leave: LeaveRow) => ({
    colour:
      legend.find((item) => item.id === leave.projectId)?.colour ??
      OTHER_COLOUR,
    name: leave.project?.name ?? null,
  });

  return (
    <>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <Button
            variant="quiet"
            onClick={() => setMonth((current) => shiftMonth(current, -1))}
          >
            Previous month
          </Button>
          <h2
            aria-live="polite"
            className="min-w-40 text-center text-statement"
          >
            {monthLabel(month)}
          </h2>
          <Button
            variant="quiet"
            onClick={() => setMonth((current) => shiftMonth(current, 1))}
          >
            Next month
          </Button>
          <Button
            variant="quiet"
            onClick={() => setMonth(localToday().slice(0, 7))}
          >
            Today
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        <div className="min-w-0 flex-1">
          <div className="border border-navy bg-background">
            <QueryBoundary
              isLoading={leaves.isLoading}
              isError={leaves.isError}
              onRetry={() => void leaves.refetch()}
              isEmpty={false}
              empty={null}
            >
              <table
                aria-label={`Leave calendar, ${monthLabel(month)}`}
                className="w-full table-fixed border-collapse text-small"
              >
                <thead>
                  <tr className="border-b border-navy">
                    {WEEKDAYS.map((day) => (
                      <th
                        key={day}
                        scope="col"
                        className="p-2 text-left font-semibold"
                      >
                        {day}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {weeks.map((week) => (
                    <tr
                      key={week[0].date}
                      className="border-b border-rule last:border-b-0"
                    >
                      {week.map(({ date, inMonth }) => {
                        const notWorked = !working.includes(weekdayOf(date));
                        const holiday = holidayOn.get(date);
                        const people = leavesOn(date, shown).sort((a, b) =>
                          a.person.name.localeCompare(b.person.name)
                        );
                        const hidden = people.slice(PER_DAY);
                        const isToday = date === today;
                        return (
                          <td
                            key={date}
                            aria-current={isToday ? 'date' : undefined}
                            // A holiday tints its whole day box, over the shading of a day not worked.
                            style={
                              holiday
                                ? {
                                    backgroundColor:
                                      HOLIDAY_COLOURS[holiday.holidayType],
                                  }
                                : undefined
                            }
                            className={cn(
                              'h-28 border-l border-rule p-1.5 align-top first:border-l-0',
                              notWorked && 'bg-secondary',
                              !inMonth && 'text-navy-80',
                              // Today: the box is outlined (inside, so the grid keeps its lines) and its
                              // number is set on navy.
                              isToday &&
                                'outline outline-2 -outline-offset-2 outline-navy'
                            )}
                          >
                            {/* The date number and, on a holiday, its name on the same line. */}
                            <div className="tabular flex min-w-0 items-baseline gap-1.5">
                              <span
                                className={cn(
                                  'shrink-0',
                                  inMonth && 'font-semibold',
                                  isToday && 'bg-navy px-1 text-on-navy'
                                )}
                              >
                                {Number(date.slice(8))}
                              </span>
                              {isToday ? (
                                <span className="sr-only">Today</span>
                              ) : null}
                              {notWorked ? (
                                <span className="sr-only">
                                  Not a working day
                                </span>
                              ) : null}
                              {holiday ? (
                                <>
                                  {/* One truncating span: a narrow box cuts "optional" before the name. */}
                                  <span
                                    title={
                                      holiday.holidayType === 'optional'
                                        ? `${holiday.name} (optional)`
                                        : holiday.name
                                    }
                                    className="min-w-0 truncate text-[0.75rem] font-semibold"
                                  >
                                    {holiday.name}
                                    {holiday.holidayType === 'optional' ? (
                                      <span className="ml-1 font-normal">
                                        optional
                                      </span>
                                    ) : null}
                                  </span>
                                  {holiday.holidayType === 'public' ? (
                                    <span className="sr-only">
                                      (public holiday)
                                    </span>
                                  ) : null}
                                </>
                              ) : null}
                            </div>
                            <ul className="mt-1 grid grid-cols-[minmax(0,1fr)] gap-1">
                              {people.slice(0, PER_DAY).map((leave) => {
                                const mark = markOf(leave);
                                const count = dayOfLeave(
                                  leave,
                                  date,
                                  working,
                                  publicHolidays
                                );
                                return (
                                  <li
                                    key={leave.id}
                                    // What the mouse finds on resting here: why, and which project.
                                    title={hoverOf(leave, mark.name)}
                                    // Approved: a very light wash of the project's colour. Pending: dashed
                                    // and empty, so what is still to be decided never looks settled.
                                    style={
                                      leave.leaveStatus === 'approved'
                                        ? {
                                            backgroundColor: approvedFill(
                                              mark.colour
                                            ),
                                          }
                                        : undefined
                                    }
                                    className={cn(
                                      'flex border',
                                      leave.leaveStatus === 'pending'
                                        ? 'border-dashed border-navy-80'
                                        : 'border-rule'
                                    )}
                                  >
                                    <span
                                      aria-hidden="true"
                                      data-colour-bar
                                      className="w-1 shrink-0"
                                      style={{ backgroundColor: mark.colour }}
                                    />
                                    <div className="grid min-w-0 flex-1 gap-0.5 px-1.5 py-1 text-[0.75rem] leading-snug">
                                      <p className="flex flex-wrap items-baseline justify-between gap-x-2">
                                        <span>{chipText(leave)}</span>
                                        {count ? (
                                          <span className="tabular">
                                            {`Day ${count.day}/${count.of}`}
                                          </span>
                                        ) : null}
                                      </p>
                                      {mark.name ? (
                                        // The one thing highlighted on a card: the project's name.
                                        <p className="truncate">
                                          <span
                                            data-project-name
                                            className="px-1 font-semibold"
                                            style={{
                                              backgroundColor: highlightFill(
                                                mark.colour
                                              ),
                                            }}
                                          >
                                            {mark.name}
                                          </span>
                                        </p>
                                      ) : null}
                                      {leave.leaveStatus === 'pending' ? (
                                        <span className="sr-only">
                                          {' '}
                                          (pending)
                                        </span>
                                      ) : null}
                                    </div>
                                  </li>
                                );
                              })}
                              {hidden.length > 0 ? (
                                <li
                                  title={hidden
                                    .map((leave) => leave.person.name)
                                    .join(', ')}
                                  className="px-1.5 text-[0.75rem] text-navy-80"
                                >
                                  +{hidden.length} more
                                  <span className="sr-only">
                                    :{' '}
                                    {hidden
                                      .map(
                                        (leave) =>
                                          `${leave.person.name}${
                                            leave.leaveStatus === 'pending'
                                              ? ' (pending)'
                                              : ''
                                          }`
                                      )
                                      .join(', ')}
                                  </span>
                                </li>
                              ) : null}
                            </ul>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </QueryBoundary>
          </div>
          <div className="mt-3 grid gap-1 text-small text-navy-80">
            <p>
              Coloured fill: approved. Dashed, no fill: pending. Shaded: not a
              working day. Outlined: today.
            </p>
            <p>
              The bar, fill and highlighted name on each card are the project.
            </p>
            <p className="flex flex-wrap items-center gap-x-5 gap-y-1">
              <KeySwatch
                colour={HOLIDAY_COLOURS.public}
                label="Public holiday"
              />
              <KeySwatch
                colour={HOLIDAY_COLOURS.optional}
                label="Optional holiday: people may be away"
              />
            </p>
          </div>
        </div>

        <aside
          aria-labelledby="calendar-projects-heading"
          className="w-full shrink-0 border border-navy bg-background p-4 lg:w-64"
        >
          <h2
            id="calendar-projects-heading"
            className="text-title font-semibold"
          >
            Projects
          </h2>
          {legend.length === 0 ? (
            <p className="mt-2 text-small text-navy-80">No active projects.</p>
          ) : (
            <>
              <p className="mb-2 mt-1 text-small text-navy-80">
                Choose projects to see only their people.
              </p>
              <ul className="grid grid-cols-[minmax(0,1fr)] gap-1">
                {legend.map((entry) => (
                  <li key={entry.key}>
                    <LegendButton
                      entry={entry}
                      pressed={chosen.has(entry.key)}
                      onToggle={() => toggle(entry.key)}
                    />
                  </li>
                ))}
                <li>
                  <LegendButton
                    entry={{
                      key: NO_ACTIVE_PROJECT,
                      id: 0,
                      name: 'No active project',
                      code: '',
                      colour: OTHER_COLOUR,
                    }}
                    pressed={chosen.has(NO_ACTIVE_PROJECT)}
                    onToggle={() => toggle(NO_ACTIVE_PROJECT)}
                  />
                </li>
              </ul>
              {chosen.size > 0 ? (
                <div className="mt-3">
                  <Button variant="quiet" onClick={() => setChosen(new Set())}>
                    Show all projects
                  </Button>
                </div>
              ) : null}
            </>
          )}
        </aside>
      </div>
    </>
  );
}

/** One project in the legend: its colour, its code and its name, as a button that chooses it (or lets it go). */
function LegendButton({
  entry,
  pressed,
  onToggle,
}: {
  entry: LegendEntry;
  pressed: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onToggle}
      className={cn(
        'relative flex min-h-11 w-full items-center gap-2 border border-transparent px-2 text-left hover:border-navy',
        'aria-pressed:border-navy aria-pressed:bg-navy aria-pressed:text-on-navy',
        'after:pointer-events-none after:absolute after:inset-x-0 after:-bottom-px after:h-[3px] focus-visible:after:bg-teal'
      )}
    >
      <span
        aria-hidden="true"
        className="inline-flex shrink-0 border border-navy bg-on-navy p-0.5"
      >
        <span
          data-swatch
          className="block size-3.5"
          style={{ backgroundColor: entry.colour }}
        />
      </span>
      {entry.code ? (
        <>
          <span className="tabular font-semibold">{entry.code}</span>{' '}
        </>
      ) : null}
      <span className="min-w-0 truncate">{entry.name}</span>
    </button>
  );
}

/** A square of a holiday tint and its meaning, for the key under the grid. */
function KeySwatch({ colour, label }: { colour: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        aria-hidden="true"
        className="inline-block size-3.5 border border-navy"
        style={{ backgroundColor: colour }}
      />
      {label}
    </span>
  );
}
