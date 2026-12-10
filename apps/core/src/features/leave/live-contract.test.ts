import {
  personRowSchema,
  toFormValues as toPersonFormValues,
  toPersonBody,
} from '@/features/people/schema';
import { projectRowSchema } from '@/features/projects/schema';
import { unwrap } from '@/lib/core-api';
import { signInLive, type LiveSend } from '@/test/live-api';
import { leaveBalanceSchema } from './balance';
import { holidayRowSchema } from './holiday-schema';
import {
  leaveRowSchema,
  leaveRowsSchema,
  toLeaveBody,
  toLeaveFormValues,
} from './schema';

// Opt-in: this talks to the real FastAPI service and WRITES to it (it adds people and their leaves, changes and deletes
// them again; deletes are soft, so the rows stay in the tables). It only runs when CORE_API_WRITE_URL names a service on a
// scratch database, never one you care about.
//   (in octacore-backend)  DB_NAME=<scratch db> .venv/bin/uvicorn app.main:create_app --factory --port 5013
//   (here, in apps/core)   CORE_API_WRITE_URL=http://127.0.0.1:5013/api/v1 CORE_API_TEST_EMAIL=<email> CORE_API_TEST_PASSWORD=<password> pnpm exec vitest run src/features/leave/live-contract.test.ts
const base = process.env.CORE_API_WRITE_URL;

let send: LiveSend;

const createPerson = async (name: string) =>
  unwrap(
    await (
      await send('POST', '/people', { name, joinDate: '2026-01-05' })
    ).json(),
    personRowSchema
  );

const leavesOf = async (personId: number) =>
  unwrap(
    await (await send('GET', `/leaves?personId=${personId}`)).json(),
    leaveRowsSchema
  );

/** The body the leave form sends for a new leave: from the form's own builder, so the service is shown what the page sends. */
const formBody = (
  personId: number,
  startDate: string,
  endDate: string,
  leaveType = 'casual',
  reason = ''
) =>
  toLeaveBody({
    ...toLeaveFormValues(),
    personId: String(personId),
    startDate,
    endDate,
    leaveType,
    reason,
  });

describe.skipIf(!base)('the running core service, leave', () => {
  beforeAll(async () => {
    send = await signInLive(base as string);
  });

  it('creates, takes a single day, lists newest first, edits, clears the reason, and deletes', async () => {
    const person = await createPerson('Leave check');
    try {
      expect(await leavesOf(person.id)).toEqual([]);

      const created = await send(
        'POST',
        '/leaves',
        formBody(person.id, '2026-03-12', '2026-03-14', 'sick', 'Fever')
      );
      expect(created.status).toBe(201);
      const range = unwrap(await created.json(), leaveRowSchema);
      expect(range).toEqual({
        id: range.id,
        personId: person.id,
        person: { id: person.id, name: 'Leave check' },
        startDate: '2026-03-12',
        endDate: '2026-03-14',
        leaveType: 'sick',
        reason: 'Fever',
        // Recorded by hand: approved by the signed-in admin, its working days counted (a Thursday and a Friday: the
        // Saturday is not worked), a whole day, against no project.
        leaveStatus: 'approved',
        dayPart: 'full',
        days: 2,
        projectId: null,
        project: null,
        decidedBy: { id: expect.any(Number), name: expect.any(String) },
        decidedDate: expect.any(String),
      });

      // A single day has the same date in both, and a reason left out comes back null, read as empty.
      const single = await send(
        'POST',
        '/leaves',
        formBody(person.id, '2026-05-04', '2026-05-04')
      );
      expect(single.status).toBe(201);
      const oneDay = unwrap(await single.json(), leaveRowSchema);
      expect(oneDay).toMatchObject({
        startDate: '2026-05-04',
        endDate: '2026-05-04',
        leaveType: 'casual',
        reason: '',
      });

      // A leave earlier than the others goes under them: newest first by first day, not by id.
      const earlier = unwrap(
        await (
          await send(
            'POST',
            '/leaves',
            formBody(person.id, '2026-01-12', '2026-01-13', 'unpaid')
          )
        ).json(),
        leaveRowSchema
      );
      expect(
        (await leavesOf(person.id)).map((row) => [row.id, row.startDate])
      ).toEqual([
        [oneDay.id, '2026-05-04'],
        [range.id, '2026-03-12'],
        [earlier.id, '2026-01-12'],
      ]);

      // The whole register lists them too, and the row by id reads like a row of the list.
      const everyone = unwrap(
        await (await send('GET', '/leaves')).json(),
        leaveRowsSchema
      );
      expect(everyone.map((row) => row.id)).toEqual(
        expect.arrayContaining([oneDay.id, range.id, earlier.id])
      );
      expect(
        unwrap(
          await (await send('GET', `/leaves/${range.id}`)).json(),
          leaveRowSchema
        )
      ).toEqual(range);

      // An overlap with another leave of the same person is a 409 that names the days it clashes with, ISO dates.
      const overlap = await send(
        'POST',
        '/leaves',
        formBody(person.id, '2026-03-14', '2026-03-16')
      );
      expect(overlap.status).toBe(409);
      expect(await overlap.json()).toMatchObject({
        statusCode: 409,
        message: 'This person already has leave from 2026-03-12 to 2026-03-14',
        data: null,
      });
      const overlapDay = await send(
        'POST',
        '/leaves',
        formBody(person.id, '2026-05-04', '2026-05-04')
      );
      expect(overlapDay.status).toBe(409);
      expect(await overlapDay.json()).toMatchObject({
        message: 'This person already has leave on 2026-05-04',
      });
      expect(await leavesOf(person.id)).toHaveLength(3);

      // The last day before the first is a 422 the service words as the form does.
      const backwards = await send('POST', '/leaves', {
        personId: person.id,
        startDate: '2026-07-10',
        endDate: '2026-07-09',
        leaveType: 'casual',
        reason: null,
      });
      expect(backwards.status).toBe(422);
      expect(await backwards.json()).toMatchObject({
        statusCode: 422,
        data: [
          { msg: 'Value error, The last day must not be before the first' },
        ],
      });

      // An edit sends the days, the type and the reason, never the person (the hook's own body). It does not clash with itself.
      const edited = await send('PATCH', `/leaves/${range.id}`, {
        startDate: '2026-03-12',
        endDate: '2026-03-15',
        leaveType: 'earned',
        reason: null,
      });
      expect(edited.status).toBe(200);
      expect(unwrap(await edited.json(), leaveRowSchema)).toMatchObject({
        id: range.id,
        endDate: '2026-03-15',
        leaveType: 'earned',
        reason: '',
      });

      // An edit onto another leave's days is a 409; an edit to a last day before the stored first day is a 422.
      const editOnto = await send('PATCH', `/leaves/${range.id}`, {
        endDate: '2026-05-04',
      });
      expect(editOnto.status).toBe(409);
      const editBackwards = await send('PATCH', `/leaves/${range.id}`, {
        endDate: '2026-03-01',
      });
      expect(editBackwards.status).toBe(422);
      expect(await editBackwards.json()).toMatchObject({
        message: 'The last day must not be before the first',
      });

      // The person of a leave cannot change, and nothing but the five types is a type.
      const withPerson = await send('PATCH', `/leaves/${range.id}`, {
        personId: person.id,
        leaveType: 'sick',
      });
      expect(withPerson.status).toBe(422);
      expect(await withPerson.json()).toMatchObject({
        data: [{ loc: ['body', 'personId'] }],
      });
      const badType = await send('PATCH', `/leaves/${range.id}`, {
        leaveType: 'holiday',
      });
      expect(badType.status).toBe(422);
      expect(await badType.json()).toMatchObject({
        data: [{ loc: ['body', 'leaveType'] }],
      });
      expect(
        (await leavesOf(person.id)).find((row) => row.id === range.id)
      ).toMatchObject({ endDate: '2026-03-15' });

      // Delete: gone from the list and from a read by id; a second delete is a 404, which the page treats as done.
      expect((await send('DELETE', `/leaves/${oneDay.id}`)).status).toBe(200);
      expect((await leavesOf(person.id)).map((row) => row.id)).toEqual([
        range.id,
        earlier.id,
      ]);
      expect((await send('GET', `/leaves/${oneDay.id}`)).status).toBe(404);
      expect((await send('DELETE', `/leaves/${oneDay.id}`)).status).toBe(404);

      // Its days are free again.
      expect(
        (
          await send(
            'POST',
            '/leaves',
            formBody(person.id, '2026-05-04', '2026-05-04')
          )
        ).status
      ).toBe(201);
    } finally {
      expect((await send('DELETE', `/people/${person.id}`)).status).toBe(200);
    }
  });

  it('lets two people take the same days, and each type the form offers', async () => {
    const ada = await createPerson('Leave Ada');
    const ben = await createPerson('Leave Ben');
    try {
      // Six working days, Monday 6 April to Monday 13 April 2026: a weekend alone has no working day to take.
      const days = [
        '2026-04-06',
        '2026-04-07',
        '2026-04-08',
        '2026-04-09',
        '2026-04-10',
        '2026-04-13',
      ];
      for (const [index, type] of [
        'casual',
        'sick',
        'earned',
        'unpaid',
        'other',
        'wfh',
      ].entries()) {
        const day = days[index];
        const saved = await send(
          'POST',
          '/leaves',
          formBody(ada.id, day, day, type)
        );
        expect(saved.status).toBe(201);
        expect(unwrap(await saved.json(), leaveRowSchema).leaveType).toBe(type);
      }
      const sameDays = await send(
        'POST',
        '/leaves',
        formBody(ben.id, '2026-04-06', '2026-04-13')
      );
      expect(sameDays.status).toBe(201);
      expect(await leavesOf(ada.id)).toHaveLength(6);
      expect(await leavesOf(ben.id)).toHaveLength(1);
    } finally {
      expect((await send('DELETE', `/people/${ada.id}`)).status).toBe(200);
      expect((await send('DELETE', `/people/${ben.id}`)).status).toBe(200);
    }
  });

  it('refuses what the pages cannot send: a person that does not exist, a bad date, an unknown key', async () => {
    const person = await createPerson('Leave refusals');
    try {
      const noPerson = await send('POST', '/leaves', {
        personId: 2_000_000_000,
        startDate: '2026-03-12',
        endDate: '2026-03-12',
        leaveType: 'casual',
      });
      expect(noPerson.status).toBe(409);
      expect(await noPerson.json()).toMatchObject({
        message: 'Referenced record does not exist',
      });
      const badDate = await send('POST', '/leaves', {
        personId: person.id,
        startDate: '12/03/2026',
        endDate: '2026-03-12',
        leaveType: 'casual',
      });
      expect(badDate.status).toBe(422);
      expect(await badDate.json()).toMatchObject({
        data: [{ loc: ['body', 'startDate'] }],
      });
      const stray = await send('POST', '/leaves', {
        personId: person.id,
        startDate: '2026-03-12',
        endDate: '2026-03-12',
        leaveType: 'casual',
        approved: true,
      });
      expect(stray.status).toBe(422);
      expect(await stray.json()).toMatchObject({
        data: [{ loc: ['body', 'approved'] }],
      });
      expect((await send('GET', '/leaves?personId=0')).status).toBe(422);
      expect(
        (await send('PATCH', '/leaves/2000000000', { reason: 'x' })).status
      ).toBe(404);
      expect(await leavesOf(person.id)).toEqual([]);
    } finally {
      expect((await send('DELETE', `/people/${person.id}`)).status).toBe(200);
    }
  });

  it('sets a balance as it stands on a day, from the body the people form sends', async () => {
    // A month earns 0.75 casual and 0.5 sick day, from 1 December. The person joined earlier, so on 20 December one
    // credit of each has been made.
    const before = (await (await send('GET', '/config')).json()).data;
    expect(
      (
        await send('PATCH', '/config', {
          casualLeavePerMonth: 0.75,
          sickLeavePerMonth: 0.5,
          leaveStartDate: '2026-12-01',
          workingWeekdays: [1, 2, 3, 4, 5],
        })
      ).status
    ).toBe(200);
    const person = await createPerson('Balance check');
    try {
      // The form's own builder, so the service is shown what the page sends: only the balances typed, and the day.
      const body = toPersonBody(
        {
          ...toPersonFormValues(),
          name: 'Balance check',
          joinDate: '2026-01-05',
          casualBalance: '2.33',
          sickBalance: '-1',
        },
        null,
        '2026-12-20'
      );
      const patched = await send('PATCH', `/people/${person.id}`, body);
      expect(patched.status).toBe(200);
      // The opening balances that get there: 2.33 - 0.75 = 1.58 (two decimals), -1 - 0.5 = -1.5.
      expect(unwrap(await patched.json(), personRowSchema)).toMatchObject({
        casualOpeningDays: 1.58,
        sickOpeningDays: -1.5,
      });
      const balance = unwrap(
        await (
          await send('GET', `/leaves/balances/${person.id}?asOf=2026-12-20`)
        ).json(),
        leaveBalanceSchema
      );
      expect(balance.casual.balance).toBe(2.33);
      expect(balance.sick.balance).toBe(-1);

      // An edit that sends no balance leaves the opening balances as they are.
      const renamed = await send(
        'PATCH',
        `/people/${person.id}`,
        toPersonBody({
          ...toPersonFormValues(),
          name: 'Balance check, renamed',
          joinDate: '2026-01-05',
        })
      );
      expect(renamed.status).toBe(200);
      expect(unwrap(await renamed.json(), personRowSchema)).toMatchObject({
        casualOpeningDays: 1.58,
        sickOpeningDays: -1.5,
      });

      // Both a balance and an opening balance of one type is refused, in words.
      const both = await send('PATCH', `/people/${person.id}`, {
        casualBalance: 1,
        casualOpeningDays: 1,
      });
      expect(both.status).toBe(422);
    } finally {
      await send('DELETE', `/people/${person.id}`);
      await send('PATCH', '/config', {
        casualLeavePerMonth: before.casualLeavePerMonth,
        sickLeavePerMonth: before.sickLeavePerMonth,
        leaveStartDate: before.leaveStartDate,
        workingWeekdays: before.workingWeekdays,
      });
    }
  });

  it('requests, counts working days, approves once, reads the balance, cancels, and names a manager', async () => {
    // The policy this test needs, and what to put back afterwards.
    const before = (await (await send('GET', '/config')).json()).data;
    const patched = await send('PATCH', '/config', {
      casualLeavePerMonth: 1,
      sickLeavePerMonth: 0.5,
      leaveStartDate: '2026-12-01',
      workingWeekdays: [1, 2, 3, 4, 5],
    });
    expect(patched.status).toBe(200);

    const person = unwrap(
      await (
        await send('POST', '/people', {
          name: 'Leave workflow',
          joinDate: '2026-01-05',
          slackUserId: ' u0live0001 ',
          casualOpeningDays: 3,
          sickOpeningDays: 0,
        })
      ).json(),
      personRowSchema
    );
    let holidayId: number | undefined;
    let projectId: number | undefined;
    try {
      // The Slack ID comes back in capitals, and the opening days as numbers.
      expect(person).toMatchObject({
        slackUserId: 'U0LIVE0001',
        casualOpeningDays: 3,
        sickOpeningDays: 0,
      });

      // A holiday on Friday 25 December: the leave Thursday to Monday takes two working days, not five.
      const holiday = await send('POST', '/holidays', {
        holidayDate: '2026-12-25',
        name: 'Christmas',
      });
      expect(holiday.status).toBe(201);
      const christmas = unwrap(await holiday.json(), holidayRowSchema);
      holidayId = christmas.id;
      // A holiday is public unless said otherwise.
      expect(christmas.holidayType).toBe('public');

      const request = await send('POST', '/leaves', {
        personId: person.id,
        startDate: '2026-12-24',
        endDate: '2026-12-28',
        leaveType: 'casual',
        dayPart: 'full',
        projectId: null,
        leaveStatus: 'pending',
      });
      expect(request.status).toBe(201);
      const pending = unwrap(await request.json(), leaveRowSchema);
      expect(pending).toMatchObject({
        leaveStatus: 'pending',
        days: 2,
        decidedBy: null,
        decidedDate: null,
      });

      // A pending leave already counts against what is available, but not against the balance.
      const balanceOf = async () =>
        unwrap(
          await (
            await send('GET', `/leaves/balances/${person.id}?asOf=2026-12-15`)
          ).json(),
          leaveBalanceSchema
        );
      expect((await balanceOf()).casual).toEqual({
        opening: 3,
        accrued: 1,
        used: 0,
        pending: 2,
        balance: 4,
        available: 2,
      });

      // Approving records who, takes the days from the balance, and a second approval changes nothing.
      const approved = await send('POST', `/leaves/${pending.id}/approve`);
      expect(approved.status).toBe(200);
      const decided = unwrap(await approved.json(), leaveRowSchema);
      expect(decided.leaveStatus).toBe('approved');
      expect(decided.decidedBy).not.toBeNull();
      const again = await send('POST', `/leaves/${pending.id}/approve`);
      expect(again.status).toBe(409);
      expect(await again.json()).toMatchObject({
        message: 'Only a pending leave can be approved',
      });
      expect(
        unwrap(
          await (await send('GET', `/leaves/${pending.id}`)).json(),
          leaveRowSchema
        ).decidedDate
      ).toBe(decided.decidedDate);
      expect((await balanceOf()).casual).toMatchObject({
        used: 2,
        pending: 0,
        balance: 2,
        available: 2,
      });

      // The filters the calendar and the status filter use.
      const idsOf = async (query: string) =>
        unwrap(
          await (await send('GET', `/leaves?${query}`)).json(),
          leaveRowsSchema
        ).map((row) => row.id);
      expect(await idsOf(`personId=${person.id}&leaveStatus=approved`)).toEqual(
        [pending.id]
      );
      expect(
        await idsOf(`personId=${person.id}&from=2026-12-28&to=2026-12-31`)
      ).toEqual([pending.id]);
      expect(
        await idsOf(`personId=${person.id}&from=2026-12-29&to=2026-12-31`)
      ).toEqual([]);

      // Cancelling frees the days and gives the balance back.
      const cancelled = await send('POST', `/leaves/${pending.id}/cancel`);
      expect(cancelled.status).toBe(200);
      expect(unwrap(await cancelled.json(), leaveRowSchema).leaveStatus).toBe(
        'cancelled'
      );
      expect((await balanceOf()).casual).toMatchObject({
        used: 0,
        balance: 4,
      });

      // A project can be managed by a person, who comes back embedded and is cleared when they are deleted.
      const project = unwrap(
        await (
          await send('POST', '/projects', {
            name: 'Leave workflow project',
            billingType: 'retainer',
            projectType: 'product',
            managerId: person.id,
          })
        ).json(),
        projectRowSchema
      );
      projectId = project.id;
      expect(project.manager).toEqual({
        id: person.id,
        name: 'Leave workflow',
      });
    } finally {
      expect((await send('DELETE', `/people/${person.id}`)).status).toBe(200);
      if (projectId !== undefined) {
        const gone = unwrap(
          await (await send('GET', `/projects/${projectId}`)).json(),
          projectRowSchema
        );
        expect(gone.manager).toBeNull();
        await send('DELETE', `/projects/${projectId}`);
      }
      if (holidayId !== undefined)
        await send('DELETE', `/holidays/${holidayId}`);
      await send('PATCH', '/config', {
        casualLeavePerMonth: before.casualLeavePerMonth,
        sickLeavePerMonth: before.sickLeavePerMonth,
        leaveStartDate: before.leaveStartDate,
        workingWeekdays: before.workingWeekdays,
      });
    }
  });
});
