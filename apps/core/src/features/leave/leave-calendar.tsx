import { useMemo, useState } from 'react';
import { QueryBoundary } from '@/components/query-boundary';
import { Button } from '@/components/ui/button';
import { useConfig } from '@/features/config/api';
import { useProjects } from '@/features/projects/api';
import { localToday } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useLeaves } from './api';
import {
  gridWindow,
  leavesOn,
  monthGrid,
  monthLabel,
  shiftMonth,
  shortName,
  weekdayOf,
} from './calendar';
import { useHolidays } from './holiday-api';
import { HOLIDAY_COLOURS } from './holiday-colours';
import {
  NO_ACTIVE_PROJECT,
  OTHER_COLOUR,
  legendKeyOf,
  legendOf,
  projectCode,
  type LegendEntry,
} from './project-colours';
import { LEAVE_TYPES, type LeaveRow } from './schema';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
// Until Config answers: Monday to Friday, which is also the service's default.
const DEFAULT_WORKING_WEEKDAYS = [1, 2, 3, 4, 5];
// More people than this on one day are folded into "+n more".
const PER_DAY = 3;

const typeLabel = (leave: LeaveRow) =>
  LEAVE_TYPES.find((type) => type.value === leave.leaveType)?.label ??
  leave.leaveType;

/** "Ada L. · Casual", with " · ½" for a half day. */
const chipText = (leave: LeaveRow) =>
  `${shortName(leave.person.name)} · ${typeLabel(leave)}${
    leave.dayPart === 'full' ? '' : ' · ½'
  }`;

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
  const holidays = useHolidays(window);
  const projects = useProjects();
  const config = useConfig();

  const working = config.data?.workingWeekdays ?? DEFAULT_WORKING_WEEKDAYS;
  const holidayOn = useMemo(
    () =>
      new Map(
        (holidays.data ?? []).map((holiday) => [holiday.holidayDate, holiday])
      ),
    [holidays.data]
  );
  const legend = useMemo(() => legendOf(projects.data ?? []), [projects.data]);
  const projectById = useMemo(
    () =>
      new Map((projects.data ?? []).map((project) => [project.id, project])),
    [projects.data]
  );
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

  /** The colour bar and the code of a leave's project, and its name, for the mark on the calendar. */
  const markOf = (leave: LeaveRow) => {
    const entry = legend.find((item) => item.id === leave.projectId);
    return {
      colour: entry?.colour ?? OTHER_COLOUR,
      name: leave.project?.name ?? null,
      code: leave.project
        ? entry?.code ??
          projectCode({
            key: projectById.get(leave.project.id)?.key ?? '',
            name: leave.project.name,
          })
        : null,
    };
  };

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
                        return (
                          <td
                            key={date}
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
                              !inMonth && 'text-navy-80'
                            )}
                          >
                            <div className="tabular flex items-baseline justify-between gap-1">
                              <span
                                className={
                                  inMonth ? 'font-semibold' : undefined
                                }
                              >
                                {Number(date.slice(8))}
                              </span>
                              {notWorked ? (
                                <span className="sr-only">
                                  Not a working day
                                </span>
                              ) : null}
                            </div>
                            {holiday ? (
                              <p className="font-semibold">
                                {holiday.name}
                                {holiday.holidayType === 'optional' ? (
                                  <span className="ml-1 font-normal">
                                    optional
                                  </span>
                                ) : (
                                  <span className="sr-only">
                                    {' '}
                                    (public holiday)
                                  </span>
                                )}
                              </p>
                            ) : null}
                            <ul className="mt-1 grid gap-1">
                              {people.slice(0, PER_DAY).map((leave) => {
                                const mark = markOf(leave);
                                return (
                                  <li
                                    key={leave.id}
                                    title={mark.name ?? undefined}
                                    className={cn(
                                      'flex border border-navy',
                                      leave.leaveStatus === 'pending' &&
                                        'border-dashed'
                                    )}
                                  >
                                    <span
                                      aria-hidden="true"
                                      data-colour-bar
                                      className="w-1.5 shrink-0"
                                      style={{ backgroundColor: mark.colour }}
                                    />
                                    <span className="min-w-0 px-1.5 py-0.5">
                                      {chipText(leave)}
                                      {mark.code ? (
                                        <span className="tabular ml-1.5 font-semibold text-navy-80">
                                          {mark.code}
                                        </span>
                                      ) : null}
                                      {mark.name ? (
                                        <span className="sr-only">
                                          , project {mark.name}
                                        </span>
                                      ) : null}
                                      {leave.leaveStatus === 'pending' ? (
                                        <span className="sr-only">
                                          {' '}
                                          (pending)
                                        </span>
                                      ) : null}
                                    </span>
                                  </li>
                                );
                              })}
                              {hidden.length > 0 ? (
                                <li
                                  title={hidden
                                    .map((leave) => leave.person.name)
                                    .join(', ')}
                                  className="px-1.5 text-navy-80"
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
            <p>Dashed: pending. Shaded: not a working day.</p>
            <p>The bar and code on each name are the project.</p>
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
              <ul className="grid gap-1">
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
