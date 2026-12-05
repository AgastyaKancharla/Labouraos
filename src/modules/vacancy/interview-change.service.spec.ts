import { BadRequestException, ForbiddenException, HttpException, NotFoundException } from '@nestjs/common';
import { InterviewChangeService } from './interview-change.service';
import { canChange, rescheduleSlot } from './interview-change';

jest.mock('../../common/rbac/manager-scope', () => ({
  managerRecordWheres: jest.fn().mockResolvedValue({ interview: { id: 'scoped' } }),
}));

const POLICY = {
  walkInStart: '10:30', walkInEnd: '18:00', callingHoursStart: '09:00', callingHoursEnd: '21:00',
  offerReplyHours: 48, interviewResultDeadline: '20:00',
};

async function statusOf(promise: Promise<unknown>): Promise<{ status: number; code?: string; message: string }> {
  try {
    await promise;
  } catch (error) {
    const http = error as HttpException;
    const body = http.getResponse() as { code?: string; message?: string };
    return { status: http.getStatus(), code: body.code, message: String(body.message ?? http.message) };
  }
  throw new Error('expected a refusal');
}

describe('InterviewChangeService: Change time and Cancel interview (4 Dec 2026)', () => {
  const now = new Date('2026-11-06T09:00:00.000Z'); // 2:30 PM IST
  const interview = (over: Record<string, unknown> = {}) => ({
    id: 'iv-1', code: 'INT-00001', status: 'confirmed', vacancyId: 'vac-1', businessId: 'biz-1', jobSeekerId: 'js-1',
    vacancyInterviewSlotId: 'slot-1',
    slotStartsAt: new Date('2026-11-10T04:30:00.000Z'), slotEndsAt: new Date('2026-11-10T05:30:00.000Z'),
    proposedByStaffId: 'field-1', suitabilitySnapshot: { trade: { passed: true } },
    result: null, resultRecordedAt: null, needsNewTimeAt: null, rescheduleCount: 0,
    agentAttendanceRequired: true, agentWillAttend: true, interviewType: 'at_shop',
    businessDetailsSentAt: new Date('2026-11-05T10:00:00.000Z'), candidateRespondedAt: new Date('2026-11-05T10:00:00.000Z'),
    business: { id: 'biz-1', city: 'Bengaluru', accountAgentId: 'field-1', leadCreatedByStaffId: null, suspendedAt: null, suspendedUntil: null },
    jobSeeker: { id: 'js-1', name: 'Sample Person', phone: '+910000000000', registeredByStaffId: 'call-9', assignedStaffId: null },
    vacancy: {
      id: 'vac-1', status: 'open', branchId: null, roleTitle: 'Cook', tradeSkill: 'cook', locality: 'Indiranagar', shift: 'day',
      salaryMinPaise: 1500000, salaryMaxPaise: 1500000,
      business: { locality: 'Indiranagar', runsFromHome: false },
    },
    ...over,
  });

  type Model = Record<string, jest.Mock>;
  let prisma: Record<string, Model>;
  let tx: Record<string, Model>;
  let lock: jest.Mock;
  let messaging: { sendBoth: jest.Mock; sendPreferWhatsApp: jest.Mock };
  let audit: { log: jest.Mock };
  let interviews: { declineForJobSeekerByStaff: jest.Mock };
  let hooks: { interviewOffered: jest.Mock; interviewCancelled: jest.Mock };
  let links: { createInterviewActionToken: jest.Mock };
  let telephony: { supportsThreeWayCalls: jest.Mock };
  let service: InterviewChangeService;

  const setup = (row: ReturnType<typeof interview>) => {
    prisma.interview.findFirst.mockResolvedValue(row);
    tx.interview.findUnique.mockResolvedValue(row);
  };

  beforeEach(() => {
    process.env.PUBLIC_APP_URL = 'https://app.laboura.example';
    lock = jest.fn().mockResolvedValue([]);
    tx = {
      interview: {
        findUnique: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'iv-2', ...data })),
      },
      vacancyInterviewSlot: { create: jest.fn().mockResolvedValue({ id: 'slot-2' }) },
      replacementCandidate: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
      visitAssignment: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      followUpTask: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      statusHistory: { create: jest.fn().mockResolvedValue({}) },
    };
    prisma = {
      interview: { findFirst: jest.fn(), update: jest.fn().mockResolvedValue({}), count: jest.fn().mockResolvedValue(1) },
      staff: { findMany: jest.fn().mockResolvedValue([]) },
      businessBranch: { findUnique: jest.fn().mockResolvedValue(null) },
    };
    const client = { ...prisma, $transaction: jest.fn().mockImplementation((work: (c: unknown) => unknown) => work({ ...tx, $queryRaw: lock })) };
    messaging = {
      sendBoth: jest.fn().mockResolvedValue({ whatsapp: { id: 'm-wa', status: 'sent' }, sms: { id: 'm-sms', status: 'sent' } }),
      sendPreferWhatsApp: jest.fn().mockResolvedValue({ id: 'm-owner', status: 'sent' }),
    };
    audit = { log: jest.fn().mockResolvedValue(undefined) };
    interviews = { declineForJobSeekerByStaff: jest.fn().mockResolvedValue({ hit: true }) };
    hooks = { interviewOffered: jest.fn().mockResolvedValue(undefined), interviewCancelled: jest.fn().mockResolvedValue(undefined) };
    links = { createInterviewActionToken: jest.fn().mockResolvedValue('reply-token') };
    telephony = { supportsThreeWayCalls: jest.fn().mockReturnValue(false) };
    service = new InterviewChangeService(
      client as never,
      { generateCode: jest.fn().mockResolvedValue('INT-00002') } as never,
      audit as never,
      { current: jest.fn().mockResolvedValue(POLICY) } as never,
      { now: () => now } as never,
      links as never,
      messaging as never,
      interviews as never,
      hooks as never,
      telephony as never,
    );
    setup(interview());
  });

  const callAgent = { id: 'call-1', role: 'call_agent' };
  const body = { date: '2026-11-11', time: '11:00', type: 'at_shop', askedBy: 'business_owner', reason: 'Owner is away that morning' };

  describe('Change time', () => {
    it('moves a booked interview in one locked transaction: the old one is rescheduled, a new offer replaces it, no hit', async () => {
      const result = await service.reschedule(callAgent, 'iv-1', body);

      // The old interview is locked before anything changes.
      expect(lock).toHaveBeenCalledTimes(1);
      expect(lock.mock.invocationCallOrder[0]).toBeLessThan(tx.interview.updateMany.mock.invocationCallOrder[0]);
      expect(tx.interview.updateMany).toHaveBeenCalledWith({
        where: { id: 'iv-1', status: 'confirmed', resultRecordedAt: null },
        data: { status: 'rescheduled', rescheduleAskedBy: 'business_owner', rescheduleReason: 'Owner is away that morning', rescheduledAt: now, rescheduledByStaffId: 'call-1' },
      });
      const created = tx.interview.create.mock.calls[0][0].data;
      expect(created).toEqual(expect.objectContaining({
        code: 'INT-00002', vacancyId: 'vac-1', jobSeekerId: 'js-1', status: 'offered',
        slotStartsAt: new Date('2026-11-11T05:30:00.000Z'), slotEndsAt: new Date('2026-11-11T06:30:00.000Z'),
        offerSentAt: now, replyDueAt: new Date(now.getTime() + 48 * 3600 * 1000),
        resultDueAt: new Date('2026-11-11T14:30:00.000Z'),
        rescheduledFromId: 'iv-1', rescheduleCount: 1,
        // The first-interview attendance flag and the booking agent carry over.
        agentAttendanceRequired: true, agentWillAttend: true, proposedByStaffId: 'field-1', interviewType: 'at_shop',
      }));
      expect(tx.vacancyInterviewSlot.create).toHaveBeenCalledWith({ data: { vacancyId: 'vac-1', startsAt: created.slotStartsAt, endsAt: created.slotEndsAt, capacity: 1 } });
      expect(tx.replacementCandidate.updateMany).toHaveBeenCalledWith({ where: { interviewId: 'iv-1' }, data: { interviewId: 'iv-2' } });
      expect(tx.visitAssignment.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { status: 'cancelled' } }));
      expect(tx.followUpTask.updateMany).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({ kind: 'interview_time_change', relatedId: 'iv-1', status: 'pending' }),
        data: expect.objectContaining({ status: 'done', answer: 'rescheduled' }),
      }));
      expect(tx.statusHistory.create).toHaveBeenCalledTimes(2);

      // Only approved templates: the new time is a fresh offer (interview_offer) on both channels,
      // even though he had accepted the old time.
      expect(messaging.sendBoth).toHaveBeenCalledTimes(1);
      expect(messaging.sendBoth).toHaveBeenCalledWith(expect.objectContaining({
        template: 'interview_offer', subjectId: 'js-1', relatedId: 'iv-2',
        variables: expect.objectContaining({ jobType: 'Cook', interviewDay: expect.any(String), interviewTime: expect.any(String), link: expect.stringContaining('reply-token') }),
      }));
      expect(prisma.interview.update).toHaveBeenCalledWith({ where: { id: 'iv-2' }, data: { offerMessageLogIds: ['m-wa', 'm-sms'] } });
      // No approved owner template: the owner, already told who comes, is called by the agent.
      expect(messaging.sendPreferWhatsApp).not.toHaveBeenCalled();
      expect(hooks.interviewOffered).toHaveBeenCalledWith('iv-2');
      expect(interviews.declineForJobSeekerByStaff).not.toHaveBeenCalled();

      expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({
        action: 'interview.rescheduled', actorId: 'call-1', entityCode: 'INT-00001', reason: 'Owner is away that morning',
        before: expect.objectContaining({ status: 'confirmed', slotStartsAt: '2026-11-10T04:30:00.000Z' }),
        after: expect.objectContaining({ status: 'rescheduled', newInterviewCode: 'INT-00002', slotStartsAt: '2026-11-11T05:30:00.000Z', askedBy: 'business_owner', hit: false }),
      }));
      expect(result).toEqual(expect.objectContaining({ hit: false, messageSent: true, callOwner: true, rescheduledFrom: { id: 'iv-1', code: 'INT-00001', status: 'rescheduled' } }));
    });

    it('an offer he had not answered yet goes out again as a normal offer; the owner was never told, so no owner message', async () => {
      setup(interview({ status: 'offered', businessDetailsSentAt: null, candidateRespondedAt: null }));
      const result = await service.reschedule(callAgent, 'iv-1', body);
      expect(messaging.sendBoth).toHaveBeenCalledWith(expect.objectContaining({ template: 'interview_offer' }));
      expect(messaging.sendPreferWhatsApp).not.toHaveBeenCalled();
      expect(result.callOwner).toBe(false);
    });

    it('a field agent changes interviews only at his own businesses', async () => {
      // Change time: a field agent on another agent's business is refused (403)
      await expect(service.reschedule({ id: 'field-2', role: 'field_agent' }, 'iv-1', body)).rejects.toThrow(ForbiddenException);
      await expect(service.reschedule({ id: 'field-1', role: 'field_agent' }, 'iv-1', body)).resolves.toEqual(expect.objectContaining({ hit: false }));
    });

    it('a Team Lead only on his own team; a Manager only in his tree (404 outside); other roles never', async () => {
      await expect(service.reschedule({ id: 'tl-9', role: 'team_lead' }, 'iv-1', body)).rejects.toThrow(ForbiddenException);
      prisma.staff.findMany.mockResolvedValue([{ id: 'call-9' }]);
      await expect(service.reschedule({ id: 'tl-1', role: 'team_lead' }, 'iv-1', body)).resolves.toBeTruthy();
      prisma.interview.count.mockResolvedValue(0);
      await expect(service.reschedule({ id: 'mg-9', role: 'manager' }, 'iv-1', body)).rejects.toThrow(NotFoundException);
      prisma.interview.count.mockResolvedValue(1);
      setup(interview());
      await expect(service.reschedule({ id: 'mg-1', role: 'manager' }, 'iv-1', body)).resolves.toBeTruthy();
      await expect(service.reschedule({ id: 'fin-1', role: 'finance' }, 'iv-1', body)).rejects.toThrow(ForbiddenException);
    });

    it('only an offered or booked interview with no result whose slot is not over', async () => {
      for (const row of [
        interview({ status: 'completed' }),
        interview({ status: 'rescheduled' }),
        interview({ status: 'cancelled' }),
        interview({ result: 'not_selected', resultRecordedAt: now }),
        interview({ slotStartsAt: new Date('2026-11-06T03:30:00.000Z'), slotEndsAt: new Date('2026-11-06T04:30:00.000Z') }),
      ]) {
        setup(row);
        expect(await statusOf(service.reschedule(callAgent, 'iv-1', body))).toEqual(expect.objectContaining({ status: 409, code: 'INTERVIEW_NOT_CHANGEABLE' }));
      }
      expect(tx.interview.create).not.toHaveBeenCalled();
      // He said yes after the slot ended: exactly the interview that waits for a new time.
      setup(interview({ status: 'offered', slotStartsAt: new Date('2026-11-06T03:30:00.000Z'), slotEndsAt: new Date('2026-11-06T04:30:00.000Z'), needsNewTimeAt: now }));
      await expect(service.reschedule(callAgent, 'iv-1', body)).resolves.toBeTruthy();
    });

    it('agents may change one interview chain twice; the third change needs a Team Lead, Manager or the CEO', async () => {
      setup(interview({ rescheduleCount: 2 }));
      expect(await statusOf(service.reschedule(callAgent, 'iv-1', body))).toEqual(expect.objectContaining({ status: 403, code: 'RESCHEDULE_LIMIT' }));
      expect(await statusOf(service.reschedule({ id: 'field-1', role: 'field_agent' }, 'iv-1', body))).toEqual(expect.objectContaining({ status: 403, code: 'RESCHEDULE_LIMIT' }));
      const done = await service.reschedule({ id: 'ceo-1', role: 'ceo' }, 'iv-1', body);
      expect(done.interview.rescheduleCount).toBe(3);
    });

    it('a change that crosses another one inside the transaction changes nothing and sends nothing', async () => {
      tx.interview.updateMany.mockResolvedValue({ count: 0 });
      expect(await statusOf(service.reschedule(callAgent, 'iv-1', body))).toEqual(expect.objectContaining({ status: 409 }));
      expect(messaging.sendBoth).not.toHaveBeenCalled();
      expect(audit.log).not.toHaveBeenCalled();
    });

    it('needs who asked, a short reason, and a time by the booking rules', async () => {
      await expect(service.reschedule(callAgent, 'iv-1', { ...body, reason: ' ' })).rejects.toThrow('Write why the time is changing');
      await expect(service.reschedule(callAgent, 'iv-1', { ...body, reason: 'x'.repeat(301) })).rejects.toThrow('under 300');
      await expect(service.reschedule(callAgent, 'iv-1', { ...body, askedBy: 'someone' })).rejects.toThrow('askedBy');
      await expect(service.reschedule(callAgent, 'iv-1', { ...body, type: 'in_shop_call' })).rejects.toThrow('type must be');
      await expect(service.reschedule(callAgent, 'iv-1', { ...body, time: '11:10' })).rejects.toThrow('15-minute steps');
      await expect(service.reschedule(callAgent, 'iv-1', { ...body, time: '17:30' })).rejects.toThrow('In-person interviews start between');
      await expect(service.reschedule(callAgent, 'iv-1', { ...body, date: '2026-11-06', time: '12:00' })).rejects.toThrow('in the future');
      await expect(service.reschedule(callAgent, 'iv-1', { ...body, type: 'phone' })).rejects.toThrow('3-way calls');
      setup(interview({ slotStartsAt: new Date('2026-11-10T05:30:00.000Z'), slotEndsAt: new Date('2026-11-10T06:30:00.000Z') }));
      await expect(service.reschedule(callAgent, 'iv-1', { ...body, date: '2026-11-10', time: '11:00' })).rejects.toThrow('different time');
      expect(tx.interview.create).not.toHaveBeenCalled();
    });

    it('refuses a suspended business and a closed vacancy', async () => {
      setup(interview({ business: { ...interview().business, suspendedAt: new Date('2026-11-01T00:00:00Z'), suspendedUntil: null } }));
      await expect(service.reschedule(callAgent, 'iv-1', body)).rejects.toThrow(BadRequestException);
      setup(interview({ vacancy: { ...interview().vacancy, status: 'closed' } }));
      await expect(service.reschedule(callAgent, 'iv-1', body)).rejects.toThrow('cancel the interview instead');
    });
  });

  describe('Cancel interview', () => {
    it('cancels with a reason from the list: no hit, both sides told, audited', async () => {
      const result = await service.cancel(callAgent, 'iv-1', { reason: 'business_filled_elsewhere', note: 'Owner hired a relative' });
      expect(lock).toHaveBeenCalledTimes(1);
      expect(tx.interview.updateMany).toHaveBeenCalledWith({
        where: { id: 'iv-1', status: 'confirmed', resultRecordedAt: null },
        data: { status: 'cancelled', cancelReason: 'business_filled_elsewhere', cancelNote: 'Owner hired a relative', cancelledAt: now, cancelledByStaffId: 'call-1' },
      });
      expect(hooks.interviewCancelled).toHaveBeenCalledWith({ id: 'iv-1', jobSeekerId: 'js-1', businessId: 'biz-1' });
      // The approved interview_cancelled (the business side is the reason); no owner template exists.
      expect(messaging.sendPreferWhatsApp).toHaveBeenCalledTimes(1);
      expect(messaging.sendPreferWhatsApp).toHaveBeenCalledWith(expect.objectContaining({ template: 'interview_cancelled', subjectId: 'js-1' }));
      expect(interviews.declineForJobSeekerByStaff).not.toHaveBeenCalled();
      expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({
        action: 'interview.cancelled', before: { status: 'confirmed' }, after: { status: 'cancelled', cancelReason: 'business_filled_elsewhere', hit: false },
      }));
      expect(result).toEqual(expect.objectContaining({ status: 'cancelled', hit: false, callJobSeeker: false, callOwner: true }));
    });

    it('"Booked by mistake": no message whose words would be untrue; the agent calls both sides', async () => {
      const result = await service.cancel(callAgent, 'iv-1', { reason: 'booked_by_mistake' });
      expect(messaging.sendPreferWhatsApp).not.toHaveBeenCalled();
      expect(hooks.interviewCancelled).toHaveBeenCalled();
      expect(result).toEqual(expect.objectContaining({ status: 'cancelled', hit: false, callJobSeeker: true, callOwner: true }));
    });

    it('only approved WhatsApp templates are ever used', async () => {
      const { WHATSAPP_TEMPLATES } = await import('../message/whatsapp-templates');
      await service.reschedule(callAgent, 'iv-1', body);
      setup(interview());
      await service.cancel(callAgent, 'iv-1', { reason: 'vacancy_changed' });
      const used = [...messaging.sendBoth.mock.calls, ...messaging.sendPreferWhatsApp.mock.calls].map(([input]) => input.template);
      expect(used.length).toBeGreaterThan(0);
      for (const name of used) expect(Object.keys(WHATSAPP_TEMPLATES)).toContain(name);
    });

    it('"The job seeker doesn\'t want it" is not a cancel: it goes to the declined path (a hit)', async () => {
      const result = await service.cancel(callAgent, 'iv-1', { reason: 'job_seeker_does_not_want', note: 'Found the place too far' });
      expect(interviews.declineForJobSeekerByStaff).toHaveBeenCalledWith('iv-1', 'call-1', 'Found the place too far');
      expect(tx.interview.updateMany).not.toHaveBeenCalled();
      expect(result).toEqual(expect.objectContaining({ status: 'declined', hit: true, callOwner: true }));
      expect(messaging.sendPreferWhatsApp).not.toHaveBeenCalled();
    });

    it('refuses an unknown reason, a finished interview and another team', async () => {
      await expect(service.cancel(callAgent, 'iv-1', { reason: 'other' })).rejects.toThrow('reason must be one of');
      // Cancel: a Team Lead of another team is refused (403)
      await expect(service.cancel({ id: 'tl-9', role: 'team_lead' }, 'iv-1', { reason: 'booked_by_mistake' })).rejects.toThrow(ForbiddenException);
      setup(interview({ status: 'no_show' }));
      expect(await statusOf(service.cancel(callAgent, 'iv-1', { reason: 'booked_by_mistake' }))).toEqual(expect.objectContaining({ status: 409 }));
    });
  });

  it('change options say what the screens may offer (the write checks again)', async () => {
    const options = await service.options(callAgent, 'iv-1');
    expect(options).toEqual(expect.objectContaining({ canChange: true, needsSenior: false, types: ['walk_in', 'at_shop', 'laboura_office'], agentLimit: 2 }));
    setup(interview({ rescheduleCount: 2 }));
    expect((await service.options(callAgent, 'iv-1')).needsSenior).toBe(true);
    expect((await service.options({ id: 'ceo-1', role: 'ceo' }, 'iv-1')).needsSenior).toBe(false);
  });
});

describe('the new time follows the booking rules (rescheduleSlot)', () => {
  const now = new Date('2026-11-06T09:00:00.000Z');
  it('walk-in: the walk-in hours of the day, from the picked time or the start', () => {
    expect(rescheduleSlot({ date: '2026-11-07', type: 'walk_in' }, POLICY, now)).toEqual({
      startsAt: new Date('2026-11-07T05:00:00.000Z'), endsAt: new Date('2026-11-07T12:30:00.000Z'),
    });
    expect(rescheduleSlot({ date: '2026-11-07', time: '14:15', type: 'walk_in' }, POLICY, now).startsAt).toEqual(new Date('2026-11-07T08:45:00.000Z'));
    // A picked walk-in time is an in-person start: 10:30 AM–5:00 PM (an hour before the walk-in end).
    expect(rescheduleSlot({ date: '2026-11-07', time: '17:00', type: 'walk_in' }, POLICY, now).startsAt).toEqual(new Date('2026-11-07T11:30:00.000Z'));
    expect(() => rescheduleSlot({ date: '2026-11-07', time: '17:15', type: 'walk_in' }, POLICY, now)).toThrow('In-person interviews start between 10:30 and 17:00');
    expect(() => rescheduleSlot({ date: '2026-11-07', time: '10:15', type: 'walk_in' }, POLICY, now)).toThrow('In-person interviews start between');
  });
  it('phone: inside the calling hours; in person: the hour ends inside the walk-in hours; 15-minute steps; 14 days at most', () => {
    expect(() => rescheduleSlot({ date: '2026-11-07', time: '20:45', type: 'phone' }, POLICY, now)).toThrow('Phone interviews are between');
    expect(rescheduleSlot({ date: '2026-11-07', time: '20:30', type: 'phone' }, POLICY, now).endsAt).toEqual(new Date('2026-11-07T15:30:00.000Z'));
    expect(() => rescheduleSlot({ date: '2026-11-07', time: '10:00', type: 'laboura_office' }, POLICY, now)).toThrow('In-person');
    expect(() => rescheduleSlot({ date: '2026-11-07', time: '12:05', type: 'at_shop' }, POLICY, now)).toThrow('15-minute');
    expect(() => rescheduleSlot({ date: '2026-11-25', time: '12:00', type: 'at_shop' }, POLICY, now)).toThrow('within 14 days');
    expect(() => rescheduleSlot({ date: 'tomorrow', time: '12:00', type: 'at_shop' }, POLICY, now)).toThrow('Pick the new date');
  });
  it('canChange: offered or booked, no result, slot not over (or waiting for a new time)', () => {
    const base = { status: 'confirmed', slotEndsAt: new Date('2026-11-06T10:00:00.000Z'), result: null, resultRecordedAt: null, needsNewTimeAt: null };
    expect(canChange(base, now)).toBe(true);
    expect(canChange({ ...base, slotEndsAt: new Date('2026-11-06T08:00:00.000Z') }, now)).toBe(false);
    expect(canChange({ ...base, slotEndsAt: new Date('2026-11-06T08:00:00.000Z'), needsNewTimeAt: now }, now)).toBe(true);
    expect(canChange({ ...base, status: 'rescheduled' }, now)).toBe(false);
  });
});
