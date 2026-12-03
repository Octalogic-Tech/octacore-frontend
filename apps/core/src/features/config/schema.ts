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
  updatedDate: z.string(),
});

export type Config = z.infer<typeof configSchema>;

/** Trimmed text up to a cap. The caps are the service's own: it answers a longer value with a 422. */
const text = (max: number) =>
  z.string().trim().max(max, `Use at most ${max} characters`);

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
});

export type ConfigFormValues = z.infer<typeof configFormSchema>;

/** The form starts from what the service holds, without the timestamp. */
export function toFormValues(config: Config): ConfigFormValues {
  const { updatedDate: _updatedDate, ...values } = config;
  return values;
}
