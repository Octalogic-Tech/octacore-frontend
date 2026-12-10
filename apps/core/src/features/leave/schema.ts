import { z } from 'zod';
import { formatDate } from '@/lib/format';

const nullToEmpty = (text: string | null) => text ?? '';
const orNull = (text: string) => (text === '' ? null : text);

export const leaveTypeSchema = z.enum([
  'casual',
  'sick',
  'earned',
  'unpaid',
  'other',
  'wfh',
]);

export type LeaveType = z.infer<typeof leaveTypeSchema>;

const LEAVE_TYPE_LABELS: Record<LeaveType, string> = {
  casual: 'Casual',
  sick: 'Sick',
  earned: 'Earned',
  unpaid: 'Unpaid',
  other: 'Other',
  wfh: 'Work from home',
};

/** The types a leave can be, in the order the form offers them. */
export const LEAVE_TYPES = leaveTypeSchema.options.map((value) => ({
  value,
  label: LEAVE_TYPE_LABELS[value],
}));

/** Where a leave stands: a request waits as pending, and an admin approves or rejects it; an approved one can be cancelled. */
export const leaveStatusSchema = z.enum([
  'pending',
  'approved',
  'rejected',
  'cancelled',
]);

export type LeaveStatus = z.infer<typeof leaveStatusSchema>;

const LEAVE_STATUS_LABELS: Record<LeaveStatus, string> = {
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
};

/** The statuses, in the order the filter offers them. */
export const LEAVE_STATUSES = leaveStatusSchema.options.map((value) => ({
  value,
  label: LEAVE_STATUS_LABELS[value],
}));

export const leaveStatusLabel = (status: LeaveStatus) =>
  LEAVE_STATUS_LABELS[status];

/** How much of its day a leave takes: all of it, or the first or the second half of a single day. */
export const dayPartSchema = z.enum(['full', 'first_half', 'second_half']);

export type DayPart = z.infer<typeof dayPartSchema>;

const DAY_PART_LABELS: Record<DayPart, string> = {
  full: 'Whole day',
  first_half: 'First half',
  second_half: 'Second half',
};

/** The parts of a day, in the order the form offers them. */
export const DAY_PARTS = dayPartSchema.options.map((value) => ({
  value,
  label: DAY_PART_LABELS[value],
}));

const namedRefSchema = z.object({ id: z.number().int(), name: z.string() });

// Only what the pages use. The service also sends `status` and the created, updated and deleted dates; unknown keys
// are dropped. A leave is a type and a first and a last day, both counted: one day has the same date in both. A reason
// saved without text comes back null, which the pages treat as empty. The dates are checked as real days, which is
// also what lets them be compared as text. A deleted person's leaves are gone. `days` is the working days it takes,
// counted by the service (weekends and holidays left out, 0.5 for a half day); the project reads even once it has been
// deleted; `decidedBy` and `decidedDate` are empty while the leave is pending.
export const leaveRowSchema = z.object({
  id: z.number().int(),
  personId: z.number().int(),
  person: z.object({ id: z.number().int(), name: z.string() }),
  startDate: z.iso.date(),
  endDate: z.iso.date(),
  leaveType: leaveTypeSchema,
  reason: z.string().nullable().transform(nullToEmpty),
  leaveStatus: leaveStatusSchema,
  dayPart: dayPartSchema,
  days: z.number(),
  projectId: z.number().int().nullable(),
  project: namedRefSchema.nullable(),
  decidedBy: namedRefSchema.nullable(),
  decidedDate: z.string().nullable(),
});

export const leaveRowsSchema = z.array(leaveRowSchema);

export type LeaveRow = z.output<typeof leaveRowSchema>;

/** A range as the first day to the last ("12 Mar 2026 to 14 Mar 2026"), and one date for a single day. */
export function leaveDates({
  startDate,
  endDate,
}: Pick<LeaveRow, 'startDate' | 'endDate'>): string {
  return startDate === endDate
    ? formatDate(startDate)
    : `${formatDate(startDate)} to ${formatDate(endDate)}`;
}

/** The register's search: the text is in the person's name, the type (its label, or the word the service uses), the status label, the project or the reason. */
export function leaveMatches(row: LeaveRow, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return [
    row.person.name,
    LEAVE_TYPE_LABELS[row.leaveType],
    row.leaveType,
    LEAVE_STATUS_LABELS[row.leaveStatus],
    row.project?.name ?? '',
    row.reason,
  ].some((text) => text.toLowerCase().includes(needle));
}

// Every field is text, so a blank field can be told from a typed one: `personId` and `leaveType` are '' until chosen,
// and the days are what a date input holds, `YYYY-MM-DD`, or ''.
export const leaveFormSchema = z
  .object({
    personId: z.string().min(1, 'Choose a person'),
    leaveType: z
      .string()
      .refine(
        (value) => leaveTypeSchema.safeParse(value).success,
        'Choose a type'
      ),
    dayPart: z
      .string()
      .refine(
        (value) => dayPartSchema.safeParse(value).success,
        'Choose the part of the day'
      ),
    startDate: z.string().min(1, 'First day is required'),
    endDate: z.string().min(1, 'Last day is required'),
    // '' is no project.
    projectId: z.string(),
    reason: z.string().trim(),
  })
  .superRefine((values, context) => {
    if (
      values.startDate !== '' &&
      values.endDate !== '' &&
      values.endDate < values.startDate
    ) {
      context.addIssue({
        code: 'custom',
        path: ['endDate'],
        message: 'The last day must not be before the first',
      });
    }
    if (
      values.dayPart !== 'full' &&
      dayPartSchema.safeParse(values.dayPart).success &&
      values.startDate !== '' &&
      values.endDate !== '' &&
      values.startDate !== values.endDate
    ) {
      context.addIssue({
        code: 'custom',
        path: ['dayPart'],
        message: 'A half day is a single day',
      });
    }
  });

export type LeaveFormValues = z.infer<typeof leaveFormSchema>;

/** A new leave opens with nothing chosen and no days: a wrong default would be saved as if it were meant. */
export function toLeaveFormValues(row?: LeaveRow): LeaveFormValues {
  if (!row)
    return {
      personId: '',
      leaveType: '',
      dayPart: 'full',
      startDate: '',
      endDate: '',
      projectId: '',
      reason: '',
    };
  return {
    personId: String(row.personId),
    leaveType: row.leaveType,
    startDate: row.startDate,
    endDate: row.endDate,
    dayPart: row.dayPart,
    projectId: row.projectId === null ? '' : String(row.projectId),
    reason: row.reason,
  };
}

export interface LeaveBody {
  personId: number;
  startDate: string;
  endDate: string;
  leaveType: LeaveType;
  dayPart: DayPart;
  /** No project goes as null, which clears the project of a leave being edited. */
  projectId: number | null;
  /** Empty goes as null, which clears the reason of a leave being edited. */
  reason: string | null;
}

/** Call it once `leaveFormSchema` has passed: the type and the part of the day are then ones the service knows. */
export function toLeaveBody(values: LeaveFormValues): LeaveBody {
  return {
    personId: Number(values.personId),
    startDate: values.startDate,
    endDate: values.endDate,
    leaveType: values.leaveType as LeaveType,
    dayPart: values.dayPart as DayPart,
    projectId: values.projectId === '' ? null : Number(values.projectId),
    reason: orNull(values.reason),
  };
}
