import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ReceivedCell } from './invoice-received-cell';

// Invoice INV-001 in rupees: ₹2,12,400.00 reached the bank after 10% TDS.
const rupees = {
  number: 'INV-001',
  currencyCode: 'INR',
  currencySymbol: '₹',
  receivedPaise: 21_240_000,
  tdsPercent: 10,
  receiptRate: null,
  transferFeePaise: null,
  inwardGstPaise: null,
};

// Invoice INV-002 in dollars: ₹83,000.50 reached the bank, converted at 83.456789, after fees and INW GST.
const dollars = {
  number: 'INV-002',
  currencyCode: 'USD',
  currencySymbol: '$',
  receivedPaise: 8_300_050,
  tdsPercent: null,
  receiptRate: 83.456789,
  transferFeePaise: 25_000,
  inwardGstPaise: 4_500,
};

const nothing = {
  receivedPaise: null,
  tdsPercent: null,
  receiptRate: null,
  transferFeePaise: null,
  inwardGstPaise: null,
};

const trigger = (number: string) =>
  screen.getByRole('button', {
    name: new RegExp(`payment details for ${number}`, 'i'),
  });

const popup = () => screen.findByRole('dialog', { name: 'Payment details' });

/** The popup's label and value pairs, in the order they are shown. */
const rows = (box: HTMLElement) =>
  Array.from(box.querySelectorAll('dt')).map((term) => [
    term.textContent,
    term.nextElementSibling?.textContent,
  ]);

const closed = () =>
  waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

describe('ReceivedCell', () => {
  it('shows a dash, and no button, when nothing was received', () => {
    render(<ReceivedCell invoice={{ ...rupees, ...nothing }} />);

    expect(screen.getByText('—')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('is named by its amount, so a screen reader hears it in the column, and the invoice it belongs to', () => {
    render(<ReceivedCell invoice={rupees} />);

    expect(trigger('INV-001')).toHaveAccessibleName(
      '₹2,12,400.00 payment details for INV-001'
    );
  });

  it('describes itself with the rest of how it was paid, without the popup being open', () => {
    const { unmount } = render(<ReceivedCell invoice={rupees} />);
    expect(trigger('INV-001')).toHaveAccessibleDescription(
      'Received ₹2,12,400.00, TDS 10%'
    );
    unmount();

    render(<ReceivedCell invoice={dollars} />);
    expect(trigger('INV-002')).toHaveAccessibleDescription(
      'Received ₹83,000.50, Rate ₹83.456789 per $1, Transfer fees ₹250.00, INW GST ₹45.00'
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows what reached the bank in rupees, and the TDS of an INR invoice on hover', async () => {
    render(<ReceivedCell invoice={rupees} />);

    expect(trigger('INV-001')).toHaveTextContent('₹2,12,400.00');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await userEvent.hover(trigger('INV-001'));

    expect(rows(await popup())).toEqual([
      ['Received', '₹2,12,400.00'],
      ['TDS', '10%'],
    ]);
  });

  it('closes when the pointer leaves', async () => {
    render(<ReceivedCell invoice={rupees} />);
    await userEvent.hover(trigger('INV-001'));
    await popup();

    await userEvent.unhover(trigger('INV-001'));

    await closed();
  });

  it('shows the rate, the fees and the GST of a foreign invoice, the rate in its currency', async () => {
    render(<ReceivedCell invoice={dollars} />);

    await userEvent.hover(trigger('INV-002'));

    expect(rows(await popup())).toEqual([
      ['Received', '₹83,000.50'],
      ['Rate', '₹83.456789 per $1'],
      ['Transfer fees', '₹250.00'],
      ['INW GST', '₹45.00'],
    ]);
  });

  it('shows a recorded zero, and leaves out what was never recorded', async () => {
    render(
      <ReceivedCell
        invoice={{ ...dollars, transferFeePaise: 0, inwardGstPaise: null }}
      />
    );

    await userEvent.hover(trigger('INV-002'));

    expect(rows(await popup())).toEqual([
      ['Received', '₹83,000.50'],
      ['Rate', '₹83.456789 per $1'],
      ['Transfer fees', '₹0.00'],
    ]);
  });

  it('shows a recorded TDS of 0%', async () => {
    render(<ReceivedCell invoice={{ ...rupees, tdsPercent: 0 }} />);

    await userEvent.hover(trigger('INV-001'));

    expect(rows(await popup())).toContainEqual(['TDS', '0%']);
  });

  it('opens with the keyboard, and Escape closes it with focus still on the amount', async () => {
    render(<ReceivedCell invoice={rupees} />);

    await userEvent.tab();

    expect(trigger('INV-001')).toHaveFocus();
    await popup();

    await userEvent.keyboard('{Escape}');

    await closed();
    expect(trigger('INV-001')).toHaveFocus();
  });

  it('does not move focus into the popup when hover opens it', async () => {
    render(<ReceivedCell invoice={rupees} />);
    const before = document.activeElement;

    await userEvent.hover(trigger('INV-001'));
    const box = await popup();

    expect(document.activeElement).toBe(before);
    expect(box).not.toContainElement(document.activeElement as HTMLElement);
  });

  it('opens on a click, and a second click does not close it', async () => {
    render(<ReceivedCell invoice={rupees} />);

    await userEvent.click(trigger('INV-001'));
    await popup();
    await userEvent.click(trigger('INV-001'));

    expect(await popup()).toBeInTheDocument();
  });
});
