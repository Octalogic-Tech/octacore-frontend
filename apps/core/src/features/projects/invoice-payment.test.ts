import {
  inrInvoiceRow,
  invoiceRows,
  noPayment,
} from '@/test/fixtures/projects';
import {
  emptyPaymentDetails,
  emptyPaymentForm,
  hasPaymentDetails,
  invoiceBreakdown,
  isIndiaInvoice,
  makePaymentFormSchema,
  paymentDetailProblems,
  paymentDetailValuesOf,
  toPaymentBody,
  toPaymentDetailsBody,
  type PaymentDetailValues,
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

const details = (
  patch: Partial<PaymentDetailValues> = {}
): PaymentDetailValues => ({ ...emptyPaymentDetails, ...patch });

describe('paymentDetailProblems', () => {
  it('has nothing to say about blank details, in either currency', () => {
    expect(paymentDetailProblems(emptyPaymentDetails, true)).toEqual({});
    expect(paymentDetailProblems(emptyPaymentDetails, false)).toEqual({});
  });

  it('asks an INR record that has a TDS for the received amount', () => {
    expect(paymentDetailProblems(details({ tdsPercent: '10' }), true)).toEqual({
      receivedAmount: 'Enter the received amount',
    });
  });

  it('tells a TDS outside 0 to 100', () => {
    expect(
      paymentDetailProblems(
        details({ tdsPercent: '100.5', receivedAmount: '1.00' }),
        true
      )
    ).toEqual({
      tdsPercent: 'Enter a percentage like 10 or 7.5, from 0 to 100',
    });
  });

  it('asks a foreign record that has a fee for the received amount and the rate', () => {
    expect(
      paymentDetailProblems(details({ transferFee: '250.00' }), false)
    ).toEqual({
      receivedAmount: 'Enter the received amount',
      receiptRate: 'Enter the rate the payment was converted at',
    });
  });

  it('asks a foreign record that has an amount for the rate only', () => {
    expect(
      paymentDetailProblems(details({ receivedAmount: '830.00' }), false)
    ).toEqual({ receiptRate: 'Enter the rate the payment was converted at' });
  });

  it('accepts a complete foreign record', () => {
    expect(
      paymentDetailProblems(
        details({ receivedAmount: '830.00', receiptRate: '83.456789' }),
        false
      )
    ).toEqual({});
  });

  it('ignores the fields that belong to the other currency', () => {
    expect(
      paymentDetailProblems(
        details({ receivedAmount: '830.00', receiptRate: 'abc' }),
        true
      )
    ).toEqual({});
    expect(
      paymentDetailProblems(
        details({
          receivedAmount: '830.00',
          receiptRate: '83.45',
          tdsPercent: 'x',
        }),
        false
      )
    ).toEqual({});
  });

  it("tells a malformed amount, rate or fee in the field's own words", () => {
    expect(
      paymentDetailProblems(
        details({
          receivedAmount: '1,000',
          receiptRate: '0',
          transferFee: '-1',
          inwardGst: '5.123',
        }),
        false
      )
    ).toEqual({
      receivedAmount: 'Enter an amount like 7.20, with no commas or signs',
      receiptRate: 'The rate must be more than zero',
      transferFee: 'Enter an amount like 7.20, with no commas or signs',
      inwardGst: 'Enter an amount like 7.20, with no commas or signs',
    });
  });
});

describe('toPaymentDetailsBody', () => {
  const nothing = {
    receivedPaise: null,
    tdsPercent: null,
    receiptRate: null,
    transferFeePaise: null,
    inwardGstPaise: null,
  };

  it('is five nulls when nothing was given', () => {
    expect(toPaymentDetailsBody(emptyPaymentDetails, true)).toEqual(nothing);
    expect(toPaymentDetailsBody(emptyPaymentDetails, false)).toEqual(nothing);
  });

  it('sends an INR record as the paise and the TDS, and nothing foreign', () => {
    expect(
      toPaymentDetailsBody(
        details({ receivedAmount: '212400.00', tdsPercent: '10' }),
        true
      )
    ).toEqual({ ...nothing, receivedPaise: 21_240_000, tdsPercent: 10 });
  });

  it('sends a blank TDS as 0 once the amount is given', () => {
    expect(
      toPaymentDetailsBody(details({ receivedAmount: '212400.00' }), true)
    ).toEqual({ ...nothing, receivedPaise: 21_240_000, tdsPercent: 0 });
  });

  it('sends a foreign record with a blank fee and GST as 0', () => {
    expect(
      toPaymentDetailsBody(
        details({ receivedAmount: '83000.50', receiptRate: '83.456789' }),
        false
      )
    ).toEqual({
      receivedPaise: 8_300_050,
      tdsPercent: null,
      receiptRate: 83.456789,
      transferFeePaise: 0,
      inwardGstPaise: 0,
    });
  });

  it('leaves out the fields of the other currency even when they hold text', () => {
    expect(
      toPaymentDetailsBody(
        details({
          receivedAmount: '830.00',
          tdsPercent: '10',
          receiptRate: '83.45',
        }),
        false
      ).tdsPercent
    ).toBeNull();
  });
});

describe('paymentDetailValuesOf', () => {
  it('is empty for an invoice with nothing recorded', () => {
    expect(paymentDetailValuesOf(noPayment)).toEqual(emptyPaymentDetails);
  });

  it('writes a recorded foreign payment as the text a field holds', () => {
    expect(
      paymentDetailValuesOf({
        receivedPaise: 8_300_050,
        tdsPercent: null,
        receiptRate: 83.456789,
        transferFeePaise: 25_000,
        inwardGstPaise: 4_500,
      })
    ).toEqual({
      receivedAmount: '83000.50',
      tdsPercent: '',
      receiptRate: '83.456789',
      transferFee: '250.00',
      inwardGst: '45.00',
    });
  });

  it('keeps a recorded zero TDS as text', () => {
    expect(
      paymentDetailValuesOf({
        ...noPayment,
        receivedPaise: 100,
        tdsPercent: 0,
      }).tdsPercent
    ).toBe('0');
  });
});
