import { z } from 'zod';
import { localToday } from '@/lib/format';
import { amountProblem, parseAmount, toAmountText } from '@/lib/money';

const nullToEmpty = (text: string | null) => text ?? '';
const orNull = (text: string) => (text === '' ? null : text);

// Only what the pages use. The service also sends `status` and the created, updated and deleted dates; unknown keys
// are dropped. A person saved with only a name comes back with null for every optional field, which the pages treat
// as empty, except the salary: null there means none is on file, and 0 is a salary of zero. `technologies` are the
// ones the person knows, by name; the service sends only live ones.
export const personRowSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  joinDate: z.string().nullable().transform(nullToEmpty),
  leaveDate: z.string().nullable().transform(nullToEmpty),
  email: z.string().nullable().transform(nullToEmpty),
  phone: z.string().nullable().transform(nullToEmpty),
  imageLink: z.string().nullable().transform(nullToEmpty),
  contractLink: z.string().nullable().transform(nullToEmpty),
  // Whole INR paise per month.
  monthlySalaryPaise: z.number().int().nullable(),
  // The Slack member ID the Slack side finds the person by (empty when not linked), and what they had of each leave
  // type at the start of the leave start date, in days: it may be negative.
  slackUserId: z.string().nullable().transform(nullToEmpty),
  casualOpeningDays: z.number(),
  sickOpeningDays: z.number(),
  technologies: z.array(z.object({ id: z.number().int(), name: z.string() })),
});

export const personRowsSchema = z.array(personRowSchema);

export type PersonRow = z.output<typeof personRowSchema>;

/** The search: a person matches when the text is in their name, email, phone or the name of a technology they know. */
export function personMatches(person: PersonRow, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return [
    person.name,
    person.email,
    person.phone,
    ...person.technologies.map((technology) => technology.name),
  ].some((text) => text.toLowerCase().includes(needle));
}

// A Slack member ID: a U or a W, then 6 to 20 letters or digits. Any case: the service writes it in capitals.
const SLACK_ID = /^[UW][A-Z0-9]{6,20}$/i;

/** A leave balance in days: none (empty), or -365 to 365 with two decimals at most, as the service takes it. */
const balanceIsValid = (value: string) =>
  value === '' ||
  (/^-?\d+(\.\d{1,2})?$/.test(value) && Math.abs(Number(value)) <= 365);

// Every field is text, so a blank field can be told from a typed one. The dates are what a date input holds:
// `YYYY-MM-DD`, or '' when empty.
export const personFormSchema = z
  .object({
    name: z.string().trim().min(1, 'Name is required'),
    email: z.string().trim(),
    phone: z.string().trim(),
    joinDate: z.string(),
    leaveDate: z.string(),
    imageLink: z.string().trim(),
    contractLink: z.string().trim(),
    // Rupees and paise, as text, not a number input: a comma or a currency sign must be told what is wrong, not
    // dropped. Empty means none on file.
    monthlySalary: z.string().trim(),
    // A Slack member ID like U0123ABCD, in any case (the service upper-cases it); empty is not linked.
    slackUserId: z.string().trim(),
    // The leave balance as it stands today, in days, as text: -365 to 365 with two decimals at most. Empty is none: for a
    // new person, no balance given; for one being edited, the balance left as it is.
    casualBalance: z.string().trim(),
    sickBalance: z.string().trim(),
    // The ids of the ticked technologies, as the checkbox values.
    technologyIds: z.array(z.string()),
  })
  .superRefine((values, context) => {
    if (values.slackUserId !== '' && !SLACK_ID.test(values.slackUserId)) {
      context.addIssue({
        code: 'custom',
        path: ['slackUserId'],
        message: 'Use a Slack member ID, like U0123ABCD',
      });
    }
    for (const field of ['casualBalance', 'sickBalance'] as const) {
      if (!balanceIsValid(values[field])) {
        context.addIssue({
          code: 'custom',
          path: [field],
          message: 'Use -365 to 365 days, with up to two decimals',
        });
      }
    }
    if (values.email !== '' && !z.email().safeParse(values.email).success) {
      context.addIssue({
        code: 'custom',
        path: ['email'],
        message: 'Enter a valid email address',
      });
    }
    if (values.monthlySalary === '') return;
    const problem = amountProblem(values.monthlySalary, { allowZero: true });
    if (problem !== null)
      context.addIssue({
        code: 'custom',
        path: ['monthlySalary'],
        message: problem,
      });
  });

export type PersonFormValues = z.infer<typeof personFormSchema>;

export const emptyPersonForm: PersonFormValues = {
  name: '',
  email: '',
  phone: '',
  joinDate: '',
  leaveDate: '',
  imageLink: '',
  contractLink: '',
  monthlySalary: '',
  slackUserId: '',
  casualBalance: '',
  sickBalance: '',
  technologyIds: [],
};

export function toFormValues(person?: PersonRow): PersonFormValues {
  if (!person) return emptyPersonForm;
  return {
    name: person.name,
    email: person.email,
    phone: person.phone,
    joinDate: person.joinDate,
    leaveDate: person.leaveDate,
    imageLink: person.imageLink,
    contractLink: person.contractLink,
    monthlySalary:
      person.monthlySalaryPaise === null
        ? ''
        : toAmountText(person.monthlySalaryPaise),
    slackUserId: person.slackUserId,
    // Filled by the dialog once the service has said what the balances are today.
    casualBalance: '',
    sickBalance: '',
    technologyIds: person.technologies.map((technology) =>
      String(technology.id)
    ),
  };
}

export interface PersonBody {
  name: string;
  email: string | null;
  phone: string | null;
  joinDate: string | null;
  leaveDate: string | null;
  imageLink: string | null;
  contractLink: string | null;
  /** Whole INR paise; the form holds rupees and paise. */
  monthlySalaryPaise: number | null;
  /** Null unlinks the person from Slack. */
  slackUserId: string | null;
  /**
   * The leave balance as it stands on `balanceAsOf`, in days: the service works out the opening balance from it. Sent
   * only for what was typed (a new person) or changed (an edit), so any other edit needs no leave start date.
   */
  casualBalance?: number;
  sickBalance?: number;
  balanceAsOf?: string;
  /** The whole set, always sent: an empty list clears the person's technologies. */
  technologyIds: number[];
}

/** What the form showed for the balances of a person being edited, and the day it showed them as of. */
export interface BalancesShown {
  casual: string;
  sick: string;
  asOf: string;
}

/**
 * Empty optional fields go as null: PATCH changes only what it is sent, and null clears. A balance goes only when it was
 * typed for a new person (`shown` is null) or differs from what the form showed, as of the day it was read for; `today`
 * is the day of a new person's.
 */
export function toPersonBody(
  values: PersonFormValues,
  shown: BalancesShown | null = null,
  today: string = localToday()
): PersonBody {
  const changed = (typed: string, before?: string) =>
    typed !== '' && (before === undefined || Number(typed) !== Number(before));
  const casual = changed(values.casualBalance, shown?.casual);
  const sick = changed(values.sickBalance, shown?.sick);
  return {
    name: values.name,
    email: orNull(values.email),
    phone: orNull(values.phone),
    joinDate: orNull(values.joinDate),
    leaveDate: orNull(values.leaveDate),
    imageLink: orNull(values.imageLink),
    contractLink: orNull(values.contractLink),
    monthlySalaryPaise:
      values.monthlySalary === '' ? null : parseAmount(values.monthlySalary),
    slackUserId: orNull(values.slackUserId.trim()),
    ...(casual ? { casualBalance: Number(values.casualBalance) } : {}),
    ...(sick ? { sickBalance: Number(values.sickBalance) } : {}),
    ...(casual || sick ? { balanceAsOf: shown?.asOf ?? today } : {}),
    technologyIds: values.technologyIds.map(Number),
  };
}
