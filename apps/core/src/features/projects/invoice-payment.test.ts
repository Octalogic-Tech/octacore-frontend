import {
  inrInvoiceRow,
  invoiceRows,
  noPayment,
} from '@/test/fixtures/projects';
import {
  emptyPaymentForm,
  hasPaymentDetails,
  invoiceBreakdown,
  isIndiaInvoice,
  makePaymentFormSchema,
  toPaymentBody,
  type PaymentFormValues,
} from './invoice-payment';

const india = (patch: Partial<PaymentFormValues> = {}): PaymentFormValues => ({
  ...emptyPaymentForm('2026-11-20'),
  tdsPercent: '10',
  receivedAmount: '212400.00',
  ...patch,
});

const foreign = (
  patch: Partial<PaymentFormValues> = {}
): PaymentFormValues => ({
  ...emptyPaymentForm('2026-11-20'),
  receiptRate: '83.456789',
  receivedAmount: '83000.50',
  ...patch,
});

/** What the schema tells the person, or an empty list when the values are fine. */
function problems(indian: boolean, values: PaymentFormValues): string[] {
  const result = makePaymentFormSchema(indian).safeParse(values);
  return result.success
    ? []
    : result.error.issues.map((issue) => issue.message);
}

describe('isIndiaInvoice', () => {
  it('is true for an invoice issued in INR and false for any other currency', () => {
    expect(isIndiaInvoice(inrInvoiceRow)).toBe(true);
    expect(isIndiaInvoice(invoiceRows[0])).toBe(false);
    expect(isIndiaInvoice({ currencyCode: 'EUR' })).toBe(false);
  });
});

describe('hasPaymentDetails', () => {
  it('is false when nothing was recorded', () => {
    expect(hasPaymentDetails(noPayment)).toBe(false);
  });

  it.each([
    'receivedPaise',
    'tdsPercent',
    'receiptRate',
    'transferFeePaise',
    'inwardGstPaise',
  ] as const)('is true when %s alone was recorded, zero included', (field) => {
    expect(hasPaymentDetails({ ...noPayment, [field]: 0 })).toBe(true);
  });
});

describe('invoiceBreakdown', () => {
  it('reads the subtotal, tax and total off the invoice, with no discount', () => {
    expect(invoiceBreakdown(inrInvoiceRow)).toEqual({
      subtotalCents: 20_000_000,
      discountCents: 0,
      taxCents: 3_600_000,
      totalCents: 23_600_000,
    });
  });

  it('works the discount out as what the subtotal lost', () => {
    expect(
      invoiceBreakdown({
        subtotalCents: 1_000,
        amountCents: 900,
        taxCents: 0,
        totalCents: 900,
      }).discountCents
    ).toBe(100);
  });
});

describe('the payment form for an India invoice', () => {
  it('accepts a date, a TDS percentage and the received amount', () => {
    expect(problems(true, india())).toEqual([]);
  });

  it('reads a blank TDS as none', () => {
    expect(problems(true, india({ tdsPercent: '' }))).toEqual([]);
  });

  it('asks for the date and the received amount', () => {
    expect(problems(true, india({ paidDate: '' }))).toEqual([
      'Date paid is required',
    ]);
    expect(problems(true, india({ receivedAmount: '' }))).toEqual([
      'Enter an amount',
    ]);
  });

  it.each(['100.5', '1,5', '-1', 'ten', '10.123'])(
    'tells a TDS of %s what is wrong, never dropping it',
    (text) => {
      expect(problems(true, india({ tdsPercent: text }))).toEqual([
        'Enter a percentage like 10 or 7.5, from 0 to 100',
      ]);
    }
  );

  it('does not look at the foreign fields', () => {
    expect(
      problems(true, india({ receiptRate: 'abc', transferFee: 'x' }))
    ).toEqual([]);
  });
});

describe('the payment form for a foreign invoice', () => {
  it('accepts a rate and the received amount, the fees and GST left blank', () => {
    expect(problems(false, foreign())).toEqual([]);
  });

  it('asks for the rate', () => {
    expect(problems(false, foreign({ receiptRate: '' }))).toEqual([
      'Enter a rate',
    ]);
    expect(problems(false, foreign({ receiptRate: '0' }))).toEqual([
      'The rate must be more than zero',
    ]);
  });

  it('tells a fee that has a comma what is wrong', () => {
    expect(problems(false, foreign({ transferFee: '1,5' }))).toEqual([
      'Enter an amount like 7.20, with no commas or signs',
    ]);
    expect(problems(false, foreign({ inwardGst: '-3' }))).toEqual([
      'Enter an amount like 7.20, with no commas or signs',
    ]);
  });

  it('does not look at TDS', () => {
    expect(problems(false, foreign({ tdsPercent: 'abc' }))).toEqual([]);
  });
});

describe('toPaymentBody', () => {
  it('sends an India payment as the date, the received paise and the TDS', () => {
    const body = toPaymentBody(india({ receivedAmount: '212400' }), true);

    expect(body).toEqual({
      paidDate: '2026-11-20',
      receivedPaise: 21_240_000,
      tdsPercent: 10,
    });
    expect(body).not.toHaveProperty('receiptRate');
  });

  it('sends a blank TDS as 0', () => {
    expect(toPaymentBody(india({ tdsPercent: '' }), true).tdsPercent).toBe(0);
  });

  it('sends a foreign payment as the date, the paise, the rate and the two fees', () => {
    const body = toPaymentBody(
      foreign({ transferFee: '250', inwardGst: '' }),
      false
    );

    expect(body).toEqual({
      paidDate: '2026-11-20',
      receivedPaise: 8_300_050,
      receiptRate: 83.456789,
      transferFeePaise: 25_000,
      inwardGstPaise: 0,
    });
    expect(body).not.toHaveProperty('tdsPercent');
  });
});
