import { z } from 'zod';
import { rateProblem } from '@/features/countries/schema';
import { amountProblem, parseAmount } from '@/lib/money';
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

export interface PaymentFormValues {
  paidDate: string;
  tdsPercent: string;
  receiptRate: string;
  receivedAmount: string;
  transferFee: string;
  inwardGst: string;
}

/** Only the date starts filled in: what reached the bank is typed, never worked out. */
export function emptyPaymentForm(today: string): PaymentFormValues {
  return {
    paidDate: today,
    tdsPercent: '',
    receiptRate: '',
    receivedAmount: '',
    transferFee: '',
    inwardGst: '',
  };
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
