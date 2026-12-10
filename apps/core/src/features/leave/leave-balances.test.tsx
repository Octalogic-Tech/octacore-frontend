import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AxiosError } from 'axios';
import { coreApi } from '@/lib/core-api';
import { localToday } from '@/lib/format';
import { balancesEnvelope, leaveBalanceRows } from '@/test/fixtures/leaves';
import { renderWithProviders } from '@/test/utils';
import { LeaveBalances } from './leave-balances';

vi.mock('@/lib/core-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/core-api')>()),
  coreApi: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));

const SETUP = 'Set the leave start date under Admin, Config first';

const serve = (rows: unknown[] = leaveBalanceRows) =>
  vi.mocked(coreApi.get).mockImplementation((async (path: string) => {
    if (path === '/leaves/balances') return { data: balancesEnvelope(rows) };
    throw new Error(`unexpected GET ${path}`);
  }) as never);

const failure = (status: number, message: string) =>
  new AxiosError('failed', 'ERR_BAD_REQUEST', undefined, null, {
    status,
    data: { statusCode: status, message, data: null },
    statusText: String(status),
    headers: {},
    config: {} as never,
  });

const bodyRows = () =>
  within(screen.getByRole('table', { name: 'Leave balances' }))
    .getAllByRole('row')
    .slice(1)
    .map((row) =>
      within(row)
        .getAllByRole('cell')
        .map((cell) => cell.textContent)
    );

beforeEach(() => {
  serve();
});

afterEach(() => {
  vi.resetAllMocks();
});

describe('LeaveBalances', () => {
  it('lists everyone with the balance and what is available of each type, in days', async () => {
    renderWithProviders(<LeaveBalances />);
    await screen.findByRole('table', { name: 'Leave balances' });
    expect(
      screen.getAllByRole('columnheader').map((header) => header.textContent)
    ).toEqual([
      'Person',
      'Casual balance',
      'Casual available',
      'Sick balance',
      'Sick available',
    ]);
    expect(bodyRows()).toEqual([
      ['Ada Lovelace', '2.0', '1.0 · 1 pending', '0.5', '0.5'],
      ['Grace Hopper', '5.5', '5.5', '-1.5', '-1.5'],
    ]);
  });

  it('is as of today to begin with, and says so', async () => {
    renderWithProviders(<LeaveBalances />);
    await screen.findByRole('table', { name: 'Leave balances' });
    expect(screen.getByLabelText('As of')).toHaveValue(localToday());
    expect(coreApi.get).toHaveBeenCalledWith('/leaves/balances', {
      params: { asOf: localToday() },
    });
  });

  it('asks again for the day it is moved to', async () => {
    const user = userEvent.setup();
    renderWithProviders(<LeaveBalances />);
    await screen.findByRole('table', { name: 'Leave balances' });
    await user.clear(screen.getByLabelText('As of'));
    await user.type(screen.getByLabelText('As of'), '2027-01-31');
    await waitFor(() =>
      expect(coreApi.get).toHaveBeenCalledWith('/leaves/balances', {
        params: { asOf: '2027-01-31' },
      })
    );
  });

  it('says a negative balance with its minus sign, and explains it', async () => {
    renderWithProviders(<LeaveBalances />);
    await screen.findByRole('table', { name: 'Leave balances' });
    expect(
      screen.getByText(
        /a balance below zero is days taken beyond what has been earned/i
      )
    ).toBeInTheDocument();
  });

  it('says the leave start date is not set, with the service’s words and a way to Config, instead of a table', async () => {
    vi.mocked(coreApi.get).mockRejectedValue(failure(503, SETUP));
    renderWithProviders(<LeaveBalances />);
    expect(await screen.findByText(SETUP)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Config' })).toHaveAttribute(
      'href',
      '/config'
    );
    expect(
      screen.queryByRole('table', { name: 'Leave balances' })
    ).not.toBeInTheDocument();
  });

  it('offers to try again when the service fails otherwise', async () => {
    vi.mocked(coreApi.get).mockRejectedValue(failure(500, 'Boom'));
    renderWithProviders(<LeaveBalances />);
    expect(
      await screen.findByRole('button', { name: /try again/i })
    ).toBeInTheDocument();
  });

  it('says so when no one is on staff that day', async () => {
    serve([]);
    renderWithProviders(<LeaveBalances />);
    expect(
      await screen.findByText('No one is on staff on that day.')
    ).toBeInTheDocument();
  });
});
