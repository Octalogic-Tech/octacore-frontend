import type { UseFormReturn } from 'react-hook-form';
import { ChoiceChip } from '@/components/ui/choice-chip';
import { Field, fieldA11y } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { localToday } from '@/lib/format';
import type { InvoiceFormValues } from './schema';

interface InvoicePaidSectionProps {
  form: UseFormReturn<InvoiceFormValues>;
  /** Whether the invoice is in INR: it takes the TDS; any other currency takes the rate, the fees and the GST. */
  india: boolean;
  /** The invoice currency's symbol, for the rate's label (₹ per $1). */
  symbol: string;
  /** While set the box cannot be ticked and this says why: the currency, which decides the fields, is not known yet. */
  disabledHint?: string;
}

/**
 * "Mark as paid" and, once it is ticked, how the money arrived: the date, and the same details Mark paid records. Which
 * of them show depends on the invoice's currency. The date and the details count only while the box is ticked, so
 * unticking it on a paid invoice and saving leaves it unpaid with nothing recorded.
 */
export function InvoicePaidSection({
  form,
  india,
  symbol,
  disabledHint,
}: InvoicePaidSectionProps) {
  const {
    register,
    watch,
    getValues,
    setValue,
    formState: { errors },
  } = form;
  const paid = watch('paid');

  return (
    <div className="grid gap-6">
      <div className="grid justify-items-start gap-1">
        <ChoiceChip
          {...register('paid', {
            // Ticking starts from today, as Mark paid does; a date already there (a saved one) is left alone.
            onChange: (event) => {
              if (event.target.checked && getValues('paidDate') === '')
                setValue('paidDate', localToday(), { shouldDirty: true });
            },
          })}
          disabled={disabledHint !== undefined}
        >
          Mark as paid
        </ChoiceChip>
        {disabledHint ? (
          <p className="text-small text-navy-72">{disabledHint}</p>
        ) : null}
      </div>

      {paid ? (
        <>
          <div className="grid gap-6 sm:grid-cols-2 md:grid-cols-3">
            <Field
              label="Date paid"
              htmlFor="invoice-paid-date"
              error={errors.paidDate?.message}
            >
              <Input
                {...fieldA11y('invoice-paid-date', errors.paidDate?.message)}
                {...register('paidDate')}
                type="date"
              />
            </Field>
            {india ? (
              <Field
                label="TDS (%)"
                htmlFor="invoice-paid-tds"
                error={errors.tdsPercent?.message}
                hint="Leave empty if none was deducted."
              >
                <Input
                  {...fieldA11y('invoice-paid-tds', errors.tdsPercent?.message)}
                  {...register('tdsPercent')}
                  inputMode="decimal"
                  autoComplete="off"
                />
              </Field>
            ) : (
              <Field
                label={`Rate (₹ per ${symbol}1)`}
                htmlFor="invoice-paid-rate"
                error={errors.receiptRate?.message}
                hint="The rate the payment was converted at."
              >
                <Input
                  {...fieldA11y(
                    'invoice-paid-rate',
                    errors.receiptRate?.message
                  )}
                  {...register('receiptRate')}
                  inputMode="decimal"
                  autoComplete="off"
                />
              </Field>
            )}
            <Field
              label="Received amount (₹)"
              htmlFor="invoice-paid-received"
              error={errors.receivedAmount?.message}
            >
              <Input
                {...fieldA11y(
                  'invoice-paid-received',
                  errors.receivedAmount?.message
                )}
                {...register('receivedAmount')}
                inputMode="decimal"
                autoComplete="off"
              />
            </Field>
            {india ? null : (
              <>
                <Field
                  label="Transfer fees (₹)"
                  htmlFor="invoice-paid-fee"
                  error={errors.transferFee?.message}
                  hint="Leave empty if none."
                >
                  <Input
                    {...fieldA11y(
                      'invoice-paid-fee',
                      errors.transferFee?.message
                    )}
                    {...register('transferFee')}
                    inputMode="decimal"
                    autoComplete="off"
                  />
                </Field>
                <Field
                  label="INW GST (₹)"
                  htmlFor="invoice-paid-gst"
                  error={errors.inwardGst?.message}
                  hint="Leave empty if none."
                >
                  <Input
                    {...fieldA11y(
                      'invoice-paid-gst',
                      errors.inwardGst?.message
                    )}
                    {...register('inwardGst')}
                    inputMode="decimal"
                    autoComplete="off"
                  />
                </Field>
              </>
            )}
          </div>
          <p className="text-small text-navy-72">
            Leave every detail empty if they are not known. Otherwise give the
            received amount{india ? '' : ' and the rate'}.
          </p>
        </>
      ) : null}
    </div>
  );
}
