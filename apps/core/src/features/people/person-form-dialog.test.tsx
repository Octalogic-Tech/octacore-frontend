import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AxiosError } from 'axios';
import { coreApi } from '@/lib/core-api';
import { localToday } from '@/lib/format';
import { balanceEnvelope, leaveBalanceRows } from '@/test/fixtures/leaves';
import { createdPersonEnvelope, personRows } from '@/test/fixtures/people';
import { technologiesEnvelope } from '@/test/fixtures/technologies';
import { renderWithProviders } from '@/test/utils';
import { PersonFormDialog } from './person-form-dialog';
import { personRowsSchema, type PersonRow } from './schema';

vi.mock('@/lib/core-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/core-api')>()),
  coreApi: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));

const [ada, grace] = personRowsSchema.parse(personRows);

const onOpenChange = vi.fn();

const SALARY = 'Monthly salary (INR)';
const WRONG_FORMAT = 'Enter an amount like 7.20, with no commas or signs';

/** What the service answers a save with; the dialog does not read it. */
const saved = {
  data: { statusCode: 200, message: 'saved', data: {}, meta: null },
};

function openDialog(person?: PersonRow) {
  return renderWithProviders(
    <PersonFormDialog open onOpenChange={onOpenChange} person={person} />
  );
}

beforeEach(() => {
  vi.mocked(coreApi.get).mockImplementation((async (path: string) => {
    if (path === '/technologies') return { data: technologiesEnvelope() };
    // Ada has 2 casual and half a sick day left today, Grace 5.5 casual and is 1.5 days over on sick leave.
    const balance = /^\/leaves\/balances\/(\d+)$/.exec(path);
    if (balance)
      return {
        data: balanceEnvelope(
          leaveBalanceRows.find((row) => row.personId === Number(balance[1]))
        ),
      };
    throw new Error(`unexpected GET ${path}`);
  }) as never);
});

afterEach(() => {
  vi.resetAllMocks();
});

describe('PersonFormDialog: adding', () => {
  it('creates the person with every field, the salary as a number of paise', async () => {
    vi.mocked(coreApi.post).mockResolvedValue({
      data: createdPersonEnvelope(7),
    });
    const user = userEvent.setup();
    openDialog();
    expect(
      screen.getByRole('dialog', { name: 'New person' })
    ).toBeInTheDocument();
    await user.type(screen.getByLabelText('Name'), 'Margaret Hamilton');
    await user.type(screen.getByLabelText('Email'), 'margaret@example.com');
    await user.type(screen.getByLabelText('Phone'), '+1 617 555 0100');
    await user.type(screen.getByLabelText('Joined'), '2024-02-01');
    await user.type(screen.getByLabelText('Left'), '2026-03-31');
    await user.type(
      screen.getByLabelText('Image link'),
      'https://example.com/margaret.png'
    );
    await user.type(
      screen.getByLabelText('Contract link'),
      'https://example.com/margaret.pdf'
    );
    await user.type(screen.getByLabelText(SALARY), '84000');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.post).toHaveBeenCalledTimes(1);
    expect(coreApi.post).toHaveBeenCalledWith('/people', {
      name: 'Margaret Hamilton',
      email: 'margaret@example.com',
      phone: '+1 617 555 0100',
      joinDate: '2024-02-01',
      leaveDate: '2026-03-31',
      imageLink: 'https://example.com/margaret.png',
      contractLink: 'https://example.com/margaret.pdf',
      monthlySalaryPaise: 8_400_000,
      slackUserId: null,
      technologyIds: [],
    });
  });

  it('sends a salary typed with paise as whole paise, and says how to type it', async () => {
    vi.mocked(coreApi.post).mockResolvedValue({
      data: createdPersonEnvelope(7),
    });
    const user = userEvent.setup();
    openDialog();
    await user.type(screen.getByLabelText('Name'), 'Margaret Hamilton');
    expect(
      screen.getByText('Rupees and paise, like 85000.00.')
    ).toBeInTheDocument();
    await user.type(screen.getByLabelText(SALARY), '85000.75');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.post).toHaveBeenCalledWith(
      '/people',
      expect.objectContaining({ monthlySalaryPaise: 8_500_075 })
    );
  });

  it('does not offer the salary in dollars any more', () => {
    openDialog();
    expect(
      screen.queryByLabelText('Monthly salary (USD)')
    ).not.toBeInTheDocument();
  });

  it('creates a person with only a name, and nulls for the rest', async () => {
    vi.mocked(coreApi.post).mockResolvedValue({
      data: createdPersonEnvelope(7),
    });
    const user = userEvent.setup();
    openDialog();
    await user.type(screen.getByLabelText('Name'), 'Margaret Hamilton');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.post).toHaveBeenCalledWith('/people', {
      name: 'Margaret Hamilton',
      email: null,
      phone: null,
      joinDate: null,
      leaveDate: null,
      imageLink: null,
      contractLink: null,
      monthlySalaryPaise: null,
      slackUserId: null,
      technologyIds: [],
    });
  });

  it('saves a salary of zero as 0, not as no salary', async () => {
    vi.mocked(coreApi.post).mockResolvedValue({
      data: createdPersonEnvelope(7),
    });
    const user = userEvent.setup();
    openDialog();
    await user.type(screen.getByLabelText('Name'), 'Intern');
    await user.type(screen.getByLabelText(SALARY), '0');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.post).toHaveBeenCalledWith(
      '/people',
      expect.objectContaining({ monthlySalaryPaise: 0 })
    );
  });

  it('blocks a person without a name', async () => {
    const user = userEvent.setup();
    openDialog();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Name is required')).toBeInTheDocument();
    expect(coreApi.post).not.toHaveBeenCalled();
  });

  it('blocks a bad email', async () => {
    const user = userEvent.setup();
    openDialog();
    await user.type(screen.getByLabelText('Name'), 'Ada');
    await user.type(screen.getByLabelText('Email'), 'not-an-email');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText('Enter a valid email address')
    ).toBeInTheDocument();
    expect(coreApi.post).not.toHaveBeenCalled();
  });

  it.each(['85,000', '₹85000', '85000.755', '-5'])(
    'tells a salary typed as “%s” what is wrong, next to the field, and does not save',
    async (salary) => {
      const user = userEvent.setup();
      openDialog();
      await user.type(screen.getByLabelText('Name'), 'Ada');
      await user.type(screen.getByLabelText(SALARY), salary);
      await user.click(screen.getByRole('button', { name: 'Save' }));
      expect(await screen.findByText(WRONG_FORMAT)).toBeInTheDocument();
      expect(screen.getByLabelText(SALARY)).toHaveAttribute(
        'aria-invalid',
        'true'
      );
      expect(coreApi.post).not.toHaveBeenCalled();
    }
  );

  it('blocks a salary the service cannot store', async () => {
    const user = userEvent.setup();
    openDialog();
    await user.type(screen.getByLabelText('Name'), 'Ada');
    await user.type(screen.getByLabelText(SALARY), '100000000.01');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText('The amount is too large')
    ).toBeInTheDocument();
    expect(coreApi.post).not.toHaveBeenCalled();
  });

  it('keeps the dialog open and says so when the save fails, and saves the same person again on a retry', async () => {
    vi.mocked(coreApi.post)
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValueOnce({ data: createdPersonEnvelope(7) });
    const user = userEvent.setup();
    openDialog();
    await user.type(screen.getByLabelText('Name'), 'Ada');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'That did not save. Try again.'
    );
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.post).toHaveBeenCalledTimes(2);
    expect(coreApi.post).toHaveBeenNthCalledWith(
      2,
      '/people',
      expect.objectContaining({ name: 'Ada' })
    );
  });

  it('does not read the answer to a save, so an answer it does not know cannot look like a failed save', async () => {
    vi.mocked(coreApi.post).mockResolvedValue({ data: { surprise: true } });
    const user = userEvent.setup();
    openDialog();
    await user.type(screen.getByLabelText('Name'), 'Ada');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('PersonFormDialog: editing', () => {
  it('opens on the person, every field and the salary included', () => {
    openDialog(ada);
    expect(
      screen.getByRole('dialog', { name: 'Edit person' })
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Name')).toHaveValue('Ada Lovelace');
    expect(screen.getByLabelText('Email')).toHaveValue('ada@example.com');
    expect(screen.getByLabelText('Phone')).toHaveValue('+44 20 7946 0000');
    expect(screen.getByLabelText('Joined')).toHaveValue('2024-01-15');
    expect(screen.getByLabelText('Left')).toHaveValue('');
    expect(screen.getByLabelText('Image link')).toHaveValue(
      'https://example.com/ada.png'
    );
    expect(screen.getByLabelText('Contract link')).toHaveValue(
      'https://example.com/ada-contract.pdf'
    );
    expect(screen.getByLabelText(SALARY)).toHaveValue('85000.00');
  });

  it('changes the person with PATCH under their id, and sends the new salary', async () => {
    vi.mocked(coreApi.patch).mockResolvedValue(saved);
    const user = userEvent.setup();
    openDialog(ada);
    await user.clear(screen.getByLabelText(SALARY));
    await user.type(screen.getByLabelText(SALARY), '92000');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.post).not.toHaveBeenCalled();
    expect(coreApi.patch).toHaveBeenCalledTimes(1);
    expect(coreApi.patch).toHaveBeenCalledWith('/people/1', {
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      phone: '+44 20 7946 0000',
      joinDate: '2024-01-15',
      leaveDate: null,
      imageLink: 'https://example.com/ada.png',
      contractLink: 'https://example.com/ada-contract.pdf',
      monthlySalaryPaise: 9_200_000,
      slackUserId: 'U0123ABCD',
      technologyIds: [2, 1],
    });
  });

  it('sends null to clear the salary when the field is emptied', async () => {
    vi.mocked(coreApi.patch).mockResolvedValue(saved);
    const user = userEvent.setup();
    openDialog(grace);
    await user.clear(screen.getByLabelText(SALARY));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.patch).toHaveBeenCalledWith(
      '/people/2',
      expect.objectContaining({ monthlySalaryPaise: null })
    );
  });

  it('marks the project resources stale, since each carries the name of its person', async () => {
    vi.mocked(coreApi.patch).mockResolvedValue(saved);
    const user = userEvent.setup();
    const { client } = openDialog(ada);
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(invalidate).toHaveBeenCalledWith(
      expect.objectContaining({ queryKey: ['project-resources'] })
    );
  });

  it('closes without saving on Cancel', async () => {
    const user = userEvent.setup();
    openDialog(ada);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(coreApi.patch).not.toHaveBeenCalled();
  });
});

describe('PersonFormDialog: technologies', () => {
  const group = () => screen.findByRole('group', { name: 'Technologies' });

  it('offers every technology as a chip, in name order, none chosen for a new person', async () => {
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
    vi.mocked(coreApi.post).mockResolvedValue({
      data: createdPersonEnvelope(7),
    });
    const user = userEvent.setup();
    openDialog();
    await user.type(screen.getByLabelText('Name'), 'Margaret Hamilton');
    await user.click(
      within(await group()).getByRole('checkbox', { name: 'React' })
    );
    await user.click(
      within(await group()).getByRole('checkbox', { name: 'Express' })
    );
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.post).toHaveBeenCalledWith(
      '/people',
      expect.objectContaining({ technologyIds: [1, 3] })
    );
  });

  it('unticks a chip that was ticked, so the technology is not sent', async () => {
    vi.mocked(coreApi.post).mockResolvedValue({
      data: createdPersonEnvelope(7),
    });
    const user = userEvent.setup();
    openDialog();
    await user.type(screen.getByLabelText('Name'), 'Margaret Hamilton');
    const chips = within(await group());
    await user.click(chips.getByRole('checkbox', { name: 'React' }));
    await user.click(chips.getByRole('checkbox', { name: 'Nest' }));
    await user.click(chips.getByRole('checkbox', { name: 'React' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.post).toHaveBeenCalledWith(
      '/people',
      expect.objectContaining({ technologyIds: [2] })
    );
  });

  it('opens an edit with the person’s own technologies ticked', async () => {
    openDialog(ada);
    const chips = within(await group());
    expect(chips.getByRole('checkbox', { name: 'Nest' })).toBeChecked();
    expect(chips.getByRole('checkbox', { name: 'React' })).toBeChecked();
    // The rest of the list arrives after the person's own technologies, which are offered at once.
    expect(
      await chips.findByRole('checkbox', { name: 'Express' })
    ).not.toBeChecked();
  });

  it('sends an empty list when every technology is unticked, so the old set is cleared', async () => {
    vi.mocked(coreApi.patch).mockResolvedValue(saved);
    const user = userEvent.setup();
    openDialog(ada);
    const chips = within(await group());
    await user.click(chips.getByRole('checkbox', { name: 'Nest' }));
    await user.click(chips.getByRole('checkbox', { name: 'React' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.patch).toHaveBeenCalledWith(
      '/people/1',
      expect.objectContaining({ technologyIds: [] })
    );
  });

  it('still offers and keeps the person’s own technologies when the technology list fails', async () => {
    vi.mocked(coreApi.get).mockRejectedValue(new Error('down'));
    vi.mocked(coreApi.patch).mockResolvedValue(saved);
    const user = userEvent.setup();
    openDialog(ada);
    const chips = within(await group());
    expect(chips.getByRole('checkbox', { name: 'Nest' })).toBeChecked();
    expect(chips.getByRole('checkbox', { name: 'React' })).toBeChecked();
    expect(
      await screen.findByText('Technologies could not be loaded.')
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.patch).toHaveBeenCalledWith(
      '/people/1',
      expect.objectContaining({ technologyIds: [2, 1] })
    );
  });

  it('offers a technology the person knows that has since left the list', async () => {
    vi.mocked(coreApi.get).mockImplementation((async (path: string) => {
      if (path === '/technologies') return { data: technologiesEnvelope([]) };
      throw new Error(`unexpected GET ${path}`);
    }) as never);
    openDialog(ada);
    const chips = within(await group());
    expect(chips.getByRole('checkbox', { name: 'Nest' })).toBeChecked();
    expect(chips.getByRole('checkbox', { name: 'React' })).toBeChecked();
  });

  it('does not say there are no technologies when the list failed to load for a new person', async () => {
    vi.mocked(coreApi.get).mockRejectedValue(new Error('down'));
    openDialog();
    expect(
      await screen.findByText('Technologies could not be loaded.')
    ).toBeInTheDocument();
    expect(screen.queryByText(/No technologies yet/)).not.toBeInTheDocument();
  });

  it('says so, and where to add some, when there are no technologies at all', async () => {
    vi.mocked(coreApi.get).mockImplementation((async (path: string) => {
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

describe('PersonFormDialog: the Slack ID', () => {
  const failure = (status: number, message: string) =>
    new AxiosError('failed', 'ERR_BAD_REQUEST', undefined, null, {
      status,
      data: { statusCode: status, message, data: null },
      statusText: String(status),
      headers: {},
      config: {} as never,
    });

  it('has a Slack ID field, empty for a new person', () => {
    openDialog();
    expect(screen.getByLabelText('Slack member ID')).toHaveValue('');
  });

  it('posts the Slack ID', async () => {
    vi.mocked(coreApi.post).mockResolvedValue({
      data: createdPersonEnvelope(7),
    });
    const user = userEvent.setup();
    openDialog();
    await user.type(screen.getByLabelText('Name'), 'Margaret Hamilton');
    await user.type(screen.getByLabelText('Slack member ID'), 'U0123ABCD');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.post).toHaveBeenCalledWith(
      '/people',
      expect.objectContaining({ slackUserId: 'U0123ABCD' })
    );
  });

  it('sends no Slack ID as null, so editing a person can unlink them', async () => {
    vi.mocked(coreApi.patch).mockResolvedValue(saved);
    const user = userEvent.setup();
    openDialog(ada);
    expect(screen.getByLabelText('Slack member ID')).toHaveValue('U0123ABCD');
    await user.clear(screen.getByLabelText('Slack member ID'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.patch).toHaveBeenCalledWith(
      '/people/1',
      expect.objectContaining({ slackUserId: null })
    );
  });

  it('says what is wrong with a Slack ID, and sends nothing', async () => {
    const user = userEvent.setup();
    openDialog();
    await user.type(screen.getByLabelText('Name'), 'Margaret');
    await user.type(screen.getByLabelText('Slack member ID'), 'margaret');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText('Use a Slack member ID, like U0123ABCD')
    ).toBeInTheDocument();
    expect(coreApi.post).not.toHaveBeenCalled();
  });

  it('shows the service’s own words when the Slack ID is already linked, and stays open', async () => {
    vi.mocked(coreApi.post).mockRejectedValue(
      failure(409, 'That Slack user is already linked to another person')
    );
    const user = userEvent.setup();
    openDialog();
    await user.type(screen.getByLabelText('Name'), 'Margaret');
    await user.type(screen.getByLabelText('Slack member ID'), 'U0123ABCD');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'That Slack user is already linked to another person'
    );
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });
});

describe('PersonFormDialog: the leave balances as they stand today', () => {
  const CASUAL = 'Casual leave balance';
  const SICK = 'Sick leave balance';
  const SETUP = 'Set the leave start date under Admin, Config first';
  const failure = (status: number, message: string) =>
    new AxiosError('failed', 'ERR_BAD_REQUEST', undefined, null, {
      status,
      data: { statusCode: status, message, data: null },
      statusText: String(status),
      headers: {},
      config: {} as never,
    });
  /** Answers every balance read with `error`, and the rest as the other tests do. */
  const failBalances = (error: unknown) =>
    vi.mocked(coreApi.get).mockImplementation((async (path: string) => {
      if (path === '/technologies') return { data: technologiesEnvelope() };
      throw error;
    }) as never);

  it('offers a balance of each type on a new person, empty: none is sent unless one is typed', async () => {
    vi.mocked(coreApi.post).mockResolvedValue({
      data: createdPersonEnvelope(7),
    });
    const user = userEvent.setup();
    openDialog();
    expect(screen.getByLabelText(CASUAL)).toHaveValue('');
    expect(screen.getByLabelText(SICK)).toHaveValue('');
    expect(screen.queryByLabelText(/opening balance/i)).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('Name'), 'Margaret');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    const body = vi.mocked(coreApi.post).mock.calls[0][1] as object;
    expect(Object.keys(body)).not.toEqual(
      expect.arrayContaining(['casualBalance'])
    );
  });

  it('posts the balances typed for a new person as numbers, as of today', async () => {
    vi.mocked(coreApi.post).mockResolvedValue({
      data: createdPersonEnvelope(7),
    });
    const user = userEvent.setup();
    openDialog();
    await user.type(screen.getByLabelText('Name'), 'Margaret Hamilton');
    await user.type(screen.getByLabelText(CASUAL), '2.5');
    await user.type(screen.getByLabelText(SICK), '-1');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.post).toHaveBeenCalledWith(
      '/people',
      expect.objectContaining({
        casualBalance: 2.5,
        sickBalance: -1,
        balanceAsOf: localToday(),
      })
    );
  });

  it('opens an edit on the balance the person has today, read for the browser’s day', async () => {
    openDialog(ada);

    expect(await screen.findByLabelText(CASUAL)).toHaveValue('2');
    expect(screen.getByLabelText(SICK)).toHaveValue('0.5');
    expect(coreApi.get).toHaveBeenCalledWith('/leaves/balances/1', {
      params: { asOf: localToday() },
    });
  });

  it('saves a changed balance as the new current value: that type only, as of the day it was read', async () => {
    vi.mocked(coreApi.patch).mockResolvedValue(saved);
    const user = userEvent.setup();
    openDialog(ada);
    await user.clear(await screen.findByLabelText(CASUAL));
    await user.type(screen.getByLabelText(CASUAL), '10');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));

    const body = vi.mocked(coreApi.patch).mock.calls[0][1] as Record<
      string,
      unknown
    >;
    expect(body).toMatchObject({
      casualBalance: 10,
      balanceAsOf: localToday(),
    });
    expect(body).not.toHaveProperty('sickBalance');
    expect(body).not.toHaveProperty('casualOpeningDays');
  });

  it('sends no balance when the balances were left alone, so an edit of something else needs no leave start date', async () => {
    vi.mocked(coreApi.patch).mockResolvedValue(saved);
    const user = userEvent.setup();
    openDialog(ada);
    await screen.findByLabelText(CASUAL);
    await user.clear(screen.getByLabelText('Phone'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));

    const body = vi.mocked(coreApi.patch).mock.calls[0][1] as Record<
      string,
      unknown
    >;
    for (const key of ['casualBalance', 'sickBalance', 'balanceAsOf'])
      expect(body).not.toHaveProperty(key);
  });

  it('keeps what it showed as the baseline if the balances move while the dialog is open', async () => {
    vi.mocked(coreApi.patch).mockResolvedValue(saved);
    const user = userEvent.setup();
    const { client } = openDialog(ada);
    expect(await screen.findByLabelText(CASUAL)).toHaveValue('2');
    // Someone approves a leave: the service now says 1, but the form was not touched.
    const moved = {
      ...leaveBalanceRows[0],
      casual: { ...leaveBalanceRows[0].casual, balance: 1 },
    };
    vi.mocked(coreApi.get).mockImplementation((async (path: string) => {
      if (path === '/technologies') return { data: technologiesEnvelope() };
      return { data: balanceEnvelope(moved) };
    }) as never);
    await client.invalidateQueries({ queryKey: ['leave-balances'] });
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));

    // The field still says 2 and was not changed, so it is not sent: a stale 2 must not overwrite the 1.
    expect(vi.mocked(coreApi.patch).mock.calls[0][1]).not.toHaveProperty(
      'casualBalance'
    );
  });

  it('says the balances cannot be set yet, in the service’s words, and still saves the rest', async () => {
    failBalances(failure(503, SETUP));
    vi.mocked(coreApi.patch).mockResolvedValue(saved);
    const user = userEvent.setup();
    openDialog(grace);

    expect(await screen.findByText(SETUP)).toBeInTheDocument();
    expect(screen.queryByLabelText(CASUAL)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(vi.mocked(coreApi.patch).mock.calls[0][1]).not.toHaveProperty(
      'casualBalance'
    );
  });

  it('says the balances could not be read when the read fails in some other way', async () => {
    failBalances(new Error('down'));
    openDialog(grace);

    expect(
      await screen.findByText('The leave balances could not be loaded.')
    ).toBeInTheDocument();
    expect(screen.queryByLabelText(CASUAL)).not.toBeInTheDocument();
  });

  it('says the balances are loading until the service answers', () => {
    vi.mocked(coreApi.get).mockImplementation((async (path: string) => {
      if (path === '/technologies') return { data: technologiesEnvelope() };
      return new Promise(() => undefined);
    }) as never);
    openDialog(grace);

    expect(screen.getByText('Loading the leave balances…')).toBeInTheDocument();
    expect(screen.queryByLabelText(CASUAL)).not.toBeInTheDocument();
  });

  it('says what is wrong with a balance, and sends nothing', async () => {
    const user = userEvent.setup();
    openDialog();
    await user.type(screen.getByLabelText('Name'), 'Margaret');
    await user.type(screen.getByLabelText(SICK), '1.234');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText('Use -365 to 365 days, with up to two decimals')
    ).toBeInTheDocument();
    expect(coreApi.post).not.toHaveBeenCalled();
  });

  it('accepts a balance of two decimals', async () => {
    vi.mocked(coreApi.post).mockResolvedValue({
      data: createdPersonEnvelope(7),
    });
    const user = userEvent.setup();
    openDialog();
    await user.type(screen.getByLabelText('Name'), 'Margaret');
    await user.type(screen.getByLabelText(CASUAL), '2.25');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(coreApi.post).toHaveBeenCalledWith(
      '/people',
      expect.objectContaining({ casualBalance: 2.25 })
    );
  });

  it('shows the service’s words, and stays open, when a balance is sent before the leave start date is set', async () => {
    vi.mocked(coreApi.post).mockRejectedValue(failure(503, SETUP));
    const user = userEvent.setup();
    openDialog();
    await user.type(screen.getByLabelText('Name'), 'Margaret');
    await user.type(screen.getByLabelText(CASUAL), '3');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(SETUP);
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });
});
