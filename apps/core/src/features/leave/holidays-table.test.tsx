import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AxiosError } from 'axios';
import { coreApi } from '@/lib/core-api';
import {
  holidayEnvelope,
  holidayRows,
  holidaysEnvelope,
  optionalHolidayRow,
} from '@/test/fixtures/holidays';
import { renderWithProviders } from '@/test/utils';
import { HolidaysTable } from './holidays-table';

vi.mock('@/lib/core-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/core-api')>()),
  coreApi: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));

const serve = (rows: unknown[] = holidayRows) =>
  vi.mocked(coreApi.get).mockImplementation((async (path: string) => {
    if (path === '/holidays') return { data: holidaysEnvelope(rows) };
    throw new Error(`unexpected GET ${path}`);
  }) as never);

const saved = { data: holidayEnvelope() };

const failure = (status: number, message: string) =>
  new AxiosError('failed', 'ERR_BAD_REQUEST', undefined, null, {
    status,
    data: { statusCode: status, message, data: null },
    statusText: String(status),
    headers: {},
    config: {} as never,
  });

const bodyRows = () =>
  within(screen.getByRole('table', { name: 'Holidays' }))
    .getAllByRole('row')
    .slice(1)
    .map((row) =>
      within(row)
        .getAllByRole('cell')
        .slice(0, -1)
        .map((cell) => cell.textContent)
    );

beforeEach(() => {
  serve();
});

afterEach(() => {
  vi.resetAllMocks();
});

describe('HolidaysTable: reading', () => {
  it('lists the holidays by date, each with its name', async () => {
    renderWithProviders(<HolidaysTable />);
    await screen.findByRole('table', { name: 'Holidays' });
    expect(bodyRows()).toEqual([
      ['2 Oct 2026', 'Gandhi Jayanti', 'Public'],
      ['25 Dec 2026', 'Christmas', 'Public'],
      ['26 Jan 2027', 'Republic Day', 'Public'],
    ]);
    expect(coreApi.get).toHaveBeenCalledWith('/holidays', {
      params: undefined,
    });
  });

  it('says what a holiday does and what it does not', async () => {
    renderWithProviders(<HolidaysTable />);
    await screen.findByRole('table', { name: 'Holidays' });
    expect(
      screen.getByText(/a leave leaves it out when it counts its working days/i)
    ).toBeInTheDocument();
    expect(
      screen.getByText(/does not change the days of a leave already saved/i)
    ).toBeInTheDocument();
  });

  it('offers to add the first holiday when there are none', async () => {
    serve([]);
    const user = userEvent.setup();
    renderWithProviders(<HolidaysTable />);
    expect(await screen.findByText('No holidays yet.')).toBeInTheDocument();
    await user.click(
      screen.getByRole('button', { name: 'Add the first holiday' })
    );
    expect(
      screen.getByRole('dialog', { name: 'New holiday' })
    ).toBeInTheDocument();
  });
});

describe('HolidaysTable: adding, editing and deleting', () => {
  it('adds a holiday: POST with the date and the name', async () => {
    vi.mocked(coreApi.post).mockResolvedValue(saved);
    const user = userEvent.setup();
    renderWithProviders(<HolidaysTable />);
    await user.click(
      await screen.findByRole('button', { name: 'Add holiday' })
    );
    await user.type(screen.getByLabelText('Date'), '2026-11-08');
    await user.type(screen.getByLabelText('Name'), 'Diwali');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
    expect(coreApi.post).toHaveBeenCalledWith('/holidays', {
      holidayDate: '2026-11-08',
      name: 'Diwali',
      holidayType: 'public',
    });
  });

  it('reads the list again after a save, so the new holiday is in it', async () => {
    const user = userEvent.setup();
    renderWithProviders(<HolidaysTable />);
    await user.click(
      await screen.findByRole('button', { name: 'Add holiday' })
    );
    await user.type(screen.getByLabelText('Date'), '2026-11-08');
    await user.type(screen.getByLabelText('Name'), 'Diwali');
    vi.mocked(coreApi.post).mockImplementation((async () => {
      serve([
        holidayRows[0],
        { ...holidayRows[0], id: 9, holidayDate: '2026-11-08', name: 'Diwali' },
        ...holidayRows.slice(1),
      ]);
      return saved;
    }) as never);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(bodyRows()[1]).toEqual(['8 Nov 2026', 'Diwali', 'Public'])
    );
  });

  it('asks for both and sends nothing while one is missing', async () => {
    const user = userEvent.setup();
    renderWithProviders(<HolidaysTable />);
    await user.click(
      await screen.findByRole('button', { name: 'Add holiday' })
    );
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Date is required')).toBeInTheDocument();
    expect(screen.getByText('Name is required')).toBeInTheDocument();
    expect(coreApi.post).not.toHaveBeenCalled();
  });

  it('shows the service’s words, and keeps the dialog open, when a holiday is already on that date', async () => {
    vi.mocked(coreApi.post).mockRejectedValue(
      failure(409, 'There is already a holiday on that date')
    );
    const user = userEvent.setup();
    renderWithProviders(<HolidaysTable />);
    await user.click(
      await screen.findByRole('button', { name: 'Add holiday' })
    );
    await user.type(screen.getByLabelText('Date'), '2026-12-25');
    await user.type(screen.getByLabelText('Name'), 'Xmas');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'There is already a holiday on that date'
    );
    expect(
      screen.getByRole('dialog', { name: 'New holiday' })
    ).toBeInTheDocument();
  });

  it('opens a holiday to edit and changes it with PATCH', async () => {
    vi.mocked(coreApi.patch).mockResolvedValue(saved);
    const user = userEvent.setup();
    renderWithProviders(<HolidaysTable />);
    await user.click(
      await screen.findByRole('button', { name: 'Edit Christmas, 25 Dec 2026' })
    );
    const dialog = screen.getByRole('dialog', { name: 'Edit holiday' });
    expect(within(dialog).getByLabelText('Date')).toHaveValue('2026-12-25');
    expect(within(dialog).getByLabelText('Name')).toHaveValue('Christmas');
    await user.clear(within(dialog).getByLabelText('Name'));
    await user.type(within(dialog).getByLabelText('Name'), 'Christmas Day');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
    expect(coreApi.patch).toHaveBeenCalledWith('/holidays/1', {
      holidayDate: '2026-12-25',
      name: 'Christmas Day',
      holidayType: 'public',
    });
  });

  it('deletes only after the question, which says leaves already saved keep their days', async () => {
    vi.mocked(coreApi.delete).mockResolvedValue(saved);
    const user = userEvent.setup();
    renderWithProviders(<HolidaysTable />);
    await user.click(
      await screen.findByRole('button', {
        name: 'Delete Christmas, 25 Dec 2026',
      })
    );
    expect(
      screen.getByText('Delete the holiday “Christmas”, 25 Dec 2026?')
    ).toBeInTheDocument();
    expect(screen.getByText(/keep the days they counted/i)).toBeInTheDocument();
    expect(coreApi.delete).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Delete holiday' }));
    await waitFor(() =>
      expect(coreApi.delete).toHaveBeenCalledWith('/holidays/1')
    );
  });
});

describe('HolidaysTable: public and optional', () => {
  it('says which kind each holiday is', async () => {
    // The service sends them by date.
    serve([optionalHolidayRow, holidayRows[1]]);
    renderWithProviders(<HolidaysTable />);
    await screen.findByRole('table', { name: 'Holidays' });
    expect(bodyRows()).toEqual([
      ['24 Dec 2026', 'Christmas Eve', 'Optional'],
      ['25 Dec 2026', 'Christmas', 'Public'],
    ]);
  });

  it('explains the two kinds: public is left out of a leave, optional is not and shows on the calendar', async () => {
    renderWithProviders(<HolidaysTable />);
    await screen.findByRole('table', { name: 'Holidays' });
    expect(
      screen.getByText(/a public holiday is a day everyone is off/i)
    ).toBeInTheDocument();
    expect(
      screen.getByText(/an optional holiday is one people may take/i)
    ).toBeInTheDocument();
  });

  it('adds an optional holiday: the kind is chosen in the dialog, public to begin with', async () => {
    vi.mocked(coreApi.post).mockResolvedValue(saved);
    const user = userEvent.setup();
    renderWithProviders(<HolidaysTable />);
    await user.click(
      await screen.findByRole('button', { name: 'Add holiday' })
    );
    const kind = screen.getByLabelText('Kind');
    expect(kind).toHaveValue('public');
    expect(
      within(kind)
        .getAllByRole('option')
        .map((option) => option.textContent)
    ).toEqual(['Public', 'Optional']);
    await user.type(screen.getByLabelText('Date'), '2026-03-04');
    await user.type(screen.getByLabelText('Name'), 'Holi');
    await user.selectOptions(kind, 'Optional');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(coreApi.post).toHaveBeenCalledWith('/holidays', {
        holidayDate: '2026-03-04',
        name: 'Holi',
        holidayType: 'optional',
      })
    );
  });

  it('opens an optional holiday on its kind, and can make it public', async () => {
    serve([optionalHolidayRow]);
    vi.mocked(coreApi.patch).mockResolvedValue(saved);
    const user = userEvent.setup();
    renderWithProviders(<HolidaysTable />);
    await user.click(
      await screen.findByRole('button', {
        name: 'Edit Christmas Eve, 24 Dec 2026',
      })
    );
    expect(screen.getByLabelText('Kind')).toHaveValue('optional');
    await user.selectOptions(screen.getByLabelText('Kind'), 'Public');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(coreApi.patch).toHaveBeenCalledWith(
        '/holidays/4',
        expect.objectContaining({ holidayType: 'public' })
      )
    );
  });
});
