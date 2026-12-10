import { formatRate } from '@/features/expenses/money';
import { neutraliseFormula, toCsv } from '@/lib/csv';
import { toAmountText } from '@/lib/money';
import { STATUS_LABELS, invoiceStatus, type InvoiceListRow } from './filters';

const HEADERS = [
  'Number',
  'Client',
  'Project',
  'Issued',
  'Due',
  'Paid',
  'Amount',
  'Tax',
  'Total',
  'Currency',
  'Status',
  // How it was paid, all rupees but the percent and the rate. Last, so the columns before them stay where they were.
  'Received (INR)',
  'TDS (%)',
  'Rate (INR per 1)',
  'Transfer fees (INR)',
  'INW GST (INR)',
];

/** Paise as plain rupees and paise (`250.00`); nothing recorded is an empty cell, a recorded zero is `0.00`. */
const rupees = (paise: number | null) =>
  paise === null ? '' : toAmountText(paise);
/** A percent or a rate as written (`10`, `83.456789`); nothing recorded is an empty cell, a recorded zero is `0`. */
const plain = (value: number | null) =>
  value === null ? '' : formatRate(value);

/**
 * One row per invoice, as listed. Dates stay `YYYY-MM-DD` and the money plain numbers of units and hundredths of the
 * invoice's own currency (`360.00`): the amount before tax, the tax and the total the client pays, then the currency's
 * code, so a spreadsheet can sort and filter them. After the status come the five payment details, empty until the
 * invoice was paid and its details recorded.
 */
export function invoicesToCsv(
  invoices: readonly InvoiceListRow[],
  today: string
): string {
  return toCsv(
    HEADERS,
    invoices.map((invoice) => [
      neutraliseFormula(invoice.number),
      neutraliseFormula(invoice.clientName),
      neutraliseFormula(invoice.projectName),
      invoice.issueDate,
      invoice.dueDate ?? '',
      invoice.paidDate ?? '',
      toAmountText(invoice.amountCents),
      toAmountText(invoice.taxCents),
      toAmountText(invoice.totalCents),
      invoice.currencyCode,
      STATUS_LABELS[invoiceStatus(invoice, today)],
      rupees(invoice.receivedPaise),
      plain(invoice.tdsPercent),
      plain(invoice.receiptRate),
      rupees(invoice.transferFeePaise),
      rupees(invoice.inwardGstPaise),
    ])
  );
}
