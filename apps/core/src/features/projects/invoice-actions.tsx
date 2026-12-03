import { useState, type ReactNode } from 'react';
import {
  LuCircleCheck,
  LuDownload,
  LuEye,
  LuMail,
  LuPencil,
  LuTrash2,
  LuUndo2,
} from 'react-icons/lu';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { IconButton } from '@/components/ui/icon-button';
import { useDeleteInvoice, useSetInvoicePaid } from './api';
import { InvoiceEmailDialog } from './invoice-email-dialog';
import { InvoicePaidDialog } from './invoice-paid-dialog';
import { downloadInvoicePdf, notSetUpMessage } from './invoice-pdf';
import { hasPaymentDetails } from './invoice-payment';
import { InvoicePreviewDialog } from './invoice-preview-dialog';
import type { InvoiceRow } from './schema';

/**
 * What a person can do to one invoice from a table row: preview it, download it, email it, mark it paid (a dialog asks
 * how it was paid) or unpaid (which clears that, so it asks first when something was recorded), edit it and delete it. A project's Invoices tab and the Invoices page both list invoices this way, so the actions
 * live here once. Editing is the page's own (its form needs the invoice's project), so the page hands over what Edit
 * does.
 *
 * `messages` goes above the table, `rowActions(invoice, onEdit)` in each row's last cell and `dialogs` anywhere on the
 * page. `fallbackFocusId` is the element every dialog returns focus to when the row it was opened from is gone.
 */
export function useInvoiceActions(fallbackFocusId: string) {
  const removeInvoice = useDeleteInvoice();
  const setPaid = useSetInvoicePaid();
  const [invoiceToDelete, setInvoiceToDelete] = useState<InvoiceRow | null>(
    null
  );
  const [paidFailed, setPaidFailed] = useState(false);
  const [paying, setPaying] = useState<InvoiceRow | null>(null);
  const [unmarking, setUnmarking] = useState<InvoiceRow | null>(null);
  const [previewing, setPreviewing] = useState<InvoiceRow | null>(null);
  const [emailing, setEmailing] = useState<InvoiceRow | null>(null);
  // The one line about a document action: a download that failed, or an email that went out.
  const [notice, setNotice] = useState<{
    kind: 'sent' | 'failed';
    text: string;
  } | null>(null);

  /** Straight to unpaid, for an invoice with nothing recorded to lose. */
  async function markUnpaid(invoice: InvoiceRow) {
    setPaidFailed(false);
    try {
      await setPaid.mutateAsync({ id: invoice.id, paidDate: null });
    } catch {
      setPaidFailed(true);
    }
  }

  function toggle(invoice: InvoiceRow) {
    // Whichever way it goes from here, an old failure is no longer the page's news.
    setPaidFailed(false);
    if (!invoice.paidDate) {
      setNotice(null);
      setPaying(invoice);
    } else if (hasPaymentDetails(invoice)) setUnmarking(invoice);
    else void markUnpaid(invoice);
  }

  async function download(invoice: InvoiceRow) {
    setNotice(null);
    try {
      await downloadInvoicePdf(invoice);
    } catch (error) {
      setNotice({
        kind: 'failed',
        text: notSetUpMessage(error) ?? 'That did not download. Try again.',
      });
    }
  }

  const messages: ReactNode = (
    <>
      {paidFailed ? (
        <p
          role="alert"
          className="mb-4 text-small font-semibold text-foreground"
        >
          That did not save. Try again.
        </p>
      ) : null}
      {notice ? (
        <p
          role={notice.kind === 'failed' ? 'alert' : 'status'}
          className="mb-4 text-small font-semibold text-foreground"
        >
          {notice.text}
        </p>
      ) : null}
    </>
  );

  function rowActions(
    invoice: InvoiceRow,
    onEdit: (invoice: InvoiceRow) => void
  ): ReactNode {
    return (
      <>
        <IconButton
          label={`Preview ${invoice.number}`}
          icon={LuEye}
          onClick={() => {
            setNotice(null);
            setPreviewing(invoice);
          }}
        />
        <IconButton
          label={`Download ${invoice.number}`}
          icon={LuDownload}
          onClick={() => void download(invoice)}
        />
        <IconButton
          label={`Email ${invoice.number}`}
          icon={LuMail}
          onClick={() => {
            setNotice(null);
            setEmailing(invoice);
          }}
        />
        <IconButton
          label={`${invoice.paidDate ? 'Mark unpaid' : 'Mark paid'} ${
            invoice.number
          }`}
          icon={invoice.paidDate ? LuUndo2 : LuCircleCheck}
          disabled={setPaid.isPending}
          onClick={() => toggle(invoice)}
        />
        <IconButton
          label={`Edit ${invoice.number}`}
          icon={LuPencil}
          onClick={() => onEdit(invoice)}
        />
        <IconButton
          label={`Delete ${invoice.number}`}
          icon={LuTrash2}
          onClick={() => setInvoiceToDelete(invoice)}
        />
      </>
    );
  }

  const dialogs: ReactNode = (
    <>
      <InvoicePaidDialog
        open={paying !== null}
        onOpenChange={(open) => {
          if (!open) setPaying(null);
        }}
        invoice={paying}
        fallbackFocusId={fallbackFocusId}
      />

      <ConfirmDialog
        open={unmarking !== null}
        onOpenChange={(open) => {
          if (!open) setUnmarking(null);
        }}
        title={`Mark ${unmarking?.number ?? ''} unpaid?`}
        description="This clears the payment details recorded for it."
        confirmLabel="Mark unpaid"
        fallbackFocusId={fallbackFocusId}
        onConfirm={async () => {
          if (unmarking)
            await setPaid.mutateAsync({ id: unmarking.id, paidDate: null });
        }}
      />

      <ConfirmDialog
        open={invoiceToDelete !== null}
        onOpenChange={(open) => {
          if (!open) setInvoiceToDelete(null);
        }}
        title={`Delete invoice “${invoiceToDelete?.number ?? ''}”?`}
        description="This cannot be undone."
        confirmLabel="Delete invoice"
        fallbackFocusId={fallbackFocusId}
        onConfirm={async () => {
          if (invoiceToDelete)
            await removeInvoice.mutateAsync(invoiceToDelete.id);
        }}
      />

      <InvoicePreviewDialog
        open={previewing !== null}
        onOpenChange={(open) => {
          if (!open) setPreviewing(null);
        }}
        invoice={previewing}
        fallbackFocusId={fallbackFocusId}
      />

      <InvoiceEmailDialog
        open={emailing !== null}
        onOpenChange={(open) => {
          if (!open) setEmailing(null);
        }}
        invoice={emailing}
        onSent={(text) => setNotice({ kind: 'sent', text })}
        fallbackFocusId={fallbackFocusId}
      />
    </>
  );

  return { messages, rowActions, dialogs };
}
