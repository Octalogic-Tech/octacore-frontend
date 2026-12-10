import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useState, type ReactNode } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { PageHeader } from '@/components/page-header';
import { QueryBoundary } from '@/components/query-boundary';
import { Button } from '@/components/ui/button';
import { ChoiceChip } from '@/components/ui/choice-chip';
import { Field, fieldA11y } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Arm } from '@/components/ui/marks';
import { Panel } from '@/components/ui/panel';
import { Textarea } from '@/components/ui/textarea';
import { serviceMessage, statusOf } from '@/lib/core-api';
import { useConfig, useUpdateConfig } from './api';
import {
  configFormSchema,
  toFormValues,
  type Config,
  type ConfigFormValues,
} from './schema';

const GENERIC_FAILURE = 'That did not save. Try again.';

// The days of the week, Monday first, as the service counts them (ISO: 1 Monday to 7 Sunday), written as text.
const WEEKDAY_CHOICES = [
  { value: '1', label: 'Mon' },
  { value: '2', label: 'Tue' },
  { value: '3', label: 'Wed' },
  { value: '4', label: 'Thu' },
  { value: '5', label: 'Fri' },
  { value: '6', label: 'Sat' },
  { value: '7', label: 'Sun' },
] as const;

/** The service's own message for a 422, except its request-validation catch-all, which reads like a framework. */
function failureMessage(error: unknown): string {
  const message = serviceMessage(error);
  if (statusOf(error) === 422 && message === 'Validation failed')
    return GENERIC_FAILURE;
  return message ?? GENERIC_FAILURE;
}

function Section({
  id,
  title,
  hint,
  children,
}: {
  id: string;
  title: string;
  hint: string;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="grid gap-4">
      <div className="grid gap-1">
        <h2 id={id} className="text-title font-semibold">
          {title}
        </h2>
        <p className="text-small text-navy-72">{hint}</p>
      </div>
      <div className="grid gap-6 sm:grid-cols-2">{children}</div>
    </section>
  );
}

/**
 * The form is only mounted once the config has loaded, so a failed or slow load can never leave an editable empty form
 * whose Save would overwrite the real values with blanks.
 */
function ConfigForm({ config }: { config: Config }) {
  const update = useUpdateConfig();
  const [outcome, setOutcome] = useState<
    { saved: true } | { failure: string } | null
  >(null);
  const {
    register,
    control,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting, isDirty, dirtyFields },
  } = useForm<ConfigFormValues>({
    resolver: zodResolver(configFormSchema),
    defaultValues: toFormValues(config),
  });

  // When the service holds newer values (another admin saved, or a refetch), the fields nobody has edited show them;
  // what the person typed stays.
  useEffect(() => {
    reset(toFormValues(config), { keepDirtyValues: true });
  }, [config, reset]);

  const submit = handleSubmit(async (values) => {
    setOutcome(null);
    // Only what was changed: a save must never write back a value this form has not touched.
    const changed = Object.fromEntries(
      Object.entries(dirtyFields)
        .filter(([, dirty]) => dirty)
        .map(([key]) => [key, values[key as keyof ConfigFormValues]])
    ) as Partial<ConfigFormValues>;
    try {
      const saved = await update.mutateAsync(changed);
      reset(toFormValues(saved));
      setOutcome({ saved: true });
    } catch (error) {
      setOutcome({ failure: failureMessage(error) });
    }
  });

  const text = (
    key: keyof ConfigFormValues,
    label: string,
    id: string,
    options: { hint?: string; type?: string; className?: string } = {}
  ) => (
    <Field
      label={label}
      htmlFor={id}
      error={errors[key]?.message}
      hint={options.hint}
      className={options.className}
    >
      <Input
        {...fieldA11y(id, errors[key]?.message)}
        {...register(key)}
        autoComplete="off"
      />
    </Field>
  );

  return (
    <form onSubmit={submit} noValidate className="grid max-w-3xl gap-10 p-6">
      <Section
        id="config-company"
        title="Company"
        hint="Printed at the top of every invoice. A company name is needed to draw an invoice."
      >
        {text('companyName', 'Company name', 'config-company-name', {
          className: 'sm:col-span-2',
        })}
        <Field
          label="Address"
          htmlFor="config-company-address"
          error={errors.companyAddress?.message}
          hint="One line per line."
          className="sm:col-span-2"
        >
          <Textarea
            {...fieldA11y(
              'config-company-address',
              errors.companyAddress?.message
            )}
            {...register('companyAddress')}
            rows={3}
          />
        </Field>
        {text('companyPhone', 'Phone', 'config-company-phone')}
        {text('companyEmail', 'Email', 'config-company-email')}
        {text('companyWebsite', 'Website', 'config-company-website')}
      </Section>

      <Section
        id="config-bank"
        title="Bank payment details"
        hint="Printed as the payment terms. An account number is needed to draw an invoice."
      >
        {text('bankAccountName', 'Account name', 'config-bank-account-name')}
        {text(
          'bankAccountNumber',
          'Account number',
          'config-bank-account-number'
        )}
        {text('bankIfsc', 'IFSC code', 'config-bank-ifsc')}
        {text('bankSwift', 'Swift code', 'config-bank-swift')}
        {text('bankBranch', 'Branch', 'config-bank-branch', {
          className: 'sm:col-span-2',
        })}
      </Section>

      <Section
        id="config-tax"
        title="Tax details"
        hint="Needed on invoices in rupees: all four. Invoices in other currencies do not use them."
      >
        {text('companyGstin', 'GSTIN', 'config-company-gstin')}
        {text('companyPan', 'PAN', 'config-company-pan')}
        {text('companyStateName', 'State name', 'config-company-state-name')}
        {text('companyStateCode', 'State code', 'config-company-state-code')}
      </Section>

      <Section
        id="config-numbers"
        title="Invoice numbers"
        hint="The company part of a new invoice number, for example OCTA. Changing it starts numbering again at 001 under the new prefix."
      >
        {text('invoiceNumberPrefix', 'Prefix', 'config-invoice-number-prefix')}
      </Section>

      <Section
        id="config-leave"
        title="Leave"
        hint="What each person earns, and how a leave counts its days. A new rate also changes past balances."
      >
        {text(
          'casualLeavePerMonth',
          'Casual leave a month',
          'config-casual-per-month',
          {
            hint: 'Days earned on the 1st of each month, 0 to 31. Two decimals at most.',
          }
        )}
        {text(
          'sickLeavePerMonth',
          'Sick leave a month',
          'config-sick-per-month',
          {
            hint: 'Days earned on the 1st of each month, 0 to 31. Two decimals at most.',
          }
        )}
        <Field
          label="Leave start date"
          htmlFor="config-leave-start-date"
          error={errors.leaveStartDate?.message}
          hint="Opening balances are taken at the start of this day. Until it is set, balances are not available."
          className="sm:col-span-2"
        >
          <Input
            {...fieldA11y(
              'config-leave-start-date',
              errors.leaveStartDate?.message
            )}
            {...register('leaveStartDate')}
            type="date"
          />
        </Field>
        <Controller
          control={control}
          name="workingWeekdays"
          render={({ field }) => (
            <fieldset className="grid content-start gap-2 sm:col-span-2">
              <legend className="mb-1 flex min-h-6 items-center gap-2 text-small font-semibold text-foreground">
                <Arm className="w-3 text-rule" />
                Working days
              </legend>
              <div className="flex flex-wrap gap-2">
                {WEEKDAY_CHOICES.map((day) => (
                  <ChoiceChip
                    key={day.value}
                    checked={field.value.includes(day.value)}
                    onChange={(event) =>
                      field.onChange(
                        event.target.checked
                          ? [...field.value, day.value].sort()
                          : field.value.filter((value) => value !== day.value)
                      )
                    }
                  >
                    {day.label}
                  </ChoiceChip>
                ))}
              </div>
              {errors.workingWeekdays?.message ? (
                <p role="alert" className="text-small text-foreground">
                  {errors.workingWeekdays.message}
                </p>
              ) : (
                <p className="text-small text-navy-72">
                  A leave leaves the other days out when it counts.
                </p>
              )}
            </fieldset>
          )}
        />
      </Section>

      {outcome && 'failure' in outcome ? (
        <p role="alert" className="text-small font-semibold text-foreground">
          {outcome.failure}
        </p>
      ) : null}
      {outcome && 'saved' in outcome ? (
        <p role="status" className="text-small font-semibold text-foreground">
          Saved
        </p>
      ) : null}
      <div>
        <Button type="submit" disabled={isSubmitting || !isDirty}>
          Save
        </Button>
      </div>
    </form>
  );
}

export function ConfigPage() {
  const { data, isLoading, isError, refetch } = useConfig();
  return (
    <>
      <PageHeader title="Config" />
      <Panel>
        <QueryBoundary
          isLoading={isLoading}
          isError={isError}
          onRetry={() => void refetch()}
          isEmpty={false}
          empty={null}
        >
          {data ? <ConfigForm config={data} /> : null}
        </QueryBoundary>
      </Panel>
    </>
  );
}
