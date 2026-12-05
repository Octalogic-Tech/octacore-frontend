import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Field, fieldA11y } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { PRIMARY_CURRENCY, taxRateProblem } from '@/features/countries/schema';
import { formatMoney } from '@/features/expenses/money';
import { statusOf } from '@/lib/core-api';
import { addMonths, endOfMonth, localToday } from '@/lib/format';
import { formatUsd, toAmountText } from '@/lib/money';
import { useInvoiceDraft, useNextInvoiceNumber, useSaveInvoice } from './api';
import { NO_RATE_SENTENCE, billingTermsText, rateText } from './billing';
import { InvoicePaidSection } from './invoice-paid-section';
import { emptyPaymentDetails, isIndiaInvoice } from './invoice-payment';
import {
  blankLine,
  draftToLines,
  duplicateToFormValues,
  lineAmount,
  invoiceTotals,
  linesAreUntouched,
  makeInvoiceFormSchema,
  toInvoiceBody,
  toInvoiceFormValues,
  type InvoiceFormValues,
  type InvoiceRow,
  type LineFormValues,
  type ProjectRow,
} from './schema';

type Failure = 'failed' | 'changed-elsewhere' | null;

// The details of how it was paid, which belong to one currency and are cleared when the project's changes.
const PAYMENT_DETAIL_FIELDS = Object.keys(
  emptyPaymentDetails
) as (keyof typeof emptyPaymentDetails)[];

const PAID_NEEDS_PROJECT =
  'Choose a project first: its currency decides the payment fields.';

const NONE = '—';
const COLUMNS = 'sm:grid-cols-[1fr_4.5rem_6rem_7rem_6rem_5.5rem]';
const ROW_OF_TWO = 'grid gap-6 sm:grid-cols-2 md:grid-cols-3';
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

/**
 * What the form opens with. A saved invoice opens on itself. A duplicate opens on a copy of its source, except that the
 * copy's rates are in the source's currency: when the project now bills in another, the lines and the tax rate start as
 * for any new invoice and come from the project's draft. A new invoice starts from its project's discount.
 */
function openingValues(
  invoice: InvoiceRow | undefined,
  duplicateOf: InvoiceRow | undefined,
  project: ProjectRow | undefined
): InvoiceFormValues {
  if (invoice) return toInvoiceFormValues(invoice);
  if (!duplicateOf)
    return toInvoiceFormValues(undefined, project?.discountPercent);
  const copy = duplicateToFormValues(duplicateOf, localToday());
  const sameCurrency =
    project === undefined ||
    project.billing.currencyCode === duplicateOf.currencyCode;
  return sameCurrency
    ? copy
    : { ...copy, lines: [{ ...blankLine }], taxRate: '' };
}

interface InvoiceFormProps {
  /** Every project: what the picker lists, and where the chosen one's billing type, key, discount and currency come from. */
  projects: ProjectRow[];
  /** Adding: the project to start on; none when absent. Editing takes the invoice's own. */
  projectId?: number;
  /** Present when editing, absent when adding. A snapshot taken when the dialog was opened. */
  invoice?: InvoiceRow;
  /** Adding from this invoice: its project, description, lines, discount and tax rate are copied into a new one. */
  duplicateOf?: InvoiceRow;
  onBusyChange: (busy: boolean) => void;
  onClose: () => void;
}

/**
 * The invoice form. Mounted only while the dialog is open and its projects are loaded, so every opening starts from a
 * fresh form and a fresh draft, and the start project's discount is known when the fields are first set.
 */
export function InvoiceForm({
  projects,
  projectId,
  invoice,
  duplicateOf,
  onBusyChange,
  onClose,
}: InvoiceFormProps) {
  const adding = invoice === undefined;
  const startId = invoice?.projectId ?? duplicateOf?.projectId ?? projectId;
  const startValue = startId === undefined ? '' : String(startId);
  // The project the invoice is for, as the picker holds it ('' is none yet). An invoice never moves, so while editing
  // it stays as it was.
  const [chosenId, setChosenId] = useState(startValue);
  const project = projects.find(
    (candidate) => String(candidate.id) === chosenId
  );
  const projectNumber = project?.id ?? null;
  // Only a retainer bills hours; any other project, and a project from before billing types, bills units.
  const billingType = project?.billingType;
  const unit = billingType === 'retainer' ? 'Hours' : 'Units';
  // With a key the server can number a new invoice; when editing, or with a project that has none, a number must be
  // given. Until a project is chosen nothing can be said, and the missing project is what gets told.
  const keyed = adding && Boolean(project?.key);
  const numberRequired = !adding || (project !== undefined && !project.key);
  // Which set of payment details an invoice takes: its own currency decides, and a new one's is its project's.
  const india = invoice
    ? isIndiaInvoice(invoice)
    : project?.billing.currencyCode === 'INR';
  // The rules follow the project: react-hook-form reads the latest resolver each time it validates.
  const resolver = useMemo(
    () =>
      zodResolver(
        makeInvoiceFormSchema({
          numberRequired,
          india,
          projectRequired: adding,
        })
      ),
    [numberRequired, india, adding]
  );
  const save = useSaveInvoice(projectNumber ?? 0);
  const draft = useInvoiceDraft(
    projectNumber ?? 0,
    adding && projectNumber !== null
  );
  const [failure, setFailure] = useState<Failure>(null);
  const [opening] = useState(() => ({
    ...openingValues(invoice, duplicateOf, project),
    projectId: startValue,
  }));
  const form = useForm<InvoiceFormValues>({
    resolver,
    defaultValues: opening,
  });
  const {
    register,
    control,
    handleSubmit,
    watch,
    getValues,
    setValue,
    clearErrors,
    formState: { errors, isSubmitting },
  } = form;
  const { fields, append, remove, replace } = useFieldArray({
    control,
    name: 'lines',
  });
  const lines = watch('lines');
  const discountPercent = watch('discountPercent');
  const taxRate = watch('taxRate');
  const issueDate = watch('issueDate');
  const next = useNextInvoiceNumber(
    projectNumber ?? 0,
    issueDate,
    keyed && addMonths(issueDate, 0) !== ''
  );
  // What this form last put in by itself, so a value is replaced when the project changes only while it is still
  // exactly that, never once the person has typed over it (the rule the two dates below follow too).
  const appliedProject = useRef<number | null>(null);
  const seededLines = useRef<LineFormValues[] | null>(null);
  const seededTax = useRef<string | null>(null);
  // A duplicate's discount is the copy's, which counts as typed: it does not follow the project.
  const seededDiscount = useRef(
    duplicateOf ? '' : String(project?.discountPercent ?? 0)
  );
  // The currency the payment details and the lines on screen are in, which is what the next project is compared with:
  // not the project on screen, which is nothing while "Choose a project" is picked, and is not what the values are in
  // while a draft is still on its way. The details are cleared when a project is chosen, so they are set there; the
  // lines are replaced when a draft is applied, so they are set there. A change of currency empties the details and
  // replaces the lines and the tax rate, typed or not, since what was typed would be read in the new currency.
  const detailsCurrency = useRef<string | null>(
    project?.billing.currencyCode ?? null
  );
  const linesCurrency = useRef<string | null>(null);
  // The last value this form filled in by itself. A date is only ever replaced while it is empty or still exactly
  // this: a date the person typed, or one already saved on an invoice, is never touched.
  const autoDue = useRef(duplicateOf ? opening.dueDate : '');
  const autoEnd = useRef('');
  const issueField = register('issueDate');
  const startField = register('periodStart');
  const projectField = register('projectId');

  useEffect(() => {
    onBusyChange(isSubmitting);
  }, [isSubmitting, onBusyChange]);
  useEffect(() => () => onBusyChange(false), [onBusyChange]);

  // Each project's draft fills the lines and the tax rate once, when it arrives, and nothing else: whatever was typed in
  // the header stays. The lines and the tax rate are only replaced while they are untouched (still blank, or exactly
  // what the last draft put there), or when the project's currency changed. An empty draft (a fixed cost project, or a
  // retainer with no resources) leaves the one blank line.
  useEffect(() => {
    if (!adding || !draft.data || projectNumber === null) return;
    if (appliedProject.current === projectNumber) return;
    appliedProject.current = projectNumber;
    const forced =
      linesCurrency.current !== null &&
      linesCurrency.current !== draft.data.currencyCode;
    linesCurrency.current = draft.data.currencyCode;
    const seed = draftToLines(draft.data);
    if (
      forced ||
      linesAreUntouched(getValues('lines'), seededLines.current ?? [])
    ) {
      replace(seed.length > 0 ? seed : [{ ...blankLine }]);
      seededLines.current = seed;
    }
    const tax = getValues('taxRate');
    const draftTax = String(draft.data.taxRate);
    if (forced || tax === '' || tax === seededTax.current) {
      setValue('taxRate', draftTax);
      seededTax.current = draftTax;
    }
  }, [adding, draft.data, projectNumber, replace, getValues, setValue]);

  /**
   * Moving to another project. The payment details go when the currency changes (rupees and dollars take different
   * ones, and a figure typed in one must not be read as the other); the box and the date stay. The discount follows
   * the project while it is still the last project's.
   */
  function chooseProject(value: string) {
    const next = projects.find((candidate) => String(candidate.id) === value);
    setChosenId(value);
    // "Choose a project" is no project: nothing changes until a real one is chosen.
    if (next === undefined) return;
    if (
      detailsCurrency.current !== null &&
      detailsCurrency.current !== next.billing.currencyCode
    ) {
      for (const field of PAYMENT_DETAIL_FIELDS) setValue(field, '');
      clearErrors(PAYMENT_DETAIL_FIELDS);
    }
    detailsCurrency.current = next.billing.currencyCode;
    const discount = String(next.discountPercent);
    if (getValues('discountPercent') === seededDiscount.current) {
      setValue('discountPercent', discount, { shouldDirty: true });
      seededDiscount.current = discount;
    }
  }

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
  // Only a new invoice for a chosen project can be blocked: with no terms, or with a billing country that has no rate
  // yet, the service would refuse it, and typed amounts would be in a currency the person cannot see. With no project
  // chosen, Save is left to say so.
  const unbillable =
    adding &&
    projectNumber !== null &&
    (terms === undefined || terms.exchangeRate === null);
  const dollars =
    terms === undefined || terms.currencyCode === PRIMARY_CURRENCY;
  const money = (minor: number) =>
    terms ? formatMoney(minor, terms) : toAmountText(minor);

  const submit = handleSubmit(async (values) => {
    if (unbillable) return;
    setFailure(null);
    try {
      await save.mutateAsync({
        id: invoice?.id,
        body: toInvoiceBody(values, india),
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
  // By name; a name two projects share gets its client beside it, so the right one can be picked.
  const sharedNames = new Set(
    projects
      .map((candidate) => candidate.name)
      .filter((name, index, all) => all.indexOf(name) !== index)
  );
  const projectChoices = projects
    .map((candidate) => ({
      id: candidate.id,
      label:
        sharedNames.has(candidate.name) && candidate.clientName
          ? `${candidate.name} — ${candidate.clientName}`
          : candidate.name,
    }))
    .sort((a, b) => a.label.localeCompare(b.label));

  return (
    <form onSubmit={submit} noValidate className="mt-6 grid gap-6">
      {terms ? (
        <p className="text-small font-semibold text-navy-80">
          Billed in {billingTermsText(terms)}
        </p>
      ) : null}

      {/* The project, then the invoice's own details, a row each. `md` and up share three columns so the rows line up. */}
      <div className={ROW_OF_TWO}>
        <Field
          label="Project"
          htmlFor="invoice-project"
          error={errors.projectId?.message}
        >
          <Select
            {...fieldA11y('invoice-project', errors.projectId?.message)}
            {...projectField}
            onChange={(event) => {
              void projectField.onChange(event);
              chooseProject(event.target.value);
            }}
            disabled={!adding}
          >
            {adding ? <option value="">Choose a project</option> : null}
            {project || adding ? null : (
              <option value={chosenId}>Unknown project</option>
            )}
            {projectChoices.map((choice) => (
              <option key={choice.id} value={String(choice.id)}>
                {choice.label}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      <div className={ROW_OF_TWO}>
        <Field
          label="Number"
          htmlFor="invoice-number"
          error={errors.number?.message}
          hint={keyed ? 'Leave empty to use the next number.' : undefined}
        >
          <Input
            {...fieldA11y('invoice-number', errors.number?.message)}
            {...register('number')}
            placeholder={
              keyed && nextNumber ? `Next: ${nextNumber}` : undefined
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

      <div className={ROW_OF_FOUR}>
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

      <div className={ROW_OF_TWO}>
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

      <InvoicePaidSection
        form={form}
        india={india}
        symbol={
          invoice?.currencySymbol ?? project?.billing.currencySymbol ?? ''
        }
        disabledHint={
          adding && project === undefined ? PAID_NEEDS_PROJECT : undefined
        }
      />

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
