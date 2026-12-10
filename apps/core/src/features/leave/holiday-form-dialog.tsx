import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useState } from 'react';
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
import { Select } from '@/components/ui/select';
import { serviceMessage, statusOf } from '@/lib/core-api';
import { useSaveHoliday } from './holiday-api';
import {
  HOLIDAY_TYPES,
  holidayFormSchema,
  toHolidayBody,
  toHolidayFormValues,
  type HolidayFormValues,
  type HolidayRow,
} from './holiday-schema';

interface HolidayFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Present when editing, absent when adding. A snapshot taken when the dialog was opened. */
  holiday?: HolidayRow;
  /** Where focus goes on close if the element that opened the dialog is gone (a deleted row). */
  fallbackFocusId: string;
}

export function HolidayFormDialog({
  open,
  onOpenChange,
  holiday,
  fallbackFocusId,
}: HolidayFormDialogProps) {
  const save = useSaveHoliday();
  // The service's own words when it wrote them for people (a holiday already on that date), or ours.
  const [failure, setFailure] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<HolidayFormValues>({
    resolver: zodResolver(holidayFormSchema),
    defaultValues: toHolidayFormValues(),
  });

  useEffect(() => {
    if (open) {
      reset(toHolidayFormValues(holiday));
      setFailure(null);
    }
  }, [open, holiday, reset]);

  const submit = handleSubmit(async (values) => {
    setFailure(null);
    try {
      await save.mutateAsync({ id: holiday?.id, body: toHolidayBody(values) });
    } catch (error) {
      if (holiday !== undefined && statusOf(error) === 404) {
        // Saving again would repeat an edit that cannot succeed once the holiday is gone.
        setFailure(
          'This holiday was removed elsewhere, so it cannot be saved. Close this dialog and go back to the list.'
        );
      } else {
        setFailure(serviceMessage(error) ?? 'That did not save. Try again.');
      }
      return;
    }
    onOpenChange(false);
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        // Not while saving: a failure would land on a closed dialog and be lost.
        if (!isSubmitting) onOpenChange(next);
      }}
    >
      <DialogContent fallbackFocusId={fallbackFocusId}>
        <DialogTitle>{holiday ? 'Edit holiday' : 'New holiday'}</DialogTitle>
        <DialogDescription>
          A public holiday is left out of a leave's days; an optional one is
          not.
        </DialogDescription>
        <form onSubmit={submit} noValidate className="mt-6 grid gap-6">
          <Field
            label="Date"
            htmlFor="holiday-date"
            error={errors.holidayDate?.message}
          >
            <Input
              {...fieldA11y('holiday-date', errors.holidayDate?.message)}
              {...register('holidayDate')}
              type="date"
            />
          </Field>
          <Field
            label="Name"
            htmlFor="holiday-name"
            error={errors.name?.message}
          >
            <Input
              {...fieldA11y('holiday-name', errors.name?.message)}
              {...register('name')}
              autoComplete="off"
            />
          </Field>
          <Field
            label="Kind"
            htmlFor="holiday-type"
            error={errors.holidayType?.message}
            hint="Public: everyone is off. Optional: people may choose to take it; the calendar shows it so a project manager can expect people to be away."
          >
            <Select
              {...fieldA11y('holiday-type', errors.holidayType?.message)}
              {...register('holidayType')}
            >
              {HOLIDAY_TYPES.map((kind) => (
                <option key={kind.value} value={kind.value}>
                  {kind.label}
                </option>
              ))}
            </Select>
          </Field>
          {failure ? (
            <p
              role="alert"
              className="text-small font-semibold text-foreground"
            >
              {failure}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={isSubmitting}>
              Save
            </Button>
            <Button
              variant="quiet"
              disabled={isSubmitting}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
