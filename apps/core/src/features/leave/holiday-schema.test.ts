import { holidayRows } from '@/test/fixtures/holidays';
import {
  holidayFormSchema,
  holidayRowsSchema,
  toHolidayBody,
  toHolidayFormValues,
  type HolidayFormValues,
} from './holiday-schema';

const [gandhi, christmas] = holidayRowsSchema.parse(holidayRows);

const form = (over: Partial<HolidayFormValues> = {}): HolidayFormValues => ({
  holidayDate: '2026-12-25',
  name: 'Christmas',
  ...over,
});

const messages = (values: HolidayFormValues) => {
  const result = holidayFormSchema.safeParse(values);
  return result.success
    ? []
    : result.error.issues.map((issue) => issue.message);
};

describe('holidayRowsSchema', () => {
  it('keeps the date and the name of each holiday, and drops the rest', () => {
    expect(gandhi).toEqual({
      id: 3,
      holidayDate: '2026-10-02',
      name: 'Gandhi Jayanti',
    });
  });

  it.each([
    ['an id', { ...holidayRows[0], id: undefined }],
    [
      'a date that is not a calendar day',
      { ...holidayRows[0], holidayDate: '25/12/2026' },
    ],
    [
      'a date that is not a real day',
      { ...holidayRows[0], holidayDate: '2026-02-31' },
    ],
    ['a name', { ...holidayRows[0], name: undefined }],
  ])('rejects a holiday with %s missing or wrong', (_label, row) => {
    expect(holidayRowsSchema.safeParse([row]).success).toBe(false);
  });
});

describe('holidayFormSchema', () => {
  it('accepts a date and a name', () => {
    expect(messages(form())).toEqual([]);
  });

  it('needs both', () => {
    expect(messages(form({ holidayDate: '' }))).toEqual(['Date is required']);
    expect(messages(form({ name: '   ' }))).toEqual(['Name is required']);
  });
});

describe('toHolidayFormValues and toHolidayBody', () => {
  it('opens a new holiday empty, and an existing one as text', () => {
    expect(toHolidayFormValues()).toEqual({ holidayDate: '', name: '' });
    expect(toHolidayFormValues(christmas)).toEqual({
      holidayDate: '2026-12-25',
      name: 'Christmas',
    });
  });

  it('sends the date and the trimmed name', () => {
    expect(toHolidayBody(form({ name: ' Christmas ' }))).toEqual({
      holidayDate: '2026-12-25',
      name: 'Christmas',
    });
  });
});
