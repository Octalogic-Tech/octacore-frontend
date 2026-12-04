import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field, fieldA11y } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { formatMoney } from '@/features/expenses/money';
import { statusOf } from '@/lib/core-api';
import { localToday } from '@/lib/format';
import { useSetInvoicePaid } from './api';
import {
  emptyPaymentForm,
  invoiceBreakdown,
  isIndiaInvoice,
  makePaymentFormSchema,
  toPaymentBody,
  type PaymentFormValues,
} from './invoice-payment';
import type { InvoiceRow } from './schema';

interface InvoicePaidDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  invoice: InvoiceRow | null;
  /** Where focus goes on close if the element that opened the dialog is gone. */
  fallbackFocusId?: string;
}

/**
 * Mark paid: records how the money arrived (what reached the bank, in rupees, and either the TDS of an invoice in INR
 * or the rate, fees and GST of a foreign one) along with the paid date. The invoice's own totals sit at the bottom,
 * in its own currency.
 */
export function InvoicePaidDialog({
  open,
  onOpenChange,
  invoice,
  fallbackFocusId,
}: InvoicePaidDialogProps) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog
      open={open && invoice !== null}
      onOpenChange={(next) => {
        // Not while saving: the answer would land on a closed dialog and be lost.
        if (!busy) onOpenChange(next);
      }}
    >
      <DialogContent fallbackFocusId={fallbackFocusId} className="max-w-2xl">
        <DialogTitle>
          {invoice ? `Mark ${invoice.number} paid` : 'Mark paid'}
        </DialogTitle>
        <DialogDescription>
          Record how the payment arrived. Everything except the date is in
          rupees.
        </DialogDescription>
        {/* Mounted only while open, so every opening starts from a fresh form. */}
        {invoice ? (
          <PaidForm
            invoice={invoice}
            onBusyChange={setBusy}
            onClose={() => onOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

interface PaidFormProps {
  invoice: InvoiceRow;
  onBusyChange: (busy: boolean) => void;
  onClose: () => void;
}

function PaidForm({ invoice, onBusyChange, onClose }: PaidFormProps) {
  const india = isIndiaInvoice(invoice);
  const setPaid = useSetInvoicePaid();
  const [failure, setFailure] = useState<string | null>(null);
  const schema = useMemo(() => makePaymentFormSchema(india), [india]);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<PaymentFormValues>({
    resolver: zodResolver(schema),
    defaultValues: emptyPaymentForm(localToday()),
  });
  const totals = invoiceBreakdown(invoice);
  const money = (minor: number) => formatMoney(minor, invoice);

  useEffect(() => {
    onBusyChange(isSubmitting);
  }, [isSubmitting, onBusyChange]);
  useEffect(() => () => onBusyChange(false), [onBusyChange]);

  const submit = handleSubmit(async (values) => {
    setFailure(null);
    try {
      await setPaid.mutateAsync({
        id: invoice.id,
        ...toPaymentBody(values, india),
      });
    } catch (error) {
      setFailure(
        statusOf(error) === 404
          ? 'This invoice was removed elsewhere, so it cannot be marked paid. Close this dialog and refresh.'
          : 'That did not save. Try again.'
      );
      return;
    }
    onClose();
  });

  return (
    <form onSubmit={submit} noValidate className="mt-6 grid gap-6">
      <div className="grid gap-x-6 gap-y-6 sm:grid-cols-2">
        <Field
          label="Date paid"
          htmlFor="paid-date"
          error={errors.paidDate?.message}
        >
          <Input
            {...fieldA11y('paid-date', errors.paidDate?.message)}
            {...register('paidDate')}
            type="date"
          />
        </Field>
        {india ? (
          <Field
            label="TDS (%)"
            htmlFor="paid-tds"
            error={errors.tdsPercent?.message}
            hint="Leave empty if none was deducted."
          >
            <Input
              {...fieldA11y('paid-tds', errors.tdsPercent?.message)}
              {...register('tdsPercent')}
              inputMode="decimal"
              autoComplete="off"
            />
          </Field>
        ) : (
          <Field
            label={`Rate (₹ per ${invoice.currencySymbol}1)`}
            htmlFor="paid-rate"
            error={errors.receiptRate?.message}
            hint="The rate the payment was converted at."
          >
            <Input
              {...fieldA11y('paid-rate', errors.receiptRate?.message)}
              {...register('receiptRate')}
              inputMode="decimal"
              autoComplete="off"
            />
          </Field>
        )}
        <Field
          label="Received amount (₹)"
          htmlFor="paid-received"
          error={errors.receivedAmount?.message}
        >
          <Input
            {...fieldA11y('paid-received', errors.receivedAmount?.message)}
            {...register('receivedAmount')}
            inputMode="decimal"
            autoComplete="off"
          />
        </Field>
        {india ? null : (
          <>
            <Field
              label="Transfer fees (₹)"
              htmlFor="paid-fee"
              error={errors.transferFee?.message}
              hint="Leave empty if none."
            >
              <Input
                {...fieldA11y('paid-fee', errors.transferFee?.message)}
                {...register('transferFee')}
                inputMode="decimal"
                autoComplete="off"
              />
            </Field>
            <Field
              label="INW GST (₹)"
              htmlFor="paid-gst"
              error={errors.inwardGst?.message}
              hint="Leave empty if none."
            >
              <Input
                {...fieldA11y('paid-gst', errors.inwardGst?.message)}
                {...register('inwardGst')}
                inputMode="decimal"
                autoComplete="off"
              />
            </Field>
          </>
        )}
      </div>

      <dl className="grid gap-1 border-t border-rule pt-4 text-body">
        <TotalRow label="Subtotal" value={money(totals.subtotalCents)} />
        {totals.discountCents > 0 ? (
          <TotalRow label="Discount" value={money(totals.discountCents)} />
        ) : null}
        <TotalRow label="Tax" value={money(totals.taxCents)} />
        <TotalRow
          label="Invoiced total"
          value={money(totals.totalCents)}
          strong
        />
      </dl>

      {failure ? (
        <p role="alert" className="text-small font-semibold text-foreground">
          {failure}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={isSubmitting}>
          Mark paid
        </Button>
        <Button variant="quiet" disabled={isSubmitting} onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function TotalRow({
  label,
  value,
  strong = false,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div
      className={`flex items-baseline justify-between gap-6 ${
        strong ? 'font-semibold' : ''
      }`}
    >
      <dt>{label}</dt>
      <dd className="tabular">{value}</dd>
    </div>
  );
}
