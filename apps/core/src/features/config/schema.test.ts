import { unwrap } from '@/lib/core-api';
import { configEnvelope, configRow } from '@/test/fixtures/config';
import {
  configFormSchema,
  configSchema,
  toConfigBody,
  toFormValues,
} from './schema';

const {
  updatedDate: _updatedDate,
  casualLeavePerMonth: _casual,
  sickLeavePerMonth: _sick,
  leaveStartDate: _start,
  workingWeekdays: _weekdays,
  ...companyRow
} = configRow;

// What the form holds for the leave policy: the rates and the days as text, no date as ''.
const policyRow = {
  casualLeavePerMonth: '1',
  sickLeavePerMonth: '0.5',
  leaveStartDate: '2026-12-01',
  workingWeekdays: ['1', '2', '3', '4', '5'],
};
const formRow = { ...companyRow, ...policyRow };

describe('configSchema', () => {
  it('parses what the service sends', () => {
    expect(unwrap(configEnvelope(), configSchema)).toEqual(configRow);
  });

  it('drops keys it does not know', () => {
    const parsed = unwrap(
      configEnvelope({ ...configRow, somethingNew: 1 }),
      configSchema
    );
    expect(parsed).not.toHaveProperty('somethingNew');
  });

  it('refuses an answer without a value the page needs', () => {
    const { companyName: _name, ...without } = configRow;
    expect(() => unwrap(configEnvelope(without), configSchema)).toThrow();
  });
});

describe('configFormSchema', () => {
  it('trims every value', () => {
    const spaced = Object.fromEntries(
      Object.entries(companyRow).map(([key, value]) => [key, `  ${value}  `])
    );
    expect(configFormSchema.parse({ ...spaced, ...policyRow })).toEqual(
      formRow
    );
  });

  it('allows a blank value, which clears it', () => {
    expect(
      configFormSchema.parse({ ...formRow, companyPhone: '   ' }).companyPhone
    ).toBe('');
  });

  it.each([
    ['invoiceNumberPrefix', 20],
    ['companyName', 200],
    ['companyAddress', 1000],
    ['companyStateCode', 10],
  ] as const)('refuses %s past %i characters', (key, cap) => {
    expect(
      configFormSchema.safeParse({ ...formRow, [key]: 'x'.repeat(cap) }).success
    ).toBe(true);
    const over = configFormSchema.safeParse({
      ...formRow,
      [key]: 'x'.repeat(cap + 1),
    });
    expect(over.success).toBe(false);
    expect(over.error?.issues[0].message).toBe(`Use at most ${cap} characters`);
  });

  it('refuses a prefix with a line break', () => {
    const result = configFormSchema.safeParse({
      ...formRow,
      invoiceNumberPrefix: 'A\nB',
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].message).toBe('Use one line');
  });

  it('allows a multi-line address', () => {
    expect(
      configFormSchema.parse({ ...formRow, companyAddress: 'One\nTwo\nThree' })
        .companyAddress
    ).toBe('One\nTwo\nThree');
  });
});

describe('toFormValues', () => {
  it('picks the company fields and the policy as text, and leaves updatedDate out', () => {
    const values = toFormValues(configSchema.parse(configRow));
    expect(values).toEqual(formRow);
    expect(Object.keys(values)).toHaveLength(19);
    expect(values).not.toHaveProperty('updatedDate');
  });

  it('writes no start date as an empty field', () => {
    const values = toFormValues(
      configSchema.parse({ ...configRow, leaveStartDate: null })
    );
    expect(values.leaveStartDate).toBe('');
  });
});

describe('the leave policy in the form', () => {
  it.each(['0', '1', '1.5', '0.75', '31', '31.00', '  2  '])(
    'accepts %j days a month',
    (value) => {
      expect(
        configFormSchema.safeParse({ ...formRow, casualLeavePerMonth: value })
          .success
      ).toBe(true);
    }
  );

  it.each(['', 'lots', '-1', '31.01', '32', '1.234', '1,5', '.5'])(
    'refuses %j days a month',
    (value) => {
      const result = configFormSchema.safeParse({
        ...formRow,
        sickLeavePerMonth: value,
      });
      expect(result.success).toBe(false);
      expect(result.error?.issues[0].message).toBe(
        'Use 0 to 31 days, with up to two decimals'
      );
    }
  );

  it('needs at least one working day, and only days of the week', () => {
    const none = configFormSchema.safeParse({
      ...formRow,
      workingWeekdays: [],
    });
    expect(none.success).toBe(false);
    expect(none.error?.issues[0].message).toBe(
      'Choose at least one working day'
    );
    expect(
      configFormSchema.safeParse({ ...formRow, workingWeekdays: ['0'] }).success
    ).toBe(false);
    expect(
      configFormSchema.safeParse({ ...formRow, workingWeekdays: ['8'] }).success
    ).toBe(false);
  });

  it('allows no start date, which clears it', () => {
    expect(
      configFormSchema.safeParse({ ...formRow, leaveStartDate: '' }).success
    ).toBe(true);
  });
});

describe('toConfigBody', () => {
  it('sends the company’s values as text, as they are', () => {
    expect(toConfigBody({ companyPhone: '123' })).toEqual({
      companyPhone: '123',
    });
  });

  it('sends the rates and the days as numbers, and no start date as null', () => {
    expect(
      toConfigBody({
        casualLeavePerMonth: '1.5',
        sickLeavePerMonth: '0',
        leaveStartDate: '',
        workingWeekdays: ['6', '1', '2'],
      })
    ).toEqual({
      casualLeavePerMonth: 1.5,
      sickLeavePerMonth: 0,
      leaveStartDate: null,
      workingWeekdays: [6, 1, 2],
    });
  });

  it('sends a start date as it is, and leaves out what did not change', () => {
    expect(toConfigBody({ leaveStartDate: '2026-12-01' })).toEqual({
      leaveStartDate: '2026-12-01',
    });
    expect(toConfigBody({})).toEqual({});
  });
});
