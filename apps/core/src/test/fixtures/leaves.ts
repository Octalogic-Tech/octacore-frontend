// Rows shaped like GET http://localhost:5001/api/v1/leaves (octacore-backend, FastAPI), in the service's own envelope;
// the values are made up. The service lists the live leaves newest first (first day, then id, both descending). A leave
// is a type (casual, sick, earned, unpaid, other or wfh), a first and a last day that are both counted, and a reason
// that is null when none was given. A one-day leave has the same date in both. Each embeds the person as { id, name }.
// It also carries where it stands (`leaveStatus`: pending, approved, rejected or cancelled), the part of the day
// (`dayPart`), the working days it takes (`days`, 0.5 for a half day, weekends and holidays left out), the project it is
// against and who decided it. The four rows below were recorded by hand, so they are approved by the admin. The
// people are the ones in fixtures/people.ts: Ada (1) took a long weekend in March 2026 and a week at the end of 2025,
// Grace (2) a day off sick in August 2026 and a week of earned leave in February 2026.
const stamp = '2026-10-15T09:30:00.000000Z';
const audit = {
  status: 1,
  createdDate: stamp,
  updatedDate: stamp,
  deletedDate: null,
};

const ada = { id: 1, name: 'Ada Lovelace' };
const grace = { id: 2, name: 'Grace Hopper' };
const admin = { id: 1, name: 'Admin User' };

// What a leave carries beyond its dates: approved by hand, a whole day, against no project.
const approved = {
  leaveStatus: 'approved',
  dayPart: 'full',
  projectId: null,
  project: null,
  decidedBy: admin,
  decidedDate: stamp,
};

export const leaveRows = [
  {
    ...audit,
    ...approved,
    days: 1,
    id: 4,
    personId: 2,
    person: grace,
    startDate: '2026-08-21',
    endDate: '2026-08-21',
    leaveType: 'sick',
    reason: null,
  },
  {
    ...audit,
    ...approved,
    days: 2,
    id: 3,
    personId: 1,
    person: ada,
    startDate: '2026-03-12',
    endDate: '2026-03-14',
    leaveType: 'casual',
    reason: 'Family wedding',
  },
  {
    ...audit,
    ...approved,
    days: 5,
    id: 2,
    personId: 2,
    person: grace,
    startDate: '2026-02-02',
    endDate: '2026-02-06',
    leaveType: 'earned',
    reason: null,
  },
  {
    ...audit,
    ...approved,
    days: 5,
    id: 1,
    personId: 1,
    person: ada,
    startDate: '2025-12-24',
    endDate: '2025-12-31',
    leaveType: 'unpaid',
    reason: 'Travel',
  },
];

export const leavesEnvelope = (data: unknown = leaveRows) => ({
  statusCode: 200,
  message: 'Successfully fetched leaves',
  data,
  meta: null,
});

/** What POST /leaves and PATCH /leaves/{id} answer: the leave. */
export const leaveEnvelope = (
  data: unknown = leaveRows[1],
  statusCode = 200
) => ({
  statusCode,
  message: 'Successfully saved leave',
  data,
  meta: null,
});

/** A request waiting for a decision: Grace asked for the morning of Monday 14 December 2026, against project 1 (Website), as the Slack side sends it. */
export const pendingLeaveRow = {
  ...audit,
  id: 5,
  personId: 2,
  person: grace,
  startDate: '2026-12-14',
  endDate: '2026-12-14',
  leaveType: 'casual',
  reason: 'Dentist',
  leaveStatus: 'pending',
  dayPart: 'first_half',
  days: 0.5,
  projectId: 1,
  project: { id: 1, name: 'Website' },
  decidedBy: null,
  decidedDate: null,
};

/** One an admin turned down. */
export const rejectedLeaveRow = {
  ...audit,
  id: 6,
  personId: 1,
  person: ada,
  startDate: '2026-12-21',
  endDate: '2026-12-22',
  leaveType: 'casual',
  reason: null,
  leaveStatus: 'rejected',
  dayPart: 'full',
  days: 2,
  projectId: null,
  project: null,
  decidedBy: admin,
  decidedDate: stamp,
};

/**
 * GET /leaves/balances: everyone on staff on the day, by name. Days, as numbers; the balance may be negative. Ada has
 * 2 casual days left with 1 more pending, Grace is 1.5 days over on sick leave.
 */
export const leaveBalanceRows = [
  {
    personId: 1,
    person: ada,
    asOf: '2026-12-15',
    casual: {
      opening: 3,
      accrued: 1,
      used: 2,
      pending: 1,
      balance: 2,
      available: 1,
    },
    sick: {
      opening: 0,
      accrued: 0.5,
      used: 0,
      pending: 0,
      balance: 0.5,
      available: 0.5,
    },
  },
  {
    personId: 2,
    person: grace,
    asOf: '2026-12-15',
    casual: {
      opening: 5,
      accrued: 1,
      used: 0.5,
      pending: 0,
      balance: 5.5,
      available: 5.5,
    },
    sick: {
      opening: 0,
      accrued: 0.5,
      used: 2,
      pending: 0,
      balance: -1.5,
      available: -1.5,
    },
  },
];

export const balancesEnvelope = (data: unknown = leaveBalanceRows) => ({
  statusCode: 200,
  message: 'Successfully fetched leave balances',
  data,
  meta: null,
});

export const balanceEnvelope = (data: unknown = leaveBalanceRows[0]) => ({
  statusCode: 200,
  message: 'Successfully fetched leave balance',
  data,
  meta: null,
});

/** What the balance routes answer until the leave start date is set in Config. */
export const balanceSetupReply = {
  status: 503,
  data: {
    statusCode: 503,
    message: 'Set the leave start date under Admin, Config first',
    data: null,
  },
};
