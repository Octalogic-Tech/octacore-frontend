import { z } from 'zod';
import { rateProblem } from '@/features/countries/schema';
import { formatRate } from '@/features/expenses/money';
import { amountProblem, parseAmount, toAmountText } from '@/lib/money';
import type { InvoiceRow } from './schema';

type PaymentDetails = Pick<
  InvoiceRow,
  | 'receivedPaise'
  | 'tdsPercent'
  | 'receiptRate'
  | 'transferFeePaise'
  | 'inwardGstPaise'
>;

/** Which form Mark paid shows: an invoice issued in rupees gets the India one, any other currency the foreign one. */
export function isIndiaInvoice(invoice: Pick<InvoiceRow, 'currencyCode'>) {
  return invoice.currencyCode === 'INR';
}

/** Whether anything was recorded about how the invoice was paid. A recorded zero counts. */
export function hasPaymentDetails(invoice: PaymentDetails): boolean {
  return (
    invoice.receivedPaise !== null ||
    invoice.tdsPercent !== null ||
    invoice.receiptRate !== null ||
    invoice.transferFeePaise !== null ||
    invoice.inwardGstPaise !== null
  );
}

/**
 * The subtotal, discount, tax and total the dialog shows, in the invoice's own currency. The discount is what the
 * subtotal lost, so the four always add up.
 */
export function invoiceBreakdown(
  invoice: Pick<
    InvoiceRow,
    'subtotalCents' | 'amountCents' | 'taxCents' | 'totalCents'
  >
) {
  return {
    subtotalCents: invoice.subtotalCents,
    discountCents: invoice.subtotalCents - invoice.amountCents,
    taxCents: invoice.taxCents,
    totalCents: invoice.totalCents,
  };
}

// ---- The payment form. Numbers are text until submit, so a comma or a stray letter can be told what is wrong.

/** How the money arrived, as typed: shared by Mark paid and by the invoice form's "Mark as paid" section. */
export interface PaymentDetailValues {
  receivedAmount: string;
  tdsPercent: string;
  receiptRate: string;
  transferFee: string;
  inwardGst: string;
}

export const emptyPaymentDetails: PaymentDetailValues = {
  receivedAmount: '',
  tdsPercent: '',
  receiptRate: '',
  transferFee: '',
  inwardGst: '',
};

export interface PaymentFormValues extends PaymentDetailValues {
  paidDate: string;
}

/** Only the date starts filled in: what reached the bank is typed, never worked out. */
export function emptyPaymentForm(today: string): PaymentFormValues {
  return { paidDate: today, ...emptyPaymentDetails };
}

// 0 to 100 with up to two decimals, as typed: "10", "7.5".
const TDS_TEXT = /^\d{1,3}(\.\d{1,2})?$/;

/** What is wrong with typed TDS text, or null. Blank is fine: it means none. */
function tdsProblem(text: string): string | null {
  const value = text.trim();
  if (value === '') return null;
  if (!TDS_TEXT.test(value) || Number(value) > 100)
    return 'Enter a percentage like 10 or 7.5, from 0 to 100';
  return null;
}

/** A fee or GST: blank is none, anything else is an amount (zero is fair). */
function optionalAmountProblem(text: string): string | null {
  return text.trim() === '' ? null : amountProblem(text, { allowZero: true });
}

const problemOf =
  (check: (text: string) => string | null) =>
  (text: string, context: z.RefinementCtx) => {
    const problem = check(text);
    if (problem !== null)
      context.addIssue({ code: 'custom', message: problem });
  };

/** The schema for one of the two forms: it looks only at the fields that form shows. */
export function makePaymentFormSchema(india: boolean) {
  const anything = z.string();
  return z.object({
    paidDate: z.string().min(1, 'Date paid is required'),
    receivedAmount: z
      .string()
      .superRefine(
        problemOf((text) => amountProblem(text, { allowZero: true }))
      ),
    tdsPercent: india
      ? z.string().superRefine(problemOf(tdsProblem))
      : anything,
    receiptRate: india
      ? anything
      : z.string().superRefine(problemOf(rateProblem)),
    transferFee: india
      ? anything
      : z.string().superRefine(problemOf(optionalAmountProblem)),
    inwardGst: india
      ? anything
      : z.string().superRefine(problemOf(optionalAmountProblem)),
  });
}

/** What Mark paid sends: the paid date and the details that belong to the invoice's currency. */
export interface PaymentBody {
  paidDate: string;
  receivedPaise: number;
  tdsPercent?: number;
  receiptRate?: number;
  transferFeePaise?: number;
  inwardGstPaise?: number;
}

/** Typed values as the body. A blank TDS, fee or GST is 0. Call it once the schema has said nothing is wrong. */
export function toPaymentBody(
  values: PaymentFormValues,
  india: boolean
): PaymentBody {
  const base = {
    paidDate: values.paidDate,
    receivedPaise: parseAmount(values.receivedAmount),
  };
  const amountOrZero = (text: string) =>
    text.trim() === '' ? 0 : parseAmount(text);
  if (india)
    return {
      ...base,
      tdsPercent:
        values.tdsPercent.trim() === '' ? 0 : Number(values.tdsPercent),
    };
  return {
    ...base,
    receiptRate: Number(values.receiptRate.trim()),
    transferFeePaise: amountOrZero(values.transferFee),
    inwardGstPaise: amountOrZero(values.inwardGst),
  };
}

// ---- The same details inside the invoice form. There, all of them blank is allowed (a payment whose details are not
// known, as the service allows), so the rules are the service's: given any, the received amount is required, and on a
// foreign invoice the rate too.

export const NEEDS_RECEIVED = 'Enter the received amount';
export const NEEDS_RATE = 'Enter the rate the payment was converted at';

export type PaymentDetailProblems = Partial<
  Record<keyof PaymentDetailValues, string>
>;

/** The fields an invoice in this currency shows: rupee invoices take TDS, any other the rate and the two fees. */
function shownFields(india: boolean): (keyof PaymentDetailValues)[] {
  return india
    ? ['receivedAmount', 'tdsPercent']
    : ['receivedAmount', 'receiptRate', 'transferFee', 'inwardGst'];
}

/** Whether anything is typed in a field this currency shows. The fields of the other currency never count. */
function anyGiven(values: PaymentDetailValues, india: boolean): boolean {
  return shownFields(india).some((field) => values[field].trim() !== '');
}

/**
 * What is wrong with the typed details, by field, or an empty object. The fields of the other currency are not
 * looked at: the form does not show them.
 */
export function paymentDetailProblems(
  values: PaymentDetailValues,
  india: boolean
): PaymentDetailProblems {
  if (!anyGiven(values, india)) return {};
  const problems: PaymentDetailProblems = {};
  const set = (field: keyof PaymentDetailValues, problem: string | null) => {
    if (problem !== null) problems[field] = problem;
  };
  set(
    'receivedAmount',
    values.receivedAmount.trim() === ''
      ? NEEDS_RECEIVED
      : amountProblem(values.receivedAmount, { allowZero: true })
  );
  if (india) {
    set('tdsPercent', tdsProblem(values.tdsPercent));
  } else {
    set(
      'receiptRate',
      values.receiptRate.trim() === ''
        ? NEEDS_RATE
        : rateProblem(values.receiptRate)
    );
    set('transferFee', optionalAmountProblem(values.transferFee));
    set('inwardGst', optionalAmountProblem(values.inwardGst));
  }
  return problems;
}

/** The five details as the service takes them: null for what does not apply or was not recorded. */
export interface PaymentDetailsBody {
  receivedPaise: number | null;
  tdsPercent: number | null;
  receiptRate: number | null;
  transferFeePaise: number | null;
  inwardGstPaise: number | null;
}

/**
 * Typed details as the body. Nothing given is five nulls; otherwise a blank TDS, fee or GST is 0, as Mark paid sends
 * it, and the fields of the other currency stay null. Call it once `paymentDetailProblems` has said nothing is wrong.
 */
export function toPaymentDetailsBody(
  values: PaymentDetailValues,
  india: boolean
): PaymentDetailsBody {
  const none: PaymentDetailsBody = {
    receivedPaise: null,
    tdsPercent: null,
    receiptRate: null,
    transferFeePaise: null,
    inwardGstPaise: null,
  };
  if (!anyGiven(values, india)) return none;
  const receivedPaise = parseAmount(values.receivedAmount);
  const amountOrZero = (text: string) =>
    text.trim() === '' ? 0 : parseAmount(text);
  if (india)
    return {
      ...none,
      receivedPaise,
      tdsPercent:
        values.tdsPercent.trim() === '' ? 0 : Number(values.tdsPercent),
    };
  return {
    ...none,
    receivedPaise,
    receiptRate: Number(values.receiptRate.trim()),
    transferFeePaise: amountOrZero(values.transferFee),
    inwardGstPaise: amountOrZero(values.inwardGst),
  };
}

/** What an invoice has recorded, as the text the form's fields hold. Nothing recorded is blank fields. */
export function paymentDetailValuesOf(
  invoice: PaymentDetails
): PaymentDetailValues {
  const amount = (paise: number | null) =>
    paise === null ? '' : toAmountText(paise);
  return {
    receivedAmount: amount(invoice.receivedPaise),
    tdsPercent: invoice.tdsPercent === null ? '' : String(invoice.tdsPercent),
    receiptRate:
      invoice.receiptRate === null ? '' : formatRate(invoice.receiptRate),
    transferFee: amount(invoice.transferFeePaise),
    inwardGst: amount(invoice.inwardGstPaise),
  };
}
