import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AxiosError } from 'axios';
import { useState } from 'react';
import { coreApi } from '@/lib/core-api';
import {
  draftBody,
  draftEnvelope,
  draftInrBody,
  inrInvoiceRow,
  invoiceRows,
  nextNumberEnvelope,
  noPayment,
  projectRows,
  projectsEnvelope,
} from '@/test/fixtures/projects';
import { renderWithProviders } from '@/test/utils';
import { PROJECT_LIST } from './api';
import { NO_RATE_SENTENCE } from './billing';
import { InvoiceFormDialog } from './invoice-form-dialog';
import {
  invoiceRowsSchema,
  projectRowsSchema,
  type InvoiceRow,
} from './schema';

vi.mock('@/lib/core-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/core-api')>()),
  coreApi: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));
// A fixed "today", so ticking Mark as paid can be checked against an exact date.
vi.mock('@/lib/format', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/format')>()),
  localToday: () => '2026-11-20',
}));

const [paid, unpaid] = invoiceRowsSchema.parse(invoiceRows);
// ₹2,00,000.00 in one line, 18% tax, issued at 88.25 per dollar: the Mobile app invoice from the fixtures.
const [rupees] = invoiceRowsSchema.parse([inrInvoiceRow]);

/** What the migration leaves behind: one line of Qty 1 and 1 hour, the old amount as its rate (in cents). */
const [legacy] = invoiceRowsSchema.parse([
  {
    ...invoiceRows[0],
    lineItems: [
      {
        ...invoiceRows[0].lineItems[0],
        description: 'October retainer',
        quantity: 1,
        rateCents: 3_600_000,
        amountCents: 3_600_000,
      },
    ],
  },
]);

const onOpenChange = vi.fn();

/** What the service answers a save with; the dialog never reads it. */
const saved = {
  data: { statusCode: 200, message: 'saved', data: {}, meta: null },
};

const failure = (status: number) =>
  new AxiosError('failed', 'ERR_BAD_REQUEST', undefined, null, {
    status,
    data: {},
    statusText: String(status),
    headers: {},
    config: {} as never,
  });

const CHANGED_ELSEWHERE =
  'This changed elsewhere, so it cannot be saved. Close this dialog and go back to Projects.';

const DRAFT_PATH = '/projects/1/invoice-draft';
const NEXT_PATH = '/projects/1/next-invoice-number';
// Every project answers alike: the picker tests move between projects.
const DRAFT_ROUTE = /^\/projects\/\d+\/invoice-draft$/;
const NEXT_ROUTE = /^\/projects\/\d+\/next-invoice-number$/;

/** The owner's sample: 3 Fullstack Developers and 1 Project Lead for 160 hours each. */
const SAMPLE_DRAFT = draftEnvelope({
  ...draftBody,
  lineItems: [
    {
      description: 'Fullstack Developer',
      headcount: 3,
      quantity: 160,
      rateCents: 2700,
    },
    {
      description: 'Project Lead',
      headcount: 1,
      quantity: 160,
      rateCents: 5400,
    },
  ],
});

interface Served {
  draft?: unknown;
  /** A project's own draft, by its id; every other project answers `draft`. */
  drafts?: Record<number, unknown>;
  /** What the next-number route answers for an issue date; null answers a project with no key. */
  next?: (issueDate: string) => string | null;
}

/** The projects the service answers GET /projects with, and the cache starts with: see `servedProjects`. */
let served: unknown[] = projectRows;

const serve = ({ draft, drafts, next }: Served = {}) =>
  vi.mocked(coreApi.get).mockImplementation((async (
    path: string,
    config?: { params?: { issueDate?: string } }
  ) => {
    if (path === '/projects') return { data: projectsEnvelope(served) };
    if (DRAFT_ROUTE.test(path)) {
      const id = Number(path.split('/')[2]);
      return { data: drafts?.[id] ?? draft ?? draftEnvelope() };
    }
    if (NEXT_ROUTE.test(path)) {
      const issueDate = config?.params?.issueDate ?? '';
      return {
        data: nextNumberEnvelope(next ? next(issueDate) : 'OCTA/26-27/WEB/008'),
      };
    }
    throw new Error(`unexpected GET ${path}`);
  }) as never);

const serveDraft = (draft: unknown = draftEnvelope()) => serve({ draft });

const calls = (path: string) =>
  vi.mocked(coreApi.get).mock.calls.filter(([called]) => called === path);

interface DialogProps {
  invoice?: InvoiceRow;
  /** Adding from this invoice: the form opens prefilled with a copy of it. */
  duplicateOf?: InvoiceRow;
  /** What every project in the list bills by: a retainer unless said. */
  billingType?: 'retainer' | 'fixed_cost' | null;
  /** The key every project in the list has: none unless said. */
  projectKey?: string;
  /** The discount every project in the list has: none unless said. */
  projectDiscountPercent?: number;
  /** The projects served in place of the fixtures dressed with the three options above. */
  projects?: unknown[];
  /** The project to start on when adding: project 1 unless said, and none for null. */
  startOn?: number | null;
}

/** The fixture projects, all billing by one type and sharing one key and discount, as the old props described. */
const servedProjects = ({
  billingType = 'retainer',
  projectKey,
  projectDiscountPercent,
  projects,
}: DialogProps = {}) =>
  projects ??
  projectRows.map((row) => ({
    ...row,
    billingType,
    key: projectKey ?? '',
    discountPercent: projectDiscountPercent ?? 0,
  }));

/** Opens the dialog with the project list already in the cache, as it is on a page that has loaded it. */
function openDialog(props: DialogProps = {}) {
  served = servedProjects(props);
  const { invoice, duplicateOf, startOn = 1 } = props;
  return renderWithProviders(
    <InvoiceFormDialog
      open
      onOpenChange={onOpenChange}
      projectId={startOn ?? undefined}
      invoice={invoice}
      duplicateOf={duplicateOf}
    />,
    {
      prime: (client) =>
        client.setQueryData(PROJECT_LIST, projectRowsSchema.parse(served)),
    }
  );
}

const line = (n: number) => screen.getByRole('group', { name: `Line ${n}` });

/** Types a date into a date input in one go, the way picking it does. */
async function pickDate(label: string, value: string) {
  const input = screen.getByLabelText(label);
  await userEvent.clear(input);
  await userEvent.type(input, value);
}

beforeEach(() => {
  served = servedProjects();
  serve();
});

afterEach(() => {
  vi.resetAllMocks();
});

describe('InvoiceFormDialog: size', () => {
  it('is the wide dialog', async () => {
    openDialog();
    await screen.findByRole('group', { name: 'Line 1' });

    expect(screen.getByRole('dialog', { name: 'New invoice' })).toHaveClass(
      'max-w-6xl'
    );
  });
});

const INR_DRAFT = draftEnvelope(draftInrBody);

describe('InvoiceFormDialog: the header', () => {
  it('is four lines: the project; number and description; the dates and billing period; discount and tax rate', async () => {
    openDialog();
    await screen.findByRole('group', { name: 'Line 1' });

    const row = (label: string) =>
      screen.getByLabelText(label).closest('[data-slot="field"]')
        ?.parentElement;
    expect(row('Number')).toBe(row('Description'));
    for (const label of [
      'Due date',
      'Billing period start',
      'Billing period end',
    ])
      expect(row('Issue date')).toBe(row(label));
    expect(row('Discount (%)')).toBe(row('Tax rate (%)'));
    expect(
      new Set([
        row('Project'),
        row('Number'),
        row('Issue date'),
        row('Discount (%)'),
      ]).size
    ).toBe(4);
  });

  it('reads, and tabs, in that order, the lines after it', async () => {
    openDialog();
    await screen.findByRole('group', { name: 'Line 1' });

    const order = [
      'Project',
      'Number',
      'Description',
      'Issue date',
      'Due date',
      'Billing period start',
      'Billing period end',
      'Discount (%)',
      'Tax rate (%)',
    ].map((label) => screen.getByLabelText(label));
    order.slice(1).forEach((input, i) => {
      expect(
        order[i].compareDocumentPosition(input) &
          Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    });
    expect(
      order[order.length - 1].compareDocumentPosition(
        screen.getByRole('heading', { name: 'Lines' })
      ) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });
});

describe('InvoiceFormDialog: the project picker', () => {
  const picker = () => screen.findByLabelText('Project');
  const errorOf = (id: string) => document.getElementById(`${id}-error`);

  it('starts on the project the form was opened from and lists every project by name', async () => {
    openDialog({ projects: projectRows });

    const select = await picker();

    expect(select).toBeEnabled();
    expect(select).toHaveValue('1');
    expect(
      within(select)
        .getAllByRole('option')
        .map((option) => option.textContent)
    ).toEqual(['Choose a project', 'Legacy portal', 'Mobile app', 'Website']);
  });

  it('shows the invoice’s own project, disabled, when editing', async () => {
    openDialog({ projects: projectRows, invoice: paid });

    const select = await picker();

    expect(select).toBeDisabled();
    expect(select).toHaveDisplayValue('Website');
    expect(
      within(select).queryByRole('option', { name: 'Choose a project' })
    ).not.toBeInTheDocument();
  });

  it('names a project that is no longer in the list as unknown, when editing', async () => {
    openDialog({ projects: [projectRows[1]], invoice: paid });

    expect(await picker()).toHaveDisplayValue('Unknown project');
  });

  it('tells projects with the same name apart by their client, and only those', async () => {
    openDialog({
      projects: [
        {
          ...projectRows[0],
          id: 1,
          name: 'Website',
          clientId: 1,
          client: { id: 1, name: 'Acme' },
        },
        {
          ...projectRows[2],
          id: 6,
          name: 'Website',
          clientId: 2,
          client: { id: 2, name: 'Globex' },
        },
        projectRows[1],
      ],
    });

    const select = await picker();

    expect(
      within(select)
        .getAllByRole('option')
        .map((option) => option.textContent)
    ).toEqual([
      'Choose a project',
      'Mobile app',
      'Website — Acme',
      'Website — Globex',
    ]);
    expect(select).toHaveDisplayValue('Website — Acme');
  });

  it('starts empty from the Invoices page, and Save says to choose a project and posts nothing', async () => {
    const user = userEvent.setup();
    openDialog({ projects: projectRows, startOn: null });
    const select = await picker();
    expect(select).toHaveDisplayValue('Choose a project');
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();

    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(errorOf('invoice-project')).toHaveTextContent('Choose a project')
    );
    expect(coreApi.post).not.toHaveBeenCalled();
  });

  it('bills hours on a retainer project and units on any other, following the choice', async () => {
    const user = userEvent.setup();
    openDialog({ projects: projectRows, startOn: null });

    await user.selectOptions(await picker(), 'Website');
    expect(await screen.findByText('Hours')).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Project'), 'Mobile app');
    expect(await screen.findByText('Units')).toBeInTheDocument();
    expect(screen.queryByText('Hours')).not.toBeInTheDocument();
  });

  it('asks for a number only when the chosen project has no key, following the choice', async () => {
    const user = userEvent.setup();
    openDialog({ projects: projectRows, startOn: null });

    await user.selectOptions(await picker(), 'Mobile app');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(errorOf('invoice-number')).toHaveTextContent('Number is required')
    );

    await user.selectOptions(screen.getByLabelText('Project'), 'Website');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(errorOf('invoice-number')).toBeNull());
    expect(errorOf('invoice-issue-date')).toHaveTextContent(
      'Issue date is required'
    );
  });

  it('offers the next number only for a project with a key, following the choice', async () => {
    const user = userEvent.setup();
    openDialog({ projects: projectRows, startOn: null });
    await pickDate('Issue date', '2026-10-01');

    await user.selectOptions(await picker(), 'Website');
    await waitFor(() =>
      expect(screen.getByLabelText('Number')).toHaveAttribute(
        'placeholder',
        'Next: OCTA/26-27/WEB/008'
      )
    );

    await user.selectOptions(screen.getByLabelText('Project'), 'Mobile app');
    await waitFor(() =>
      expect(screen.getByLabelText('Number')).not.toHaveAttribute('placeholder')
    );
  });

  it('blocks Save, with the no-rate message, for a project whose country has no rate', async () => {
    const user = userEvent.setup();
    serve({ draft: draftEnvelope({ ...draftInrBody, exchangeRate: null }) });
    openDialog({ projects: projectRows, startOn: null });

    await user.selectOptions(await picker(), 'Website');

    expect(await screen.findByText(NO_RATE_SENTENCE)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('says it is loading the projects until the list is there', async () => {
    renderWithProviders(
      <InvoiceFormDialog open onOpenChange={onOpenChange} projectId={1} />
    );

    expect(screen.getByRole('status')).toHaveTextContent('Loading projects…');

    await picker();
    expect(screen.queryByText('Loading projects…')).not.toBeInTheDocument();
  });

  it('says it could not load the projects, and tries again', async () => {
    const user = userEvent.setup();
    vi.mocked(coreApi.get).mockRejectedValue(failure(500));
    renderWithProviders(
      <InvoiceFormDialog open onOpenChange={onOpenChange} projectId={1} />
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not load the projects.'
    );

    serve();
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await picker()).toBeInTheDocument();
  });
});

describe('InvoiceFormDialog: adding to a retainer project', () => {
  it('builds the lines from the draft and saves them with the header', async () => {
    vi.mocked(coreApi.post).mockResolvedValue(saved);
    const user = userEvent.setup();
    openDialog();
    expect(
      screen.getByRole('dialog', { name: 'New invoice' })
    ).toBeInTheDocument();
    await screen.findByRole('group', { name: 'Line 1' });
    expect(screen.getByLabelText('Line 1 description')).toHaveValue(
      'Asha Rao — Mobile'
    );
    expect(screen.getByLabelText('Line 1 qty')).toHaveValue('1');
    expect(screen.getByLabelText('Line 1 hours')).toHaveValue('160');
    expect(screen.getByLabelText('Line 1 rate')).toHaveValue('150.00');
    expect(within(line(1)).getByText('$24,000.00')).toBeInTheDocument();
    expect(screen.getByLabelText('Line 2 description')).toHaveValue(
      'Ben Cho — Web'
    );
    expect(within(line(2)).getByText('$12,000.00')).toBeInTheDocument();
    expect(screen.getByText('Total $36,000.00')).toBeInTheDocument();
    expect(
      screen.getByText('Retainer lines are 160 hours a month.')
    ).toBeInTheDocument();

    await user.type(screen.getByLabelText('Number'), 'INV-9');
    await user.type(screen.getByLabelText('Issue date'), '2026-10-01');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.post).toHaveBeenCalledTimes(1);
    expect(coreApi.post).toHaveBeenCalledWith('/invoices', {
      projectId: 1,
      number: 'INV-9',
      description: null,
      issueDate: '2026-10-01',
      dueDate: '2027-01-01',
      paidDate: null,
      periodStart: null,
      periodEnd: null,
      discountPercent: 0,
      taxRate: 0,
      ...noPayment,
      lineItems: [
        {
          description: 'Asha Rao — Mobile',
          headcount: 1,
          quantity: 160,
          rateCents: 15000,
        },
        {
          description: 'Ben Cho — Web',
          headcount: 1,
          quantity: 160,
          rateCents: 7500,
        },
      ],
    });
  });

  it('reproduces the owner’s sample from the draft: Qty x Hours x Rate', async () => {
    serveDraft(SAMPLE_DRAFT);
    openDialog();
    await screen.findByRole('group', { name: 'Line 1' });

    expect(screen.getByLabelText('Line 1 qty')).toHaveValue('3');
    expect(screen.getByLabelText('Line 1 hours')).toHaveValue('160');
    expect(screen.getByLabelText('Line 1 rate')).toHaveValue('27.00');
    expect(within(line(1)).getByText('$12,960.00')).toBeInTheDocument();
    expect(within(line(2)).getByText('$8,640.00')).toBeInTheDocument();
    expect(screen.getByText('Total $21,600.00')).toBeInTheDocument();
  });

  it('names the columns and each line’s amount, so a pre-filled line says which number is which', async () => {
    openDialog();
    await screen.findByRole('group', { name: 'Line 1' });

    expect(screen.getByText('Qty')).toBeInTheDocument();
    expect(screen.getByText('Hours')).toBeInTheDocument();
    expect(screen.getByText('Rate')).toBeInTheDocument();
    expect(screen.getByText('Amount')).toBeInTheDocument();
    expect(screen.getAllByText('Description')).toHaveLength(2); // the invoice's own field, and the column
    expect(within(line(1)).getByText('Line 1 amount')).toBeInTheDocument();
    expect(within(line(2)).getByText('Line 2 amount')).toBeInTheDocument();
  });

  it('lets a line be edited, added and removed before saving, a new line starting at Qty 1', async () => {
    vi.mocked(coreApi.post).mockResolvedValue(saved);
    const user = userEvent.setup();
    openDialog();
    await screen.findByRole('group', { name: 'Line 1' });
    await user.clear(screen.getByLabelText('Line 1 hours'));
    await user.type(screen.getByLabelText('Line 1 hours'), '80');
    expect(within(line(1)).getByText('$12,000.00')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Remove line 2' }));
    expect(
      screen.queryByRole('group', { name: 'Line 2' })
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add line' }));
    expect(screen.getByLabelText('Line 2 qty')).toHaveValue('1');
    await user.type(screen.getByLabelText('Line 2 description'), 'Hosting');
    await user.type(screen.getByLabelText('Line 2 hours'), '1');
    await user.type(screen.getByLabelText('Line 2 rate'), '300');
    expect(screen.getByText('Total $12,300.00')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Number'), 'INV-9');
    await user.type(screen.getByLabelText('Issue date'), '2026-10-01');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.post).toHaveBeenCalledWith(
      '/invoices',
      expect.objectContaining({
        lineItems: [
          {
            description: 'Asha Rao — Mobile',
            headcount: 1,
            quantity: 80,
            rateCents: 15000,
          },
          {
            description: 'Hosting',
            headcount: 1,
            quantity: 1,
            rateCents: 30000,
          },
        ],
      })
    );
  });

  it('cannot remove the last line', async () => {
    const user = userEvent.setup();
    openDialog();
    await screen.findByRole('group', { name: 'Line 2' });
    await user.click(screen.getByRole('button', { name: 'Remove line 2' }));
    expect(
      screen.getByRole('button', { name: 'Remove line 1' })
    ).toBeDisabled();
  });

  it('says Building lines… until the draft settles, and keeps what was typed in the header', async () => {
    let release: () => void = () => undefined;
    vi.mocked(coreApi.get).mockReturnValue(
      new Promise((resolve) => {
        release = () => resolve({ data: draftEnvelope() });
      }) as never
    );
    const user = userEvent.setup();
    openDialog();
    await user.type(screen.getByLabelText('Number'), 'INV-7');
    expect(screen.getByRole('status')).toHaveTextContent('Building lines…');
    expect(
      screen.queryByRole('group', { name: 'Line 1' })
    ).not.toBeInTheDocument();
    act(() => release());
    await screen.findByRole('group', { name: 'Line 1' });
    expect(screen.getByLabelText('Number')).toHaveValue('INV-7');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('shows a retry and one blank line when the draft cannot be built, and uses the retry’s lines', async () => {
    vi.mocked(coreApi.get).mockRejectedValue(failure(500));
    const user = userEvent.setup();
    openDialog();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not build the lines.'
    );
    expect(screen.getByLabelText('Line 1 description')).toHaveValue('');
    serveDraft();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() =>
      expect(screen.getByLabelText('Line 1 description')).toHaveValue(
        'Asha Rao — Mobile'
      )
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows a fresh draft each time the dialog is opened', async () => {
    function Harness() {
      const [open, setOpen] = useState(true);
      return (
        <>
          <button onClick={() => setOpen(true)}>Open it</button>
          <InvoiceFormDialog open={open} onOpenChange={setOpen} projectId={1} />
        </>
      );
    }
    const user = userEvent.setup();
    renderWithProviders(<Harness />);
    expect(
      await screen.findByDisplayValue('Asha Rao — Mobile')
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );

    serveDraft(
      draftEnvelope({
        ...draftBody,
        lineItems: [
          {
            description: 'Cara Diaz — Web',
            headcount: 1,
            quantity: 160,
            rateCents: 9000,
          },
        ],
      })
    );
    await user.click(screen.getByRole('button', { name: 'Open it' }));

    expect(
      await screen.findByDisplayValue('Cara Diaz — Web')
    ).toBeInTheDocument();
    expect(
      screen.queryByDisplayValue('Asha Rao — Mobile')
    ).not.toBeInTheDocument();
    expect(calls(DRAFT_PATH)).toHaveLength(2);
  });

  it('asks for a number and an issue date, and sends nothing', async () => {
    const user = userEvent.setup();
    openDialog();
    await screen.findByRole('group', { name: 'Line 1' });
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Number is required')).toBeInTheDocument();
    expect(screen.getByText('Issue date is required')).toBeInTheDocument();
    expect(coreApi.post).not.toHaveBeenCalled();
  });

  it('sends one request however often Save is clicked while it is saving', async () => {
    let release: () => void = () => undefined;
    vi.mocked(coreApi.post).mockReturnValue(
      new Promise((resolve) => {
        release = () => resolve(saved);
      }) as never
    );
    const user = userEvent.setup();
    openDialog();
    await screen.findByRole('group', { name: 'Line 1' });
    await user.type(screen.getByLabelText('Number'), 'INV-9');
    await user.type(screen.getByLabelText('Issue date'), '2026-10-01');
    const save = screen.getByRole('button', { name: 'Save' });
    await user.click(save);
    await waitFor(() => expect(save).toBeDisabled());
    await user.click(save);
    act(() => release());
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.post).toHaveBeenCalledTimes(1);
  });
});

describe('InvoiceFormDialog: line validation', () => {
  async function fillLine(fields: {
    qty?: string;
    hours: string;
    rate: string;
  }) {
    const user = userEvent.setup();
    // The draft is requested when the dialog mounts, so the mock must be in place before it opens.
    serveDraft(draftEnvelope({ ...draftBody, lineItems: [] }));
    openDialog({ billingType: 'fixed_cost' });
    await screen.findByRole('group', { name: 'Line 1' });
    await user.type(screen.getByLabelText('Number'), 'INV-9');
    await user.type(screen.getByLabelText('Issue date'), '2026-10-01');
    await user.type(screen.getByLabelText('Line 1 description'), 'Milestone');
    if (fields.qty !== undefined) {
      await user.clear(screen.getByLabelText('Line 1 qty'));
      if (fields.qty)
        await user.type(screen.getByLabelText('Line 1 qty'), fields.qty);
    }
    if (fields.hours)
      await user.type(screen.getByLabelText('Line 1 units'), fields.hours);
    if (fields.rate)
      await user.type(screen.getByLabelText('Line 1 rate'), fields.rate);
    await user.click(screen.getByRole('button', { name: 'Save' }));
  }

  it.each(['12.505', '$85', '1,200'])(
    'says what is wrong with a rate of %s and sends nothing',
    async (rate) => {
      await fillLine({ hours: '1', rate });
      expect(
        await screen.findByText(
          'Enter an amount like 7.20, with no commas or signs'
        )
      ).toBeInTheDocument();
      expect(coreApi.post).not.toHaveBeenCalled();
    }
  );

  it('asks for hours and a rate on a line', async () => {
    await fillLine({ hours: '', rate: '' });
    expect(await screen.findByText('Quantity is required')).toBeInTheDocument();
    expect(screen.getByText('Rate is required')).toBeInTheDocument();
    expect(coreApi.post).not.toHaveBeenCalled();
  });

  it.each([
    ['', 'Qty is required'],
    ['0', 'Qty must be from 1 to 1,000'],
    ['1001', 'Qty must be from 1 to 1,000'],
    ['2.5', 'Enter a whole number, like 3'],
  ])('refuses a Qty of %j: %s', async (qty, message) => {
    await fillLine({ qty, hours: '10', rate: '5' });
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(coreApi.post).not.toHaveBeenCalled();
  });

  it('refuses a line whose Qty x hours x rate is past the cap the service holds', async () => {
    // 1,000 x 100 x $1,000.01 is 10,000,100,000 cents, a hundred cents over the cap.
    await fillLine({ qty: '1000', hours: '100', rate: '1000.01' });
    expect(
      await screen.findByText('This line is too large')
    ).toBeInTheDocument();
    expect(coreApi.post).not.toHaveBeenCalled();
  });

  it('links each line error to the field it belongs to', async () => {
    await fillLine({ hours: '', rate: '' });
    await screen.findByText('Quantity is required');

    for (const [field, message] of [
      ['units', 'Quantity is required'],
      ['rate', 'Rate is required'],
    ] as const) {
      const describedBy = screen
        .getByLabelText(`Line 1 ${field}`)
        .getAttribute('aria-describedby');
      expect(describedBy).toBeTruthy();
      expect(document.getElementById(describedBy as string)).toHaveTextContent(
        message
      );
    }
  });
});

describe('InvoiceFormDialog: adding to a fixed cost project', () => {
  it('says Units, never Hours, opens on one blank line, and sends the line typed by hand', async () => {
    vi.mocked(coreApi.post).mockResolvedValue(saved);
    serveDraft(draftEnvelope({ ...draftBody, lineItems: [] }));
    const user = userEvent.setup();
    openDialog({ billingType: 'fixed_cost' });
    await screen.findByRole('group', { name: 'Line 1' });
    expect(
      screen.queryByRole('group', { name: 'Line 2' })
    ).not.toBeInTheDocument();
    expect(screen.getByText('Units')).toBeInTheDocument();
    expect(screen.queryByText('Hours')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Line 1 description')).toHaveValue('');
    expect(screen.getByLabelText('Line 1 qty')).toHaveValue('1');
    expect(
      screen.queryByText('Retainer lines are 160 hours a month.')
    ).not.toBeInTheDocument();

    await user.type(screen.getByLabelText('Number'), 'INV-1');
    await user.type(screen.getByLabelText('Issue date'), '2026-10-01');
    await user.type(screen.getByLabelText('Line 1 description'), 'Milestone 1');
    await user.type(screen.getByLabelText('Line 1 units'), '1');
    await user.type(screen.getByLabelText('Line 1 rate'), '5000');
    expect(within(line(1)).getByText('$5,000.00')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.post).toHaveBeenCalledWith('/invoices', {
      projectId: 1,
      number: 'INV-1',
      description: null,
      issueDate: '2026-10-01',
      dueDate: '2027-01-01',
      paidDate: null,
      periodStart: null,
      periodEnd: null,
      discountPercent: 0,
      taxRate: 0,
      ...noPayment,
      lineItems: [
        {
          description: 'Milestone 1',
          headcount: 1,
          quantity: 1,
          rateCents: 500000,
        },
      ],
    });
  });

  it('takes a rate in dollars and cents, shows the line to the cent and sends it as cents', async () => {
    vi.mocked(coreApi.post).mockResolvedValue(saved);
    serveDraft(draftEnvelope({ ...draftBody, lineItems: [] }));
    const user = userEvent.setup();
    openDialog({ billingType: 'fixed_cost' });
    await screen.findByRole('group', { name: 'Line 1' });
    await user.type(screen.getByLabelText('Number'), 'INV-1');
    await user.type(screen.getByLabelText('Issue date'), '2026-10-01');
    await user.type(screen.getByLabelText('Line 1 description'), 'Support');
    await user.clear(screen.getByLabelText('Line 1 qty'));
    await user.type(screen.getByLabelText('Line 1 qty'), '3');
    await user.type(screen.getByLabelText('Line 1 units'), '160');
    await user.type(screen.getByLabelText('Line 1 rate'), '12.50');

    // 3 x 160 x $12.50.
    expect(within(line(1)).getByText('$6,000.00')).toBeInTheDocument();
    expect(screen.getByText('Total $6,000.00')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.post).toHaveBeenCalledWith(
      '/invoices',
      expect.objectContaining({
        lineItems: [
          {
            description: 'Support',
            headcount: 3,
            quantity: 160,
            rateCents: 1250,
          },
        ],
      })
    );
  });

  it('says Units too on a project from before billing types', async () => {
    serveDraft(draftEnvelope({ ...draftBody, lineItems: [] }));
    openDialog({ billingType: null });
    await screen.findByRole('group', { name: 'Line 1' });

    expect(screen.getByText('Units')).toBeInTheDocument();
  });
});

describe('InvoiceFormDialog: the due date', () => {
  it('fills to three months after the issue date, and follows it while the person has not typed one', async () => {
    openDialog();
    await screen.findByRole('group', { name: 'Line 1' });

    await pickDate('Issue date', '2026-10-01');
    expect(screen.getByLabelText('Due date')).toHaveValue('2027-01-01');

    await pickDate('Issue date', '2026-11-15');
    expect(screen.getByLabelText('Due date')).toHaveValue('2027-02-15');
  });

  it('clamps a month-end: 30 November is due 28 February', async () => {
    openDialog();
    await screen.findByRole('group', { name: 'Line 1' });

    await pickDate('Issue date', '2026-11-30');

    expect(screen.getByLabelText('Due date')).toHaveValue('2027-02-28');
  });

  it('never replaces a due date the person typed', async () => {
    openDialog();
    await screen.findByRole('group', { name: 'Line 1' });
    await pickDate('Issue date', '2026-10-01');

    await pickDate('Due date', '2026-12-24');
    await pickDate('Issue date', '2026-11-01');

    expect(screen.getByLabelText('Due date')).toHaveValue('2026-12-24');
  });

  it('fills again after the person clears it', async () => {
    openDialog();
    await screen.findByRole('group', { name: 'Line 1' });
    await pickDate('Issue date', '2026-10-01');
    await userEvent.clear(screen.getByLabelText('Due date'));

    await pickDate('Issue date', '2026-10-05');

    expect(screen.getByLabelText('Due date')).toHaveValue('2027-01-05');
  });

  it('keeps the due date already saved on an invoice when its issue date is changed', async () => {
    openDialog({ invoice: paid });
    expect(screen.getByLabelText('Due date')).toHaveValue('2026-10-31');

    await pickDate('Issue date', '2026-10-05');

    expect(screen.getByLabelText('Due date')).toHaveValue('2026-10-31');
  });

  it('does not invent a due date for an invoice that was saved without one just by opening it', async () => {
    openDialog({ invoice: unpaid });

    expect(screen.getByLabelText('Due date')).toHaveValue('');
    expect(screen.getByLabelText('Issue date')).toHaveValue('2026-11-01');
  });
});

describe('InvoiceFormDialog: the billing period', () => {
  it('fills the end to the last day of the start’s month, and follows the start while it is automatic', async () => {
    openDialog();
    await screen.findByRole('group', { name: 'Line 1' });

    await pickDate('Billing period start', '2026-09-15');
    expect(screen.getByLabelText('Billing period end')).toHaveValue(
      '2026-09-30'
    );

    await pickDate('Billing period start', '2026-02-03');
    expect(screen.getByLabelText('Billing period end')).toHaveValue(
      '2026-02-28'
    );
  });

  it('never replaces an end the person typed', async () => {
    openDialog();
    await screen.findByRole('group', { name: 'Line 1' });
    await pickDate('Billing period start', '2026-09-01');

    await pickDate('Billing period end', '2026-09-20');
    await pickDate('Billing period start', '2026-09-02');

    expect(screen.getByLabelText('Billing period end')).toHaveValue(
      '2026-09-20'
    );
  });

  it('opens on an invoice’s saved period and leaves its end alone when the start changes', async () => {
    openDialog({ invoice: paid });
    expect(screen.getByLabelText('Billing period start')).toHaveValue(
      '2026-09-01'
    );
    expect(screen.getByLabelText('Billing period end')).toHaveValue(
      '2026-09-30'
    );

    await pickDate('Billing period start', '2026-09-10');

    expect(screen.getByLabelText('Billing period end')).toHaveValue(
      '2026-09-30'
    );
  });

  it('sends the period, and null for both when there is none', async () => {
    vi.mocked(coreApi.post).mockResolvedValue(saved);
    const user = userEvent.setup();
    openDialog();
    await screen.findByRole('group', { name: 'Line 1' });
    await user.type(screen.getByLabelText('Number'), 'INV-9');
    await user.type(screen.getByLabelText('Issue date'), '2026-10-01');
    await pickDate('Billing period start', '2026-09-01');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.post).toHaveBeenCalledWith(
      '/invoices',
      expect.objectContaining({
        periodStart: '2026-09-01',
        periodEnd: '2026-09-30',
      })
    );
  });

  it('refuses a lone date and an end before the start, and sends nothing', async () => {
    const user = userEvent.setup();
    openDialog();
    await screen.findByRole('group', { name: 'Line 1' });
    await user.type(screen.getByLabelText('Number'), 'INV-9');
    await user.type(screen.getByLabelText('Issue date'), '2026-10-01');
    await pickDate('Billing period start', '2026-09-01');
    await userEvent.clear(screen.getByLabelText('Billing period end'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText('Give both dates, or neither')
    ).toBeInTheDocument();

    await pickDate('Billing period end', '2026-08-15');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText('The period must end on or after it starts')
    ).toBeInTheDocument();
    expect(coreApi.post).not.toHaveBeenCalled();
  });
});

describe('InvoiceFormDialog: the number', () => {
  it('is optional on a project with a key, says so, and shows the next number for the issue date', async () => {
    serve({
      next: (issueDate) =>
        issueDate >= '2027-04-01' ? 'OCTA/27-28/WEB/001' : 'OCTA/26-27/WEB/008',
    });
    openDialog({ projectKey: 'WEB' });
    await screen.findByRole('group', { name: 'Line 1' });
    expect(
      screen.getByText('Leave empty to use the next number.')
    ).toBeInTheDocument();
    expect(calls(NEXT_PATH)).toHaveLength(0);

    await pickDate('Issue date', '2026-10-01');
    expect(
      await screen.findByPlaceholderText('Next: OCTA/26-27/WEB/008')
    ).toBeInTheDocument();
    expect(calls(NEXT_PATH)[0][1]).toEqual({
      params: { issueDate: '2026-10-01' },
    });

    await pickDate('Issue date', '2027-04-01');
    expect(
      await screen.findByPlaceholderText('Next: OCTA/27-28/WEB/001')
    ).toBeInTheDocument();
  });

  it('is sent as null when left empty, so the server numbers it', async () => {
    vi.mocked(coreApi.post).mockResolvedValue(saved);
    const user = userEvent.setup();
    openDialog({ projectKey: 'WEB' });
    await screen.findByRole('group', { name: 'Line 1' });
    await user.type(screen.getByLabelText('Issue date'), '2026-10-01');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.post).toHaveBeenCalledWith(
      '/invoices',
      expect.objectContaining({ number: null })
    );
  });

  it('is sent as typed when the person types one', async () => {
    vi.mocked(coreApi.post).mockResolvedValue(saved);
    const user = userEvent.setup();
    openDialog({ projectKey: 'WEB' });
    await screen.findByRole('group', { name: 'Line 1' });
    await user.type(screen.getByLabelText('Number'), 'OCTA/26-27/WEB/042');
    await user.type(screen.getByLabelText('Issue date'), '2026-10-01');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.post).toHaveBeenCalledWith(
      '/invoices',
      expect.objectContaining({ number: 'OCTA/26-27/WEB/042' })
    );
  });

  it('shows no placeholder when the project has no number to offer', async () => {
    serve({ next: () => null });
    openDialog({ projectKey: 'WEB' });
    await screen.findByRole('group', { name: 'Line 1' });
    await pickDate('Issue date', '2026-10-01');
    await waitFor(() => expect(calls(NEXT_PATH)).toHaveLength(1));

    expect(screen.getByLabelText('Number')).not.toHaveAttribute('placeholder');
  });

  it('is required on a project with no key, with no hint and no request for a next number', async () => {
    const user = userEvent.setup();
    openDialog();
    await screen.findByRole('group', { name: 'Line 1' });
    await user.type(screen.getByLabelText('Issue date'), '2026-10-01');
    expect(
      screen.queryByText('Leave empty to use the next number.')
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Number is required')).toBeInTheDocument();
    expect(calls(NEXT_PATH)).toHaveLength(0);
    expect(coreApi.post).not.toHaveBeenCalled();
  });

  it('is always required when editing, even on a project with a key', async () => {
    const user = userEvent.setup();
    openDialog({ invoice: paid, projectKey: 'WEB' });
    await user.clear(screen.getByLabelText('Number'));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Number is required')).toBeInTheDocument();
    expect(coreApi.patch).not.toHaveBeenCalled();
    expect(calls(NEXT_PATH)).toHaveLength(0);
  });
});

describe('InvoiceFormDialog: editing', () => {
  it('opens on the invoice and its lines, asks for no draft, and sends the whole set with PATCH', async () => {
    vi.mocked(coreApi.patch).mockResolvedValue(saved);
    const user = userEvent.setup();
    openDialog({ invoice: paid });
    expect(
      screen.getByRole('dialog', { name: 'Edit invoice' })
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Number')).toHaveValue('INV-001');
    expect(
      screen.getByRole('checkbox', { name: 'Mark as paid' })
    ).toBeChecked();
    expect(screen.getByLabelText('Date paid')).toHaveValue('2026-10-12');
    expect(screen.getByLabelText('Line 1 description')).toHaveValue(
      'Asha Rao — Mobile'
    );
    expect(screen.getByLabelText('Line 2 rate')).toHaveValue('75.00');
    expect(screen.getByText('Total $36,000.00')).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: 'Mark as paid' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.post).not.toHaveBeenCalled();
    expect(coreApi.patch).toHaveBeenCalledWith('/invoices/1', {
      number: 'INV-001',
      description: 'October retainer',
      issueDate: '2026-10-01',
      dueDate: '2026-10-31',
      paidDate: null,
      periodStart: '2026-09-01',
      periodEnd: '2026-09-30',
      discountPercent: 0,
      taxRate: 0,
      ...noPayment,
      lineItems: [
        {
          description: 'Asha Rao — Mobile',
          headcount: 1,
          quantity: 160,
          rateCents: 15000,
        },
        {
          description: 'Ben Cho — Web',
          headcount: 1,
          quantity: 160,
          rateCents: 7500,
        },
      ],
    });
    expect(calls(DRAFT_PATH)).toHaveLength(0);
  });

  it('keeps the single line, and the amount, of an invoice that came from the migration', async () => {
    vi.mocked(coreApi.patch).mockResolvedValue(saved);
    const user = userEvent.setup();
    openDialog({ invoice: legacy });
    expect(screen.getByLabelText('Line 1 qty')).toHaveValue('1');
    expect(screen.getByLabelText('Line 1 hours')).toHaveValue('1');
    expect(screen.getByLabelText('Line 1 rate')).toHaveValue('36000.00');
    expect(screen.getByText('Total $36,000.00')).toBeInTheDocument();
    await user.clear(screen.getByLabelText('Description'));
    await user.type(screen.getByLabelText('Description'), 'Edited');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.patch).toHaveBeenCalledWith('/invoices/1', {
      number: 'INV-001',
      description: 'Edited',
      issueDate: '2026-10-01',
      dueDate: '2026-10-31',
      paidDate: '2026-10-12',
      periodStart: '2026-09-01',
      periodEnd: '2026-09-30',
      discountPercent: 0,
      taxRate: 0,
      ...noPayment,
      lineItems: [
        {
          description: 'October retainer',
          headcount: 1,
          quantity: 1,
          rateCents: 3_600_000,
        },
      ],
    });
  });

  it('saves an invoice that has no period with null for both', async () => {
    vi.mocked(coreApi.patch).mockResolvedValue(saved);
    const user = userEvent.setup();
    openDialog({ invoice: unpaid });
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.patch).toHaveBeenCalledWith(
      '/invoices/2',
      expect.objectContaining({
        periodStart: null,
        periodEnd: null,
        dueDate: null,
      })
    );
  });
});

describe('InvoiceFormDialog: failures', () => {
  async function submitFilledForm(invoice?: InvoiceRow) {
    const user = userEvent.setup();
    openDialog({ invoice });
    if (!invoice) {
      await screen.findByRole('group', { name: 'Line 1' });
      await user.type(screen.getByLabelText('Number'), 'INV-9');
      await user.type(screen.getByLabelText('Issue date'), '2026-10-01');
    }
    await user.click(screen.getByRole('button', { name: 'Save' }));
  }

  it('says so, and stays open, when an add fails for any other reason', async () => {
    vi.mocked(coreApi.post).mockRejectedValue(failure(500));
    await submitFilledForm();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'That did not save. Try again.'
    );
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });

  it('does not offer a retry that cannot work when the project was removed elsewhere (409 on add)', async () => {
    vi.mocked(coreApi.post).mockRejectedValue(failure(409));
    await submitFilledForm();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      CHANGED_ELSEWHERE
    );
  });

  it('does not offer a retry that cannot work when the invoice was removed elsewhere (404 on edit)', async () => {
    vi.mocked(coreApi.patch).mockRejectedValue(failure(404));
    await submitFilledForm(paid);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      CHANGED_ELSEWHERE
    );
  });

  it.each([
    ['a 404 on add', 'post', undefined, 404],
    ['a 409 on edit', 'patch', paid, 409],
  ] as const)(
    'still offers a retry for %s',
    async (_label, method, invoice, status) => {
      vi.mocked(coreApi[method]).mockRejectedValue(failure(status));
      await submitFilledForm(invoice);
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'That did not save. Try again.'
      );
    }
  );
});

describe('InvoiceFormDialog: the discount', () => {
  const discountField = () => screen.getByLabelText('Discount (%)');

  async function openOnLines(props: DialogProps = {}) {
    const view = openDialog(props);
    await screen.findByRole('group', { name: 'Line 1' });
    return view;
  }

  async function fillHeader(user: ReturnType<typeof userEvent.setup>) {
    await user.type(screen.getByLabelText('Number'), 'INV-9');
    await user.type(screen.getByLabelText('Issue date'), '2026-10-01');
  }

  it('starts from the project’s discount, and says it can be changed for this invoice only', async () => {
    await openOnLines({ projectDiscountPercent: 10 });

    expect(discountField()).toHaveValue('10');
    expect(
      screen.getByText(
        'Starts from the project’s discount. Change it for this invoice only.'
      )
    ).toBeInTheDocument();
  });

  it.each([
    [7.5, '7.5'],
    [12.25, '12.25'],
    [0, '0'],
    [undefined, '0'],
  ])(
    'starts at the project’s %s as %j',
    async (projectDiscountPercent, shown) => {
      await openOnLines({ projectDiscountPercent });

      expect(discountField()).toHaveValue(shown);
    }
  );

  it('shows the subtotal, the discount and the total, and follows the discount as it is changed', async () => {
    const user = userEvent.setup();
    await openOnLines({ projectDiscountPercent: 10 });

    expect(screen.getByText('Subtotal $36,000.00')).toBeInTheDocument();
    expect(screen.getByText('Discount (10%) -$3,600.00')).toBeInTheDocument();
    expect(screen.getByText('Total $32,400.00')).toBeInTheDocument();

    await user.clear(discountField());
    await user.type(discountField(), '7.5');
    expect(screen.getByText('Discount (7.5%) -$2,700.00')).toBeInTheDocument();
    expect(screen.getByText('Total $33,300.00')).toBeInTheDocument();

    await user.clear(discountField());
    await user.type(discountField(), '0');
    expect(screen.queryByText(/^Subtotal/)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Discount \(\d/)).not.toBeInTheDocument();
    expect(screen.getByText('Total $36,000.00')).toBeInTheDocument();
  });

  it('follows the lines too, flooring the discount to the cent the way the service does', async () => {
    const user = userEvent.setup();
    serveDraft(draftEnvelope({ ...draftBody, lineItems: [] }));
    await openOnLines({
      projectDiscountPercent: 7.5,
      billingType: 'fixed_cost',
    });
    await user.type(screen.getByLabelText('Line 1 description'), 'Build');
    await user.type(screen.getByLabelText('Line 1 units'), '1');
    await user.type(screen.getByLabelText('Line 1 rate'), '10.10');

    // 7.5% of 10.10 is 0.7575: 75 cents off, floored, and $9.35 to pay.
    expect(screen.getByText('Subtotal $10.10')).toBeInTheDocument();
    expect(screen.getByText('Discount (7.5%) -$0.75')).toBeInTheDocument();
    expect(screen.getByText('Total $9.35')).toBeInTheDocument();
  });

  it('shows only the total when there is no discount', async () => {
    await openOnLines({ projectDiscountPercent: 0 });

    expect(screen.getByText('Total $36,000.00')).toBeInTheDocument();
    expect(screen.queryByText(/^Subtotal/)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Discount \(\d/)).not.toBeInTheDocument();
  });

  it('sends the project’s discount with the new invoice', async () => {
    vi.mocked(coreApi.post).mockResolvedValue(saved);
    const user = userEvent.setup();
    await openOnLines({ projectDiscountPercent: 10 });
    await fillHeader(user);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));

    expect(coreApi.post).toHaveBeenCalledWith(
      '/invoices',
      expect.objectContaining({ projectId: 1, discountPercent: 10 })
    );
  });

  it('sends the figure typed for this invoice, whatever the project has', async () => {
    vi.mocked(coreApi.post).mockResolvedValue(saved);
    const user = userEvent.setup();
    await openOnLines({ projectDiscountPercent: 10 });
    await fillHeader(user);
    await user.clear(discountField());
    await user.type(discountField(), '12.25');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));

    expect(coreApi.post).toHaveBeenCalledWith(
      '/invoices',
      expect.objectContaining({ discountPercent: 12.25 })
    );
  });

  it.each([['0'], ['']])(
    'sends 0 when the discount is taken off with %j',
    async (typed) => {
      vi.mocked(coreApi.post).mockResolvedValue(saved);
      const user = userEvent.setup();
      await openOnLines({ projectDiscountPercent: 10 });
      await fillHeader(user);
      await user.clear(discountField());
      if (typed !== '') await user.type(discountField(), typed);
      await user.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));

      expect(coreApi.post).toHaveBeenCalledWith(
        '/invoices',
        expect.objectContaining({ discountPercent: 0 })
      );
    }
  );

  it.each([
    ['50.01', 'Discount must be from 0 to 50'],
    ['60', 'Discount must be from 0 to 50'],
    ['abc', 'Enter a percentage like 7.5'],
    ['1.234', 'Enter a percentage like 7.5'],
  ])('refuses %j with “%s” and sends nothing', async (typed, message) => {
    const user = userEvent.setup();
    await openOnLines({ projectDiscountPercent: 10 });
    await fillHeader(user);
    await user.clear(discountField());
    await user.type(discountField(), typed);
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(discountField()).toHaveAttribute('aria-invalid', 'true');
    expect(coreApi.post).not.toHaveBeenCalled();
  });

  it('shows no preview of a discount it refuses', async () => {
    const user = userEvent.setup();
    await openOnLines({ projectDiscountPercent: 10 });
    await user.clear(discountField());
    await user.type(discountField(), '60');

    expect(screen.queryByText(/^Discount \(\d/)).not.toBeInTheDocument();
    expect(screen.getByText('Total $36,000.00')).toBeInTheDocument();
  });

  it('opens an invoice on its own discount, not its project’s, and keeps it when saved', async () => {
    vi.mocked(coreApi.patch).mockResolvedValue(saved);
    const user = userEvent.setup();
    const [discounted] = invoiceRowsSchema.parse([
      {
        ...invoiceRows[0],
        subtotalCents: 3_600_000,
        discountPercent: 7.5,
        amountCents: 3_330_000,
      },
    ]);
    openDialog({ invoice: discounted, projectDiscountPercent: 10 });

    expect(discountField()).toHaveValue('7.5');
    expect(screen.getByText('Discount (7.5%) -$2,700.00')).toBeInTheDocument();
    expect(screen.getByText('Total $33,300.00')).toBeInTheDocument();
    expect(calls(DRAFT_PATH)).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.patch).toHaveBeenCalledWith(
      '/invoices/1',
      expect.objectContaining({ discountPercent: 7.5 })
    );
  });

  it('opens an undiscounted invoice at 0 even when its project has a discount now', () => {
    openDialog({ invoice: paid, projectDiscountPercent: 10 });

    expect(discountField()).toHaveValue('0');
    expect(screen.getByText('Total $36,000.00')).toBeInTheDocument();
  });
});

describe('InvoiceFormDialog: billed in rupees', () => {
  const taxField = () => screen.getByLabelText('Tax rate (%)');

  async function openOnRupeeLines(props: DialogProps = {}) {
    serveDraft(INR_DRAFT);
    const view = openDialog(props);
    await screen.findByRole('group', { name: 'Line 1' });
    return view;
  }

  async function fillHeader(user: ReturnType<typeof userEvent.setup>) {
    await user.type(screen.getByLabelText('Number'), 'INV-9');
    await user.type(screen.getByLabelText('Issue date'), '2026-10-01');
  }

  it('says what the invoice is billed in, from the draft: the currency, the rate and the tax', async () => {
    await openOnRupeeLines();

    expect(
      screen.getByText('Billed in INR · ₹88.25 per $1 · tax 18%')
    ).toBeInTheDocument();
  });

  it('types the rates in rupees: the column and a line under the lines name the currency, and the lines come from the draft', async () => {
    await openOnRupeeLines();

    expect(screen.getByText('Rate (INR)')).toBeInTheDocument();
    expect(screen.queryByText('Rate')).not.toBeInTheDocument();
    expect(
      screen.getByText('Rates and amounts are in INR (₹).')
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Line 1 rate')).toHaveValue('13237.50');
    expect(screen.getByLabelText('Line 2 rate')).toHaveValue('6618.75');
    // 160 hours at ₹13,237.50, and at ₹6,618.75, in rupees grouped the Indian way.
    expect(within(line(1)).getByText('₹21,18,000.00')).toBeInTheDocument();
    expect(within(line(2)).getByText('₹10,59,000.00')).toBeInTheDocument();
  });

  it('says the resources’ dollar rates were converted, at what rate, on a retainer only', async () => {
    await openOnRupeeLines();

    expect(
      screen.getByText(
        'The resources’ dollar rates are converted to INR at ₹88.25 per $1.'
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText('Retainer lines are 160 hours a month.')
    ).toBeInTheDocument();
  });

  it('does not say it for a fixed cost project, a dollar invoice or an invoice already saved', async () => {
    serveDraft(draftEnvelope({ ...draftInrBody, lineItems: [] }));
    const { unmount } = openDialog({ billingType: 'fixed_cost' });
    await screen.findByRole('group', { name: 'Line 1' });
    expect(
      screen.queryByText(/dollar rates are converted/)
    ).not.toBeInTheDocument();
    unmount();

    serveDraft();
    const dollarView = openDialog();
    await screen.findByRole('group', { name: 'Line 1' });
    expect(
      screen.queryByText(/dollar rates are converted/)
    ).not.toBeInTheDocument();
    dollarView.unmount();

    openDialog({ invoice: rupees });
    expect(
      screen.queryByText(/dollar rates are converted/)
    ).not.toBeInTheDocument();
  });

  it('starts the tax rate from the draft, and says it can be changed for this invoice only', async () => {
    await openOnRupeeLines();

    expect(taxField()).toHaveValue('18');
    expect(
      screen.getByText(
        'Starts from the billing country’s rate. Change it for this invoice only; 0 is no tax.'
      )
    ).toBeInTheDocument();
  });

  it('shows the subtotal, the tax, the total and the dollars it comes to, all worked out as the service does', async () => {
    await openOnRupeeLines();

    // ₹31,77,000.00; 18% of it is ₹5,71,860.00; ₹37,48,860.00 to pay; the ₹31,77,000.00 at 88.25 is $36,000.00.
    expect(screen.getByText('Subtotal ₹31,77,000.00')).toBeInTheDocument();
    expect(screen.queryByText(/^Discount \(\d/)).not.toBeInTheDocument();
    expect(screen.getByText('Tax (18%) ₹5,71,860.00')).toBeInTheDocument();
    expect(screen.getByText('Total ₹37,48,860.00')).toBeInTheDocument();
    expect(
      screen.getByText('About $36,000.00 in US dollars, before tax')
    ).toBeInTheDocument();
  });

  it('taxes what is left after the discount, flooring the discount and rounding the tax half up, and converts that', async () => {
    const user = userEvent.setup();
    await openOnRupeeLines();
    await user.clear(screen.getByLabelText('Discount (%)'));
    await user.type(screen.getByLabelText('Discount (%)'), '10');

    // ₹31,77,000.00 less 10% (₹3,17,700.00) is ₹28,59,300.00; 18% is ₹5,14,674.00; $32,400.00 at 88.25.
    expect(screen.getByText('Subtotal ₹31,77,000.00')).toBeInTheDocument();
    expect(
      screen.getByText('Discount (10%) -₹3,17,700.00')
    ).toBeInTheDocument();
    expect(screen.getByText('Tax (18%) ₹5,14,674.00')).toBeInTheDocument();
    expect(screen.getByText('Total ₹33,73,974.00')).toBeInTheDocument();
    expect(
      screen.getByText('About $32,400.00 in US dollars, before tax')
    ).toBeInTheDocument();
  });

  it('matches the service at a rounding edge: a discount floored, a tax rounded up, dollars rounded up', async () => {
    const user = userEvent.setup();
    serveDraft(draftEnvelope({ ...draftInrBody, lineItems: [] }));
    openDialog({ billingType: 'fixed_cost', projectDiscountPercent: 7.5 });
    await screen.findByRole('group', { name: 'Line 1' });
    await user.type(screen.getByLabelText('Line 1 description'), 'Build');
    await user.type(screen.getByLabelText('Line 1 units'), '1');
    await user.type(screen.getByLabelText('Line 1 rate'), '10.10');

    // 7.5% of ₹10.10 is 75.75 paise, floored to 75: ₹9.35. 18% of 935 paise is 168.3 paise, 168: ₹1.68. 935 paise is
    // 10.59 US cents at 88.25, and 11 when rounded.
    expect(screen.getByText('Subtotal ₹10.10')).toBeInTheDocument();
    expect(screen.getByText('Discount (7.5%) -₹0.75')).toBeInTheDocument();
    expect(screen.getByText('Tax (18%) ₹1.68')).toBeInTheDocument();
    expect(screen.getByText('Total ₹11.03')).toBeInTheDocument();
    expect(
      screen.getByText('About $0.11 in US dollars, before tax')
    ).toBeInTheDocument();
  });

  it('follows the tax rate as it is changed, and drops the tax line at 0', async () => {
    const user = userEvent.setup();
    await openOnRupeeLines();
    await user.clear(taxField());
    await user.type(taxField(), '7.25');

    // 7.25% of ₹31,77,000.00 is ₹2,30,332.50.
    expect(screen.getByText('Tax (7.25%) ₹2,30,332.50')).toBeInTheDocument();
    expect(screen.getByText('Total ₹34,07,332.50')).toBeInTheDocument();

    await user.clear(taxField());
    await user.type(taxField(), '0');
    expect(screen.queryByText(/^Tax \(/)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Subtotal/)).not.toBeInTheDocument();
    expect(screen.getByText('Total ₹31,77,000.00')).toBeInTheDocument();
    expect(
      screen.getByText('About $36,000.00 in US dollars, before tax')
    ).toBeInTheDocument();
  });

  it('shows no tax for text it refuses, and says what is wrong when Save is pressed', async () => {
    const user = userEvent.setup();
    await openOnRupeeLines();
    await fillHeader(user);
    await user.clear(taxField());
    await user.type(taxField(), '101');

    expect(screen.queryByText(/^Tax \(/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText('The tax rate cannot be more than 100')
    ).toBeInTheDocument();
    expect(taxField()).toHaveAttribute('aria-invalid', 'true');
    expect(coreApi.post).not.toHaveBeenCalled();
  });

  it.each([
    ['', 'Enter a tax rate, or 0 for none'],
    [
      'abc',
      'Enter a tax rate like 18 or 7.25, with no commas and at most two decimals',
    ],
    [
      '1.234',
      'Enter a tax rate like 18 or 7.25, with no commas and at most two decimals',
    ],
    ['100.01', 'The tax rate cannot be more than 100'],
  ])(
    'refuses a tax rate of %j with “%s” and sends nothing',
    async (typed, message) => {
      const user = userEvent.setup();
      await openOnRupeeLines();
      await fillHeader(user);
      await user.clear(taxField());
      if (typed !== '') await user.type(taxField(), typed);
      await user.click(screen.getByRole('button', { name: 'Save' }));

      expect(await screen.findByText(message)).toBeInTheDocument();
      expect(coreApi.post).not.toHaveBeenCalled();
    }
  );

  it('sends the draft’s rates in paise, and the tax rate, with the new invoice', async () => {
    vi.mocked(coreApi.post).mockResolvedValue(saved);
    const user = userEvent.setup();
    await openOnRupeeLines();
    await fillHeader(user);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));

    expect(coreApi.post).toHaveBeenCalledWith('/invoices', {
      projectId: 1,
      number: 'INV-9',
      description: null,
      issueDate: '2026-10-01',
      dueDate: '2027-01-01',
      paidDate: null,
      periodStart: null,
      periodEnd: null,
      discountPercent: 0,
      taxRate: 18,
      ...noPayment,
      lineItems: [
        {
          description: 'Asha Rao — Mobile',
          headcount: 1,
          quantity: 160,
          rateCents: 1_323_750,
        },
        {
          description: 'Ben Cho — Web',
          headcount: 1,
          quantity: 160,
          rateCents: 661_875,
        },
      ],
    });
  });

  it.each([
    ['0', 0],
    ['7.25', 7.25],
    ['100', 100],
  ])(
    'sends the tax rate typed for this invoice, %s as %f, whatever the country has',
    async (typed, rate) => {
      vi.mocked(coreApi.post).mockResolvedValue(saved);
      const user = userEvent.setup();
      await openOnRupeeLines();
      await fillHeader(user);
      await user.clear(taxField());
      await user.type(taxField(), typed);
      await user.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));

      expect(coreApi.post).toHaveBeenCalledWith(
        '/invoices',
        expect.objectContaining({ taxRate: rate })
      );
    }
  );

  it('takes a rate typed in rupees and sends it as paise', async () => {
    vi.mocked(coreApi.post).mockResolvedValue(saved);
    const user = userEvent.setup();
    serveDraft(draftEnvelope({ ...draftInrBody, lineItems: [] }));
    openDialog({ billingType: 'fixed_cost' });
    await screen.findByRole('group', { name: 'Line 1' });
    await fillHeader(user);
    await user.type(screen.getByLabelText('Line 1 description'), 'Support');
    await user.type(screen.getByLabelText('Line 1 units'), '10');
    await user.type(screen.getByLabelText('Line 1 rate'), '1500.50');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));

    expect(coreApi.post).toHaveBeenCalledWith(
      '/invoices',
      expect.objectContaining({
        lineItems: [
          {
            description: 'Support',
            headcount: 1,
            quantity: 10,
            rateCents: 150_050,
          },
        ],
      })
    );
  });

  it('fills the tax rate from the draft only if nothing was typed there while it loaded', async () => {
    let release: () => void = () => undefined;
    vi.mocked(coreApi.get).mockReturnValue(
      new Promise((resolve) => {
        release = () => resolve({ data: INR_DRAFT });
      }) as never
    );
    const user = userEvent.setup();
    openDialog();
    await user.type(taxField(), '5');
    act(() => release());
    await screen.findByRole('group', { name: 'Line 1' });

    expect(taxField()).toHaveValue('5');
    expect(
      screen.getByText('Billed in INR · ₹88.25 per $1 · tax 18%')
    ).toBeInTheDocument();
  });
});

describe('InvoiceFormDialog: billed in dollars', () => {
  it('says so, leaves out the rate and the dollar line, and keeps the rate column as it was', async () => {
    openDialog();
    await screen.findByRole('group', { name: 'Line 1' });

    expect(screen.getByText('Billed in USD')).toBeInTheDocument();
    expect(screen.getByText('Rate')).toBeInTheDocument();
    expect(screen.queryByText(/Rate \(/)).not.toBeInTheDocument();
    expect(
      screen.queryByText(/^Rates and amounts are in/)
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/in US dollars, before tax/)
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText('Tax rate (%)')).toHaveValue('0');
    expect(screen.getByText('Total $36,000.00')).toBeInTheDocument();
    expect(screen.queryByText(/^Tax \(/)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Subtotal/)).not.toBeInTheDocument();
  });

  it('taxes a dollar invoice too when the country has a tax rate, with no dollar line, the total in dollars', async () => {
    serveDraft(draftEnvelope({ ...draftBody, taxRate: 5 }));
    openDialog();
    await screen.findByRole('group', { name: 'Line 1' });

    expect(screen.getByText('Billed in USD · tax 5%')).toBeInTheDocument();
    expect(screen.getByText('Subtotal $36,000.00')).toBeInTheDocument();
    expect(screen.getByText('Tax (5%) $1,800.00')).toBeInTheDocument();
    expect(screen.getByText('Total $37,800.00')).toBeInTheDocument();
    expect(
      screen.queryByText(/in US dollars, before tax/)
    ).not.toBeInTheDocument();
  });

  it('sends a tax rate of 0 with the invoice, so the service does not guess', async () => {
    vi.mocked(coreApi.post).mockResolvedValue(saved);
    const user = userEvent.setup();
    openDialog();
    await screen.findByRole('group', { name: 'Line 1' });
    await user.type(screen.getByLabelText('Number'), 'INV-9');
    await user.type(screen.getByLabelText('Issue date'), '2026-10-01');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));

    expect(coreApi.post).toHaveBeenCalledWith(
      '/invoices',
      expect.objectContaining({ taxRate: 0 })
    );
  });
});

describe('InvoiceFormDialog: the tax rate field', () => {
  it('sits with the discount, after it, on the last line of the header', async () => {
    openDialog();
    await screen.findByRole('group', { name: 'Line 1' });

    const row = (label: string) =>
      screen.getByLabelText(label).closest('[data-slot="field"]')
        ?.parentElement;
    expect(row('Tax rate (%)')).toBe(row('Discount (%)'));
    expect(row('Tax rate (%)')).not.toBe(row('Due date'));
    const order = ['Discount (%)', 'Tax rate (%)'].map((label) =>
      screen.getByLabelText(label)
    );
    order.slice(1).forEach((input, i) => {
      expect(
        order[i].compareDocumentPosition(input) &
          Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    });
  });
});

describe('InvoiceFormDialog: a billing country with no rate', () => {
  const noRate = () => draftEnvelope({ ...draftInrBody, exchangeRate: null });

  it('says so, and will not create the invoice', async () => {
    const user = userEvent.setup();
    serveDraft(noRate());
    openDialog();
    await screen.findByRole('group', { name: 'Line 1' });

    expect(screen.getByRole('alert')).toHaveTextContent(
      'The billing country has no exchange rate yet, so no invoice can be created. Sync the rates on the Countries page, or choose another country.'
    );
    expect(
      screen.getByText('Billed in INR · no exchange rate yet · tax 18%')
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    await user.type(screen.getByLabelText('Number'), 'INV-9');
    await user.type(screen.getByLabelText('Issue date'), '2026-10-01');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(coreApi.post).not.toHaveBeenCalled();
  });

  it('does not make up a dollar figure for it', async () => {
    serveDraft(noRate());
    openDialog();
    await screen.findByRole('group', { name: 'Line 1' });

    expect(
      screen.queryByText(/in US dollars, before tax/)
    ).not.toBeInTheDocument();
  });
});

describe('InvoiceFormDialog: billing terms that could not be loaded', () => {
  it('will not save while the draft is loading', async () => {
    vi.mocked(coreApi.get).mockReturnValue(
      new Promise(() => undefined) as never
    );
    openDialog();

    expect(screen.getByRole('status')).toHaveTextContent('Building lines…');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(screen.queryByText(/^Billed in/)).not.toBeInTheDocument();
  });

  it('says the currency is not known when the draft fails, will not save, and shows no amounts it cannot name', async () => {
    const user = userEvent.setup();
    vi.mocked(coreApi.get).mockRejectedValue(failure(500));
    openDialog();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Could not build the lines.');
    expect(alert).toHaveTextContent(
      'The billing terms are unknown, so the invoice cannot be saved yet.'
    );
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(screen.queryByText(/^Billed in/)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Total/)).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('Line 1 hours'), '2');
    await user.type(screen.getByLabelText('Line 1 rate'), '5');
    expect(within(line(1)).queryByText(/\$/)).not.toBeInTheDocument();
    expect(within(line(1)).getByText('10.00')).toBeInTheDocument();
  });

  it('saves once Try again has brought the terms', async () => {
    vi.mocked(coreApi.post).mockResolvedValue(saved);
    const user = userEvent.setup();
    vi.mocked(coreApi.get).mockRejectedValue(failure(500));
    openDialog();
    await screen.findByRole('alert');
    serveDraft(INR_DRAFT);
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByText('Billed in INR · ₹88.25 per $1 · tax 18%');
    expect(screen.getByLabelText('Tax rate (%)')).toHaveValue('18');
    await user.type(screen.getByLabelText('Number'), 'INV-9');
    await user.type(screen.getByLabelText('Issue date'), '2026-10-01');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));

    expect(coreApi.post).toHaveBeenCalledWith(
      '/invoices',
      expect.objectContaining({ taxRate: 18 })
    );
  });
});

describe('InvoiceFormDialog: editing an invoice in rupees', () => {
  it('opens on the invoice’s own terms, not the project’s, and asks for no draft', async () => {
    openDialog({ invoice: rupees });

    expect(
      screen.getByText('Billed in INR · ₹88.25 per $1 · tax 18%')
    ).toBeInTheDocument();
    expect(screen.getByText('Rate (INR)')).toBeInTheDocument();
    expect(screen.getByLabelText('Line 1 rate')).toHaveValue('200000.00');
    expect(screen.getByLabelText('Tax rate (%)')).toHaveValue('18');
    expect(
      screen.getByText('Change it for this invoice only; 0 is no tax.')
    ).toBeInTheDocument();
    expect(calls(DRAFT_PATH)).toHaveLength(0);
  });

  it('shows the totals the service holds for it: the tax, the total and the dollars', () => {
    openDialog({ invoice: rupees });

    // ₹2,00,000.00 and 18% tax is ₹36,000.00; ₹2,36,000.00 to pay; the ₹2,00,000.00 is $2,266.29 at 88.25. These are
    // the taxCents, totalCents and amountUsdCents of the fixture, worked out here by the form's own rule.
    expect(screen.getByText('Subtotal ₹2,00,000.00')).toBeInTheDocument();
    expect(screen.getByText('Tax (18%) ₹36,000.00')).toBeInTheDocument();
    expect(screen.getByText('Total ₹2,36,000.00')).toBeInTheDocument();
    expect(
      screen.getByText('About $2,266.29 in US dollars, before tax')
    ).toBeInTheDocument();
    expect(inrInvoiceRow.taxCents).toBe(3_600_000);
    expect(inrInvoiceRow.totalCents).toBe(23_600_000);
    expect(inrInvoiceRow.amountUsdCents).toBe(226_629);
  });

  it('sends the whole set with PATCH, the amounts in paise and the tax rate', async () => {
    vi.mocked(coreApi.patch).mockResolvedValue(saved);
    const user = userEvent.setup();
    openDialog({ invoice: rupees });
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));

    expect(coreApi.post).not.toHaveBeenCalled();
    expect(coreApi.patch).toHaveBeenCalledWith('/invoices/3', {
      number: 'INV-003',
      description: 'Mobile app build',
      issueDate: '2026-10-05',
      dueDate: '2026-10-20',
      paidDate: null,
      periodStart: null,
      periodEnd: null,
      discountPercent: 0,
      taxRate: 18,
      ...noPayment,
      lineItems: [
        {
          description: 'Mobile app build',
          headcount: 1,
          quantity: 1,
          rateCents: 20_000_000,
        },
      ],
    });
  });

  it('changes the tax rate for this invoice, and the currency is not a field at all', async () => {
    vi.mocked(coreApi.patch).mockResolvedValue(saved);
    const user = userEvent.setup();
    openDialog({ invoice: rupees });
    await user.clear(screen.getByLabelText('Tax rate (%)'));
    await user.type(screen.getByLabelText('Tax rate (%)'), '12');
    expect(screen.getByText('Tax (12%) ₹24,000.00')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));

    const body = vi.mocked(coreApi.patch).mock.calls[0][1] as Record<
      string,
      unknown
    >;
    expect(body).toMatchObject({ taxRate: 12 });
    expect(body).not.toHaveProperty('currencyCode');
    expect(body).not.toHaveProperty('exchangeRate');
    expect(body).not.toHaveProperty('currencySymbol');
  });

  it('shows an invoice from before currencies exactly as it was: dollars, no tax', () => {
    openDialog({ invoice: paid });

    expect(screen.getByText('Billed in USD')).toBeInTheDocument();
    expect(screen.getByText('Rate')).toBeInTheDocument();
    expect(screen.getByLabelText('Tax rate (%)')).toHaveValue('0');
    expect(screen.getByText('Total $36,000.00')).toBeInTheDocument();
    expect(
      screen.queryByText(/in US dollars, before tax/)
    ).not.toBeInTheDocument();
  });
});

describe('InvoiceFormDialog: Mark as paid', () => {
  // Legacy portal bills in dollars, Website in rupees (see the fixtures).
  const DOLLARS = 3;
  const RUPEES = 1;
  const box = () => screen.getByRole('checkbox', { name: 'Mark as paid' });
  const errorOf = (id: string) => document.getElementById(`${id}-error`);

  /** What the service holds for an invoice paid in dollars, ₹83,000.50 reaching the bank. */
  const [recorded] = invoiceRowsSchema.parse([
    {
      ...invoiceRows[0],
      receivedPaise: 8_300_050,
      tdsPercent: null,
      receiptRate: 83.456789,
      transferFeePaise: 25_000,
      inwardGstPaise: 4_500,
    },
  ]);
  /** An invoice in rupees, paid with 10% TDS: ₹2,12,400.00 reached the bank. */
  const [recordedInr] = invoiceRowsSchema.parse([
    {
      ...inrInvoiceRow,
      paidDate: '2026-10-20',
      receivedPaise: 21_240_000,
      tdsPercent: 10,
    },
  ]);

  it('shows no payment field until the box is ticked, and no Paid date in the header', async () => {
    openDialog({ startOn: DOLLARS });
    await screen.findByRole('group', { name: 'Line 1' });

    expect(box()).not.toBeChecked();
    expect(screen.queryByLabelText('Paid date')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Date paid')).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText('Received amount (₹)')
    ).not.toBeInTheDocument();
  });

  it('comes last: after the lines and the total', async () => {
    openDialog({ startOn: DOLLARS });
    const total = await screen.findByText('Total $36,000.00');

    expect(
      total.compareDocumentPosition(box()) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it('fills Date paid with today when ticked', async () => {
    const user = userEvent.setup();
    openDialog({ startOn: DOLLARS });
    await screen.findByRole('group', { name: 'Line 1' });

    await user.click(box());

    expect(screen.getByLabelText('Date paid')).toHaveValue('2026-11-20');
  });

  it('asks a dollar invoice for the rate, the amount, the fees and the GST, in rupees', async () => {
    const user = userEvent.setup();
    openDialog({ startOn: DOLLARS });
    await screen.findByRole('group', { name: 'Line 1' });

    await user.click(box());

    for (const label of [
      'Date paid',
      'Rate (₹ per $1)',
      'Received amount (₹)',
      'Transfer fees (₹)',
      'INW GST (₹)',
    ])
      expect(screen.getByLabelText(label)).toBeInTheDocument();
    expect(screen.queryByLabelText('TDS (%)')).not.toBeInTheDocument();
  });

  it('asks a rupee invoice for the TDS and the amount, and nothing foreign', async () => {
    const user = userEvent.setup();
    openDialog({ startOn: RUPEES });
    await screen.findByRole('group', { name: 'Line 1' });

    await user.click(box());

    for (const label of ['Date paid', 'TDS (%)', 'Received amount (₹)'])
      expect(screen.getByLabelText(label)).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Rate/)).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText('Transfer fees (₹)')
    ).not.toBeInTheDocument();
    expect(screen.queryByLabelText('INW GST (₹)')).not.toBeInTheDocument();
  });

  it('saves a ticked invoice with only the date as the paid date and five nulls', async () => {
    vi.mocked(coreApi.post).mockResolvedValue(saved);
    const user = userEvent.setup();
    openDialog({ startOn: DOLLARS });
    await screen.findByRole('group', { name: 'Line 1' });
    await user.type(screen.getByLabelText('Number'), 'INV-9');
    await user.type(screen.getByLabelText('Issue date'), '2026-10-01');
    await user.click(box());

    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.post).toHaveBeenCalledWith(
      '/invoices',
      expect.objectContaining({
        projectId: DOLLARS,
        paidDate: '2026-11-20',
        ...noPayment,
      })
    );
  });

  it('saves a rupee record with its TDS and the paise, and a blank TDS as 0', async () => {
    vi.mocked(coreApi.post).mockResolvedValue(saved);
    const user = userEvent.setup();
    openDialog({ startOn: RUPEES });
    await screen.findByRole('group', { name: 'Line 1' });
    await user.type(screen.getByLabelText('Number'), 'INV-9');
    await user.type(screen.getByLabelText('Issue date'), '2026-10-01');
    await user.click(box());
    await user.type(screen.getByLabelText('Received amount (₹)'), '212400.00');

    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.post).toHaveBeenCalledWith(
      '/invoices',
      expect.objectContaining({
        paidDate: '2026-11-20',
        ...noPayment,
        receivedPaise: 21_240_000,
        tdsPercent: 0,
      })
    );
  });

  it('says a received amount with no rate is not enough on a dollar invoice, and posts nothing', async () => {
    const user = userEvent.setup();
    openDialog({ startOn: DOLLARS });
    await screen.findByRole('group', { name: 'Line 1' });
    await user.type(screen.getByLabelText('Number'), 'INV-9');
    await user.type(screen.getByLabelText('Issue date'), '2026-10-01');
    await user.click(box());
    await user.type(screen.getByLabelText('Received amount (₹)'), '830.00');

    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(errorOf('invoice-paid-rate')).toHaveTextContent(
        'Enter the rate the payment was converted at'
      )
    );
    expect(coreApi.post).not.toHaveBeenCalled();
  });

  it('opens a paid invoice with recorded details ticked and filled in', async () => {
    openDialog({ invoice: recorded });

    expect(box()).toBeChecked();
    expect(screen.getByLabelText('Date paid')).toHaveValue('2026-10-12');
    expect(screen.getByLabelText('Received amount (₹)')).toHaveValue(
      '83000.50'
    );
    expect(screen.getByLabelText('Rate (₹ per $1)')).toHaveValue('83.456789');
    expect(screen.getByLabelText('Transfer fees (₹)')).toHaveValue('250.00');
    expect(screen.getByLabelText('INW GST (₹)')).toHaveValue('45.00');
  });

  it('opens a rupee invoice with a recorded TDS on the rupee fields', async () => {
    openDialog({ invoice: recordedInr });

    expect(box()).toBeChecked();
    expect(screen.getByLabelText('TDS (%)')).toHaveValue('10');
    expect(screen.getByLabelText('Received amount (₹)')).toHaveValue(
      '212400.00'
    );
    expect(screen.queryByLabelText(/^Rate/)).not.toBeInTheDocument();
  });

  it('opens a paid invoice with nothing recorded ticked, with blank details', async () => {
    openDialog({ invoice: paid });

    expect(box()).toBeChecked();
    expect(screen.getByLabelText('Date paid')).toHaveValue('2026-10-12');
    expect(screen.getByLabelText('Received amount (₹)')).toHaveValue('');
  });

  it('opens an unpaid invoice unticked', async () => {
    openDialog({ invoice: unpaid });

    expect(box()).not.toBeChecked();
    expect(screen.queryByLabelText('Date paid')).not.toBeInTheDocument();
  });

  it('saves recorded details back unchanged when only something else was edited', async () => {
    vi.mocked(coreApi.patch).mockResolvedValue(saved);
    const user = userEvent.setup();
    openDialog({ invoice: recorded });
    await user.clear(screen.getByLabelText('Description'));
    await user.type(screen.getByLabelText('Description'), 'Edited');

    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.patch).toHaveBeenCalledWith(
      '/invoices/1',
      expect.objectContaining({
        description: 'Edited',
        paidDate: '2026-10-12',
        receivedPaise: 8_300_050,
        tdsPercent: null,
        receiptRate: 83.456789,
        transferFeePaise: 25_000,
        inwardGstPaise: 4_500,
      })
    );
  });

  it('saves a rupee record back with its TDS and no foreign fields', async () => {
    vi.mocked(coreApi.patch).mockResolvedValue(saved);
    const user = userEvent.setup();
    openDialog({ invoice: recordedInr });

    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.patch).toHaveBeenCalledWith(
      '/invoices/3',
      expect.objectContaining({
        paidDate: '2026-10-20',
        ...noPayment,
        receivedPaise: 21_240_000,
        tdsPercent: 10,
      })
    );
  });

  it('clears the paid date and every detail when the box is unticked on a paid invoice and saved', async () => {
    vi.mocked(coreApi.patch).mockResolvedValue(saved);
    const user = userEvent.setup();
    openDialog({ invoice: recorded });

    await user.click(box());
    expect(screen.queryByLabelText('Date paid')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.patch).toHaveBeenCalledWith(
      '/invoices/1',
      expect.objectContaining({ paidDate: null, ...noPayment })
    );
  });

  it('is disabled, with a hint, until a project is chosen, and enabled once one is', async () => {
    const user = userEvent.setup();
    openDialog({ projects: projectRows, startOn: null });
    await screen.findByLabelText('Project');

    expect(box()).toBeDisabled();
    expect(
      screen.getByText(
        'Choose a project first: its currency decides the payment fields.'
      )
    ).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Project'), 'Website');

    expect(box()).toBeEnabled();
    expect(
      screen.queryByText(
        'Choose a project first: its currency decides the payment fields.'
      )
    ).not.toBeInTheDocument();
  });
});

describe('InvoiceFormDialog: changing the project', () => {
  // Website bills in rupees, Legacy portal and Billing portal in dollars; each answers its own draft.
  const rupeeProject = projectRows[0];
  const dollarProject = projectRows[2];
  const otherDollarProject = {
    ...projectRows[2],
    id: 5,
    name: 'Billing portal',
    discountPercent: 5,
  };
  const OTHER_DOLLAR_DRAFT = draftEnvelope({
    ...draftBody,
    taxRate: 5,
    lineItems: [
      {
        description: 'Cara Lee — QA',
        headcount: 1,
        quantity: 160,
        rateCents: 9000,
      },
    ],
  });
  const DRAFTS = {
    1: draftEnvelope(draftInrBody),
    3: draftEnvelope(draftBody),
    5: OTHER_DOLLAR_DRAFT,
  };
  const choose = (name: string) =>
    userEvent.selectOptions(screen.getByLabelText('Project'), name);
  const box = () => screen.getByRole('checkbox', { name: 'Mark as paid' });

  /** Opens on Legacy portal (dollars) with its draft's lines in. */
  async function openOnDollars(extra: Partial<Served> = {}) {
    serve({ drafts: DRAFTS, ...extra });
    openDialog({
      projects: [dollarProject, otherDollarProject, rupeeProject],
      startOn: 3,
    });
    await screen.findByDisplayValue('Asha Rao — Mobile');
  }

  it('seeds the lines, the tax rate and the discount from the first project chosen', async () => {
    serve({ drafts: DRAFTS });
    openDialog({
      projects: [{ ...rupeeProject, discountPercent: 7.5 }, dollarProject],
      startOn: null,
    });

    await choose('Website');

    expect(await screen.findByDisplayValue('Asha Rao — Mobile')).toBeVisible();
    expect(screen.getByLabelText('Line 1 rate')).toHaveValue('13237.50');
    expect(screen.getByLabelText('Tax rate (%)')).toHaveValue('18');
    expect(screen.getByLabelText('Discount (%)')).toHaveValue('7.5');
  });

  it('keeps lines typed before a project was chosen, and still fills in the tax rate', async () => {
    const user = userEvent.setup();
    serve({ drafts: DRAFTS });
    openDialog({ projects: [rupeeProject, dollarProject], startOn: null });
    await user.type(
      await screen.findByLabelText('Line 1 description'),
      'Typed work'
    );

    await user.selectOptions(screen.getByLabelText('Project'), 'Website');

    await waitFor(() =>
      expect(screen.getByLabelText('Tax rate (%)')).toHaveValue('18')
    );
    expect(screen.getByLabelText('Line 1 description')).toHaveValue(
      'Typed work'
    );
    expect(screen.queryByDisplayValue('Asha Rao — Mobile')).toBeNull();
  });

  it('in the same currency, lines, tax rate and discount nobody touched follow the new project', async () => {
    await openOnDollars();

    await choose('Billing portal');

    expect(await screen.findByDisplayValue('Cara Lee — QA')).toBeVisible();
    expect(screen.queryByDisplayValue('Asha Rao — Mobile')).toBeNull();
    expect(screen.queryByLabelText('Line 2 rate')).toBeNull();
    expect(screen.getByLabelText('Tax rate (%)')).toHaveValue('5');
    expect(screen.getByLabelText('Discount (%)')).toHaveValue('5');
  });

  it('in the same currency, what was typed stays: a line, the tax rate, the discount, the number and the description', async () => {
    const user = userEvent.setup();
    await openOnDollars();
    await user.type(screen.getByLabelText('Number'), 'INV-7');
    await user.type(screen.getByLabelText('Description'), 'Kept');
    await user.clear(screen.getByLabelText('Line 1 rate'));
    await user.type(screen.getByLabelText('Line 1 rate'), '99');
    await user.clear(screen.getByLabelText('Tax rate (%)'));
    await user.type(screen.getByLabelText('Tax rate (%)'), '7');
    await user.clear(screen.getByLabelText('Discount (%)'));
    await user.type(screen.getByLabelText('Discount (%)'), '3');

    await choose('Billing portal');

    // The lines are hidden while the new draft loads, so finding one means it is done.
    expect(await screen.findByLabelText('Line 1 rate')).toHaveValue('99');
    expect(screen.getByLabelText('Line 1 description')).toHaveValue(
      'Asha Rao — Mobile'
    );
    expect(screen.getByLabelText('Tax rate (%)')).toHaveValue('7');
    expect(screen.getByLabelText('Discount (%)')).toHaveValue('3');
    expect(screen.getByLabelText('Number')).toHaveValue('INV-7');
    expect(screen.getByLabelText('Description')).toHaveValue('Kept');
  });

  it('in the same currency, the payment details stay', async () => {
    const user = userEvent.setup();
    await openOnDollars();
    await user.click(box());
    await user.type(screen.getByLabelText('Received amount (₹)'), '830.00');
    await user.type(screen.getByLabelText('Rate (₹ per $1)'), '83.45');

    await choose('Billing portal');
    await screen.findByDisplayValue('Cara Lee — QA');

    expect(screen.getByLabelText('Received amount (₹)')).toHaveValue('830.00');
    expect(screen.getByLabelText('Rate (₹ per $1)')).toHaveValue('83.45');
  });

  it('empties the lines when the new project has nothing to bill and they were not touched', async () => {
    await openOnDollars({
      drafts: { ...DRAFTS, 5: draftEnvelope({ ...draftBody, lineItems: [] }) },
    });

    await choose('Billing portal');

    await waitFor(() =>
      expect(screen.getByLabelText('Line 1 description')).toHaveValue('')
    );
    expect(screen.queryByLabelText('Line 2 description')).toBeNull();
  });

  it('on a different currency, the payment details are cleared, the box and the date stay, and the fields switch', async () => {
    const user = userEvent.setup();
    await openOnDollars();
    await user.click(box());
    await pickDate('Date paid', '2026-10-15');
    await user.type(screen.getByLabelText('Received amount (₹)'), '830.00');
    await user.type(screen.getByLabelText('Rate (₹ per $1)'), '83.45');
    await user.type(screen.getByLabelText('Transfer fees (₹)'), '10.00');
    await user.type(screen.getByLabelText('INW GST (₹)'), '1.00');

    await choose('Website');

    expect(await screen.findByLabelText('TDS (%)')).toHaveValue('');
    expect(box()).toBeChecked();
    expect(screen.getByLabelText('Date paid')).toHaveValue('2026-10-15');
    expect(screen.getByLabelText('Received amount (₹)')).toHaveValue('');
    expect(screen.queryByLabelText(/^Rate/)).toBeNull();
    expect(screen.queryByLabelText('Transfer fees (₹)')).toBeNull();

    // And back: what was never typed in dollars is not there either.
    await choose('Legacy portal');
    expect(await screen.findByLabelText('Rate (₹ per $1)')).toHaveValue('');
    expect(screen.getByLabelText('Transfer fees (₹)')).toHaveValue('');
    expect(screen.getByLabelText('Date paid')).toHaveValue('2026-10-15');
  });

  it('applies the currency rule when the change goes through "Choose a project": nothing typed in dollars survives into rupees', async () => {
    vi.mocked(coreApi.post).mockResolvedValue(saved);
    const user = userEvent.setup();
    await openOnDollars();
    await user.clear(screen.getByLabelText('Line 1 rate'));
    await user.type(screen.getByLabelText('Line 1 rate'), '99');
    await user.clear(screen.getByLabelText('Tax rate (%)'));
    await user.type(screen.getByLabelText('Tax rate (%)'), '7');
    await user.click(box());
    await user.type(screen.getByLabelText('Received amount (₹)'), '830.00');
    await user.type(screen.getByLabelText('Rate (₹ per $1)'), '83.45');

    await choose('Choose a project');
    await choose('Website');

    await waitFor(() =>
      expect(screen.getByLabelText('Line 1 rate')).toHaveValue('13237.50')
    );
    expect(screen.getByLabelText('Tax rate (%)')).toHaveValue('18');
    expect(screen.getByLabelText('Received amount (₹)')).toHaveValue('');
    expect(screen.getByLabelText('TDS (%)')).toHaveValue('');

    // What is saved is the rupee draft, not the dollars that were typed.
    await user.type(screen.getByLabelText('Number'), 'INV-9');
    await user.type(screen.getByLabelText('Issue date'), '2026-10-01');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(coreApi.post).toHaveBeenCalled());
    expect(coreApi.post).toHaveBeenCalledWith(
      '/invoices',
      expect.objectContaining({
        projectId: 1,
        taxRate: 18,
        ...noPayment,
        lineItems: [
          expect.objectContaining({ rateCents: 1_323_750 }),
          expect.objectContaining({ rateCents: 661_875 }),
        ],
      })
    );
  });

  it('keeps typed lines on a later same-currency switch after another project’s draft never arrived', async () => {
    const user = userEvent.setup();
    await openOnDollars();
    await user.clear(screen.getByLabelText('Line 1 rate'));
    await user.type(screen.getByLabelText('Line 1 rate'), '99');
    // The rupee project's draft never comes.
    const served = vi.mocked(coreApi.get).getMockImplementation() as (
      path: string,
      config?: unknown
    ) => Promise<unknown>;
    vi.mocked(coreApi.get).mockImplementation(((
      path: string,
      config?: unknown
    ) =>
      path === '/projects/1/invoice-draft'
        ? new Promise(() => undefined)
        : served(path, config)) as never);

    await choose('Website');
    await choose('Legacy portal');
    await choose('Billing portal');

    // The tax rate and the lines are settled together, when the draft is applied.
    await waitFor(() =>
      expect(screen.getByLabelText('Tax rate (%)')).toHaveValue('5')
    );
    expect(screen.getByLabelText('Line 1 rate')).toHaveValue('99');
    expect(screen.getByLabelText('Line 1 description')).toHaveValue(
      'Asha Rao — Mobile'
    );
  });

  it('on a different currency, typed lines and the tax rate are replaced by the new project’s draft', async () => {
    const user = userEvent.setup();
    await openOnDollars();
    await user.clear(screen.getByLabelText('Line 1 rate'));
    await user.type(screen.getByLabelText('Line 1 rate'), '99');
    await user.clear(screen.getByLabelText('Tax rate (%)'));
    await user.type(screen.getByLabelText('Tax rate (%)'), '7');

    await choose('Website');

    await waitFor(() =>
      expect(screen.getByLabelText('Line 1 rate')).toHaveValue('13237.50')
    );
    expect(screen.getByLabelText('Line 2 rate')).toHaveValue('6618.75');
    expect(screen.getByLabelText('Tax rate (%)')).toHaveValue('18');
  });
});

describe('InvoiceFormDialog: duplicating an invoice', () => {
  // Legacy portal (3) and Billing portal (5) bill in dollars, Website (1) in rupees; each answers its own draft.
  const dollarProject = projectRows[2];
  const otherDollarProject = {
    ...projectRows[2],
    id: 5,
    name: 'Billing portal',
    discountPercent: 5,
  };
  const DRAFTS = {
    1: draftEnvelope(draftInrBody),
    3: draftEnvelope(draftBody),
    5: draftEnvelope({
      ...draftBody,
      taxRate: 5,
      lineItems: [
        {
          description: 'Cara Lee — QA',
          headcount: 1,
          quantity: 160,
          rateCents: 9000,
        },
      ],
    }),
  };
  const PROJECTS = [dollarProject, otherDollarProject, projectRows[0]];
  const errorOf = (id: string) => document.getElementById(`${id}-error`);
  const choose = (name: string) =>
    userEvent.selectOptions(screen.getByLabelText('Project'), name);

  /** A dollar invoice on Legacy portal: paid with details, 10% off, 18% tax, a billing period, two lines. */
  const [source] = invoiceRowsSchema.parse([
    {
      ...invoiceRows[0],
      projectId: 3,
      discountPercent: 10,
      taxRate: 18,
      receivedPaise: 8_300_050,
      tdsPercent: null,
      receiptRate: 83.456789,
      transferFeePaise: 25_000,
      inwardGstPaise: 4_500,
    },
  ]);
  /** A rupee invoice on the same project, which now bills in dollars. */
  const [rupeeSource] = invoiceRowsSchema.parse([
    { ...inrInvoiceRow, projectId: 3, discountPercent: 12 },
  ]);

  const open = async (props: DialogProps = {}) => {
    serve({ drafts: DRAFTS });
    openDialog({ projects: PROJECTS, duplicateOf: source, ...props });
    await screen.findByLabelText('Project');
  };

  it('opens as Duplicate invoice, on the source’s project, with its description, lines, discount and tax rate', async () => {
    await open();

    expect(
      screen.getByRole('dialog', { name: 'Duplicate invoice' })
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Project')).toBeEnabled();
    expect(screen.getByLabelText('Project')).toHaveValue('3');
    expect(screen.getByLabelText('Description')).toHaveValue(
      'October retainer'
    );
    expect(screen.getByLabelText('Discount (%)')).toHaveValue('10');
    expect(screen.getByLabelText('Tax rate (%)')).toHaveValue('18');
    expect(await screen.findByDisplayValue('Asha Rao — Mobile')).toBeVisible();
    expect(screen.getByLabelText('Line 1 rate')).toHaveValue('150.00');
    expect(screen.getByLabelText('Line 2 description')).toHaveValue(
      'Ben Cho — Web'
    );
    expect(screen.getByLabelText('Line 2 rate')).toHaveValue('75.00');
  });

  it('does not copy the number, the period, the paid state or the payment details', async () => {
    await open();
    await screen.findByDisplayValue('Asha Rao — Mobile');

    expect(screen.getByLabelText('Number')).toHaveValue('');
    expect(screen.getByLabelText('Billing period start')).toHaveValue('');
    expect(screen.getByLabelText('Billing period end')).toHaveValue('');
    expect(
      screen.getByRole('checkbox', { name: 'Mark as paid' })
    ).not.toBeChecked();
    expect(screen.queryByLabelText('Date paid')).not.toBeInTheDocument();
  });

  it('starts the issue date at today and the due date three months on, and moves the due date with the issue date', async () => {
    await open();

    expect(screen.getByLabelText('Issue date')).toHaveValue('2026-11-20');
    expect(screen.getByLabelText('Due date')).toHaveValue('2027-02-20');

    await pickDate('Issue date', '2026-12-01');

    expect(screen.getByLabelText('Due date')).toHaveValue('2027-03-01');
  });

  it('leaves the number optional, with the next one offered, on a project with a key', async () => {
    await open({ projects: PROJECTS.map((row) => ({ ...row, key: 'WEB' })) });

    await waitFor(() =>
      expect(screen.getByLabelText('Number')).toHaveAttribute(
        'placeholder',
        'Next: OCTA/26-27/WEB/008'
      )
    );
  });

  it('asks for a number on a project with no key', async () => {
    const user = userEvent.setup();
    await open();
    await screen.findByDisplayValue('Asha Rao — Mobile');

    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(errorOf('invoice-number')).toHaveTextContent('Number is required')
    );
    expect(coreApi.post).not.toHaveBeenCalled();
  });

  it('saves a new invoice with POST, never PATCH, carrying the copy and no paid state', async () => {
    vi.mocked(coreApi.post).mockResolvedValue(saved);
    const user = userEvent.setup();
    await open({ projects: PROJECTS.map((row) => ({ ...row, key: 'WEB' })) });
    await screen.findByDisplayValue('Asha Rao — Mobile');

    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.patch).not.toHaveBeenCalled();
    expect(coreApi.post).toHaveBeenCalledWith('/invoices', {
      projectId: 3,
      number: null,
      description: 'October retainer',
      issueDate: '2026-11-20',
      dueDate: '2027-02-20',
      paidDate: null,
      periodStart: null,
      periodEnd: null,
      discountPercent: 10,
      taxRate: 18,
      ...noPayment,
      lineItems: [
        {
          description: 'Asha Rao — Mobile',
          headcount: 1,
          quantity: 160,
          rateCents: 15000,
        },
        {
          description: 'Ben Cho — Web',
          headcount: 1,
          quantity: 160,
          rateCents: 7500,
        },
      ],
    });
  });

  it('counts the copied values as typed when its project is changed: same currency keeps them, another replaces the lines and tax rate', async () => {
    await open();
    await screen.findByDisplayValue('Asha Rao — Mobile');

    await choose('Billing portal');

    expect(await screen.findByLabelText('Line 1 rate')).toHaveValue('150.00');
    expect(screen.getByLabelText('Line 1 description')).toHaveValue(
      'Asha Rao — Mobile'
    );
    expect(screen.getByLabelText('Tax rate (%)')).toHaveValue('18');
    expect(screen.getByLabelText('Discount (%)')).toHaveValue('10');

    await choose('Website');

    await waitFor(() =>
      expect(screen.getByLabelText('Line 1 rate')).toHaveValue('13237.50')
    );
    expect(screen.getByLabelText('Tax rate (%)')).toHaveValue('18');
    expect(screen.getByLabelText('Description')).toHaveValue(
      'October retainer'
    );
  });

  it('starts from the project’s draft, not the copy, when the source is in another currency than the project now bills in', async () => {
    await open({ duplicateOf: rupeeSource });

    // The lines appear a render before the draft's are put in them.
    await waitFor(() =>
      expect(screen.getByLabelText('Line 1 rate')).toHaveValue('150.00')
    );
    expect(screen.getByLabelText('Line 1 description')).toHaveValue(
      'Asha Rao — Mobile'
    );
    expect(screen.getByLabelText('Tax rate (%)')).toHaveValue('0');
    expect(screen.getByLabelText('Description')).toHaveValue(
      'Mobile app build'
    );
    expect(screen.getByLabelText('Discount (%)')).toHaveValue('12');
  });
});
