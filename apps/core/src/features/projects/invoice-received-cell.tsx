import { useId, useState } from 'react';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { formatMoney, formatRate } from '@/features/expenses/money';
import type { InvoiceRow } from './schema';

const NONE = '—';

// What reached the bank, the fees and the GST are always rupees, whatever the invoice was issued in.
const RUPEES = { currencyCode: 'INR', currencySymbol: '₹' };

interface ReceivedCellProps {
  invoice: Pick<
    InvoiceRow,
    | 'number'
    | 'currencyCode'
    | 'currencySymbol'
    | 'receivedPaise'
    | 'tdsPercent'
    | 'receiptRate'
    | 'transferFeePaise'
    | 'inwardGstPaise'
  >;
}

/**
 * What an invoice was paid with: the amount that reached the bank, and, one hover away, the rest of how it arrived (the
 * TDS of an invoice in INR, or the rate, the fees and the GST of any other). A dash while nothing is recorded.
 *
 * The popup opens when a mouse comes over the amount, when keyboard focus lands on it, and on a click or tap, which
 * never closes it: Radix's own click would toggle, and a tap that has already focused the button would shut it again.
 * It closes when the mouse leaves, on blur, on Escape and on a press outside.
 */
export function ReceivedCell({ invoice }: ReceivedCellProps) {
  const [open, setOpen] = useState(false);
  const descriptionId = useId();
  if (invoice.receivedPaise === null) return NONE;

  const rupees = (paise: number) => formatMoney(paise, RUPEES);
  // A field that was never recorded is left out; one recorded as zero is shown as zero.
  const rows: [label: string, value: string][] = [
    ['Received', rupees(invoice.receivedPaise)],
  ];
  if (invoice.tdsPercent !== null)
    rows.push(['TDS', `${formatRate(invoice.tdsPercent)}%`]);
  if (invoice.receiptRate !== null)
    rows.push([
      'Rate',
      `₹${formatRate(invoice.receiptRate)} per ${invoice.currencySymbol}1`,
    ]);
  if (invoice.transferFeePaise !== null)
    rows.push(['Transfer fees', rupees(invoice.transferFeePaise)]);
  if (invoice.inwardGstPaise !== null)
    rows.push(['INW GST', rupees(invoice.inwardGstPaise)]);

  // What a screen reader hears from the button: the details, spoken, since the popup itself is never reached.
  const summary = rows.map(([label, value]) => `${label} ${value}`).join(', ');

  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-describedby={descriptionId}
            className="tabular inline-flex min-h-11 items-center decoration-teal decoration-2 underline-offset-[0.25em] hover:underline focus-visible:underline"
            onPointerEnter={(event) => {
              if (event.pointerType === 'mouse') setOpen(true);
            }}
            onPointerLeave={(event) => {
              if (event.pointerType === 'mouse') setOpen(false);
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => setOpen(false)}
            onClick={(event) => {
              event.preventDefault();
              setOpen(true);
            }}
          >
            {rupees(invoice.receivedPaise)}
            <span className="sr-only">
              {' '}
              payment details for {invoice.number}
            </span>
          </button>
        </PopoverTrigger>
        <PopoverContent
          aria-label="Payment details"
          className="w-64"
          align="end"
          // Hovering must never take focus from where it is, going in or coming out: Radix would hand focus back to the
          // button on close, and the button's own focus handler would open the popup again.
          onOpenAutoFocus={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => event.preventDefault()}
        >
          <dl className="grid gap-1 text-small">
            {rows.map(([label, value]) => (
              <div
                key={label}
                className="flex items-baseline justify-between gap-4"
              >
                <dt>{label}</dt>
                <dd className="tabular">{value}</dd>
              </div>
            ))}
          </dl>
        </PopoverContent>
      </Popover>
      <span id={descriptionId} className="sr-only">
        {summary}
      </span>
    </>
  );
}
