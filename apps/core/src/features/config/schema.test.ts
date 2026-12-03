import { unwrap } from '@/lib/core-api';
import { configEnvelope, configRow } from '@/test/fixtures/config';
import { configFormSchema, configSchema, toFormValues } from './schema';

const { updatedDate: _updatedDate, ...formRow } = configRow;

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
      Object.entries(formRow).map(([key, value]) => [key, `  ${value}  `])
    );
    expect(configFormSchema.parse(spaced)).toEqual(formRow);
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
  it('picks the 15 fields and leaves updatedDate out', () => {
    const values = toFormValues(configSchema.parse(configRow));
    expect(values).toEqual(formRow);
    expect(Object.keys(values)).toHaveLength(15);
    expect(values).not.toHaveProperty('updatedDate');
  });
});
