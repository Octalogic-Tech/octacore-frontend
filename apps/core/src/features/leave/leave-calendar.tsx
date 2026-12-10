import { useMemo, useState } from 'react';
import { QueryBoundary } from '@/components/query-boundary';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Select } from '@/components/ui/select';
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
 * company does not work. Pending leave is drawn dashed and says so in words; the project filter narrows to one
 * project's people. It asks the service for the visible weeks only.
 */
export function LeaveCalendar({ initialMonth }: LeaveCalendarProps) {
  const [month, setMonth] = useState(
    () => initialMonth ?? localToday().slice(0, 7)
  );
  const [projectId, setProjectId] = useState('');
  const window = useMemo(() => gridWindow(month), [month]);
  const weeks = useMemo(() => monthGrid(month), [month]);
  const leaves = useLeaves(window);
  const holidays = useHolidays(window);
  const projects = useProjects();
  const config = useConfig();

  const working = config.data?.workingWeekdays ?? DEFAULT_WORKING_WEEKDAYS;
  const holidayNames = useMemo(
    () =>
      new Map(
        (holidays.data ?? []).map((holiday) => [
          holiday.holidayDate,
          holiday.name,
        ])
      ),
    [holidays.data]
  );
  const shown = useMemo(
    () =>
      (leaves.data ?? []).filter(
        (leave) => projectId === '' || String(leave.projectId) === projectId
      ),
    [leaves.data, projectId]
  );
  const projectOptions = useMemo(
    () =>
      (projects.data ?? [])
        .map((project) => ({ id: project.id, label: project.name }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [projects.data]
  );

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
        <Field label="Project" htmlFor="calendar-project">
          <Select
            id="calendar-project"
            value={projectId}
            onChange={(event) => setProjectId(event.target.value)}
          >
            <option value="">All projects</option>
            {projectOptions.map((option) => (
              <option key={option.id} value={String(option.id)}>
                {option.label}
              </option>
            ))}
          </Select>
        </Field>
      </div>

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
                    const holiday = holidayNames.get(date);
                    const people = leavesOn(date, shown).sort((a, b) =>
                      a.person.name.localeCompare(b.person.name)
                    );
                    const hidden = people.slice(PER_DAY);
                    return (
                      <td
                        key={date}
                        className={cn(
                          'h-28 border-l border-rule p-1.5 align-top first:border-l-0',
                          notWorked && 'bg-secondary',
                          !inMonth && 'text-navy-80'
                        )}
                      >
                        <div className="tabular flex items-baseline justify-between gap-1">
                          <span
                            className={inMonth ? 'font-semibold' : undefined}
                          >
                            {Number(date.slice(8))}
                          </span>
                          {notWorked ? (
                            <span className="sr-only">Not a working day</span>
                          ) : null}
                        </div>
                        {holiday ? (
                          <p className="font-semibold text-navy-80">
                            {holiday}
                          </p>
                        ) : null}
                        <ul className="mt-1 grid gap-1">
                          {people.slice(0, PER_DAY).map((leave) => (
                            <li
                              key={leave.id}
                              className={cn(
                                'border border-navy px-1.5 py-0.5',
                                leave.leaveStatus === 'pending' &&
                                  'border-dashed'
                              )}
                            >
                              {chipText(leave)}
                              {leave.leaveStatus === 'pending' ? (
                                <span className="sr-only"> (pending)</span>
                              ) : null}
                            </li>
                          ))}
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
      <p className="mt-3 text-small text-navy-80">
        Dashed: pending. Shaded: not a working day.
      </p>
    </>
  );
}
