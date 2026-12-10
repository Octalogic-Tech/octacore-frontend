import { z } from 'zod';
import { taxRateProblem } from '@/features/countries/schema';
import { convertToCents } from '@/features/expenses/money';
import { addMonths } from '@/lib/format';
import {
  MAX_CENTS,
  amountProblem,
  parseAmount,
  toAmountText,
} from '@/lib/money';
import {
  emptyPaymentDetails,
  paymentDetailProblems,
  paymentDetailValuesOf,
  toPaymentDetailsBody,
  type PaymentDetailsBody,
} from './invoice-payment';

const nullToEmpty = (text: string | null) => text ?? '';
const orNull = (text: string) => (text === '' ? null : text);

const MAX_DISCOUNT_PERCENT = 50;
// 0 to 50 with up to two decimals, as typed: "7.5", "12.25". A comma, a sign or a percent mark must be told what is
// wrong, not dropped.
const PERCENT_TEXT = /^\d+(\.\d{1,2})?$/;

export const billingTypeSchema = z.enum(['retainer', 'fixed_cost']);
export const projectTypeSchema = z.enum(['resource_augmentation', 'product']);

export type BillingType = z.infer<typeof billingTypeSchema>;
export type ProjectType = z.infer<typeof projectTypeSchema>;

export const BILLING_LABELS: Record<BillingType, string> = {
  retainer: 'Retainer',
  fixed_cost: 'Fixed cost',
};
export const PROJECT_TYPE_LABELS: Record<ProjectType, string> = {
  resource_augmentation: 'Resource augmentation',
  product: 'Product',
};

export const billingOptions = billingTypeSchema.options.map((value) => ({
  value,
  label: BILLING_LABELS[value],
}));
export const projectTypeOptions = projectTypeSchema.options.map((value) => ({
  value,
  label: PROJECT_TYPE_LABELS[value],
}));

export const projectStatusSchema = z.enum(['active', 'on_hold', 'completed']);

export type ProjectStatus = z.infer<typeof projectStatusSchema>;

export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
  active: 'Active',
  on_hold: 'On hold',
  completed: 'Completed',
};

export const projectStatusOptions = projectStatusSchema.options.map(
  (value) => ({
    value,
    label: PROJECT_STATUS_LABELS[value],
  })
);

/**
 * The currency an invoice is issued in and the tax it carries, copied from a country: what a project bills in
 * (`billing`), what the invoice draft starts from and what an invoice keeps. `exchangeRate` is units of the currency per
 * US dollar (1 for dollars), and null only when the project's own country has lost its rate: nothing can be invoiced then.
 */
export const billingTermsSchema = z.object({
  currencyCode: z.string(),
  currencySymbol: z.string(),
  exchangeRate: z.number().nullable(),
  // A percentage, 0 to 100.
  taxRate: z.number(),
});

export type BillingTerms = z.output<typeof billingTermsSchema>;

/** Where a project's billing terms come from: its own country, its client's, or neither (US dollars, no tax). */
export const billingSourceSchema = z.enum(['project', 'client', 'default']);

export type BillingSource = z.output<typeof billingSourceSchema>;

// Only what the pages use. The service also sends `status`, the audit dates and the embedded client's other
// fields; unknown keys are dropped. `client` is null with no client, or with a soft-deleted one while `clientId`
// is still set. Both types are null on a project saved before they existed. `country` is the project's own billing
// country, null while it bills in its client's.
export const projectRowSchema = z
  .object({
    id: z.number().int(),
    name: z.string(),
    description: z.string().nullable().transform(nullToEmpty),
    // Null until set; the key numbers the project's invoices, the billing address prints under "Billed To".
    key: z.string().nullable().transform(nullToEmpty),
    billingAddress: z.string().nullable().transform(nullToEmpty),
    // Percent off every invoice of the project; a new invoice starts from it.
    discountPercent: z.number(),
    // Where the project stands, and the days it runs; either date may be empty.
    projectStatus: projectStatusSchema,
    startDate: z.iso.date().nullable(),
    endDate: z.iso.date().nullable(),
    // Who runs the project: leave requests on it are reported to them. Null with none, or once the person is deleted.
    managerId: z.number().int().nullable(),
    manager: z.object({ id: z.number().int(), name: z.string() }).nullable(),
    // The technologies the project uses, by name; the service sends only live ones.
    technologies: z.array(z.object({ id: z.number().int(), name: z.string() })),
    clientId: z.number().int().nullable(),
    client: z.object({ name: z.string() }).nullable(),
    countryId: z.number().int().nullable(),
    country: z
      .object({
        id: z.number().int(),
        name: z.string(),
        currencyCode: z.string(),
        currencySymbol: z.string(),
      })
      .nullable(),
    // What a new invoice would be billed in.
    billing: billingTermsSchema.extend({ source: billingSourceSchema }),
    projectType: projectTypeSchema.nullable(),
    billingType: billingTypeSchema.nullable(),
    // Whole US cents: the sum of the project's invoices at their own rates, before tax.
    totalValueCents: z.number().int(),
    totalOutstandingCents: z.number().int(),
  })
  .transform(({ client, ...row }) => ({
    ...row,
    clientName: client?.name ?? '',
    // Flattened so the search can read them like any other column; empty while the project has no type.
    projectTypeLabel: row.projectType
      ? PROJECT_TYPE_LABELS[row.projectType]
      : '',
    billingTypeLabel: row.billingType ? BILLING_LABELS[row.billingType] : '',
    projectStatusLabel: PROJECT_STATUS_LABELS[row.projectStatus],
  }));

export const projectRowsSchema = z.array(projectRowSchema);

export type ProjectRow = z.output<typeof projectRowSchema>;

export const lineItemRowSchema = z.object({
  id: z.number().int(),
  description: z.string(),
  headcount: z.number().int(),
  quantity: z.number().int(),
  // Whole minor units of the invoice's currency (cents, paise), like every amount the service sends.
  rateCents: z.number().int(),
  amountCents: z.number().int(),
});

export const invoiceRowSchema = z.object({
  id: z.number().int(),
  projectId: z.number().int(),
  number: z.string(),
  description: z.string().nullable().transform(nullToEmpty),
  // The currency the invoice was issued in, the rate (units per US dollar) and the tax rate (a percentage), kept as they
  // were when it was made: a later sync of the rates never changes them. Dollars are rate 1.
  currencyCode: z.string(),
  currencySymbol: z.string(),
  exchangeRate: z.number(),
  taxRate: z.number(),
  // Calculated by the service from the lines; never sent. Whole minor units of the invoice's currency. `amountCents`
  // is the subtotal less the invoice's own discount, `taxCents` the tax on it and `totalCents` what the client pays;
  // `amountUsdCents` is `amountCents` in US cents at the invoice's own rate: what every total adds up.
  subtotalCents: z.number().int(),
  discountPercent: z.number(),
  amountCents: z.number().int(),
  taxCents: z.number().int(),
  totalCents: z.number().int(),
  amountUsdCents: z.number().int(),
  issueDate: z.iso.date(),
  dueDate: z.iso.date().nullable(),
  paidDate: z.iso.date().nullable(),
  // The billing period the invoice covers; null on an invoice saved before periods existed.
  periodStart: z.iso.date().nullable(),
  periodEnd: z.iso.date().nullable(),
  // How the invoice was paid, all null until it is (and again once it is marked unpaid, or if it was paid before this
  // was recorded). Rupees as whole paise whatever the invoice's currency; `receiptRate` is rupees per 1 unit of the
  // invoice's currency. `tdsPercent` belongs to an invoice in INR; the rate and the two fees to any other.
  receivedPaise: z.number().int().nullable(),
  tdsPercent: z.number().nullable(),
  receiptRate: z.number().nullable(),
  transferFeePaise: z.number().int().nullable(),
  inwardGstPaise: z.number().int().nullable(),
  lineItems: z.array(lineItemRowSchema),
});

export const invoiceRowsSchema = z.array(invoiceRowSchema);

export type InvoiceRow = z.output<typeof invoiceRowSchema>;

/** Newest issue date first; on a tie the invoice entered later goes first. Leaves the list it is given alone. */
export function sortInvoices(rows: readonly InvoiceRow[]): InvoiceRow[] {
  return [...rows].sort(
    (a, b) => b.issueDate.localeCompare(a.issueDate) || b.id - a.id
  );
}

/**
 * What the client still owes, in US cents, on invoices whose due date has passed: unpaid, and due before `today`
 * (`YYYY-MM-DD`). An invoice with no due date is never overdue, and one due today is not yet. Each counts as its
 * `amountUsdCents`, so invoices in different currencies add up, before tax like every total.
 */
export function overdueTotal(
  rows: readonly InvoiceRow[],
  today: string
): number {
  return rows
    .filter(
      (invoice) =>
        !invoice.paidDate && invoice.dueDate !== null && invoice.dueDate < today
    )
    .reduce((total, invoice) => total + invoice.amountUsdCents, 0);
}

/** A percentage field, as text: empty means none, otherwise 0 to 50 with up to two decimals. */
const discountField = z
  .string()
  .trim()
  .superRefine((text, context) => {
    if (text === '') return;
    if (!PERCENT_TEXT.test(text))
      context.addIssue({
        code: 'custom',
        message: 'Enter a percentage like 7.5',
      });
    else if (Number(text) > MAX_DISCOUNT_PERCENT)
      context.addIssue({
        code: 'custom',
        message: `Discount must be from 0 to ${MAX_DISCOUNT_PERCENT}`,
      });
  });

/** The percentage a field holds, for a request body: empty is 0. */
const percentOf = (text: string) => (text.trim() === '' ? 0 : Number(text));

// Every field is text, so a blank field can be told from a typed one; `clientId` and `countryId` are '' for None.
export const projectFormSchema = z
  .object({
    name: z.string().trim().min(1, 'Name is required'),
    description: z.string().trim(),
    // Capitals are applied as the person types and again on send; 2 to 10 letters or digits, or empty for none.
    key: z
      .string()
      .trim()
      .refine(
        (value) => value === '' || /^[A-Za-z0-9]{2,10}$/.test(value),
        'Use 2 to 10 letters or digits'
      ),
    billingAddress: z
      .string()
      .trim()
      .max(1000, 'Keep the address under 1,000 characters'),
    discountPercent: discountField,
    clientId: z.string(),
    // The billing country; '' is None, and then the client's country decides.
    countryId: z.string(),
    projectType: z
      .string()
      .refine(
        (value) => projectTypeSchema.safeParse(value).success,
        'Choose a project type'
      ),
    billingType: z
      .string()
      .refine(
        (value) => billingTypeSchema.safeParse(value).success,
        'Choose a billing type'
      ),
    projectStatus: z
      .string()
      .refine(
        (value) => projectStatusSchema.safeParse(value).success,
        'Choose a status'
      ),
    // `YYYY-MM-DD` from a date input, or empty.
    startDate: z.string(),
    endDate: z.string(),
    // The id of the manager, as the select's value; '' is none.
    managerId: z.string(),
    // The ids of the ticked technologies, as the checkbox values.
    technologyIds: z.array(z.string()),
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
        message: 'The project must end on or after it starts',
      });
    }
  });

export type ProjectFormValues = z.infer<typeof projectFormSchema>;

export const emptyProjectForm: ProjectFormValues = {
  name: '',
  description: '',
  key: '',
  billingAddress: '',
  discountPercent: '0',
  clientId: '',
  countryId: '',
  projectType: '',
  billingType: '',
  projectStatus: 'active',
  startDate: '',
  endDate: '',
  managerId: '',
  technologyIds: [],
};

export function toProjectFormValues(project?: ProjectRow): ProjectFormValues {
  if (!project) return emptyProjectForm;
  return {
    name: project.name,
    description: project.description,
    key: project.key,
    billingAddress: project.billingAddress,
    discountPercent: String(project.discountPercent),
    // A client the service no longer embeds comes back as null: the form opens on None, not on a stale id.
    clientId:
      project.clientId !== null && project.clientName !== ''
        ? String(project.clientId)
        : '',
    // Likewise a country the service no longer embeds.
    countryId:
      project.countryId !== null && project.country !== null
        ? String(project.countryId)
        : '',
    // A legacy project has no types yet: the selects open on "Choose" and saving asks for a pick.
    projectType: project.projectType ?? '',
    billingType: project.billingType ?? '',
    projectStatus: project.projectStatus,
    startDate: project.startDate ?? '',
    endDate: project.endDate ?? '',
    // A manager the service no longer embeds comes back as null: the form opens on No manager, not on a stale id.
    managerId:
      project.managerId !== null && project.manager !== null
        ? String(project.managerId)
        : '',
    technologyIds: project.technologies.map((technology) =>
      String(technology.id)
    ),
  };
}

export interface ProjectBody {
  name: string;
  description: string | null;
  clientId: number | null;
  /** The billing country; null clears it, and the client's country decides again. */
  countryId: number | null;
  projectType: ProjectType;
  billingType: BillingType;
  key: string | null;
  billingAddress: string | null;
  /** 0 to 50; an empty field is 0. */
  discountPercent: number;
  projectStatus: ProjectStatus;
  /** `YYYY-MM-DD`, or null to clear. */
  startDate: string | null;
  endDate: string | null;
  /** The person who runs the project; null clears it. */
  managerId: number | null;
  /** The whole set, always sent: an empty list clears the project's technologies. */
  technologyIds: number[];
}

/** Empty optional fields go as null: PATCH changes only what it is sent, and null clears. */
export function toProjectBody(values: ProjectFormValues): ProjectBody {
  return {
    name: values.name,
    description: orNull(values.description),
    clientId: values.clientId === '' ? null : Number(values.clientId),
    countryId: values.countryId === '' ? null : Number(values.countryId),
    projectType: projectTypeSchema.parse(values.projectType),
    billingType: billingTypeSchema.parse(values.billingType),
    key: values.key.trim() === '' ? null : values.key.trim().toUpperCase(),
    billingAddress: orNull(values.billingAddress.trim()),
    discountPercent: percentOf(values.discountPercent),
    projectStatus: projectStatusSchema.parse(values.projectStatus),
    startDate: orNull(values.startDate),
    endDate: orNull(values.endDate),
    managerId: values.managerId === '' ? null : Number(values.managerId),
    technologyIds: values.technologyIds.map(Number),
  };
}

const MAX_QUANTITY = 100_000;
const MAX_HEADCOUNT = 1_000;
const WHOLE_NUMBER = /^\d+$/;

interface LineFigures {
  headcount: string;
  quantity: string;
  rate: string;
}

/**
 * A line's amount in minor units of the invoice's currency, Qty x hours x rate, from its text fields: null until Qty
 * and hours are whole numbers and the rate (units and hundredths, as typed) is an amount the form accepts.
 */
export function lineAmount(line: LineFigures): number | null {
  const headcount = line.headcount.trim();
  const quantity = line.quantity.trim();
  const rate = line.rate.trim();
  if (
    !WHOLE_NUMBER.test(headcount) ||
    !WHOLE_NUMBER.test(quantity) ||
    amountProblem(rate, { allowZero: true })
  ) {
    return null;
  }
  return Number(headcount) * Number(quantity) * parseAmount(rate);
}

export function linesTotal(lines: readonly LineFigures[]): number {
  return lines.reduce((sum, line) => sum + (lineAmount(line) ?? 0), 0);
}

/** The hundredths of a percent that text already known to be a percentage with at most two decimals spells. */
function hundredthsOf(text: string): number {
  const [whole, fraction = ''] = text.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

/**
 * The minor units a discount takes off a subtotal given in minor units, floored: the service's own rule (floored once,
 * on the subtotal), so the preview never differs from what is saved. Done in hundredths of a percent, as integers, and the
 * product in `BigInt`: a subtotal times hundredths can pass 2^53, where a float rounds the product (1_801_800_215_001
 * at 49.99% is one such, a cent off in a float). The largest case, 200 lines at the cap at 50%, is 10^16 before the
 * division, which a number still holds exactly. Text the form refuses (empty, not a percentage, above 50) takes
 * nothing off, and neither does a subtotal that is not a safe whole number (a line the form is already refusing);
 * the form reports those on its own.
 */
export function discountAmount(subtotalCents: number, percent: string): number {
  const text = percent.trim();
  if (!PERCENT_TEXT.test(text) || Number(text) > MAX_DISCOUNT_PERCENT) return 0;
  if (!Number.isSafeInteger(subtotalCents)) return 0;
  return Number((BigInt(subtotalCents) * BigInt(hundredthsOf(text))) / 10000n);
}

/**
 * The tax on an amount (after the discount) in minor units, half up: the service's own rule, once per invoice,
 * `floor(amount x rate / 100 + 0.5)`. Done in hundredths of a percent on `BigInt`, as
 * `floor((amount x hundredths + 5000) / 10000)`, so the preview never differs from what is saved, even where the product
 * passes 2^53 and a float would round it. Text the form refuses (empty, not a percentage, above 100) takes nothing, and
 * neither does an amount that is not a safe whole number; the form reports those on its own.
 */
export function taxAmount(amountCents: number, percent: string): number {
  const text = percent.trim();
  if (taxRateProblem(text) !== null || !Number.isSafeInteger(amountCents))
    return 0;
  return Number(
    (BigInt(amountCents) * BigInt(hundredthsOf(text)) + 5000n) / 10000n
  );
}

/**
 * What an invoice of these lines comes to, in minor units of its currency: the subtotal, the discount, the amount
 * after it, the tax on that, and the total the client pays. `usd` is the amount in US cents at `exchangeRate` (units per
 * dollar), half up: what the service keeps as `amountUsdCents`, before tax.
 */
export function invoiceTotals(
  lines: readonly LineFigures[],
  discountPercent: string,
  taxPercent = '0',
  exchangeRate = 1
) {
  const subtotal = linesTotal(lines);
  const discount = discountAmount(subtotal, discountPercent);
  const amount = subtotal - discount;
  const tax = taxAmount(amount, taxPercent);
  return {
    subtotal,
    discount,
    amount,
    tax,
    total: amount + tax,
    usd: convertToCents(amount, exchangeRate),
  };
}

// A rate is text in units and hundredths of the invoice's currency, so a blank field can be told from a typed one and a comma, a currency sign or
// a third decimal is told what is wrong, not dropped. 0 is a fair rate.
const rateField = z
  .string()
  .trim()
  .superRefine((text, context) => {
    const problem =
      text === ''
        ? 'Rate is required'
        : amountProblem(text, { allowZero: true });
    if (problem !== null)
      context.addIssue({ code: 'custom', message: problem });
  });

// Text, not number inputs: a comma or a currency sign must be told what is wrong, not dropped.
export const lineFormSchema = z
  .object({
    description: z.string().trim().min(1, 'Description is required'),
    headcount: z
      .string()
      .trim()
      .superRefine((text, context) => {
        if (text === '')
          context.addIssue({ code: 'custom', message: 'Qty is required' });
        else if (!WHOLE_NUMBER.test(text))
          context.addIssue({
            code: 'custom',
            message: 'Enter a whole number, like 3',
          });
        else if (Number(text) < 1 || Number(text) > MAX_HEADCOUNT)
          context.addIssue({
            code: 'custom',
            message: 'Qty must be from 1 to 1,000',
          });
      }),
    quantity: z
      .string()
      .trim()
      .superRefine((text, context) => {
        if (text === '')
          context.addIssue({ code: 'custom', message: 'Quantity is required' });
        else if (!WHOLE_NUMBER.test(text))
          context.addIssue({
            code: 'custom',
            message: 'Enter a whole number, like 160',
          });
        else if (Number(text) < 1 || Number(text) > MAX_QUANTITY)
          context.addIssue({
            code: 'custom',
            message: 'Quantity must be from 1 to 100,000',
          });
      }),
    rate: rateField,
  })
  .superRefine((line, context) => {
    // Each field can be in range while the line is not: the service refuses a line above the cap. Said only when
    // each field is in range (`lineAmount` is null while the rate is not), so a field already reported is not also
    // reported as a large line.
    const amount = lineAmount(line);
    const headcount = Number(line.headcount.trim());
    const quantity = Number(line.quantity.trim());
    const eachInRange =
      headcount >= 1 &&
      headcount <= MAX_HEADCOUNT &&
      quantity >= 1 &&
      quantity <= MAX_QUANTITY;
    if (amount !== null && eachInRange && amount > MAX_CENTS) {
      context.addIssue({
        code: 'custom',
        path: ['rate'],
        message: 'This line is too large',
      });
    }
  });

export type LineFormValues = z.infer<typeof lineFormSchema>;

export const blankLine: LineFormValues = {
  description: '',
  headcount: '1',
  quantity: '',
  rate: '',
};

/**
 * `numberRequired` is false only when adding to a project that has a key: then the server numbers an invoice left
 * without one. When editing, or on a project with no key, a number must be given. `india` is whether the invoice is
 * in INR, which decides the payment fields it takes, and `projectRequired` whether a project must be chosen (adding).
 */
export function makeInvoiceFormSchema({
  numberRequired,
  india,
  projectRequired,
}: {
  numberRequired: boolean;
  india: boolean;
  projectRequired: boolean;
}) {
  return z
    .object({
      // The project's id as the select holds it; empty is none chosen.
      projectId: projectRequired
        ? z.string().min(1, 'Choose a project')
        : z.string(),
      number: numberRequired
        ? z.string().trim().min(1, 'Number is required')
        : z.string().trim(),
      description: z.string().trim(),
      issueDate: z.string().min(1, 'Issue date is required'),
      dueDate: z.string(),
      // The "Mark as paid" box. The date and the details below count only while it is ticked.
      paid: z.boolean(),
      paidDate: z.string(),
      receivedAmount: z.string(),
      tdsPercent: z.string(),
      receiptRate: z.string(),
      transferFee: z.string(),
      inwardGst: z.string(),
      periodStart: z.string(),
      periodEnd: z.string(),
      discountPercent: discountField,
      // 0 to 100. Unlike the discount an empty field is told, not read as 0: 0 means no tax, and empty would leave the
      // service to guess.
      taxRate: z
        .string()
        .trim()
        .superRefine((text, context) => {
          const problem = taxRateProblem(text);
          if (problem !== null)
            context.addIssue({ code: 'custom', message: problem });
        }),
      lines: z.array(lineFormSchema).min(1, 'Add at least one line'),
    })
    .superRefine((values, context) => {
      if (values.paid) {
        if (values.paidDate === '')
          context.addIssue({
            code: 'custom',
            path: ['paidDate'],
            message: 'Date paid is required',
          });
        for (const [field, message] of Object.entries(
          paymentDetailProblems(values, india)
        ))
          context.addIssue({ code: 'custom', path: [field], message });
      }
      const hasStart = values.periodStart !== '';
      const hasEnd = values.periodEnd !== '';
      if (hasStart !== hasEnd) {
        context.addIssue({
          code: 'custom',
          path: [hasStart ? 'periodEnd' : 'periodStart'],
          message: 'Give both dates, or neither',
        });
      } else if (hasStart && values.periodEnd < values.periodStart) {
        context.addIssue({
          code: 'custom',
          path: ['periodEnd'],
          message: 'The period must end on or after it starts',
        });
      }
    });
}

export const invoiceFormSchema = makeInvoiceFormSchema({
  numberRequired: true,
  india: false,
  projectRequired: false,
});

export type InvoiceFormValues = z.infer<typeof invoiceFormSchema>;

export const emptyInvoiceForm: InvoiceFormValues = {
  projectId: '',
  number: '',
  description: '',
  issueDate: '',
  dueDate: '',
  paid: false,
  paidDate: '',
  ...emptyPaymentDetails,
  periodStart: '',
  periodEnd: '',
  // The dialog replaces this with the project's discount when it adds an invoice.
  discountPercent: '0',
  // The dialog fills this from the invoice draft once it arrives, and not before: the draft says the billing country's rate.
  taxRate: '',
  lines: [{ ...blankLine }],
};

/**
 * A new invoice starts from its project's discount and can change it; a saved invoice keeps the one it was given,
 * whatever its project has now, and the tax rate it was issued with.
 */
export function toInvoiceFormValues(
  invoice?: InvoiceRow,
  projectDiscountPercent = 0
): InvoiceFormValues {
  if (!invoice)
    return {
      ...emptyInvoiceForm,
      discountPercent: String(projectDiscountPercent),
    };
  return {
    projectId: String(invoice.projectId),
    number: invoice.number,
    description: invoice.description,
    issueDate: invoice.issueDate,
    dueDate: invoice.dueDate ?? '',
    // Paid with nothing recorded (paid before details existed) opens ticked with blank details.
    paid: invoice.paidDate !== null,
    paidDate: invoice.paidDate ?? '',
    ...paymentDetailValuesOf(invoice),
    periodStart: invoice.periodStart ?? '',
    periodEnd: invoice.periodEnd ?? '',
    discountPercent: String(invoice.discountPercent),
    taxRate: String(invoice.taxRate),
    lines:
      invoice.lineItems.length > 0
        ? invoice.lineItems.map((item) => ({
            description: item.description,
            headcount: String(item.headcount),
            quantity: String(item.quantity),
            rate: toAmountText(item.rateCents),
          }))
        : [{ ...blankLine }],
  };
}

/**
 * A new invoice started from an existing one: its project, description, lines, discount and tax rate are copied, its
 * number is left for the server to give, and the dates start from `today` (the due date follows the issue date by the
 * same three months the form uses). The period, the paid state and every payment detail start blank.
 */
export function duplicateToFormValues(
  source: InvoiceRow,
  today: string
): InvoiceFormValues {
  return {
    ...toInvoiceFormValues(source),
    number: '',
    issueDate: today,
    dueDate: addMonths(today, 3),
    periodStart: '',
    periodEnd: '',
    paid: false,
    paidDate: '',
    ...emptyPaymentDetails,
  };
}

const sameLine = (a: LineFormValues, b: LineFormValues) =>
  a.description === b.description &&
  a.headcount === b.headcount &&
  a.quantity === b.quantity &&
  a.rate === b.rate;

/**
 * Whether the person has left the lines alone: the one blank line, or exactly what the draft last put there. Lines
 * that are still untouched may be replaced when the project changes; typed ones may not.
 */
export function linesAreUntouched(
  current: LineFormValues[],
  seeded: LineFormValues[]
): boolean {
  if (current.length === 1 && sameLine(current[0], blankLine)) return true;
  return (
    current.length === seeded.length &&
    current.every((line, index) => sameLine(line, seeded[index]))
  );
}

export interface LineItemBody {
  description: string;
  headcount: number;
  quantity: number;
  /** Whole minor units of the invoice's currency; the form holds units and hundredths. */
  rateCents: number;
}

export interface InvoiceBody extends PaymentDetailsBody {
  /** Null on a create lets the server number the invoice from its project's key. */
  number: string | null;
  description: string | null;
  issueDate: string;
  dueDate: string | null;
  paidDate: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  /** 0 to 50; an empty field is 0. Always sent, so the invoice keeps the figure shown, not its project's. */
  discountPercent: number;
  /** 0 to 100; 0 is no tax. Always sent, so the invoice keeps the figure shown, not its project's. */
  taxRate: number;
  /** The whole set: the service replaces the invoice's lines with these. */
  lineItems: LineItemBody[];
}

/**
 * An invoice cannot move to another project, so the body never carries one; a create adds `projectId`. `india` is
 * whether the invoice is in INR. While "Mark as paid" is not ticked, the paid date and the five details go as null
 * whatever the fields hold, so unticking a paid invoice clears them in the service.
 */
export function toInvoiceBody(
  values: InvoiceFormValues,
  india: boolean
): InvoiceBody {
  return {
    number: orNull(values.number),
    description: orNull(values.description),
    issueDate: values.issueDate,
    dueDate: orNull(values.dueDate),
    paidDate: values.paid ? orNull(values.paidDate) : null,
    ...toPaymentDetailsBody(values.paid ? values : emptyPaymentDetails, india),
    periodStart: orNull(values.periodStart),
    periodEnd: orNull(values.periodEnd),
    discountPercent: percentOf(values.discountPercent),
    taxRate: Number(values.taxRate.trim()),
    lineItems: values.lines.map((line) => ({
      description: line.description,
      headcount: Number(line.headcount),
      quantity: Number(line.quantity),
      rateCents: parseAmount(line.rate),
    })),
  };
}

/**
 * The lines a new invoice would start with, and the billing terms they are in (GET /projects/:id/invoice-draft).
 * Quantity is hours on a retainer; a rate is in minor units of the billing currency.
 */
export const invoiceDraftSchema = billingTermsSchema.extend({
  lineItems: z.array(
    z.object({
      description: z.string(),
      headcount: z.number().int(),
      quantity: z.number().int(),
      rateCents: z.number().int(),
    })
  ),
});

export type InvoiceDraft = z.output<typeof invoiceDraftSchema>;

/** The draft as text fields, the way the editor holds lines. */
export function draftToLines(draft: InvoiceDraft): LineFormValues[] {
  return draft.lineItems.map((item) => ({
    description: item.description,
    headcount: String(item.headcount),
    quantity: String(item.quantity),
    rate: toAmountText(item.rateCents),
  }));
}

// `person` and `category` are null with none, or with a soft-deleted one while the id is still set. Only the names
// are read; the ids stay so a form can tell "no person" from "a person who has gone".
export const resourceRowSchema = z
  .object({
    id: z.number().int(),
    projectId: z.number().int(),
    personId: z.number().int().nullable(),
    categoryId: z.number().int(),
    name: z.string(),
    headcount: z.number().int(),
    // Whole US cents per hour.
    rateCents: z.number().int(),
    person: z.object({ name: z.string() }).nullable(),
    category: z.object({ name: z.string() }).nullable(),
  })
  .transform(({ person, category, ...row }) => ({
    ...row,
    personName: person?.name ?? '',
    categoryName: category?.name ?? '',
  }));

export const resourceRowsSchema = z.array(resourceRowSchema);

export type ResourceRow = z.output<typeof resourceRowSchema>;

// Every field is text, so a blank field can be told from a typed one; `personId` is '' for None.
export const resourceFormSchema = z.object({
  name: z.string().trim().min(1, 'Name is required'),
  personId: z.string(),
  categoryId: z.string().min(1, 'Choose a category'),
  // Text, like the rate. How many people the row stands for.
  headcount: z
    .string()
    .trim()
    .superRefine((text, context) => {
      if (text === '')
        context.addIssue({
          code: 'custom',
          message: 'Number of people is required',
        });
      else if (!/^\d+$/.test(text) || Number(text) < 1 || Number(text) > 1000)
        context.addIssue({
          code: 'custom',
          message: 'Enter a whole number from 1 to 1,000',
        });
    }),
  // Dollars and cents per hour, as typed.
  rate: rateField,
});

export type ResourceFormValues = z.infer<typeof resourceFormSchema>;

export const emptyResourceForm: ResourceFormValues = {
  name: '',
  personId: '',
  categoryId: '',
  headcount: '1',
  rate: '',
};

export function toResourceFormValues(
  resource?: ResourceRow
): ResourceFormValues {
  if (!resource) return emptyResourceForm;
  return {
    name: resource.name,
    // A person or a category the service no longer embeds comes back as null: the form opens on None, or on
    // "Choose", not on a stale id.
    personId:
      resource.personId !== null && resource.personName !== ''
        ? String(resource.personId)
        : '',
    categoryId: resource.categoryName !== '' ? String(resource.categoryId) : '',
    headcount: String(resource.headcount),
    rate: toAmountText(resource.rateCents),
  };
}

export interface ResourceBody {
  name: string;
  personId: number | null;
  categoryId: number;
  headcount: number;
  /** Whole US cents per hour; the form holds dollars and cents. */
  rateCents: number;
}

/** A resource cannot move to another project, so the body never carries one; a create adds `projectId`. */
export function toResourceBody(values: ResourceFormValues): ResourceBody {
  return {
    name: values.name,
    personId: values.personId === '' ? null : Number(values.personId),
    categoryId: Number(values.categoryId),
    headcount: Number(values.headcount),
    rateCents: parseAmount(values.rate),
  };
}

/** What the next invoice of a project would be numbered; null when the project has no key. */
export const nextNumberSchema = z.object({ number: z.string().nullable() });

// --- emailing an invoice ---------------------------------------------------------------------------------------

/** What the email dialog opens with (GET /invoices/:id/email-draft); the person edits all of it. */
export const emailDraftSchema = z.object({
  to: z.array(z.string()),
  subject: z.string(),
  message: z.string(),
});

export type EmailDraft = z.output<typeof emailDraftSchema>;

const EMAIL_ADDRESS = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The addresses in a box that takes commas, semicolons, spaces and line breaks between them. Repeats are dropped. */
export function parseRecipients(text: string): string[] {
  const seen = new Set<string>();
  const addresses: string[] = [];
  for (const part of text.split(/[\s,;]+/)) {
    const address = part.trim();
    if (address !== '' && !seen.has(address.toLowerCase())) {
      seen.add(address.toLowerCase());
      addresses.push(address);
    }
  }
  return addresses;
}

export const emailFormSchema = z.object({
  to: z.string().superRefine((text, context) => {
    const addresses = parseRecipients(text);
    const bad = addresses.find((address) => !EMAIL_ADDRESS.test(address));
    if (addresses.length === 0)
      context.addIssue({
        code: 'custom',
        message: 'Enter at least one email address',
      });
    else if (bad !== undefined)
      context.addIssue({
        code: 'custom',
        message: `That does not look like an email address: ${bad}`,
      });
    else if (addresses.length > 10)
      context.addIssue({
        code: 'custom',
        message: 'Send to 10 addresses or fewer',
      });
  }),
  subject: z
    .string()
    .trim()
    .min(1, 'Subject is required')
    .max(200, 'Keep the subject under 200 characters'),
  message: z.string().max(10_000, 'Keep the message under 10,000 characters'),
});

export type EmailFormValues = z.infer<typeof emailFormSchema>;

export interface SendBody {
  to: string[];
  subject: string;
  message: string;
}

export function toSendBody(values: EmailFormValues): SendBody {
  return {
    to: parseRecipients(values.to),
    subject: values.subject.trim(),
    message: values.message,
  };
}

export function toEmailFormValues(draft: EmailDraft): EmailFormValues {
  return {
    to: draft.to.join(', '),
    subject: draft.subject,
    message: draft.message,
  };
}
