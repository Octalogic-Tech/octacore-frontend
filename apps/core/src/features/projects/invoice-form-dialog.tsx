import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useRef, useState } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field, fieldA11y } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { PRIMARY_CURRENCY, taxRateProblem } from '@/features/countries/schema';
import { formatMoney } from '@/features/expenses/money';
import { statusOf } from '@/lib/core-api';
import { addMonths, endOfMonth } from '@/lib/format';
import { formatUsd, toAmountText } from '@/lib/money';
import { useInvoiceDraft, useNextInvoiceNumber, useSaveInvoice } from './api';
import { NO_RATE_SENTENCE, billingTermsText, rateText } from './billing';
import { isIndiaInvoice } from './invoice-payment';
import {
  blankLine,
  draftToLines,
  lineAmount,
  invoiceTotals,
  makeInvoiceFormSchema,
  toInvoiceBody,
  toInvoiceFormValues,
  type BillingType,
  type InvoiceFormValues,
  type InvoiceRow,
} from './schema';

interface InvoiceFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: number;
  /** Present when editing, absent when adding. A snapshot taken when the dialog was opened. */
  invoice?: InvoiceRow;
  /** Null on a project from before billing types. Only a retainer bills hours; any other project bills units. */
  billingType?: BillingType | null;
  /** The project's key. With one, a new invoice's number may be left empty for the server to fill in. */
  projectKey?: string;
  /** The project's discount in percent. A new invoice starts from it; a saved one keeps its own. */
  projectDiscountPercent?: number;
  /** Where focus goes on close if the element that opened the dialog is gone (the empty state it came from). */
  fallbackFocusId?: string;
}

type Failure = 'failed' | 'changed-elsewhere' | null;

const NONE = '—';
const COLUMNS = 'sm:grid-cols-[1fr_4.5rem_6rem_7rem_6rem_5.5rem]';
const ROW_OF_TWO = 'grid gap-6 sm:grid-cols-2 md:grid-cols-3';
const ROW_OF_THREE = 'grid gap-6 md:grid-cols-3';
const ROW_OF_FOUR = 'grid gap-6 sm:grid-cols-2 md:grid-cols-4';
const LINE_FIELDS = ['description', 'headcount', 'quantity', 'rate'] as const;
// The rate takes units and hundredths of the invoice's currency (dollars and cents, rupees and paise); Qty and hours are
// whole numbers.
const INPUT_MODES = {
  description: undefined,
  headcount: 'numeric',
  quantity: 'numeric',
  rate: 'decimal',
} as const;

export function InvoiceFormDialog({
  open,
  onOpenChange,
  projectId,
  invoice,
  billingType,
  projectKey,
  projectDiscountPercent,
  fallbackFocusId,
}: InvoiceFormDialogProps) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        // Not while saving: a failure would land on a closed dialog and be lost.
        if (!busy) onOpenChange(next);
      }}
    >
      <DialogContent fallbackFocusId={fallbackFocusId} className="max-w-6xl">
        <DialogTitle>{invoice ? 'Edit invoice' : 'New invoice'}</DialogTitle>
        <DialogDescription>
          An invoice sent to the client, made of lines. Fill in the paid date
          once it has been paid.
        </DialogDescription>
        {/* Mounted only while the dialog is open, so every opening starts from a fresh form and a fresh draft. */}
        <InvoiceEditor
          projectId={projectId}
          invoice={invoice}
          billingType={billingType}
          projectKey={projectKey}
          projectDiscountPercent={projectDiscountPercent}
          onBusyChange={setBusy}
          onClose={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

interface InvoiceEditorProps {
  projectId: number;
  invoice?: InvoiceRow;
  billingType?: BillingType | null;
  projectKey?: string;
  projectDiscountPercent?: number;
  onBusyChange: (busy: boolean) => void;
  onClose: () => void;
}

function InvoiceEditor({
  projectId,
  invoice,
  billingType,
  projectKey,
  projectDiscountPercent,
  onBusyChange,
  onClose,
}: InvoiceEditorProps) {
  const adding = invoice === undefined;
  // Which set of payment details an invoice takes: its own currency decides.
  const india = invoice !== undefined && isIndiaInvoice(invoice);
  // With a key the server can number a new invoice; when editing, or with no key, a number must be given.
  const numberRequired = !adding || !projectKey;
  const unit = billingType === 'retainer' ? 'Hours' : 'Units';
  const save = useSaveInvoice(projectId);
  const draft = useInvoiceDraft(projectId, adding);
  const [failure, setFailure] = useState<Failure>(null);
  const {
    register,
    control,
    handleSubmit,
    watch,
    getValues,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<InvoiceFormValues>({
    // Until the project picker and the paid section land the form is as it was: no project to choose and no payment
    // fields, so `paid` stays false here (nothing about payment is validated) and is read from the Paid date when
    // saving. An invoice's recorded details ride along untouched in the form values.
    resolver: zodResolver(
      makeInvoiceFormSchema({ numberRequired, india, projectRequired: false })
    ),
    defaultValues: {
      ...toInvoiceFormValues(invoice, projectDiscountPercent),
      paid: false,
    },
  });
  const { fields, append, remove, replace } = useFieldArray({
    control,
    name: 'lines',
  });
  const lines = watch('lines');
  const discountPercent = watch('discountPercent');
  const taxRate = watch('taxRate');
  const issueDate = watch('issueDate');
  const next = useNextInvoiceNumber(
    projectId,
    issueDate,
    !numberRequired && addMonths(issueDate, 0) !== ''
  );
  const seeded = useRef(false);
  // The last value this form filled in by itself. A date is only ever replaced while it is empty or still exactly
  // this: a date the person typed, or one already saved on an invoice, is never touched.
  const autoDue = useRef('');
  const autoEnd = useRef('');
  const issueField = register('issueDate');
  const startField = register('periodStart');

  useEffect(() => {
    onBusyChange(isSubmitting);
  }, [isSubmitting, onBusyChange]);
  useEffect(() => () => onBusyChange(false), [onBusyChange]);

  // The draft fills the lines and the tax rate once, when it arrives, and nothing else: whatever was typed in the header
  // stays, the tax rate included. An empty draft (a fixed cost project, or a retainer with no resources) leaves the one
  // blank line.
  useEffect(() => {
    if (!adding || seeded.current || !draft.data) return;
    seeded.current = true;
    const seed = draftToLines(draft.data);
    if (seed.length > 0) replace(seed);
    if (getValues('taxRate') === '')
      setValue('taxRate', String(draft.data.taxRate));
  }, [adding, draft.data, replace, getValues, setValue]);

  function fillDueDate(issue: string) {
    const due = addMonths(issue, 3);
    if (due === '') return;
    const current = getValues('dueDate');
    if (current === '' || current === autoDue.current) {
      setValue('dueDate', due, { shouldDirty: true });
      autoDue.current = due;
    }
  }

  function fillPeriodEnd(start: string) {
    const end = endOfMonth(start);
    if (end === '') return;
    const current = getValues('periodEnd');
    if (current === '' || current === autoEnd.current) {
      setValue('periodEnd', end, { shouldDirty: true });
      autoEnd.current = end;
    }
  }

  // What the invoice is billed in: a new one takes the draft's terms, a saved one keeps its own, and its currency cannot
  // change. Unknown while the draft loads or has failed: the currency of what is typed is not known either.
  const terms = invoice ?? draft.data;
  // Only a new invoice can be blocked: with no terms, or with a billing country that has no rate yet, the service
  // would refuse it, and typed amounts would be in a currency the person cannot see.
  const unbillable =
    adding && (terms === undefined || terms.exchangeRate === null);
  const dollars =
    terms === undefined || terms.currencyCode === PRIMARY_CURRENCY;
  const money = (minor: number) =>
    terms ? formatMoney(minor, terms) : toAmountText(minor);

  const submit = handleSubmit(async (values) => {
    if (unbillable) return;
    setFailure(null);
    try {
      // The paid date field stands in for the "Mark as paid" box until the box exists: a date means paid.
      await save.mutateAsync({
        id: invoice?.id,
        body: toInvoiceBody({ ...values, paid: values.paidDate !== '' }, india),
      });
    } catch (error) {
      // Saving again would repeat a call that cannot succeed: a 409 on add (the project is gone) or a 404 on edit
      // (the invoice is). Anything else may be a passing fault, so it says to try again.
      const status = statusOf(error);
      const gone = adding ? status === 409 : status === 404;
      setFailure(gone ? 'changed-elsewhere' : 'failed');
      return;
    }
    onClose();
  });

  const building = adding && draft.isLoading;
  const linesMessage = errors.lines?.root?.message ?? errors.lines?.message;
  const nextNumber = next.data?.number;
  const totals = invoiceTotals(
    lines ?? [],
    discountPercent ?? '',
    taxRate ?? '',
    terms?.exchangeRate ?? 1
  );
  // The tax line, like the discount's two, only while it takes effect: otherwise the total is the sum.
  const taxShown =
    taxRateProblem(taxRate ?? '') === null && Number(taxRate) > 0;

  return (
    <form onSubmit={submit} noValidate className="mt-6 grid gap-6">
      {terms ? (
        <p className="text-small font-semibold text-navy-80">
          Billed in {billingTermsText(terms)}
        </p>
      ) : null}

      {/* Three lines, one grid column each from `md` up so they stay in line with each other. */}
      <div className={ROW_OF_TWO}>
        <Field
          label="Number"
          htmlFor="invoice-number"
          error={errors.number?.message}
          hint={
            numberRequired ? undefined : 'Leave empty to use the next number.'
          }
        >
          <Input
            {...fieldA11y('invoice-number', errors.number?.message)}
            {...register('number')}
            placeholder={
              !numberRequired && nextNumber ? `Next: ${nextNumber}` : undefined
            }
            autoComplete="off"
          />
        </Field>
        <Field
          label="Description"
          htmlFor="invoice-description"
          error={errors.description?.message}
          className="md:col-span-2"
        >
          <Input
            {...fieldA11y('invoice-description', errors.description?.message)}
            {...register('description')}
            autoComplete="off"
          />
        </Field>
      </div>

      <div className={ROW_OF_THREE}>
        <Field
          label="Issue date"
          htmlFor="invoice-issue-date"
          error={errors.issueDate?.message}
        >
          <Input
            {...fieldA11y('invoice-issue-date', errors.issueDate?.message)}
            {...issueField}
            onChange={(event) => {
              void issueField.onChange(event);
              fillDueDate(event.target.value);
            }}
            type="date"
          />
        </Field>
        <Field
          label="Billing period start"
          htmlFor="invoice-period-start"
          error={errors.periodStart?.message}
        >
          <Input
            {...fieldA11y('invoice-period-start', errors.periodStart?.message)}
            {...startField}
            onChange={(event) => {
              void startField.onChange(event);
              fillPeriodEnd(event.target.value);
            }}
            type="date"
          />
        </Field>
        <Field
          label="Billing period end"
          htmlFor="invoice-period-end"
          error={errors.periodEnd?.message}
        >
          <Input
            {...fieldA11y('invoice-period-end', errors.periodEnd?.message)}
            {...register('periodEnd')}
            type="date"
          />
        </Field>
      </div>

      <div className={ROW_OF_FOUR}>
        <Field
          label="Due date"
          htmlFor="invoice-due-date"
          error={errors.dueDate?.message}
        >
          <Input
            {...fieldA11y('invoice-due-date', errors.dueDate?.message)}
            {...register('dueDate')}
            type="date"
          />
        </Field>
        <Field
          label="Paid date"
          htmlFor="invoice-paid-date"
          error={errors.paidDate?.message}
          hint="Leave empty if the client has not paid."
        >
          <Input
            {...fieldA11y('invoice-paid-date', errors.paidDate?.message)}
            {...register('paidDate')}
            type="date"
          />
        </Field>
        <Field
          label="Discount (%)"
          htmlFor="invoice-discount"
          error={errors.discountPercent?.message}
          hint="Starts from the project’s discount. Change it for this invoice only."
        >
          <Input
            {...fieldA11y('invoice-discount', errors.discountPercent?.message)}
            {...register('discountPercent')}
            inputMode="decimal"
            autoComplete="off"
          />
        </Field>
        <Field
          label="Tax rate (%)"
          htmlFor="invoice-tax-rate"
          error={errors.taxRate?.message}
          hint={`${
            adding ? 'Starts from the billing country’s rate. ' : ''
          }Change it for this invoice only; 0 is no tax.`}
        >
          <Input
            {...fieldA11y('invoice-tax-rate', errors.taxRate?.message)}
            {...register('taxRate')}
            inputMode="decimal"
            autoComplete="off"
          />
        </Field>
      </div>

      <div className="grid gap-3">
        <h3 className="text-small font-semibold text-navy-80">Lines</h3>

        {building ? (
          <p role="status" className="text-body">
            Building lines…
          </p>
        ) : (
          <>
            {adding && draft.isError ? (
              <div role="alert" className="grid justify-items-start gap-1">
                <p className="text-small font-semibold text-foreground">
                  Could not build the lines.
                </p>
                <p className="text-small text-foreground">
                  The billing terms are unknown, so the invoice cannot be saved
                  yet.
                </p>
                <Button variant="quiet" onClick={() => void draft.refetch()}>
                  Try again
                </Button>
              </div>
            ) : null}

            {/* Column names for the sighted: a placeholder vanishes once a value is there. The inputs carry
                their own names for assistive technology, and below `sm` each row stacks. */}
            <div
              aria-hidden="true"
              className={`hidden gap-2 text-small font-semibold text-navy-80 sm:grid ${COLUMNS}`}
            >
              <span>Description</span>
              <span>Qty</span>
              <span>{unit}</span>
              <span>{dollars ? 'Rate' : `Rate (${terms?.currencyCode})`}</span>
              <span className="text-right">Amount</span>
              <span />
            </div>

            {fields.map((field, index) => {
              const number = index + 1;
              const rowErrors = errors.lines?.[index];
              const amount = lineAmount(lines?.[index] ?? blankLine);
              const names = {
                description: `Line ${number} description`,
                headcount: `Line ${number} qty`,
                quantity: `Line ${number} ${unit.toLowerCase()}`,
                rate: `Line ${number} rate`,
              };
              const placeholders = {
                description: 'Description',
                headcount: 'Qty',
                quantity: unit,
                rate: 'Rate',
              };
              return (
                <div
                  key={field.id}
                  role="group"
                  aria-label={`Line ${number}`}
                  className="grid gap-1"
                >
                  <div className={`grid items-start gap-2 ${COLUMNS}`}>
                    {LINE_FIELDS.map((name) => (
                      <Input
                        key={name}
                        {...fieldA11y(
                          `line-${number}-${name}`,
                          rowErrors?.[name]?.message
                        )}
                        {...register(`lines.${index}.${name}`)}
                        aria-label={names[name]}
                        placeholder={placeholders[name]}
                        inputMode={INPUT_MODES[name]}
                        autoComplete="off"
                      />
                    ))}
                    <p className="tabular py-3 text-right text-small">
                      <span className="sr-only">{`Line ${number} amount `}</span>
                      {amount === null ? NONE : money(amount)}
                    </p>
                    <Button
                      variant="quiet"
                      aria-label={`Remove line ${number}`}
                      disabled={fields.length === 1}
                      onClick={() => remove(index)}
                    >
                      Remove
                    </Button>
                  </div>
                  {/* Every message the row has (a blank hours must not hide a blank rate), each with the id its
                      input's aria-describedby points at. */}
                  {LINE_FIELDS.map((name) => {
                    const message = rowErrors?.[name]?.message;
                    return message ? (
                      <p
                        key={name}
                        id={`line-${number}-${name}-error`}
                        role="alert"
                        className="text-small text-foreground"
                      >
                        {message}
                      </p>
                    ) : null;
                  })}
                </div>
              );
            })}

            {linesMessage ? (
              <p role="alert" className="text-small text-foreground">
                {linesMessage}
              </p>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <Button variant="quiet" onClick={() => append({ ...blankLine })}>
                Add line
              </Button>
              {terms ? (
                <div className="grid justify-items-end gap-1">
                  {/* The subtotal, the discount and the tax only while they take effect: otherwise the total is the sum. */}
                  {totals.discount > 0 || taxShown ? (
                    <p className="tabular text-small">
                      Subtotal {money(totals.subtotal)}
                    </p>
                  ) : null}
                  {totals.discount > 0 ? (
                    <p className="tabular text-small">
                      Discount ({Number(discountPercent)}%) -
                      {money(totals.discount)}
                    </p>
                  ) : null}
                  {taxShown ? (
                    <p className="tabular text-small">
                      Tax ({Number(taxRate)}%) {money(totals.tax)}
                    </p>
                  ) : null}
                  <p className="tabular font-semibold">
                    Total {money(totals.total)}
                  </p>
                  {/* What the service keeps for the reports: the amount after the discount, before tax. */}
                  {dollars || terms.exchangeRate === null ? null : (
                    <p className="tabular text-small text-navy-72">
                      About {formatUsd(totals.usd)} in US dollars, before tax
                    </p>
                  )}
                </div>
              ) : null}
            </div>
          </>
        )}

        {dollars ? null : (
          <p className="text-small text-navy-72">
            Rates and amounts are in {terms?.currencyCode} (
            {terms?.currencySymbol}).
          </p>
        )}
        {billingType === 'retainer' ? (
          <p className="text-small text-navy-72">
            Retainer lines are 160 hours a month.
          </p>
        ) : null}
        {/* The resources' rates are in US dollars; the draft has converted them, and the person may change any line. */}
        {adding &&
        billingType === 'retainer' &&
        !dollars &&
        terms?.exchangeRate ? (
          <p className="text-small text-navy-72">
            The resources’ dollar rates are converted to {terms.currencyCode} at{' '}
            {rateText(terms, terms.exchangeRate)}.
          </p>
        ) : null}
      </div>

      {adding && terms?.exchangeRate === null ? (
        <p role="alert" className="text-small font-semibold text-foreground">
          {NO_RATE_SENTENCE}
        </p>
      ) : null}
      {failure === 'failed' ? (
        <p role="alert" className="text-small font-semibold text-foreground">
          That did not save. Try again.
        </p>
      ) : null}
      {failure === 'changed-elsewhere' ? (
        <p role="alert" className="text-small font-semibold text-foreground">
          This changed elsewhere, so it cannot be saved. Close this dialog and
          go back to Projects.
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={isSubmitting || unbillable}>
          Save
        </Button>
        <Button variant="quiet" disabled={isSubmitting} onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
