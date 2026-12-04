import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AxiosError } from 'axios';
import { useState } from 'react';
import { coreApi } from '@/lib/core-api';
import { inrInvoiceRow, invoiceRows } from '@/test/fixtures/projects';
import { renderWithProviders } from '@/test/utils';
import { InvoicePaidDialog } from './invoice-paid-dialog';
import { invoiceRowsSchema, type InvoiceRow } from './schema';

vi.mock('@/lib/core-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/core-api')>()),
  coreApi: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));

// A fixed "today", so the date the dialog starts on can be checked against an exact date.
vi.mock('@/lib/format', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/format')>()),
  localToday: () => '2026-11-20',
}));

const failure = (status: number) =>
  new AxiosError('failed', 'ERR_BAD_REQUEST', undefined, null, {
    status,
    data: {},
    statusText: String(status),
    headers: {},
    config: {} as never,
  });

/** What the service answers a write with; the dialog never reads it. */
const saved = {
  data: { statusCode: 200, message: 'saved', data: {}, meta: null },
};

const parse = (row: unknown): InvoiceRow =>
  invoiceRowsSchema.parse([row])[0] as InvoiceRow;

// INV-003 is in rupees (₹2,00,000.00 + 18% tax); INV-002 is in dollars ($12,000.00, no tax).
const rupees = parse(inrInvoiceRow);
const dollars = parse(invoiceRows[1]);

function open(invoice: InvoiceRow) {
  const onOpenChange = vi.fn();
  renderWithProviders(
    <InvoicePaidDialog open onOpenChange={onOpenChange} invoice={invoice} />
  );
  return onOpenChange;
}

/** The value beside a label in the totals at the bottom of the dialog. */
const total = (label: string) =>
  screen.getByText(label, { selector: 'dt' }).nextElementSibling as HTMLElement;

beforeEach(() => {
  vi.mocked(coreApi.patch).mockResolvedValue(saved);
});

afterEach(() => {
  vi.resetAllMocks();
});

describe('InvoicePaidDialog: an India invoice', () => {
  it('asks for the date, TDS and the received amount, and for nothing foreign', () => {
    open(rupees);

    expect(
      screen.getByRole('dialog', { name: 'Mark INV-003 paid' })
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Date paid')).toHaveValue('2026-11-20');
    expect(screen.getByLabelText('TDS (%)')).toHaveValue('');
    expect(screen.getByLabelText('Received amount (₹)')).toHaveValue('');
    expect(screen.queryByLabelText(/Rate/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Transfer fees/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/INW GST/)).not.toBeInTheDocument();
  });

  it('shows the subtotal, tax and total in rupees, with no discount line', () => {
    open(rupees);

    expect(total('Subtotal')).toHaveTextContent('₹2,00,000.00');
    expect(total('Tax')).toHaveTextContent('₹36,000.00');
    expect(total('Invoiced total')).toHaveTextContent('₹2,36,000.00');
    expect(
      screen.queryByText('Discount', { selector: 'dt' })
    ).not.toBeInTheDocument();
  });

  it('saves the date, the TDS and the received amount in paise, and closes', async () => {
    const user = userEvent.setup();
    const onOpenChange = open(rupees);

    await user.type(screen.getByLabelText('TDS (%)'), '10');
    await user.type(screen.getByLabelText('Received amount (₹)'), '212400');
    await user.click(screen.getByRole('button', { name: 'Mark paid' }));

    await waitFor(() =>
      expect(coreApi.patch).toHaveBeenCalledWith('/invoices/3', {
        paidDate: '2026-11-20',
        receivedPaise: 21_240_000,
        tdsPercent: 10,
      })
    );
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });
});

describe('InvoicePaidDialog: a foreign invoice', () => {
  it('asks for the date, the rate, the received amount, the fees and the GST, and not for TDS', () => {
    open(dollars);

    expect(screen.getByLabelText('Date paid')).toHaveValue('2026-11-20');
    expect(screen.getByLabelText('Rate (₹ per $1)')).toBeInTheDocument();
    expect(screen.getByLabelText('Received amount (₹)')).toHaveValue('');
    expect(screen.getByLabelText('Transfer fees (₹)')).toBeInTheDocument();
    expect(screen.getByLabelText('INW GST (₹)')).toBeInTheDocument();
    expect(screen.queryByLabelText(/TDS/)).not.toBeInTheDocument();
  });

  it('names the invoice’s own currency in the rate, and keeps the other amounts in rupees', () => {
    open({ ...dollars, currencyCode: 'EUR', currencySymbol: '€' });

    expect(screen.getByLabelText('Rate (₹ per €1)')).toBeInTheDocument();
    expect(screen.getByLabelText('Received amount (₹)')).toBeInTheDocument();
    expect(total('Subtotal')).toHaveTextContent('€12,000.00');
  });

  it('shows the totals in the invoice’s currency, with a discount line when there is a discount', () => {
    open({
      ...dollars,
      subtotalCents: 1_200_000,
      amountCents: 1_080_000,
      discountPercent: 10,
      totalCents: 1_080_000,
    });

    expect(total('Subtotal')).toHaveTextContent('$12,000.00');
    expect(total('Discount')).toHaveTextContent('$1,200.00');
    expect(total('Tax')).toHaveTextContent('$0.00');
    expect(total('Invoiced total')).toHaveTextContent('$10,800.00');
  });

  it('saves the rate, the received amount and the fees in paise, a blank GST as 0', async () => {
    const user = userEvent.setup();
    open(dollars);

    await user.type(screen.getByLabelText('Rate (₹ per $1)'), '83.45');
    await user.type(screen.getByLabelText('Received amount (₹)'), '83000.50');
    await user.type(screen.getByLabelText('Transfer fees (₹)'), '250');
    await user.click(screen.getByRole('button', { name: 'Mark paid' }));

    await waitFor(() =>
      expect(coreApi.patch).toHaveBeenCalledWith('/invoices/2', {
        paidDate: '2026-11-20',
        receivedPaise: 8_300_050,
        receiptRate: 83.45,
        transferFeePaise: 25_000,
        inwardGstPaise: 0,
      })
    );
  });

  it('asks for the rate and the received amount, and sends nothing until they are given', async () => {
    const user = userEvent.setup();
    open(dollars);

    await user.click(screen.getByRole('button', { name: 'Mark paid' }));

    expect(await screen.findByText('Enter a rate')).toBeInTheDocument();
    expect(screen.getByText('Enter an amount')).toBeInTheDocument();
    expect(coreApi.patch).not.toHaveBeenCalled();
  });

  it('asks for the date when it is cleared', async () => {
    const user = userEvent.setup();
    open(dollars);

    fireEvent.change(screen.getByLabelText('Date paid'), {
      target: { value: '' },
    });
    await user.click(screen.getByRole('button', { name: 'Mark paid' }));

    expect(
      await screen.findByText('Date paid is required')
    ).toBeInTheDocument();
    expect(coreApi.patch).not.toHaveBeenCalled();
  });
});

describe('InvoicePaidDialog: saving', () => {
  async function fillAndSubmit(user: ReturnType<typeof userEvent.setup>) {
    await user.type(screen.getByLabelText('TDS (%)'), '10');
    await user.type(screen.getByLabelText('Received amount (₹)'), '212400');
    await user.click(screen.getByRole('button', { name: 'Mark paid' }));
  }

  it('sends one request however often Mark paid is clicked while it is saving', async () => {
    let release: () => void = () => undefined;
    vi.mocked(coreApi.patch).mockReturnValue(
      new Promise((resolve) => {
        release = () => resolve(saved);
      }) as never
    );
    const user = userEvent.setup();
    const onOpenChange = open(rupees);

    await fillAndSubmit(user);
    const button = screen.getByRole('button', { name: 'Mark paid' });
    await waitFor(() => expect(button).toBeDisabled());
    await user.click(button);
    release();

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.patch).toHaveBeenCalledTimes(1);
  });

  it('says so and keeps what was typed when the save fails', async () => {
    vi.mocked(coreApi.patch).mockRejectedValue(new Error('down'));
    const user = userEvent.setup();
    const onOpenChange = open(rupees);

    await fillAndSubmit(user);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'That did not save. Try again.'
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByLabelText('Received amount (₹)')).toHaveValue('212400');
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('says the invoice was removed elsewhere when the service has no such invoice', async () => {
    vi.mocked(coreApi.patch).mockRejectedValue(failure(404));
    const user = userEvent.setup();
    open(rupees);

    await fillAndSubmit(user);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This invoice was removed elsewhere, so it cannot be marked paid. Close this dialog and refresh.'
    );
  });

  it('saves nothing on Cancel, and starts blank again when it is reopened', async () => {
    function Reopen() {
      const [isOpen, setOpen] = useState(false);
      return (
        <>
          <button onClick={() => setOpen(true)}>Open</button>
          <InvoicePaidDialog
            open={isOpen}
            onOpenChange={setOpen}
            invoice={rupees}
          />
        </>
      );
    }
    const user = userEvent.setup();
    renderWithProviders(<Reopen />);

    await user.click(screen.getByRole('button', { name: 'Open' }));
    await user.type(screen.getByLabelText('Received amount (₹)'), '5');
    fireEvent.change(screen.getByLabelText('Date paid'), {
      target: { value: '2026-10-01' },
    });
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
    expect(coreApi.patch).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Open' }));

    expect(screen.getByLabelText('Received amount (₹)')).toHaveValue('');
    expect(screen.getByLabelText('Date paid')).toHaveValue('2026-11-20');
  });
});
