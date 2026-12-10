import { z } from 'zod';

// Only what the pages use. The service also sends `status` and the created, updated and deleted dates; unknown keys
// are dropped. A holiday is a day the company is closed and its name; the date is checked as a real day, which is also
// what lets dates be compared as text.
export const holidayRowSchema = z.object({
  id: z.number().int(),
  holidayDate: z.iso.date(),
  name: z.string(),
});

export const holidayRowsSchema = z.array(holidayRowSchema);

export type HolidayRow = z.output<typeof holidayRowSchema>;

// Both fields are text, so a blank one can be told from a typed one: the date is what a date input holds,
// `YYYY-MM-DD`, or ''.
export const holidayFormSchema = z.object({
  holidayDate: z.string().min(1, 'Date is required'),
  name: z.string().trim().min(1, 'Name is required'),
});

export type HolidayFormValues = z.infer<typeof holidayFormSchema>;

/** A new holiday opens empty: a wrong default would be saved as if it were meant. */
export function toHolidayFormValues(row?: HolidayRow): HolidayFormValues {
  return row
    ? { holidayDate: row.holidayDate, name: row.name }
    : { holidayDate: '', name: '' };
}

export interface HolidayBody {
  holidayDate: string;
  name: string;
}

/** Call it once `holidayFormSchema` has passed. */
export function toHolidayBody(values: HolidayFormValues): HolidayBody {
  return { holidayDate: values.holidayDate, name: values.name.trim() };
}
