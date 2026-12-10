// Rows shaped like GET http://localhost:5001/api/v1/holidays (octacore-backend, FastAPI), in the service's own envelope;
// the values are made up. The service lists the live holidays by date, oldest first. A holiday is a day the company is
// closed (`holidayDate`, `YYYY-MM-DD`), a name and a kind (`holidayType`): public (a day everyone is off, which a leave
// leaves out of its days) or optional (a day people may choose to take, which it does not).
const stamp = '2026-10-15T09:30:00.000000Z';
const audit = {
  status: 1,
  createdDate: stamp,
  updatedDate: stamp,
  deletedDate: null,
};

export const holidayRows = [
  {
    ...audit,
    id: 3,
    holidayDate: '2026-10-02',
    name: 'Gandhi Jayanti',
    holidayType: 'public',
  },
  {
    ...audit,
    id: 1,
    holidayDate: '2026-12-25',
    name: 'Christmas',
    holidayType: 'public',
  },
  {
    ...audit,
    id: 2,
    holidayDate: '2027-01-26',
    name: 'Republic Day',
    holidayType: 'public',
  },
];

/** An optional holiday: not left out of a leave's days, shown on the calendar so a project manager expects absences. */
export const optionalHolidayRow = {
  ...audit,
  id: 4,
  holidayDate: '2026-12-24',
  name: 'Christmas Eve',
  holidayType: 'optional',
};

export const holidaysEnvelope = (data: unknown = holidayRows) => ({
  statusCode: 200,
  message: 'Successfully fetched holidays',
  data,
  meta: null,
});

/** What POST /holidays and PATCH /holidays/{id} answer: the holiday. */
export const holidayEnvelope = (
  data: unknown = holidayRows[1],
  statusCode = 200
) => ({
  statusCode,
  message: 'Successfully saved holiday',
  data,
  meta: null,
});
