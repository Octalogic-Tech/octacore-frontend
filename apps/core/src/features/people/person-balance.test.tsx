import { screen } from '@testing-library/react';
import { AxiosError } from 'axios';
import { coreApi } from '@/lib/core-api';
import { localToday } from '@/lib/format';
import { balanceEnvelope } from '@/test/fixtures/leaves';
import { renderWithProviders } from '@/test/utils';
import { PersonBalance } from './person-balance';

vi.mock('@/lib/core-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/core-api')>()),
  coreApi: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));

const failure = (status: number, message: string) =>
  new AxiosError('failed', 'ERR_BAD_REQUEST', undefined, null, {
    status,
    data: { statusCode: status, message, data: null },
    statusText: String(status),
    headers: {},
    config: {} as never,
  });

afterEach(() => {
  vi.resetAllMocks();
});

describe('PersonBalance', () => {
  it('shows the casual and the sick balance, and what is pending', async () => {
    vi.mocked(coreApi.get).mockResolvedValue({
      data: balanceEnvelope(),
    } as never);
    renderWithProviders(<PersonBalance personId={1} />);
    expect(await screen.findByText('Casual')).toBeInTheDocument();
    // As of the browser's today, as the Balances tab is, not the service's (which is the UTC day).
    expect(coreApi.get).toHaveBeenCalledWith('/leaves/balances/1', {
      params: { asOf: localToday() },
    });
    expect(screen.getByText('2.0 days')).toBeInTheDocument();
    expect(screen.getByText(/1 pending, 1\.0 available/)).toBeInTheDocument();
    expect(screen.getByText('Sick')).toBeInTheDocument();
    expect(screen.getByText('0.5 days')).toBeInTheDocument();
    expect(screen.getByText(/as of 15 Dec 2026/i)).toBeInTheDocument();
  });

  it('says when the leave start date is not set, and where to set it', async () => {
    vi.mocked(coreApi.get).mockRejectedValue(
      failure(503, 'Set the leave start date under Admin, Config first')
    );
    renderWithProviders(<PersonBalance personId={1} />);
    expect(
      await screen.findByText(/leave balances are not set up yet/i)
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Config' })).toHaveAttribute(
      'href',
      '/config'
    );
  });

  it('says the balance could not be read when the service fails otherwise', async () => {
    vi.mocked(coreApi.get).mockRejectedValue(failure(500, 'Boom'));
    renderWithProviders(<PersonBalance personId={1} />);
    expect(
      await screen.findByText('The balance could not be read.')
    ).toBeInTheDocument();
  });
});
