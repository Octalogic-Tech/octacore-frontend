import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AxiosError } from 'axios';
import { coreApi } from '@/lib/core-api';
import { clientsEnvelope } from '@/test/fixtures/clients';
import { countriesEnvelope } from '@/test/fixtures/countries';
import { peopleEnvelope } from '@/test/fixtures/people';
import { projectRows } from '@/test/fixtures/projects';
import { technologiesEnvelope } from '@/test/fixtures/technologies';
import { renderWithProviders } from '@/test/utils';
import { CLIENT_COUNTRY_SENTENCE, NO_RATE_SENTENCE } from './billing';
import { ProjectFormDialog } from './project-form-dialog';
import { projectRowsSchema, type ProjectRow } from './schema';

vi.mock('@/lib/core-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/core-api')>()),
  coreApi: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));

const [website, , legacy] = projectRowsSchema.parse(projectRows);

const onOpenChange = vi.fn();

/** What the service answers a save with; the dialog never reads it. */
const saved = {
  data: { statusCode: 200, message: 'saved', data: {}, meta: null },
};

function openDialog(props: { project?: ProjectRow } = {}) {
  return renderWithProviders(
    <ProjectFormDialog open onOpenChange={onOpenChange} {...props} />
  );
}

beforeEach(() => {
  vi.mocked(coreApi.get).mockImplementation((async (path: string) => {
    if (path === '/clients') return { data: clientsEnvelope() };
    if (path === '/countries') return { data: countriesEnvelope() };
    if (path === '/technologies') return { data: technologiesEnvelope() };
    if (path === '/people') return { data: peopleEnvelope() };
    throw new Error(`unexpected GET ${path}`);
  }) as never);
});

afterEach(() => {
  vi.resetAllMocks();
});

describe('ProjectFormDialog: adding', () => {
  it('creates the project with the body the service expects', async () => {
    vi.mocked(coreApi.post).mockResolvedValue(saved);
    const user = userEvent.setup();
    openDialog();
    expect(
      screen.getByRole('dialog', { name: 'New project' })
    ).toBeInTheDocument();
    await user.type(screen.getByLabelText('Name'), 'Hooli');
    await user.type(screen.getByLabelText('Description'), 'Search and more.');
    await screen.findByRole('option', { name: 'Acme' });
    await user.selectOptions(screen.getByLabelText('Client'), 'Acme');
    await user.selectOptions(screen.getByLabelText('Project type'), 'Product');
    await user.selectOptions(screen.getByLabelText('Billing type'), 'Retainer');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.post).toHaveBeenCalledTimes(1);
    expect(coreApi.post).toHaveBeenCalledWith('/projects', {
      name: 'Hooli',
      description: 'Search and more.',
      clientId: 1,
      countryId: null,
      projectType: 'product',
      billingType: 'retainer',
      key: null,
      billingAddress: null,
      discountPercent: 0,
      projectStatus: 'active',
      startDate: null,
      endDate: null,
      managerId: null,
      technologyIds: [],
    });
  });

  it('sends nulls for what is left empty', async () => {
    vi.mocked(coreApi.post).mockResolvedValue(saved);
    const user = userEvent.setup();
    openDialog();
    await user.type(screen.getByLabelText('Name'), 'Hooli');
    await user.selectOptions(
      screen.getByLabelText('Project type'),
      'Resource augmentation'
    );
    await user.selectOptions(
      screen.getByLabelText('Billing type'),
      'Fixed cost'
    );
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.post).toHaveBeenCalledWith('/projects', {
      name: 'Hooli',
      description: null,
      clientId: null,
      countryId: null,
      projectType: 'resource_augmentation',
      billingType: 'fixed_cost',
      key: null,
      billingAddress: null,
      discountPercent: 0,
      projectStatus: 'active',
      startDate: null,
      endDate: null,
      managerId: null,
      technologyIds: [],
    });
  });

  it('asks for a name and both types, and sends nothing', async () => {
    const user = userEvent.setup();
    openDialog();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Name is required')).toBeInTheDocument();
    expect(screen.getByText('Choose a project type')).toBeInTheDocument();
    expect(screen.getByText('Choose a billing type')).toBeInTheDocument();
    expect(coreApi.post).not.toHaveBeenCalled();
  });

  it('says so, and stays open, when the save fails', async () => {
    vi.mocked(coreApi.post).mockRejectedValue(new Error('down'));
    const user = userEvent.setup();
    openDialog();
    await user.type(screen.getByLabelText('Name'), 'Hooli');
    await user.selectOptions(screen.getByLabelText('Project type'), 'Product');
    await user.selectOptions(screen.getByLabelText('Billing type'), 'Retainer');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'That did not save. Try again.'
    );
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });
});

describe('ProjectFormDialog: editing', () => {
  it('opens on the project and sends PATCH with null for a cleared field', async () => {
    vi.mocked(coreApi.patch).mockResolvedValue(saved);
    const user = userEvent.setup();
    openDialog({ project: website });
    expect(
      screen.getByRole('dialog', { name: 'Edit project' })
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Name')).toHaveValue('Website');
    expect(screen.getByLabelText('Project type')).toHaveValue(
      'resource_augmentation'
    );
    expect(screen.getByLabelText('Billing type')).toHaveValue('retainer');
    await screen.findByRole('option', { name: 'Acme' });
    expect(screen.getByLabelText('Client')).toHaveValue('1');
    await user.clear(screen.getByLabelText('Description'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.post).not.toHaveBeenCalled();
    expect(coreApi.patch).toHaveBeenCalledWith('/projects/1', {
      name: 'Website',
      description: null,
      clientId: 1,
      countryId: null,
      projectType: 'resource_augmentation',
      billingType: 'retainer',
      key: 'WEB',
      billingAddress: 'Acme Corporation\n1 Anvil Road\nPune, India',
      discountPercent: 0,
      projectStatus: 'active',
      startDate: '2026-01-01',
      endDate: null,
      managerId: 1,
      technologyIds: [2, 1],
    });
  });

  it('opens a legacy project on "Choose" and will not save until both types are picked', async () => {
    vi.mocked(coreApi.patch).mockResolvedValue(saved);
    const user = userEvent.setup();
    openDialog({ project: legacy });
    expect(screen.getByLabelText('Project type')).toHaveValue('');
    expect(screen.getByLabelText('Billing type')).toHaveValue('');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText('Choose a project type')
    ).toBeInTheDocument();
    expect(coreApi.patch).not.toHaveBeenCalled();
    await user.selectOptions(screen.getByLabelText('Project type'), 'Product');
    await user.selectOptions(
      screen.getByLabelText('Billing type'),
      'Fixed cost'
    );
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.patch).toHaveBeenCalledWith('/projects/3', {
      name: 'Legacy portal',
      description: 'Built before types.',
      clientId: 1,
      countryId: 226,
      projectType: 'product',
      billingType: 'fixed_cost',
      key: null,
      billingAddress: null,
      discountPercent: 0,
      projectStatus: 'completed',
      startDate: '2025-03-01',
      endDate: '2025-09-30',
      managerId: null,
      technologyIds: [],
    });
  });

  it('opens on None for a client the service no longer embeds, and saves it as null', async () => {
    vi.mocked(coreApi.patch).mockResolvedValue(saved);
    const user = userEvent.setup();
    const [orphan] = projectRowsSchema.parse([
      { ...projectRows[0], client: null },
    ]);
    openDialog({ project: orphan });
    await screen.findByRole('option', { name: 'Acme' });
    expect(screen.getByLabelText('Client')).toHaveValue('');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.patch).toHaveBeenCalledWith(
      '/projects/1',
      expect.objectContaining({ clientId: null })
    );
  });

  it("keeps the project's own client as an option while the client list fails", async () => {
    vi.mocked(coreApi.get).mockRejectedValue(new Error('down'));
    openDialog({ project: website });
    expect(
      await screen.findByText('Clients could not be loaded.')
    ).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Acme' })).toBeInTheDocument();
    expect(screen.getByLabelText('Client')).toHaveValue('1');
  });
});

const failure = (status: number) =>
  new AxiosError('failed', 'ERR_BAD_REQUEST', undefined, null, {
    status,
    data: {},
    statusText: String(status),
    headers: {},
    config: {} as never,
  });

const REMOVED_ELSEWHERE =
  'This project was removed elsewhere, so it cannot be saved. Close this dialog and go back to Projects.';

describe('ProjectFormDialog: a project removed elsewhere', () => {
  async function submit(project?: ProjectRow) {
    const user = userEvent.setup();
    openDialog({ project });
    if (!project) {
      await user.type(screen.getByLabelText('Name'), 'Hooli');
      await user.selectOptions(
        screen.getByLabelText('Project type'),
        'Product'
      );
      await user.selectOptions(
        screen.getByLabelText('Billing type'),
        'Retainer'
      );
    }
    await user.click(screen.getByRole('button', { name: 'Save' }));
  }

  it('does not offer a retry that cannot work when the project is gone (404 on edit)', async () => {
    vi.mocked(coreApi.patch).mockRejectedValue(failure(404));
    await submit(website);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      REMOVED_ELSEWHERE
    );
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });

  it.each([
    ['a 500 on edit', 'patch', website, 500],
    ['a 404 on add', 'post', undefined, 404],
  ] as const)(
    'still offers a retry for %s',
    async (_label, method, project, status) => {
      vi.mocked(coreApi[method]).mockRejectedValue(failure(status));
      await submit(project);
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'That did not save. Try again.'
      );
    }
  );
});

describe('ProjectFormDialog: key and billing address', () => {
  it('shows the key in capitals as it is typed and sends it, with the address and its line breaks', async () => {
    vi.mocked(coreApi.post).mockResolvedValue(saved);
    const user = userEvent.setup();
    openDialog();
    await user.type(screen.getByLabelText('Name'), 'Hooli');
    await user.type(screen.getByLabelText('Key'), 'tko');
    expect(screen.getByLabelText('Key')).toHaveValue('TKO');
    await user.type(
      screen.getByLabelText('Billing address'),
      'Michael Jordan,{enter}Venice'
    );
    await user.selectOptions(screen.getByLabelText('Project type'), 'Product');
    await user.selectOptions(screen.getByLabelText('Billing type'), 'Retainer');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.post).toHaveBeenCalledWith('/projects', {
      name: 'Hooli',
      description: null,
      clientId: null,
      countryId: null,
      projectType: 'product',
      billingType: 'retainer',
      key: 'TKO',
      billingAddress: 'Michael Jordan,\nVenice',
      discountPercent: 0,
      projectStatus: 'active',
      startDate: null,
      endDate: null,
      managerId: null,
      technologyIds: [],
    });
  });

  it('explains the key and the address', () => {
    openDialog();

    expect(
      screen.getByText(
        'A short code used to number invoices, like TKO. Leave empty to type invoice numbers by hand.'
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText('Printed under “Billed to” on the invoice.')
    ).toBeInTheDocument();
  });

  it.each(['T', 'ABCDEFGHIJK', 'T-K', 'T K'])(
    'refuses a key of %j and sends nothing',
    async (key) => {
      const user = userEvent.setup();
      openDialog();
      await user.type(screen.getByLabelText('Name'), 'Hooli');
      await user.type(screen.getByLabelText('Key'), key);
      await user.selectOptions(
        screen.getByLabelText('Project type'),
        'Product'
      );
      await user.selectOptions(
        screen.getByLabelText('Billing type'),
        'Retainer'
      );
      await user.click(screen.getByRole('button', { name: 'Save' }));
      expect(
        await screen.findByText('Use 2 to 10 letters or digits')
      ).toBeInTheDocument();
      expect(coreApi.post).not.toHaveBeenCalled();
    }
  );

  it('says so on the key field, and stays open, when another project already uses it', async () => {
    const taken = new AxiosError('failed', 'ERR_BAD_REQUEST', undefined, null, {
      status: 409,
      data: {
        statusCode: 409,
        message: 'Another project already uses the key "TKO"',
        data: null,
      },
      statusText: '409',
      headers: {},
      config: {} as never,
    });
    vi.mocked(coreApi.post).mockRejectedValue(taken);
    const user = userEvent.setup();
    openDialog();
    await user.type(screen.getByLabelText('Name'), 'Hooli');
    await user.type(screen.getByLabelText('Key'), 'TKO');
    await user.selectOptions(screen.getByLabelText('Project type'), 'Product');
    await user.selectOptions(screen.getByLabelText('Billing type'), 'Retainer');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText('Another project already uses that key.')
    ).toBeInTheDocument();
    expect(
      screen.queryByText('That did not save. Try again.')
    ).not.toBeInTheDocument();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });

  it('opens on the key and address of the project and clears both with null', async () => {
    vi.mocked(coreApi.patch).mockResolvedValue(saved);
    const user = userEvent.setup();
    openDialog({ project: website });
    expect(screen.getByLabelText('Key')).toHaveValue('WEB');
    expect(screen.getByLabelText('Billing address')).toHaveValue(
      'Acme Corporation\n1 Anvil Road\nPune, India'
    );
    await user.clear(screen.getByLabelText('Key'));
    await user.clear(screen.getByLabelText('Billing address'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.patch).toHaveBeenCalledWith(
      '/projects/1',
      expect.objectContaining({ key: null, billingAddress: null })
    );
  });
});

describe('ProjectFormDialog: discount', () => {
  async function fillRequired(user: ReturnType<typeof userEvent.setup>) {
    await user.type(screen.getByLabelText('Name'), 'Hooli');
    await user.selectOptions(screen.getByLabelText('Project type'), 'Product');
    await user.selectOptions(screen.getByLabelText('Billing type'), 'Retainer');
  }

  it('starts at 0 and says what it does', () => {
    openDialog();

    expect(screen.getByLabelText('Discount (%)')).toHaveValue('0');
    expect(
      screen.getByText(
        'Taken off every invoice of this project, up to 50. Each invoice can change it.'
      )
    ).toBeInTheDocument();
  });

  it.each([
    ['7.5', 7.5],
    ['12.25', 12.25],
    ['50', 50],
    ['', 0],
  ])('sends %j as the number %s', async (typed, sent) => {
    vi.mocked(coreApi.post).mockResolvedValue(saved);
    const user = userEvent.setup();
    openDialog();
    await fillRequired(user);
    await user.clear(screen.getByLabelText('Discount (%)'));
    if (typed !== '')
      await user.type(screen.getByLabelText('Discount (%)'), typed);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.post).toHaveBeenCalledWith(
      '/projects',
      expect.objectContaining({ discountPercent: sent })
    );
  });

  it.each([
    ['50.01', 'Discount must be from 0 to 50'],
    ['75', 'Discount must be from 0 to 50'],
    ['abc', 'Enter a percentage like 7.5'],
    ['1.234', 'Enter a percentage like 7.5'],
    ['10%', 'Enter a percentage like 7.5'],
    ['-5', 'Enter a percentage like 7.5'],
  ])('refuses %j with “%s” and sends nothing', async (typed, message) => {
    const user = userEvent.setup();
    openDialog();
    await fillRequired(user);
    await user.clear(screen.getByLabelText('Discount (%)'));
    await user.type(screen.getByLabelText('Discount (%)'), typed);
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.getByLabelText('Discount (%)')).toHaveAttribute(
      'aria-invalid',
      'true'
    );
    expect(coreApi.post).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });

  it('opens on the project’s discount and saves it unchanged', async () => {
    vi.mocked(coreApi.patch).mockResolvedValue(saved);
    const user = userEvent.setup();
    const [discounted] = projectRowsSchema.parse([
      { ...projectRows[0], discountPercent: 12.25 },
    ]);
    openDialog({ project: discounted });
    expect(screen.getByLabelText('Discount (%)')).toHaveValue('12.25');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.patch).toHaveBeenCalledWith(
      '/projects/1',
      expect.objectContaining({ discountPercent: 12.25 })
    );
  });

  it('changes a project’s discount, and takes it back to none with 0', async () => {
    vi.mocked(coreApi.patch).mockResolvedValue(saved);
    const user = userEvent.setup();
    const [discounted] = projectRowsSchema.parse([
      { ...projectRows[0], discountPercent: 10 },
    ]);
    openDialog({ project: discounted });
    await user.clear(screen.getByLabelText('Discount (%)'));
    await user.type(screen.getByLabelText('Discount (%)'), '0');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.patch).toHaveBeenCalledWith(
      '/projects/1',
      expect.objectContaining({ discountPercent: 0 })
    );
  });
});

describe('ProjectFormDialog: status and dates', () => {
  it('opens on Active with no dates, and saves a new project as such', async () => {
    vi.mocked(coreApi.post).mockResolvedValue(saved);
    const user = userEvent.setup();
    openDialog();
    expect(screen.getByLabelText('Status')).toHaveValue('active');
    expect(screen.getByLabelText('Start date')).toHaveValue('');
    expect(screen.getByLabelText('End date')).toHaveValue('');
    await user.type(screen.getByLabelText('Name'), 'Hooli');
    await user.selectOptions(screen.getByLabelText('Project type'), 'Product');
    await user.selectOptions(screen.getByLabelText('Billing type'), 'Retainer');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.post).toHaveBeenCalledWith(
      '/projects',
      expect.objectContaining({
        projectStatus: 'active',
        startDate: null,
        endDate: null,
      })
    );
  });

  it('sends the status and dates that were chosen', async () => {
    vi.mocked(coreApi.post).mockResolvedValue(saved);
    const user = userEvent.setup();
    openDialog();
    await user.type(screen.getByLabelText('Name'), 'Hooli');
    await user.selectOptions(screen.getByLabelText('Project type'), 'Product');
    await user.selectOptions(screen.getByLabelText('Billing type'), 'Retainer');
    await user.selectOptions(screen.getByLabelText('Status'), 'On hold');
    await user.type(screen.getByLabelText('Start date'), '2026-02-01');
    await user.type(screen.getByLabelText('End date'), '2026-11-30');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.post).toHaveBeenCalledWith(
      '/projects',
      expect.objectContaining({
        projectStatus: 'on_hold',
        startDate: '2026-02-01',
        endDate: '2026-11-30',
      })
    );
  });

  it('opens an edit on the stored status and dates', () => {
    openDialog({ project: legacy });
    expect(screen.getByLabelText('Status')).toHaveValue('completed');
    expect(screen.getByLabelText('Start date')).toHaveValue('2025-03-01');
    expect(screen.getByLabelText('End date')).toHaveValue('2025-09-30');
  });

  it('sends null for a date that was cleared, so the service clears it', async () => {
    vi.mocked(coreApi.patch).mockResolvedValue(saved);
    const user = userEvent.setup();
    openDialog({ project: website });
    expect(screen.getByLabelText('Start date')).toHaveValue('2026-01-01');
    await user.clear(screen.getByLabelText('Start date'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.patch).toHaveBeenCalledWith(
      '/projects/1',
      expect.objectContaining({
        projectStatus: 'active',
        startDate: null,
        endDate: null,
      })
    );
  });

  it('says the end must not be before the start, and sends nothing', async () => {
    const user = userEvent.setup();
    openDialog({ project: website });
    await user.type(screen.getByLabelText('End date'), '2025-12-31');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText('The project must end on or after it starts')
    ).toBeInTheDocument();
    expect(coreApi.patch).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });
});

describe('ProjectFormDialog: technologies', () => {
  const group = () => screen.findByRole('group', { name: 'Technologies' });

  it('offers every technology as a chip, in name order, none chosen for a new project', async () => {
    openDialog();
    const chips = await within(await group()).findAllByRole('checkbox');
    expect(chips.map((chip) => chip.closest('label')?.textContent)).toEqual([
      'Express',
      'Nest',
      'React',
    ]);
    for (const chip of chips) expect(chip).not.toBeChecked();
  });

  it('sends the chosen technologies as ids', async () => {
    vi.mocked(coreApi.post).mockResolvedValue(saved);
    const user = userEvent.setup();
    openDialog();
    await user.type(screen.getByLabelText('Name'), 'Hooli');
    await user.selectOptions(screen.getByLabelText('Project type'), 'Product');
    await user.selectOptions(screen.getByLabelText('Billing type'), 'Retainer');
    await user.click(
      within(await group()).getByRole('checkbox', { name: 'React' })
    );
    await user.click(
      within(await group()).getByRole('checkbox', { name: 'Express' })
    );
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.post).toHaveBeenCalledWith(
      '/projects',
      expect.objectContaining({ technologyIds: [1, 3] })
    );
  });

  it('opens an edit with the project’s own technologies ticked', async () => {
    openDialog({ project: website });
    const chips = within(await group());
    expect(chips.getByRole('checkbox', { name: 'Nest' })).toBeChecked();
    expect(chips.getByRole('checkbox', { name: 'React' })).toBeChecked();
    // The rest of the list arrives after the project's own technologies, which are offered at once.
    expect(
      await chips.findByRole('checkbox', { name: 'Express' })
    ).not.toBeChecked();
  });

  it('sends an empty list when every technology is unticked, so the old set is cleared', async () => {
    vi.mocked(coreApi.patch).mockResolvedValue(saved);
    const user = userEvent.setup();
    openDialog({ project: website });
    const chips = within(await group());
    await user.click(chips.getByRole('checkbox', { name: 'Nest' }));
    await user.click(chips.getByRole('checkbox', { name: 'React' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.patch).toHaveBeenCalledWith(
      '/projects/1',
      expect.objectContaining({ technologyIds: [] })
    );
  });

  it('still offers and keeps the project’s own technologies when the technology list fails', async () => {
    vi.mocked(coreApi.get).mockImplementation((async (path: string) => {
      if (path === '/clients') return { data: clientsEnvelope() };
      throw new Error('down');
    }) as never);
    vi.mocked(coreApi.patch).mockResolvedValue(saved);
    const user = userEvent.setup();
    openDialog({ project: website });
    const chips = within(await group());
    expect(chips.getByRole('checkbox', { name: 'Nest' })).toBeChecked();
    expect(chips.getByRole('checkbox', { name: 'React' })).toBeChecked();
    expect(
      await screen.findByText('Technologies could not be loaded.')
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.patch).toHaveBeenCalledWith(
      '/projects/1',
      expect.objectContaining({ technologyIds: [2, 1] })
    );
  });

  it('does not say there are no technologies when the list failed to load for a new project', async () => {
    vi.mocked(coreApi.get).mockImplementation((async (path: string) => {
      if (path === '/clients') return { data: clientsEnvelope() };
      throw new Error('down');
    }) as never);
    openDialog();
    expect(
      await screen.findByText('Technologies could not be loaded.')
    ).toBeInTheDocument();
    expect(screen.queryByText(/No technologies yet/)).not.toBeInTheDocument();
  });

  it('says so, and where to add some, when there are no technologies at all', async () => {
    vi.mocked(coreApi.get).mockImplementation((async (path: string) => {
      if (path === '/clients') return { data: clientsEnvelope() };
      if (path === '/technologies') return { data: technologiesEnvelope([]) };
      throw new Error(`unexpected GET ${path}`);
    }) as never);
    openDialog();
    expect(
      await screen.findByText(
        'No technologies yet. Add some on the Technologies page.'
      )
    ).toBeInTheDocument();
  });
});

describe('ProjectFormDialog: billing country', () => {
  const country = () => screen.getByLabelText('Billing country');
  const optionNames = () =>
    within(country())
      .getAllByRole('option')
      .map((option) => option.textContent);

  /** Waits for the countries, which fill the select once they arrive. */
  const loaded = () => screen.findByRole('option', { name: 'India · INR' });

  const fillRequired = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.type(screen.getByLabelText('Name'), 'Hooli');
    await user.selectOptions(screen.getByLabelText('Project type'), 'Product');
    await user.selectOptions(screen.getByLabelText('Billing type'), 'Retainer');
  };

  it('offers None and the active countries that have a rate, labelled with their currency, A to Z', async () => {
    openDialog();
    await loaded();

    // Japan is active but has no rate yet, and Antarctica and France are switched off.
    expect(optionNames()).toEqual([
      'None',
      'Germany · EUR',
      'India · INR',
      'United States · USD',
    ]);
    expect(country()).toHaveValue('');
  });

  it('sits under Client and before the types', async () => {
    openDialog();
    await loaded();

    const order = ['Client', 'Billing country', 'Project type'].map((label) =>
      screen.getByLabelText(label)
    );
    order.slice(1).forEach((field, i) => {
      expect(
        order[i].compareDocumentPosition(field) &
          Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    });
  });

  it('sends None as null, so a new project bills in its client’s country', async () => {
    vi.mocked(coreApi.post).mockResolvedValue(saved);
    const user = userEvent.setup();
    openDialog();
    await loaded();
    await fillRequired(user);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));

    expect(coreApi.post).toHaveBeenCalledWith(
      '/projects',
      expect.objectContaining({ countryId: null })
    );
  });

  it('sends a chosen country as its id', async () => {
    vi.mocked(coreApi.post).mockResolvedValue(saved);
    const user = userEvent.setup();
    openDialog();
    await loaded();
    await fillRequired(user);
    await user.selectOptions(country(), 'United States · USD');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));

    expect(coreApi.post).toHaveBeenCalledWith(
      '/projects',
      expect.objectContaining({ countryId: 226 })
    );
  });

  it('opens an edit on the project’s own country, and clears it with null', async () => {
    vi.mocked(coreApi.patch).mockResolvedValue(saved);
    const user = userEvent.setup();
    const [, mobile] = projectRowsSchema.parse(projectRows);
    openDialog({ project: mobile });
    await loaded();
    expect(country()).toHaveValue('80');

    await user.selectOptions(country(), 'None');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));

    expect(coreApi.patch).toHaveBeenCalledWith(
      '/projects/2',
      expect.objectContaining({ countryId: null })
    );
  });

  it('keeps the project’s own country when it is saved unchanged', async () => {
    vi.mocked(coreApi.patch).mockResolvedValue(saved);
    const user = userEvent.setup();
    openDialog({ project: legacy });
    await loaded();
    expect(country()).toHaveValue('226');
    // Legacy portal predates the types, which a save asks for.
    await user.selectOptions(screen.getByLabelText('Project type'), 'Product');
    await user.selectOptions(
      screen.getByLabelText('Billing type'),
      'Fixed cost'
    );
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));

    expect(coreApi.patch).toHaveBeenCalledWith(
      '/projects/3',
      expect.objectContaining({ countryId: 226 })
    );
  });

  it('keeps the project’s own country as an option though it is switched off, in its place A to Z', async () => {
    const own = {
      id: 8,
      name: 'Antarctica',
      currencyCode: 'USD',
      currencySymbol: '$',
    };
    const [project] = projectRowsSchema.parse([
      { ...projectRows[1], countryId: 8, country: own },
    ]);
    openDialog({ project });
    await loaded();
    expect(optionNames()).toEqual([
      'None',
      'Antarctica · USD',
      'Germany · EUR',
      'India · INR',
      'United States · USD',
    ]);
    expect(country()).toHaveValue('8');
  });

  it('keeps it too while the countries cannot be loaded, and says so', async () => {
    vi.mocked(coreApi.get).mockRejectedValue(new Error('down'));
    const [, mobile] = projectRowsSchema.parse(projectRows);
    openDialog({ project: mobile });

    expect(
      await screen.findByText(/Countries could not be loaded\./)
    ).toBeInTheDocument();
    expect(optionNames()).toEqual(['None', 'Germany · EUR']);
    expect(country()).toHaveValue('80');
  });

  describe('the line under it', () => {
    const sentenceOf = () =>
      document.getElementById('project-country-hint')?.textContent;

    it('says a new project’s invoices are billed in its client’s country, or in dollars', async () => {
      openDialog();
      await loaded();

      expect(sentenceOf()).toBe(CLIENT_COUNTRY_SENTENCE);
    });

    it('says what a saved project’s invoices are billed in, from the service’s own answer: the client’s country', async () => {
      openDialog({ project: website });
      await loaded();

      expect(sentenceOf()).toBe(
        'New invoices are billed in INR · ₹88.25 per $1 · tax 18%, from the client’s country.'
      );
    });

    it('says it for a country of the project’s own', async () => {
      const [, mobile] = projectRowsSchema.parse(projectRows);
      openDialog({ project: mobile });
      await loaded();

      expect(sentenceOf()).toBe(
        'New invoices are billed in EUR · €0.92 per $1 · tax 19%.'
      );
    });

    it('says so when it is the default: dollars, because no country applies', async () => {
      const billing = {
        currencyCode: 'USD',
        currencySymbol: '$',
        exchangeRate: 1,
        taxRate: 0,
        source: 'default',
      };
      const [project] = projectRowsSchema.parse([
        { ...projectRows[1], countryId: null, country: null, billing },
      ]);
      openDialog({ project });
      await loaded();

      expect(sentenceOf()).toBe(
        'New invoices are billed in US dollars, the default: no billing country is chosen, and the client’s country is not active with a rate.'
      );
    });

    it('warns that nothing can be invoiced while the project’s country has no rate', async () => {
      const billing = { ...projectRows[1].billing, exchangeRate: null };
      const [project] = projectRowsSchema.parse([
        { ...projectRows[1], billing },
      ]);
      openDialog({ project });
      await loaded();

      expect(sentenceOf()).toBe(NO_RATE_SENTENCE);
    });

    it('follows the select: a country picked and not saved yet says what it will bill in once saved', async () => {
      const user = userEvent.setup();
      openDialog({ project: website });
      await loaded();
      await user.selectOptions(country(), 'Germany · EUR');

      expect(sentenceOf()).toBe(
        'Once saved, new invoices are billed in EUR · €0.92 per $1 · tax 19%.'
      );

      await user.selectOptions(country(), 'United States · USD');
      expect(sentenceOf()).toBe('Once saved, new invoices are billed in USD.');

      // Back on what is saved, the service’s own answer is right again.
      await user.selectOptions(country(), 'None');
      expect(sentenceOf()).toBe(
        'New invoices are billed in INR · ₹88.25 per $1 · tax 18%, from the client’s country.'
      );
    });

    it('says the client’s country decides once the project’s own is cleared', async () => {
      const user = userEvent.setup();
      const [, mobile] = projectRowsSchema.parse(projectRows);
      openDialog({ project: mobile });
      await loaded();
      await user.selectOptions(country(), 'None');

      expect(sentenceOf()).toBe(CLIENT_COUNTRY_SENTENCE);
    });

    it('stops quoting the saved client’s country once the client is changed', async () => {
      const user = userEvent.setup();
      openDialog({ project: website });
      await loaded();
      await screen.findByRole('option', { name: 'Globex' });
      await user.selectOptions(screen.getByLabelText('Client'), 'Globex');

      expect(sentenceOf()).toBe(CLIENT_COUNTRY_SENTENCE);
    });
  });
});

describe('ProjectFormDialog: the manager', () => {
  it('offers every person A to Z after No manager, none chosen for a new project', async () => {
    openDialog();
    await screen.findByRole('option', { name: 'Ada Lovelace' });
    expect(
      within(screen.getByLabelText('Manager'))
        .getAllByRole('option')
        .map((option) => option.textContent)
    ).toEqual(['No manager', 'Ada Lovelace', 'Grace Hopper', 'Linus Torvalds']);
    expect(screen.getByLabelText('Manager')).toHaveValue('');
  });

  it('opens an existing project on its manager', async () => {
    openDialog({ project: website });
    await screen.findByRole('option', { name: 'Ada Lovelace' });
    expect(screen.getByLabelText('Manager')).toHaveValue('1');
  });

  it('sends the manager as a number, and null for none, which clears it', async () => {
    vi.mocked(coreApi.patch).mockResolvedValue(saved);
    const user = userEvent.setup();
    openDialog({ project: website });
    await screen.findByRole('option', { name: 'Grace Hopper' });
    await user.selectOptions(screen.getByLabelText('Manager'), 'Grace Hopper');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.patch).toHaveBeenCalledWith(
      '/projects/1',
      expect.objectContaining({ managerId: 2 })
    );
    onOpenChange.mockClear();
    vi.mocked(coreApi.patch).mockClear();
    await user.selectOptions(screen.getByLabelText('Manager'), 'No manager');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.patch).toHaveBeenCalledWith(
      '/projects/1',
      expect.objectContaining({ managerId: null })
    );
  });
});
