import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AxiosError, type AxiosResponse } from 'axios';
import { coreApi } from '@/lib/core-api';
import { configEnvelope, configRow } from '@/test/fixtures/config';
import { renderWithProviders } from '@/test/utils';
import { configKey } from './api';
import { ConfigPage } from './config-page';

vi.mock('@/lib/core-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/core-api')>()),
  coreApi: { get: vi.fn(), patch: vi.fn() },
}));

const rejection = (status: number, message: string) =>
  new AxiosError('failed', 'ERR_BAD_REQUEST', undefined, null, {
    status,
    data: { statusCode: status, message, data: null },
  } as AxiosResponse);

const renderPage = () => renderWithProviders(<ConfigPage />);

const nameBox = () => screen.findByLabelText('Company name');

beforeEach(() => {
  vi.mocked(coreApi.get).mockResolvedValue({ data: configEnvelope() });
});

afterEach(() => {
  vi.resetAllMocks();
});

describe('ConfigPage', () => {
  it('asks the core service for the config and fills the form', async () => {
    renderPage();

    expect(await nameBox()).toHaveValue(configRow.companyName);
    expect(coreApi.get).toHaveBeenCalledWith('/config');
    expect(screen.getByLabelText('Address')).toHaveValue(
      configRow.companyAddress
    );
    expect(screen.getByLabelText('Account number')).toHaveValue(
      configRow.bankAccountNumber
    );
    expect(screen.getByLabelText('GSTIN')).toHaveValue(configRow.companyGstin);
    expect(screen.getByLabelText('Prefix')).toHaveValue(
      configRow.invoiceNumberPrefix
    );
  });

  it('has the four sections', async () => {
    renderPage();
    await nameBox();

    for (const name of [
      'Company',
      'Bank payment details',
      'Tax details',
      'Invoice numbers',
    ]) {
      expect(
        screen.getByRole('heading', { level: 2, name })
      ).toBeInTheDocument();
    }
    expect(
      screen.getByRole('heading', { level: 1, name: 'Config' })
    ).toBeInTheDocument();
  });

  it('says what each section is needed for and that changing the prefix restarts numbering', async () => {
    renderPage();
    await nameBox();

    expect(screen.getByText(/A company name is needed/)).toBeInTheDocument();
    expect(screen.getByText(/An account number is needed/)).toBeInTheDocument();
    expect(
      screen.getByText(/Needed on invoices in rupees/)
    ).toBeInTheDocument();
    expect(
      screen.getByText(/starts numbering again at 001/)
    ).toBeInTheDocument();
  });

  it('saves the edited values with PATCH /config and says so', async () => {
    const user = userEvent.setup();
    vi.mocked(coreApi.patch).mockResolvedValue({
      data: configEnvelope({ ...configRow, companyName: 'New LLP' }),
    });
    renderPage();

    const name = await nameBox();
    await user.clear(name);
    await user.type(name, 'New LLP');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(coreApi.patch).toHaveBeenCalledWith(
        '/config',
        expect.objectContaining({ companyName: 'New LLP' })
      )
    );
    expect(vi.mocked(coreApi.patch).mock.calls[0][1]).toEqual({
      companyName: 'New LLP',
    });
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(screen.getByLabelText('Company name')).toHaveValue('New LLP');
  });

  it('keeps Save disabled until something changes, and again after a save', async () => {
    const user = userEvent.setup();
    vi.mocked(coreApi.patch).mockResolvedValue({
      data: configEnvelope({ ...configRow, companyName: 'New LLP' }),
    });
    renderPage();
    const save = await screen.findByRole('button', { name: 'Save' });
    expect(save).toBeDisabled();

    await user.type(await nameBox(), ' Two');
    expect(save).toBeEnabled();
    await user.click(save);

    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('shows what the service holds now in fields nobody edited, and never sends them', async () => {
    const user = userEvent.setup();
    const { client } = renderPage();
    await nameBox();

    // Another admin changes the bank account while this page is open; this person fixes a phone number.
    vi.mocked(coreApi.get).mockResolvedValue({
      data: configEnvelope({ ...configRow, bankAccountNumber: '000099990000' }),
    });
    await user.type(screen.getByLabelText('Phone'), ' 99');
    await act(() => client.invalidateQueries({ queryKey: configKey }));

    await waitFor(() =>
      expect(screen.getByLabelText('Account number')).toHaveValue(
        '000099990000'
      )
    );
    expect(screen.getByLabelText('Phone')).toHaveValue(
      `${configRow.companyPhone} 99`
    );

    vi.mocked(coreApi.patch).mockResolvedValue({
      data: configEnvelope({
        ...configRow,
        bankAccountNumber: '000099990000',
        companyPhone: `${configRow.companyPhone} 99`,
      }),
    });
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(coreApi.patch).toHaveBeenCalled());
    expect(vi.mocked(coreApi.patch).mock.calls[0][1]).toEqual({
      companyPhone: `${configRow.companyPhone} 99`,
    });
  });

  it("shows the service's message and keeps what was typed when a save fails", async () => {
    const user = userEvent.setup();
    vi.mocked(coreApi.patch).mockRejectedValue(
      rejection(422, 'companyName: must not contain NUL characters')
    );
    renderPage();

    const name = await nameBox();
    await user.clear(name);
    await user.type(name, 'Typed LLP');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'companyName: must not contain NUL characters'
    );
    expect(screen.getByLabelText('Company name')).toHaveValue('Typed LLP');
    expect(screen.queryByText('Saved')).not.toBeInTheDocument();
  });

  it('says it did not save, and keeps what was typed, when the service is down', async () => {
    const user = userEvent.setup();
    vi.mocked(coreApi.patch).mockRejectedValue(new Error('down'));
    renderPage();

    const name = await nameBox();
    await user.type(name, ' Extra');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'That did not save. Try again.'
    );
    expect(screen.getByLabelText('Company name')).toHaveValue(
      `${configRow.companyName} Extra`
    );
  });

  it('does not show an editable form when the load fails', async () => {
    vi.mocked(coreApi.get).mockRejectedValue(new Error('down'));
    renderPage();

    expect(
      await screen.findByText(/We could not load this data/)
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('Company name')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Save' })
    ).not.toBeInTheDocument();
  });

  it('refuses a value past its cap and does not call the service', async () => {
    const user = userEvent.setup();
    renderPage();

    fireEvent.change(await nameBox(), { target: { value: 'x'.repeat(201) } });
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(
      await screen.findByText('Use at most 200 characters')
    ).toBeInTheDocument();
    expect(coreApi.patch).not.toHaveBeenCalled();
  });
});
