import { useMemo, useState } from 'react';
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom';
import { PageHeader } from '@/components/page-header';
import { QueryBoundary } from '@/components/query-boundary';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { LinkArrow } from '@/components/ui/link-arrow';
import { Panel } from '@/components/ui/panel';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { formatMoney } from '@/features/expenses/money';
import { statusOf } from '@/lib/core-api';
import { formatDate } from '@/lib/format';
import {
  useDeleteProject,
  useInvoices,
  useProject,
  useProjectResources,
} from './api';
import { useInvoiceActions } from './invoice-actions';
import { InvoiceFormDialog } from './invoice-form-dialog';
import { ReceivedCell } from './invoice-received-cell';
import { ProjectFormDialog } from './project-form-dialog';
import { ProjectOverview } from './project-overview';
import { ProjectStatusBadge } from './project-status-badge';
import { ResourcesPanel } from './resources-panel';
import { sortInvoices, type InvoiceRow } from './schema';

// The focus fallback for every dialog on this page: <main> is not focusable, and Add invoice is always there.
const NONE = '—';
const INT32_MAX = 2_147_483_647;

// The page's tabs, in order. The chosen one is the `tab` in the address, so a reload, Back or a link lands on it.
const TABS = ['overview', 'invoices', 'resources'] as const;
type Tab = (typeof TABS)[number];
const tabOf = (value: string | null): Tab =>
  TABS.find((tab) => tab === value) ?? 'overview';

const backLink =
  'mb-4 inline-flex min-h-11 items-center font-semibold decoration-teal decoration-2 underline-offset-[0.25em] hover:underline focus-visible:underline';

function ProjectNotFound() {
  return (
    <>
      <PageHeader title="Project not found" />
      <Panel>
        <div className="grid justify-items-start gap-2 p-6">
          <p className="text-body">
            This project does not exist, or it was deleted.
          </p>
          <LinkArrow to="/projects">Back to projects</LinkArrow>
        </div>
      </Panel>
    </>
  );
}

/** A tab's name with how many it holds, once that is known: "Invoices 4". */
function TabLabel({ label, count }: { label: string; count?: number }) {
  if (count === undefined) return label;
  return (
    <>
      {label} <span className="tabular ml-1.5 font-normal">{count}</span>
    </>
  );
}

export function ProjectDetailPage() {
  const { id = '' } = useParams();
  // Only a plain positive integer the service could hold is worth asking about; anything else is not a project.
  const projectId = /^[1-9]\d{0,9}$/.test(id) ? Number(id) : 0;
  if (projectId < 1 || projectId > INT32_MAX) return <ProjectNotFound />;
  return <ProjectDetail projectId={projectId} />;
}

function ProjectDetail({ projectId }: { projectId: number }) {
  const navigate = useNavigate();
  const project = useProject(projectId);
  const invoices = useInvoices(projectId);
  // Also read by the Resources tab itself; the same query, so this only adds the count to the tab's name.
  const resources = useProjectResources(projectId);
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = tabOf(searchParams.get('tab'));
  const removeProject = useDeleteProject();
  const actions = useInvoiceActions('add-invoice');
  const [projectForm, setProjectForm] = useState(false);
  const [invoiceForm, setInvoiceForm] = useState<{
    open: boolean;
    invoice?: InvoiceRow;
    duplicateOf?: InvoiceRow;
  }>({ open: false });
  const [deletingProject, setDeletingProject] = useState(false);

  const rows = useMemo(
    () => sortInvoices(invoices.data ?? []),
    [invoices.data]
  );

  if (statusOf(project.error) === 404) return <ProjectNotFound />;

  const data = project.data;

  // The overview is the bare address; every other tab is `?tab=`. Replacing the entry keeps Back for leaving the page.
  function showTab(next: string) {
    setSearchParams(next === 'overview' ? {} : { tab: next }, {
      replace: true,
    });
  }

  return (
    <>
      <Link to="/projects" className={backLink}>
        Back to projects
      </Link>
      <PageHeader
        title={data?.name ?? 'Project'}
        badge={
          data ? <ProjectStatusBadge status={data.projectStatus} /> : undefined
        }
      >
        {data ? (
          <>
            <Button variant="quiet" onClick={() => setProjectForm(true)}>
              Edit project
            </Button>
            <Button variant="quiet" onClick={() => setDeletingProject(true)}>
              Delete project
            </Button>
            <Button
              id="add-invoice"
              onClick={() => setInvoiceForm({ open: true })}
            >
              Add invoice
            </Button>
          </>
        ) : null}
      </PageHeader>

      <QueryBoundary
        isLoading={project.isLoading}
        isError={project.isError}
        onRetry={() => {
          void project.refetch();
          void invoices.refetch();
        }}
        isEmpty={false}
        empty={null}
      >
        {data ? (
          <Tabs value={tab} onValueChange={showTab}>
            <TabsList aria-label="Project sections">
              <TabsTrigger value="overview">Overview</TabsTrigger>
              <TabsTrigger value="invoices">
                <TabLabel label="Invoices" count={invoices.data?.length} />
              </TabsTrigger>
              <TabsTrigger value="resources">
                <TabLabel label="Resources" count={resources.data?.length} />
              </TabsTrigger>
            </TabsList>

            <TabsContent value="overview">
              <ProjectOverview project={data} invoices={invoices.data} />
            </TabsContent>

            <TabsContent value="invoices">
              {actions.messages}

              <Panel>
                <QueryBoundary
                  isLoading={invoices.isLoading}
                  isError={invoices.isError}
                  onRetry={() => void invoices.refetch()}
                  isEmpty={!invoices.data?.length}
                  empty={
                    <div className="grid justify-items-start gap-1">
                      <p className="text-body">No invoices yet.</p>
                      <Button
                        variant="quiet"
                        onClick={() => setInvoiceForm({ open: true })}
                      >
                        Add the first invoice
                      </Button>
                    </div>
                  }
                >
                  <Table aria-label="Invoices">
                    <TableHeader>
                      <TableRow>
                        <TableHead>Number</TableHead>
                        <TableHead>Issued</TableHead>
                        <TableHead>Due</TableHead>
                        <TableHead className="text-right">Amount</TableHead>
                        <TableHead className="text-right">Received</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {rows.map((invoice) => (
                        <TableRow key={invoice.id}>
                          <TableCell className="min-w-[10rem]">
                            <span className="block font-semibold">
                              {invoice.number}
                            </span>
                            {invoice.description ? (
                              <span className="block text-small">
                                {invoice.description}
                              </span>
                            ) : null}
                          </TableCell>
                          <TableCell className="tabular whitespace-nowrap">
                            {formatDate(invoice.issueDate)}
                          </TableCell>
                          <TableCell className="tabular whitespace-nowrap">
                            {invoice.dueDate
                              ? formatDate(invoice.dueDate)
                              : NONE}
                          </TableCell>
                          <TableCell className="tabular text-right">
                            {formatMoney(invoice.totalCents, invoice)}
                          </TableCell>
                          <TableCell className="text-right">
                            <ReceivedCell invoice={invoice} />
                          </TableCell>
                          <TableCell>
                            {invoice.paidDate ? (
                              <Badge variant="outline">
                                Paid {formatDate(invoice.paidDate)}
                              </Badge>
                            ) : (
                              <Badge>Unpaid</Badge>
                            )}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-right">
                            {actions.rowActions(invoice, {
                              onEdit: (row) =>
                                setInvoiceForm({ open: true, invoice: row }),
                              onDuplicate: (row) =>
                                setInvoiceForm({
                                  open: true,
                                  duplicateOf: row,
                                }),
                            })}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </QueryBoundary>
              </Panel>
            </TabsContent>

            <TabsContent value="resources">
              <ResourcesPanel
                projectId={projectId}
                billingType={data.billingType}
              />
            </TabsContent>
          </Tabs>
        ) : null}
      </QueryBoundary>

      <ProjectFormDialog
        open={projectForm}
        onOpenChange={setProjectForm}
        project={data}
        fallbackFocusId="add-invoice"
      />

      <InvoiceFormDialog
        open={invoiceForm.open}
        onOpenChange={(open) =>
          setInvoiceForm((current) => ({ ...current, open }))
        }
        projectId={projectId}
        invoice={invoiceForm.invoice}
        duplicateOf={invoiceForm.duplicateOf}
        fallbackFocusId="add-invoice"
      />

      <ConfirmDialog
        open={deletingProject}
        onOpenChange={setDeletingProject}
        title={`Delete project “${data?.name ?? ''}”?`}
        description="Its resources and invoices are deleted with it. This cannot be undone."
        confirmLabel="Delete project"
        fallbackFocusId="add-invoice"
        onConfirm={async () => {
          await removeProject.mutateAsync(projectId);
          navigate('/projects');
        }}
      />

      {actions.dialogs}
    </>
  );
}
