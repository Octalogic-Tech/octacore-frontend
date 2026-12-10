import { z } from 'zod';

/**
 * What the service sends for GET and PATCH /config: the company's letterhead, bank, tax and invoice-number settings.
 * Blank means not set, so every value is a string. Keys it does not know are dropped.
 */
export const configSchema = z.object({
  companyName: z.string(),
  companyAddress: z.string(),
  companyPhone: z.string(),
  companyEmail: z.string(),
  companyWebsite: z.string(),
  bankAccountName: z.string(),
  bankAccountNumber: z.string(),
  bankIfsc: z.string(),
  bankSwift: z.string(),
  bankBranch: z.string(),
  companyGstin: z.string(),
  companyPan: z.string(),
  companyStateName: z.string(),
  companyStateCode: z.string(),
  invoiceNumberPrefix: z.string(),
  // The leave policy: days a month earns of each leave type, the day opening balances are taken at (null: balances
  // are not set up yet) and the days the company works, as ISO weekdays (1 Monday to 7 Sunday).
  casualLeavePerMonth: z.number(),
  sickLeavePerMonth: z.number(),
  leaveStartDate: z.iso.date().nullable(),
  workingWeekdays: z.array(z.number().int().min(1).max(7)),
  updatedDate: z.string(),
});

export type Config = z.infer<typeof configSchema>;

/** Trimmed text up to a cap. The caps are the service's own: it answers a longer value with a 422. */
const text = (max: number) =>
  z.string().trim().max(max, `Use at most ${max} characters`);

/** A rate of days a month: 0 to 31, up to two decimals, as the service takes it. */
const perMonth = z
  .string()
  .trim()
  .refine(
    (value) => /^\d+(\.\d{1,2})?$/.test(value) && Number(value) <= 31,
    'Use 0 to 31 days, with up to two decimals'
  );

/**
 * The form's values. A blank clears the value. The prefix sits between slashes in an invoice number, so it is one
 * line; the address is several, one address line per line.
 */
export const configFormSchema = z.object({
  companyName: text(200),
  companyAddress: text(1000),
  companyPhone: text(50),
  companyEmail: text(200),
  companyWebsite: text(200),
  bankAccountName: text(200),
  bankAccountNumber: text(50),
  bankIfsc: text(20),
  bankSwift: text(20),
  bankBranch: text(200),
  companyGstin: text(20),
  companyPan: text(20),
  companyStateName: text(100),
  companyStateCode: text(10),
  invoiceNumberPrefix: text(20).refine(
    (value) => !/[\r\n]/.test(value),
    'Use one line'
  ),
  // The leave policy, as the fields hold it: text for the two rates (0 to 31, up to two decimals, as the service takes
  // them), a date or '' for none, and the working days as ISO weekday numbers (1 Monday to 7 Sunday) written as text.
  casualLeavePerMonth: perMonth,
  sickLeavePerMonth: perMonth,
  leaveStartDate: z.string(),
  workingWeekdays: z
    .array(z.enum(['1', '2', '3', '4', '5', '6', '7']))
    .min(1, 'Choose at least one working day'),
});

export type ConfigFormValues = z.infer<typeof configFormSchema>;

/** The form starts from what the service holds, without the timestamp. */
export function toFormValues(config: Config): ConfigFormValues {
  const {
    updatedDate: _updatedDate,
    casualLeavePerMonth,
    sickLeavePerMonth,
    leaveStartDate,
    workingWeekdays,
    ...company
  } = config;
  return {
    ...company,
    casualLeavePerMonth: String(casualLeavePerMonth),
    sickLeavePerMonth: String(sickLeavePerMonth),
    leaveStartDate: leaveStartDate ?? '',
    workingWeekdays: workingWeekdays.map(
      String
    ) as ConfigFormValues['workingWeekdays'],
  };
}

/**
 * What goes to the service for the values that changed. The company's values are text and go as they are; the policy
 * goes as the service takes it: the rates and the weekdays as numbers, and no start date as null (which clears it).
 */
export function toConfigBody(changed: Partial<ConfigFormValues>) {
  const {
    casualLeavePerMonth,
    sickLeavePerMonth,
    leaveStartDate,
    workingWeekdays,
    ...company
  } = changed;
  return {
    ...company,
    ...(casualLeavePerMonth === undefined
      ? {}
      : { casualLeavePerMonth: Number(casualLeavePerMonth) }),
    ...(sickLeavePerMonth === undefined
      ? {}
      : { sickLeavePerMonth: Number(sickLeavePerMonth) }),
    ...(leaveStartDate === undefined
      ? {}
      : { leaveStartDate: leaveStartDate === '' ? null : leaveStartDate }),
    ...(workingWeekdays === undefined
      ? {}
      : { workingWeekdays: workingWeekdays.map(Number) }),
  };
}
