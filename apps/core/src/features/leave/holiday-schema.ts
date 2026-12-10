import { z } from 'zod';

/**
 * What a holiday is: public (a day everyone is off, which a leave leaves out of its days) or optional (a day people may
 * choose to take, which it does not leave out; the calendar shows it so a project manager can expect absences).
 */
export const holidayTypeSchema = z.enum(['public', 'optional']);

export type HolidayType = z.infer<typeof holidayTypeSchema>;

const HOLIDAY_TYPE_LABELS: Record<HolidayType, string> = {
  public: 'Public',
  optional: 'Optional',
};

/** The kinds, in the order the form offers them. */
export const HOLIDAY_TYPES = holidayTypeSchema.options.map((value) => ({
  value,
  label: HOLIDAY_TYPE_LABELS[value],
}));

export const holidayTypeLabel = (type: HolidayType) =>
  HOLIDAY_TYPE_LABELS[type];

// Only what the pages use. The service also sends `status` and the created, updated and deleted dates; unknown keys
// are dropped. A holiday is a day the company is closed and its name; the date is checked as a real day, which is also
// what lets dates be compared as text.
export const holidayRowSchema = z.object({
  id: z.number().int(),
  holidayDate: z.iso.date(),
  name: z.string(),
  holidayType: holidayTypeSchema,
});

export const holidayRowsSchema = z.array(holidayRowSchema);

export type HolidayRow = z.output<typeof holidayRowSchema>;

// Both fields are text, so a blank one can be told from a typed one: the date is what a date input holds,
// `YYYY-MM-DD`, or ''.
export const holidayFormSchema = z.object({
  holidayDate: z.string().min(1, 'Date is required'),
  name: z.string().trim().min(1, 'Name is required'),
  holidayType: z
    .string()
    .refine(
      (value) => holidayTypeSchema.safeParse(value).success,
      'Choose a kind'
    ),
});

export type HolidayFormValues = z.infer<typeof holidayFormSchema>;

/** A new holiday opens empty: a wrong default would be saved as if it were meant. */
export function toHolidayFormValues(row?: HolidayRow): HolidayFormValues {
  return row
    ? {
        holidayDate: row.holidayDate,
        name: row.name,
        holidayType: row.holidayType,
      }
    : { holidayDate: '', name: '', holidayType: 'public' };
}

export interface HolidayBody {
  holidayDate: string;
  name: string;
  holidayType: HolidayType;
}

/** Call it once `holidayFormSchema` has passed: the kind is then one the service knows. */
export function toHolidayBody(values: HolidayFormValues): HolidayBody {
  return {
    holidayDate: values.holidayDate,
    name: values.name.trim(),
    holidayType: values.holidayType as HolidayType,
  };
}
