import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AxiosError } from 'axios';
import { coreApi } from '@/lib/core-api';
import { downloadCsv } from '@/lib/csv';
import {
  draftEnvelope,
  emailDraftEnvelope,
  inrInvoiceRow,
  invoiceRows,
  invoicesEnvelope,
  nextNumberEnvelope,
  projectRows,
  projectsEnvelope,
} from '@/test/fixtures/projects';
import { chooseInvoiceAction } from '@/test/invoice-menu';
import { renderWithProviders } from '@/test/utils';
import { InvoicesPage } from './invoices-page';

vi.mock('@/lib/core-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/core-api')>()),
  coreApi: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));
vi.mock('@/lib/csv', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/csv')>()),
  downloadCsv: vi.fn(),
}));
// A fixed "today", so what is overdue can be checked against exact dates.
vi.mock('@/lib/format', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/format')>()),
  localToday: () => '2026-11-20',
}));

// The page reads only the client's name from the embedded client.
const globex = { id: 2, name: 'Globex' };

// Website and Legacy portal belong to Acme, Billing to Globex, Mobile app to nobody.
const projects = [
  ...projectRows,
  { ...projectRows[0], id: 4, name: 'Billing', clientId: 2, client: globex },
];

// INV-001 (paid) and INV-002 (unpaid, no due date) are the shared fixtures, both on Website.
const invoices = [
  ...invoiceRows,
  {
    ...invoiceRows[1],
    id: 3,
    projectId: 2,
    number: 'INV-003',
    amountCents: 800_000,
    totalCents: 800_000,
    issueDate: '2026-10-20',
    dueDate: '2026-11-10',
  },
  {
    ...invoiceRows[1],
    id: 4,
    projectId: 3,
    number: 'INV-004',
    amountCents: 500_000,
    totalCents: 500_000,
    issueDate: '2026-11-15',
    dueDate: '2026-12-01',
  },
  {
    ...invoiceRows[0],
    id: 5,
    projectId: 4,
    number: 'INV-005',
    amountCents: 200_000,
    totalCents: 200_000,
    issueDate: '2026-09-15',
    dueDate: '2026-10-15',
    paidDate: '2026-10-01',
  },
];

function serve(
  opts: {
    invoices?: unknown;
    projects?: unknown;
    fail?: '/invoices' | '/projects';
  } = {}
) {
  vi.mocked(coreApi.get).mockImplementation((async (path: string) => {
    if (path === opts.fail) throw new Error('down');
    if (path === '/invoices')
      return { data: invoicesEnvelope(opts.invoices ?? invoices) };
    if (path === '/projects')
      return { data: projectsEnvelope(opts.projects ?? projects) };
    if (/^\/projects\/\d+\/invoice-draft$/.test(path))
      return { data: draftEnvelope() };
    if (/^\/projects\/\d+\/next-invoice-number$/.test(path))
      return { data: nextNumberEnvelope() };
    if (/^\/invoices\/\d+\/pdf$/.test(path))
      return { data: new Blob(['%PDF-1.4 test'], { type: 'application/pdf' }) };
    if (/^\/invoices\/\d+\/email-draft$/.test(path))
      return { data: emailDraftEnvelope() };
    throw new Error(`unexpected GET ${path}`);
  }) as never);
}

const failure = (status: number) =>
  new AxiosError('failed', 'ERR_BAD_REQUEST', undefined, null, {
    status,
    data: {},
    statusText: String(status),
    headers: {},
    config: {} as never,
  });

/** What the service answers a write with; the page never reads it. */
const saved = {
  data: { statusCode: 200, message: 'saved', data: {}, meta: null },
};

const gets = (path: string) =>
  vi.mocked(coreApi.get).mock.calls.filter(([called]) => called === path);

const dataRows = () => screen.getAllByRole('row').slice(1);
const numbers = () =>
  dataRows().map((row) => /INV-\d+/.exec(row.textContent ?? '')?.[0]);
const rowFor = (number: string) =>
  screen.getByText(number).closest('tr') as HTMLElement;

/** Waits for the table, then returns the person's way of choosing from a filter. */
async function renderLoaded() {
  const user = userEvent.setup();
  renderWithProviders(<InvoicesPage />);
  await screen.findByText('INV-002');
  return user;
}

beforeEach(() => {
  serve();
});

afterEach(() => {
  vi.resetAllMocks();
});

describe('InvoicesPage: reading', () => {
  it("asks for every project's invoices, not one project's, and for the projects", async () => {
    await renderLoaded();
    expect(coreApi.get).toHaveBeenCalledWith('/projects');
    const asked = vi
      .mocked(coreApi.get)
      .mock.calls.filter(([path]) => path === '/invoices');
    expect(asked.length).toBeGreaterThan(0);
    expect(asked.every((call) => call.length === 1)).toBe(true);
  });

  it('is headed Invoices and has an Add invoice button beside the heading', async () => {
    await renderLoaded();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Invoices' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Add invoice' })
    ).toBeInTheDocument();
  });

  it('lists the unpaid invoices, overdue ones included, newest issued first, by default', async () => {
    await renderLoaded();
    expect(screen.getByLabelText('Status')).toHaveValue('active');
    expect(numbers()).toEqual(['INV-004', 'INV-002', 'INV-003']);
  });

  it('shows an invoice with its client, project, dates, amount and status', async () => {
    await renderLoaded();
    const row = within(rowFor('INV-003'));
    expect(row.getByRole('link', { name: 'Mobile app' })).toHaveAttribute(
      'href',
      '/projects/2'
    );
    expect(row.getByText('20 Oct 2026')).toBeInTheDocument();
    expect(row.getByText('10 Nov 2026')).toBeInTheDocument();
    expect(row.getByText('$8,000.00')).toBeInTheDocument();
    expect(row.getByText('Overdue')).toBeInTheDocument();
    // No client on the project, so a dash in its place (the Client cell; the unpaid Received cell has one too).
    expect(
      (rowFor('INV-003') as HTMLTableRowElement).cells[1]
    ).toHaveTextContent('—');
  });

  it('shows what each invoice’s client pays in its own currency: rupees grouped the Indian way, dollars as before', async () => {
    // INV-006: ₹2,00,000.00 plus its 18% tax, ₹2,36,000.00, on the Mobile app project; INV-003 is in dollars.
    serve({
      invoices: [...invoices, { ...inrInvoiceRow, id: 6, number: 'INV-006' }],
    });
    await renderLoaded();
    expect(
      within(rowFor('INV-006')).getByText('₹2,36,000.00')
    ).toBeInTheDocument();
    expect(within(rowFor('INV-006')).queryByText(/\$/)).not.toBeInTheDocument();
    expect(
      within(rowFor('INV-003')).getByText('$8,000.00')
    ).toBeInTheDocument();
  });

  it('shows the client, a dash for no due date, and Unpaid for an invoice not yet due', async () => {
    await renderLoaded();
    const row = within(rowFor('INV-002'));
    expect(row.getByText('Acme')).toBeInTheDocument();
    // No due date, so a dash in the Due cell.
    expect(
      (rowFor('INV-002') as HTMLTableRowElement).cells[4]
    ).toHaveTextContent('—');
    expect(row.getByText('Unpaid')).toBeInTheDocument();
  });
});

describe('InvoicesPage: status', () => {
  it('shows paid invoices with the day they were paid', async () => {
    const user = await renderLoaded();
    await user.selectOptions(screen.getByLabelText('Status'), 'Paid');
    expect(numbers()).toEqual(['INV-001', 'INV-005']);
    expect(
      within(rowFor('INV-001')).getByText('Paid 12 Oct 2026')
    ).toBeInTheDocument();
  });

  it('shows only the overdue ones', async () => {
    const user = await renderLoaded();
    await user.selectOptions(screen.getByLabelText('Status'), 'Overdue');
    expect(numbers()).toEqual(['INV-003']);
  });

  it('shows everything', async () => {
    const user = await renderLoaded();
    await user.selectOptions(screen.getByLabelText('Status'), 'All');
    expect(numbers()).toEqual([
      'INV-004',
      'INV-002',
      'INV-003',
      'INV-001',
      'INV-005',
    ]);
  });
});

describe('InvoicesPage: client and project', () => {
  it("filters by client, and offers only that client's projects", async () => {
    const user = await renderLoaded();
    await user.selectOptions(screen.getByLabelText('Status'), 'All');
    await user.selectOptions(screen.getByLabelText('Client'), 'Acme');
    expect(numbers()).toEqual(['INV-004', 'INV-002', 'INV-001']);
    const offered = within(screen.getByLabelText('Project'))
      .getAllByRole('option')
      .map((option) => option.textContent);
    expect(offered).toEqual(['All projects', 'Legacy portal', 'Website']);
  });

  it('lists the clients that have projects, by name', async () => {
    await renderLoaded();
    const offered = within(screen.getByLabelText('Client'))
      .getAllByRole('option')
      .map((option) => option.textContent);
    expect(offered).toEqual(['All clients', 'Acme', 'Globex']);
  });

  it('filters by project', async () => {
    const user = await renderLoaded();
    await user.selectOptions(screen.getByLabelText('Status'), 'All');
    await user.selectOptions(screen.getByLabelText('Project'), 'Billing');
    expect(numbers()).toEqual(['INV-005']);
  });

  it('lets go of a chosen project when another client is chosen, so the list is not left empty', async () => {
    const user = await renderLoaded();
    await user.selectOptions(screen.getByLabelText('Status'), 'All');
    await user.selectOptions(screen.getByLabelText('Project'), 'Website');
    expect(numbers()).toEqual(['INV-002', 'INV-001']);
    await user.selectOptions(screen.getByLabelText('Client'), 'Globex');
    expect(screen.getByLabelText('Project')).toHaveValue('');
    expect(numbers()).toEqual(['INV-005']);
  });

  it('keeps a chosen project when its own client is chosen', async () => {
    const user = await renderLoaded();
    await user.selectOptions(screen.getByLabelText('Status'), 'All');
    await user.selectOptions(screen.getByLabelText('Project'), 'Website');
    await user.selectOptions(screen.getByLabelText('Client'), 'Acme');
    expect(screen.getByLabelText('Project')).toHaveValue('1');
    expect(numbers()).toEqual(['INV-002', 'INV-001']);
  });
});

describe('InvoicesPage: dates', () => {
  it('filters on the issue date with both bounds included', async () => {
    const user = await renderLoaded();
    await user.selectOptions(screen.getByLabelText('Status'), 'All');
    fireEvent.change(screen.getByLabelText('Issued from'), {
      target: { value: '2026-10-20' },
    });
    expect(numbers()).toEqual(['INV-004', 'INV-002', 'INV-003']);
    fireEvent.change(screen.getByLabelText('Issued to'), {
      target: { value: '2026-11-01' },
    });
    expect(numbers()).toEqual(['INV-002', 'INV-003']);
  });

  it('says when the range is inverted, shows no rows and disables the export', async () => {
    await renderLoaded();
    fireEvent.change(screen.getByLabelText('Issued from'), {
      target: { value: '2026-11-10' },
    });
    fireEvent.change(screen.getByLabelText('Issued to'), {
      target: { value: '2026-10-01' },
    });
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The start date is after the end date.'
    );
    expect(
      screen.getByText('No invoices match these filters.')
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export CSV' })).toBeDisabled();
  });
});

describe('InvoicesPage: clearing and exporting', () => {
  it('offers to clear the filters only once one differs from the default, and clearing brings back the active invoices', async () => {
    const user = await renderLoaded();
    expect(
      screen.queryByRole('button', { name: 'Clear filters' })
    ).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Status'), 'All');
    await user.selectOptions(screen.getByLabelText('Client'), 'Globex');
    expect(numbers()).toEqual(['INV-005']);
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByLabelText('Status')).toHaveValue('active');
    expect(screen.getByLabelText('Client')).toHaveValue('');
    expect(numbers()).toEqual(['INV-004', 'INV-002', 'INV-003']);
    expect(
      screen.queryByRole('button', { name: 'Clear filters' })
    ).not.toBeInTheDocument();
  });

  it('exports each invoice in its own currency, with the code beside it', async () => {
    serve({
      invoices: [...invoices, { ...inrInvoiceRow, id: 6, number: 'INV-006' }],
    });
    const user = await renderLoaded();
    await user.click(screen.getByRole('button', { name: 'Export CSV' }));
    const [, csv] = vi.mocked(downloadCsv).mock.calls[0];
    expect(csv).toContain('Paid,Amount,Tax,Total,Currency,Status');
    expect(csv).toContain(
      'INV-006,,Mobile app,2026-10-05,2026-10-20,,200000.00,36000.00,236000.00,INR,Overdue'
    );
    expect(csv).toContain(
      'INV-003,,Mobile app,2026-10-20,2026-11-10,,8000.00,0.00,8000.00,USD,Overdue'
    );
  });

  it('exports exactly the rows that are shown', async () => {
    const user = await renderLoaded();
    await user.click(screen.getByRole('button', { name: 'Export CSV' }));
    expect(downloadCsv).toHaveBeenCalledTimes(1);
    const [filename, csv] = vi.mocked(downloadCsv).mock.calls[0];
    expect(filename).toBe('invoices.csv');
    expect(csv).toContain('INV-002');
    expect(csv).toContain(
      'INV-003,,Mobile app,2026-10-20,2026-11-10,,8000.00,0.00,8000.00,USD,Overdue'
    );
    expect(csv).toContain('INV-004');
    expect(csv).not.toContain('INV-001');
    expect(csv).not.toContain('INV-005');
  });
});

describe('InvoicesPage: paging', () => {
  it('goes back to the first page when a filter changes', async () => {
    const many = Array.from({ length: 12 }, (_, index) => ({
      ...invoiceRows[1],
      id: 100 + index,
      number: `INV-${100 + index}`,
      issueDate: `2026-11-${String(index + 1).padStart(2, '0')}`,
    }));
    serve({ invoices: many });
    const user = userEvent.setup();
    renderWithProviders(<InvoicesPage />);
    await screen.findByText('INV-111');
    expect(screen.getByText('1–10 of 12')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('11–12 of 12')).toBeInTheDocument();
    // This bound drops nothing, so only the return to page one can explain the pager moving.
    fireEvent.change(screen.getByLabelText('Issued from'), {
      target: { value: '2026-01-01' },
    });
    expect(screen.getByText('1–10 of 12')).toBeInTheDocument();
  });
});

describe('InvoicesPage: states', () => {
  it('says so, and points to the projects, when there are no invoices at all', async () => {
    serve({ invoices: [] });
    renderWithProviders(<InvoicesPage />);
    expect(await screen.findByText('No invoices yet.')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Open a project to add one' })
    ).toHaveAttribute('href', '/projects');
  });

  it('says when the filters leave nothing, for instance when every invoice is paid', async () => {
    serve({ invoices: [invoiceRows[0]] });
    renderWithProviders(<InvoicesPage />);
    expect(
      await screen.findByText('No invoices match these filters.')
    ).toBeInTheDocument();
  });

  it.each(['/invoices', '/projects'] as const)(
    'shows an error with a retry when %s cannot be loaded',
    async (path) => {
      serve({ fail: path });
      renderWithProviders(<InvoicesPage />);
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'We could not load this data'
      );
      expect(
        screen.getByRole('button', { name: 'Try again' })
      ).toBeInTheDocument();
    }
  );
});

describe('InvoicesPage: row actions', () => {
  beforeEach(() => {
    vi.mocked(URL.createObjectURL).mockReturnValue('blob:page-preview');
  });

  it('puts every invoice’s actions in one menu, in order, with Delete set apart', async () => {
    const user = await renderLoaded();

    for (const action of ['Preview', 'Download', 'Email', 'Mark paid', 'Edit'])
      expect(
        within(rowFor('INV-002')).queryByRole('button', {
          name: `${action} INV-002`,
        })
      ).not.toBeInTheDocument();

    await user.click(
      within(rowFor('INV-002')).getByRole('button', {
        name: 'Actions for INV-002',
      })
    );
    const menu = await screen.findByRole('menu', {
      name: 'Actions for INV-002',
    });

    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((item) => item.textContent)
    ).toEqual([
      'Preview',
      'Download',
      'Email',
      'Mark paid',
      'Edit',
      'Duplicate',
      'Delete',
    ]);
    const items = within(menu).getAllByRole('menuitem');
    const separator = within(menu).getByRole('separator');
    expect(
      items[5].compareDocumentPosition(separator) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      separator.compareDocumentPosition(items[6]) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it('offers Mark unpaid, not Mark paid, on a paid invoice', async () => {
    const user = await renderLoaded();
    await user.selectOptions(screen.getByLabelText('Status'), 'paid');

    await user.click(
      within(rowFor('INV-001')).getByRole('button', {
        name: 'Actions for INV-001',
      })
    );

    expect(
      await screen.findByRole('menuitem', { name: 'Mark unpaid' })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('menuitem', { name: 'Mark paid' })
    ).not.toBeInTheDocument();
  });

  it('duplicates an invoice: opens Duplicate invoice on its project, prefilled', async () => {
    const user = await renderLoaded();
    // INV-001 is paid, so the default Active filter hides it.
    await user.selectOptions(screen.getByLabelText('Status'), 'all');

    await chooseInvoiceAction('INV-001', 'Duplicate');

    // The page has a Project filter of its own, so look inside the dialog.
    const dialog = within(
      await screen.findByRole('dialog', { name: 'Duplicate invoice' })
    );
    expect(dialog.getByLabelText('Project')).toHaveValue('1');
    expect(dialog.getByLabelText('Description')).toHaveValue(
      'October retainer'
    );
  });

  it('leaves the page clickable and focus on the row’s Actions button after a dialog opened from the menu closes', async () => {
    const user = await renderLoaded();

    await chooseInvoiceAction('INV-002', 'Edit');
    expect(
      await screen.findByRole('dialog', { name: 'Edit invoice' })
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );

    expect(document.body.style.pointerEvents).not.toBe('none');
    const trigger = screen.getByRole('button', { name: 'Actions for INV-002' });
    expect(trigger).toHaveFocus();
    await user.click(trigger);
    expect(await screen.findByRole('menu')).toBeInTheDocument();
  });

  it('opens the payment dialog on Mark paid and saves nothing yet', async () => {
    await renderLoaded();

    await chooseInvoiceAction('INV-002', 'Mark paid');

    expect(
      screen.getByRole('dialog', { name: 'Mark INV-002 paid' })
    ).toBeInTheDocument();
    expect(coreApi.patch).not.toHaveBeenCalled();
  });

  it('shows the India form for an invoice in rupees and the foreign form for any other', async () => {
    serve({ invoices: [inrInvoiceRow, invoiceRows[1]] });
    const user = await renderLoaded();

    await chooseInvoiceAction('INV-003', 'Mark paid');
    expect(screen.getByLabelText('TDS (%)')).toBeInTheDocument();
    expect(screen.queryByLabelText(/Rate/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );

    await chooseInvoiceAction('INV-002', 'Mark paid');
    expect(screen.getByLabelText('Rate (₹ per $1)')).toBeInTheDocument();
    expect(screen.queryByLabelText(/TDS/)).not.toBeInTheDocument();
  });

  it('saves how the invoice was paid and asks for the list again', async () => {
    vi.mocked(coreApi.patch).mockResolvedValue(saved);
    const user = await renderLoaded();
    expect(gets('/invoices')).toHaveLength(1);

    await chooseInvoiceAction('INV-002', 'Mark paid');
    await user.type(screen.getByLabelText('Rate (₹ per $1)'), '83.45');
    await user.type(screen.getByLabelText('Received amount (₹)'), '83000.50');
    await user.click(screen.getByRole('button', { name: 'Mark paid' }));

    await waitFor(() =>
      expect(coreApi.patch).toHaveBeenCalledWith('/invoices/2', {
        paidDate: '2026-11-20',
        receivedPaise: 8_300_050,
        receiptRate: 83.45,
        transferFeePaise: 0,
        inwardGstPaise: 0,
      })
    );
    await waitFor(() => expect(gets('/invoices')).toHaveLength(2));
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
  });

  it('marks an invoice with no recorded details unpaid at once, by clearing its paid date', async () => {
    vi.mocked(coreApi.patch).mockResolvedValue(saved);
    const user = await renderLoaded();
    await user.selectOptions(screen.getByLabelText('Status'), 'paid');

    await chooseInvoiceAction('INV-001', 'Mark unpaid');

    await waitFor(() =>
      expect(coreApi.patch).toHaveBeenCalledWith('/invoices/1', {
        paidDate: null,
      })
    );
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('asks before marking unpaid an invoice with recorded details, and Cancel changes nothing', async () => {
    vi.mocked(coreApi.patch).mockResolvedValue(saved);
    serve({
      invoices: invoices.map((invoice) =>
        invoice.id === 1
          ? {
              ...invoice,
              receivedPaise: 8_300_000,
              receiptRate: 83.45,
              transferFeePaise: 0,
              inwardGstPaise: 0,
            }
          : invoice
      ),
    });
    const user = await renderLoaded();
    await user.selectOptions(screen.getByLabelText('Status'), 'paid');

    await chooseInvoiceAction('INV-001', 'Mark unpaid');
    expect(screen.getByText('Mark INV-001 unpaid?')).toBeInTheDocument();
    expect(
      screen.getByText('This clears the payment details recorded for it.')
    ).toBeInTheDocument();
    expect(coreApi.patch).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() =>
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    );
    expect(coreApi.patch).not.toHaveBeenCalled();

    await chooseInvoiceAction('INV-001', 'Mark unpaid');
    await user.click(screen.getByRole('button', { name: 'Mark unpaid' }));

    await waitFor(() =>
      expect(coreApi.patch).toHaveBeenCalledWith('/invoices/1', {
        paidDate: null,
      })
    );
    await waitFor(() => expect(gets('/invoices')).toHaveLength(2));
  });

  it('says so when marking unpaid fails', async () => {
    vi.mocked(coreApi.patch).mockRejectedValue(new Error('down'));
    const user = await renderLoaded();
    await user.selectOptions(screen.getByLabelText('Status'), 'paid');

    await chooseInvoiceAction('INV-001', 'Mark unpaid');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'That did not save. Try again.'
    );
  });

  it('drops an old “did not save” message as soon as the next Mark paid is started', async () => {
    vi.mocked(coreApi.patch)
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValue(saved);
    const user = await renderLoaded();
    await user.selectOptions(screen.getByLabelText('Status'), 'all');
    await chooseInvoiceAction('INV-001', 'Mark unpaid');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'That did not save. Try again.'
    );

    await chooseInvoiceAction('INV-002', 'Mark paid');
    await user.type(screen.getByLabelText('Rate (₹ per $1)'), '83.45');
    await user.type(screen.getByLabelText('Received amount (₹)'), '83000.50');
    await user.click(screen.getByRole('button', { name: 'Mark paid' }));

    await waitFor(() => expect(coreApi.patch).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
    expect(
      screen.queryByText('That did not save. Try again.')
    ).not.toBeInTheDocument();
  });

  it('drops an old “did not save” message as soon as a confirmed Mark unpaid is started', async () => {
    vi.mocked(coreApi.patch)
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValue(saved);
    serve({
      invoices: invoices.map((invoice) =>
        invoice.id === 1
          ? {
              ...invoice,
              receivedPaise: 8_300_000,
              receiptRate: 83.45,
              transferFeePaise: 0,
              inwardGstPaise: 0,
            }
          : invoice
      ),
    });
    const user = await renderLoaded();
    await user.selectOptions(screen.getByLabelText('Status'), 'paid');
    await chooseInvoiceAction('INV-005', 'Mark unpaid');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'That did not save. Try again.'
    );

    await chooseInvoiceAction('INV-001', 'Mark unpaid');
    await user.click(screen.getByRole('button', { name: 'Mark unpaid' }));

    await waitFor(() => expect(coreApi.patch).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    );
    expect(
      screen.queryByText('That did not save. Try again.')
    ).not.toBeInTheDocument();
  });

  it('previews the saved invoice in a dialog', async () => {
    await renderLoaded();

    await chooseInvoiceAction('INV-002', 'Preview');

    expect(
      screen.getByRole('dialog', { name: 'Preview INV-002' })
    ).toBeInTheDocument();
    expect(await screen.findByTitle('Invoice INV-002')).toHaveAttribute(
      'src',
      'blob:page-preview'
    );
    expect(coreApi.get).toHaveBeenCalledWith('/invoices/2/pdf', {
      responseType: 'blob',
    });
  });

  it('downloads the invoice as a file named for its number', async () => {
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement
    ) {
      names.push(this.download);
    });
    await renderLoaded();

    await chooseInvoiceAction('INV-002', 'Download');

    await waitFor(() => expect(names).toEqual(['INV-002.pdf']));
  });

  it('says so when a download fails, and clears the message on the next action', async () => {
    await renderLoaded();
    const original = vi.mocked(coreApi.get).getMockImplementation();
    vi.mocked(coreApi.get).mockImplementation((async (path: string) => {
      if (path === '/invoices/2/pdf') throw failure(500);
      return (original as (path: string) => Promise<unknown>)(path);
    }) as never);

    await chooseInvoiceAction('INV-002', 'Download');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'That did not download. Try again.'
    );

    await chooseInvoiceAction('INV-002', 'Email');
    expect(
      screen.queryByText('That did not download. Try again.')
    ).not.toBeInTheDocument();
  });

  it('opens the email dialog on the draft, and says who the invoice was sent to', async () => {
    vi.mocked(coreApi.post).mockResolvedValue(saved);
    const user = await renderLoaded();

    await chooseInvoiceAction('INV-002', 'Email');
    expect(
      screen.getByRole('dialog', { name: 'Email INV-002' })
    ).toBeInTheDocument();
    expect(await screen.findByLabelText('To')).toHaveValue(
      'michael@example.com'
    );
    await user.click(screen.getByRole('button', { name: 'Send' }));

    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
    expect(coreApi.post).toHaveBeenCalledWith(
      '/invoices/2/send',
      expect.objectContaining({ to: ['michael@example.com'] })
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      'Invoice INV-002 sent to michael@example.com.'
    );
  });

  it('opens the invoice dialog on the invoice, set up for its own project’s billing', async () => {
    await renderLoaded();

    // Website bills by the hour, Legacy portal by the unit.
    await chooseInvoiceAction('INV-002', 'Edit');
    expect(
      screen.getByRole('dialog', { name: 'Edit invoice' })
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Number')).toHaveValue('INV-002');
    expect(screen.getByLabelText('Line 1 hours')).toBeInTheDocument();
  });

  it('saves an edit to the invoice and asks for the list again', async () => {
    vi.mocked(coreApi.patch).mockResolvedValue(saved);
    const user = await renderLoaded();
    await chooseInvoiceAction('INV-002', 'Edit');

    await user.clear(screen.getByLabelText('Number'));
    await user.type(screen.getByLabelText('Number'), 'INV-002A');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(coreApi.patch).toHaveBeenCalledWith(
        '/invoices/2',
        expect.objectContaining({ number: 'INV-002A' })
      )
    );
    await waitFor(() => expect(gets('/invoices')).toHaveLength(2));
  });

  it('deletes an invoice only after the confirmation', async () => {
    vi.mocked(coreApi.delete).mockResolvedValue(saved);
    const user = await renderLoaded();

    await chooseInvoiceAction('INV-002', 'Delete');
    expect(screen.getByText('Delete invoice “INV-002”?')).toBeInTheDocument();
    expect(coreApi.delete).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Delete invoice' }));

    await waitFor(() =>
      expect(coreApi.delete).toHaveBeenCalledWith('/invoices/2')
    );
    await waitFor(() => expect(gets('/invoices')).toHaveLength(2));
  });
});

describe('InvoicesPage: adding an invoice', () => {
  const addDialog = async (user: Awaited<ReturnType<typeof renderLoaded>>) => {
    await user.click(screen.getByRole('button', { name: 'Add invoice' }));
    return within(await screen.findByRole('dialog', { name: 'New invoice' }));
  };

  it('opens New invoice with no project chosen', async () => {
    const user = await renderLoaded();

    const dialog = await addDialog(user);

    expect(await dialog.findByLabelText('Project')).toHaveDisplayValue(
      'Choose a project'
    );
    expect(dialog.getByLabelText('Project')).toBeEnabled();
  });

  it('says to choose a project, and posts nothing, when saved without one', async () => {
    const user = await renderLoaded();
    const dialog = await addDialog(user);
    await dialog.findByLabelText('Project');

    await user.click(dialog.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(
        document.getElementById('invoice-project-error')
      ).toHaveTextContent('Choose a project')
    );
    expect(coreApi.post).not.toHaveBeenCalled();
  });

  it('posts the invoice under the project chosen, closes, and asks for the list again', async () => {
    vi.mocked(coreApi.post).mockResolvedValue(saved);
    const user = await renderLoaded();
    const dialog = await addDialog(user);
    await user.selectOptions(
      await dialog.findByLabelText('Project'),
      'Billing'
    );
    await waitFor(() =>
      expect(dialog.getByLabelText('Line 1 description')).toHaveValue(
        'Asha Rao — Mobile'
      )
    );
    await user.type(dialog.getByLabelText('Number'), 'INV-9');
    await user.type(dialog.getByLabelText('Issue date'), '2026-12-01');
    const listed = gets('/invoices').length;

    await user.click(dialog.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(coreApi.post).toHaveBeenCalledWith(
        '/invoices',
        expect.objectContaining({ projectId: 4, number: 'INV-9' })
      )
    );
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
    await waitFor(() =>
      expect(gets('/invoices').length).toBeGreaterThan(listed)
    );
  });

  it('starts from nothing again after an invoice was edited', async () => {
    const user = await renderLoaded();
    await chooseInvoiceAction('INV-002', 'Edit');
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );

    const dialog = await addDialog(user);

    expect(await dialog.findByLabelText('Number')).toHaveValue('');
    expect(dialog.getByLabelText('Project')).toHaveDisplayValue(
      'Choose a project'
    );
  });
});

describe('InvoicesPage: what was received', () => {
  /** INV-005 (paid) with ₹83,000.50 recorded, converted at 83.456789, after fees and GST. */
  const withDetails = () =>
    invoices.map((invoice) =>
      invoice.number === 'INV-005'
        ? {
            ...invoice,
            receivedPaise: 8_300_050,
            tdsPercent: null,
            receiptRate: 83.456789,
            transferFeePaise: 25_000,
            inwardGstPaise: 4_500,
          }
        : invoice
    );

  it('has a Received column right after Amount', async () => {
    await renderLoaded();

    expect(
      screen.getAllByRole('columnheader').map((head) => head.textContent)
    ).toEqual([
      'Number',
      'Client',
      'Project',
      'Issued',
      'Due',
      'Amount',
      'Received',
      'Status',
      'Actions',
    ]);
  });

  it('shows what reached the bank in rupees on a paid invoice, and a dash on an unpaid one', async () => {
    serve({ invoices: withDetails() });
    const user = await renderLoaded();
    await user.selectOptions(screen.getByLabelText('Status'), 'all');

    const received = (number: string) =>
      (rowFor(number) as HTMLTableRowElement).cells[6];
    expect(
      within(received('INV-005')).getByRole('button', {
        name: /payment details for INV-005/i,
      })
    ).toHaveTextContent('₹83,000.50');
    expect(received('INV-002')).toHaveTextContent('—');
    expect(
      within(received('INV-002')).queryByRole('button')
    ).not.toBeInTheDocument();
  });

  it('shows the rest of how it was paid on hover, without opening a dialog', async () => {
    serve({ invoices: withDetails() });
    const user = await renderLoaded();
    await user.selectOptions(screen.getByLabelText('Status'), 'all');

    await user.hover(
      screen.getByRole('button', { name: /payment details for INV-005/i })
    );

    const popup = await screen.findByRole('dialog', {
      name: 'Payment details',
    });
    expect(
      Array.from(popup.querySelectorAll('dt')).map((term) => [
        term.textContent,
        term.nextElementSibling?.textContent,
      ])
    ).toEqual([
      ['Received', '₹83,000.50'],
      ['Rate', '₹83.456789 per $1'],
      ['Transfer fees', '₹250.00'],
      ['INW GST', '₹45.00'],
    ]);
  });
});
