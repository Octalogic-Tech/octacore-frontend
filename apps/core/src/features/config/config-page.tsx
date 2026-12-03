import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useState, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { PageHeader } from '@/components/page-header';
import { QueryBoundary } from '@/components/query-boundary';
import { Button } from '@/components/ui/button';
import { Field, fieldA11y } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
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
