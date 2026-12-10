import { useRef, useState, type ReactNode } from 'react';
import { buttonVariants } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { MoreMark } from '@/components/ui/marks';
import { useDeleteInvoice, useSetInvoicePaid } from './api';
import { InvoiceEmailDialog } from './invoice-email-dialog';
import { InvoicePaidDialog } from './invoice-paid-dialog';
import { downloadInvoicePdf, notSetUpMessage } from './invoice-pdf';
import { hasPaymentDetails } from './invoice-payment';
import { InvoicePreviewDialog } from './invoice-preview-dialog';
import type { InvoiceRow } from './schema';

/**
 * What a person can do to one invoice from a table row, all in one menu on the row: preview it, download it, email it,
 * mark it paid (a dialog asks how it was paid) or unpaid (which clears that, so it asks first when something was
 * recorded), edit it, duplicate it and, set apart, delete it. A project's Invoices tab and the Invoices page both list
 * invoices this way, so the actions live here once. Editing and duplicating are the page's own (they open its invoice
 * form), so the page hands over what each does.
 *
 * `messages` goes above the table, `rowActions(invoice, { onEdit, onDuplicate })` in each row's last cell and `dialogs`
 * anywhere on the page. `fallbackFocusId` is the element every dialog returns focus to when the row it was opened from
 * is gone.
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
  // What the chosen menu item does, kept until the menu has closed and given focus back to its button. A dialog opens
  // then, not at once: it notes which element had focus as it opened, and returns there when it closes, which must be
  // the row's Actions button and not an item that is already gone.
  const afterMenu = useRef<(() => void) | null>(null);
  const later = (action: () => void) => () => {
    afterMenu.current = action;
  };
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
    handlers: {
      onEdit: (invoice: InvoiceRow) => void;
      onDuplicate: (invoice: InvoiceRow) => void;
    }
  ): ReactNode {
    const triggerId = `invoice-actions-${invoice.id}`;
    return (
      <DropdownMenu>
        <DropdownMenuTrigger
          id={triggerId}
          aria-label={`Actions for ${invoice.number}`}
          className={buttonVariants({ variant: 'icon' })}
        >
          <MoreMark />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          aria-labelledby={triggerId}
          onCloseAutoFocus={() => {
            const action = afterMenu.current;
            afterMenu.current = null;
            // Radix focuses the button as this handler returns; a microtask runs after that.
            if (action) queueMicrotask(action);
          }}
        >
          <DropdownMenuItem
            onSelect={later(() => {
              setNotice(null);
              setPreviewing(invoice);
            })}
          >
            Preview
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={later(() => void download(invoice))}>
            Download
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={later(() => {
              setNotice(null);
              setEmailing(invoice);
            })}
          >
            Email
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={setPaid.isPending}
            onSelect={later(() => toggle(invoice))}
          >
            {invoice.paidDate ? 'Mark unpaid' : 'Mark paid'}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={later(() => handlers.onEdit(invoice))}>
            Edit
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={later(() => handlers.onDuplicate(invoice))}
          >
            Duplicate
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={later(() => setInvoiceToDelete(invoice))}>
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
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
