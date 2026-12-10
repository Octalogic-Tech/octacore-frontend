import { holidayRows, optionalHolidayRow } from '@/test/fixtures/holidays';
import {
  HOLIDAY_TYPES,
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
  holidayType: 'public',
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
      holidayType: 'public',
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
    ['a kind', { ...holidayRows[0], holidayType: undefined }],
    [
      'a kind it does not know',
      { ...holidayRows[0], holidayType: 'mandatory' },
    ],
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
    expect(toHolidayFormValues()).toEqual({
      holidayDate: '',
      name: '',
      holidayType: 'public',
    });
    expect(toHolidayFormValues(christmas)).toEqual({
      holidayDate: '2026-12-25',
      name: 'Christmas',
      holidayType: 'public',
    });
  });

  it('sends the date and the trimmed name', () => {
    expect(toHolidayBody(form({ name: ' Christmas ' }))).toEqual({
      holidayDate: '2026-12-25',
      name: 'Christmas',
      holidayType: 'public',
    });
  });
});

describe('the kind of a holiday', () => {
  it('lists the two kinds, public first, with their labels', () => {
    expect(HOLIDAY_TYPES).toEqual([
      { value: 'public', label: 'Public' },
      { value: 'optional', label: 'Optional' },
    ]);
  });

  it('reads an optional holiday, and writes its kind into the form and the body', () => {
    const [optional] = holidayRowsSchema.parse([optionalHolidayRow]);
    expect(optional.holidayType).toBe('optional');
    expect(toHolidayFormValues(optional).holidayType).toBe('optional');
    expect(toHolidayBody(toHolidayFormValues(optional)).holidayType).toBe(
      'optional'
    );
  });

  it.each(['mandatory', '', 'Public'])(
    'refuses %j as a kind',
    (holidayType) => {
      expect(messages(form({ holidayType }))).toEqual(['Choose a kind']);
    }
  );
});
