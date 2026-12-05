import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { useProjects } from './api';
import { InvoiceForm } from './invoice-form';
import type { InvoiceRow } from './schema';

interface InvoiceFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Adding: the project to start on. Leave it out to start with none (the Invoices page). Editing takes the invoice's own. */
  projectId?: number;
  /** Present when editing, absent when adding. A snapshot taken when the dialog was opened. */
  invoice?: InvoiceRow;
  /** Adding from this invoice: the form opens prefilled with a copy of it, on its project. */
  duplicateOf?: InvoiceRow;
  /** Where focus goes on close if the element that opened the dialog is gone (the empty state it came from). */
  fallbackFocusId?: string;
}

/**
 * The dialog around the invoice form: its title, a guard against closing while a save is under way, and the project
 * list the form is built from, which it reads itself so every page that opens it only says which project to start on.
 */
export function InvoiceFormDialog({
  open,
  onOpenChange,
  projectId,
  invoice,
  duplicateOf,
  fallbackFocusId,
}: InvoiceFormDialogProps) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        // Not while saving: a failure would land on a closed dialog and be lost.
        if (!busy) onOpenChange(next);
      }}
    >
      <DialogContent fallbackFocusId={fallbackFocusId} className="max-w-6xl">
        <DialogTitle>
          {invoice
            ? 'Edit invoice'
            : duplicateOf
            ? 'Duplicate invoice'
            : 'New invoice'}
        </DialogTitle>
        <DialogDescription>
          An invoice sent to the client, made of lines. Tick Mark as paid once
          it has been paid.
        </DialogDescription>
        {/* Mounted only while the dialog is open, so every opening starts from a fresh form and a fresh draft. */}
        <InvoiceEditor
          projectId={projectId}
          invoice={invoice}
          duplicateOf={duplicateOf}
          onBusyChange={setBusy}
          onClose={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

interface InvoiceEditorProps {
  projectId?: number;
  invoice?: InvoiceRow;
  duplicateOf?: InvoiceRow;
  onBusyChange: (busy: boolean) => void;
  onClose: () => void;
}

/** Waits for the project list, then hands it to the form: its first values (the start project's discount) need it. */
function InvoiceEditor({
  projectId,
  invoice,
  duplicateOf,
  onBusyChange,
  onClose,
}: InvoiceEditorProps) {
  const projects = useProjects();
  if (projects.data)
    return (
      <InvoiceForm
        projects={projects.data}
        projectId={projectId}
        invoice={invoice}
        duplicateOf={duplicateOf}
        onBusyChange={onBusyChange}
        onClose={onClose}
      />
    );
  if (projects.isError)
    return (
      <div role="alert" className="mt-6 grid justify-items-start gap-1">
        <p className="text-small font-semibold text-foreground">
          Could not load the projects.
        </p>
        <Button variant="quiet" onClick={() => void projects.refetch()}>
          Try again
        </Button>
      </div>
    );
  return (
    <p role="status" className="mt-6 text-body">
      Loading projects…
    </p>
  );
}
