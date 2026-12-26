import { BadRequestException } from '@nestjs/common';
import { CustomerApiError } from '../../common/customer-auth/customer-auth.errors';
import { CustomerJourneyService } from './customer-journey.service';

/** Customer app v3 (owner, 6 Dec 2026): the job seeker's "My jobs" and answering an offer in the app. */
describe('CustomerJourneyService', () => {
  const NOW = new Date('2026-12-06T06:00:00.000Z');
  const clock = { now: () => NOW };
  const pricing = { current: jest.fn(async () => ({ jobSeekerGuaranteeDays: 30 })) };
  const HOUR = 60 * 60 * 1000;

  const vacancy = { tradeSkill: 'Housekeeping', roleTitle: null, locality: 'JP Nagar', salaryMinPaise: 1700000, salaryMaxPaise: 1900000, salaryPeriod: 'monthly', interviewType: 'walk_in' };
  const business = { name: 'Sri Sai Tea Stall', address: '12, 8th Phase', locality: 'JP Nagar', latitude: 12.9, longitude: 77.58 };

  function interview(over: Record<string, unknown> = {}) {
    return {
      id: 'iv-1', status: 'offered',
      slotStartsAt: new Date(NOW.getTime() + 30 * HOUR), slotEndsAt: new Date(NOW.getTime() + 31 * HOUR),
      offerSentAt: new Date(NOW.getTime() - 2 * HOUR), replyDueAt: new Date(NOW.getTime() + 20 * HOUR),
      candidateRespondedAt: null, businessDetailsSentAt: null, needsNewTimeAt: null, resultRecordedAt: null,
      result: null, resultReason: null, selectedSalaryPaise: null, selectedJoiningDate: null,
      cancelReason: null, cancelledAt: null, rescheduledAt: null, updatedAt: NOW, rescheduledTo: null, interviewType: null,
      vacancy, business,
      ...over,
    };
  }

  function setup(opts: {
    interviews?: Array<Record<string, unknown>>;
    hits?: Array<Record<string, unknown>>;
    intros?: Array<Record<string, unknown>>;
    placements?: Array<Record<string, unknown>>;
    seeker?: Record<string, unknown>;
    own?: Record<string, unknown> | null;
    wouldBeHit?: boolean;
    respond?: jest.Mock;
  } = {}) {
    const prisma = {
      jobSeeker: { findUniqueOrThrow: jest.fn(async () => ({ hitCount: 1, guaranteeStartsAt: new Date(NOW.getTime() - 11 * 24 * HOUR), ...opts.seeker })) },
      candidateIntroduction: { findMany: jest.fn(async () => opts.intros ?? []) },
      interview: {
        findMany: jest.fn(async () => opts.interviews ?? []),
        findFirst: jest.fn(async () => (opts.own === undefined ? { id: 'iv-1', code: 'IV-00001', status: 'offered' } : opts.own)),
      },
      jobSeekerHit: { findMany: jest.fn(async () => opts.hits ?? []) },
      placement: { findMany: jest.fn(async () => opts.placements ?? []) },
      followUpTask: { findMany: jest.fn(async () => []) },
    };
    const scope = { profile: jest.fn(async () => ({ id: 'p-1', accountId: 'acc-1', kind: 'job_seeker', role: 'self', jobSeekerId: 'js-1', businessId: null, branchId: null, referralId: null })) };
    const interviews = {
      declineWouldBeHit: jest.fn(async () => opts.wouldBeHit ?? true),
      respondFromApp: opts.respond ?? jest.fn(async () => ({ id: 'iv-1', status: 'confirmed' })),
    };
    const audit = { log: jest.fn(async () => undefined) };
    const service = new CustomerJourneyService(prisma as never, clock as never, scope as never, pricing as never, interviews as never, audit as never);
    return { service, prisma, scope, interviews, audit };
  }

  async function errorOf(promise: Promise<unknown>): Promise<Record<string, unknown>> {
    try {
      await promise;
    } catch (error) {
      expect(error).toBeInstanceOf(CustomerApiError);
      return { status: (error as CustomerApiError).getStatus(), ...((error as CustomerApiError).getResponse() as Record<string, unknown>) };
    }
    throw new Error('expected an error');
  }

  describe('journey', () => {
    it('is for his own job seeker profile only', async () => {
      const { service, scope } = setup();
      await service.journey('acc-1', 'p-1');
      expect(scope.profile).toHaveBeenCalledWith('acc-1', 'p-1', 'job_seeker');
    });

    it('an offer shows trade, salary, time and reply-by, never the business (no-bypass), with canReply', async () => {
      const { service } = setup({ interviews: [interview()] });
      const out = await service.journey('acc-1', 'p-1');
      expect(out.entries).toHaveLength(1);
      const offer = out.entries[0];
      expect(offer).toMatchObject({ kind: 'offer', trade: 'Housekeeping', area: 'JP Nagar', salaryMinPaise: 1700000, canReply: true, interviewId: 'iv-1' });
      expect(offer.businessName).toBeNull();
      expect(offer.address).toBeNull();
      expect(offer.latitude).toBeNull();
    });

    it('an offer past its reply-by cannot be answered', async () => {
      const { service } = setup({ interviews: [interview({ replyDueAt: new Date(NOW.getTime() - HOUR) })] });
      const out = await service.journey('acc-1', 'p-1');
      expect(out.entries[0]).toMatchObject({ kind: 'offer', canReply: false });
    });

    it('a booked interview (details sent) names the business; one confirmed without details does not', async () => {
      const { service } = setup({
        interviews: [
          interview({ id: 'iv-1', status: 'confirmed', businessDetailsSentAt: NOW, candidateRespondedAt: NOW, interviewType: 'phone' }),
          interview({ id: 'iv-2', status: 'confirmed', businessDetailsSentAt: null, candidateRespondedAt: new Date(NOW.getTime() - HOUR) }),
        ],
      });
      const out = await service.journey('acc-1', 'p-1');
      const [a, b] = out.entries;
      expect(a).toMatchObject({ kind: 'interview_booked', businessName: 'Sri Sai Tea Stall', address: '12, 8th Phase', canAskTimeChange: true, interviewType: 'phone' });
      // 7 Dec 2026: an older booking with no type on a walk-in vacancy is in person.
      expect(b).toMatchObject({ kind: 'interview_booked', businessName: null, address: null, interviewType: 'in_person' });
    });

    it('an interview fixed in the app names the business at once, before any message went out', async () => {
      const { service } = setup({ interviews: [interview({ id: 'iv-1', status: 'confirmed', businessDetailsSentAt: null, candidateRespondedAt: NOW, suitabilitySnapshot: { source: 'laboura_app' } })] });
      expect((await service.journey('acc-1', 'p-1')).entries[0]).toMatchObject({ kind: 'interview_booked', businessName: 'Sri Sai Tea Stall', address: '12, 8th Phase' });
    });

    it('declined / no reply / no-show carry the hit (a reversed hit does not count); declined never names the business', async () => {
      const { service } = setup({
        interviews: [
          interview({ id: 'iv-1', status: 'declined', candidateRespondedAt: new Date(NOW.getTime() - HOUR) }),
          interview({ id: 'iv-2', status: 'no_reply', replyDueAt: new Date(NOW.getTime() - 2 * HOUR) }),
          interview({ id: 'iv-3', status: 'no_show', businessDetailsSentAt: NOW, slotStartsAt: new Date(NOW.getTime() - 3 * HOUR) }),
        ],
        hits: [
          { id: 'h-1', reason: 'offer_rejected', recordedAt: NOW, interviewId: 'iv-1', reversedAt: null, supersededAt: null },
          { id: 'h-2', reason: 'offer_no_reply', recordedAt: NOW, interviewId: 'iv-2', reversedAt: NOW, supersededAt: null },
          { id: 'h-3', reason: 'interview_no_show', recordedAt: NOW, interviewId: 'iv-3', reversedAt: null, supersededAt: null },
        ],
      });
      const out = await service.journey('acc-1', 'p-1');
      const byKind = Object.fromEntries(out.entries.map((e) => [e.kind, e]));
      expect(byKind.offer_declined).toMatchObject({ hit: true, businessName: null });
      expect(byKind.offer_no_reply).toMatchObject({ hit: false });
      expect(byKind.interview_missed).toMatchObject({ hit: true, businessName: 'Sri Sai Tea Stall' });
      // S10: the legacy offer_rejected reads as offer_declined; the reversed hit is marked.
      expect(out.hits).toEqual([
        { id: 'h-1', reason: 'offer_declined', at: NOW, interviewId: 'iv-1', reversed: false },
        { id: 'h-2', reason: 'offer_no_reply', at: NOW, interviewId: 'iv-2', reversed: true },
        { id: 'h-3', reason: 'interview_no_show', at: NOW, interviewId: 'iv-3', reversed: false },
      ]);
    });

    it('an interview done shows the result: selected with salary and joining date, not selected with the reason only', async () => {
      const { service } = setup({
        interviews: [
          interview({ id: 'iv-1', status: 'completed', businessDetailsSentAt: NOW, result: 'selected', selectedSalaryPaise: 1800000, selectedJoiningDate: new Date('2026-12-10T00:00:00Z'), resultRecordedAt: new Date(NOW.getTime() - HOUR) }),
          interview({ id: 'iv-2', status: 'completed', businessDetailsSentAt: NOW, result: 'not_selected', resultReason: 'experience', selectedSalaryPaise: 999, resultRecordedAt: new Date(NOW.getTime() - 2 * HOUR) }),
        ],
      });
      const out = await service.journey('acc-1', 'p-1');
      expect(out.entries[0]).toMatchObject({ kind: 'interview_done', result: 'selected', selectedSalaryPaise: 1800000, resultReason: null });
      expect(out.entries[1]).toMatchObject({ kind: 'interview_done', result: 'not_selected', resultReason: 'experience', selectedSalaryPaise: null });
    });

    it('cancelled and rescheduled interviews say why / the new time', async () => {
      const { service } = setup({
        interviews: [
          interview({ id: 'iv-1', status: 'cancelled', cancelReason: 'business_filled_elsewhere', cancelledAt: new Date(NOW.getTime() - HOUR) }),
          interview({ id: 'iv-2', status: 'rescheduled', rescheduledAt: new Date(NOW.getTime() - 2 * HOUR), rescheduledTo: { slotStartsAt: new Date(NOW.getTime() + 48 * HOUR) } }),
        ],
      });
      const out = await service.journey('acc-1', 'p-1');
      expect(out.entries[0]).toMatchObject({ kind: 'interview_cancelled', cancelReason: 'business_filled_elsewhere' });
      expect(out.entries[1]).toMatchObject({ kind: 'interview_rescheduled', newStartsAt: new Date(NOW.getTime() + 48 * HOUR) });
      // A rescheduled row is not counted again as an offer.
      expect(out.counts.offers).toBe(1);
    });

    it('a profile shared shows trade and area only; joined shows the job; newest first; counts and the 30-day clock', async () => {
      const { service } = setup({
        intros: [{ id: 'ci-1', shownAt: new Date(NOW.getTime() - 5 * 24 * HOUR), vacancy: { tradeSkill: 'Cook', roleTitle: null, locality: null }, business: { locality: 'BTM' } }],
        placements: [{ id: 'pl-1', joinedDate: new Date(NOW.getTime() - 24 * HOUR), agreedSalary: 1800000, vacancy: { tradeSkill: 'Housekeeping', roleTitle: null }, business: { name: 'Sri Sai Tea Stall', address: '12', locality: 'JP Nagar' } }],
      });
      const out = await service.journey('acc-1', 'p-1');
      expect(out.entries.map((e) => e.kind)).toEqual(['joined', 'shared']);
      expect(out.entries[1]).toEqual({ id: 'shared:ci-1', kind: 'shared', at: expect.any(Date), trade: 'Cook', area: 'BTM' });
      expect(out.entries[0]).toMatchObject({ businessName: 'Sri Sai Tea Stall', selectedSalaryPaise: 1800000 });
      expect(out.counts).toEqual({ shared: 1, offers: 0, interviews: 0, hits: 1, hitsMax: 3 });
      expect(out.guarantee).toMatchObject({ day: 12, of: 30 });
    });

    it('no guarantee before it starts', async () => {
      const { service } = setup({ seeker: { guaranteeStartsAt: null } });
      expect((await service.journey('acc-1', 'p-1')).guarantee).toBeNull();
    });
  });

  describe('reply', () => {
    it('answer must be yes or no', async () => {
      const { service } = setup();
      expect(await errorOf(service.reply('acc-1', 'p-1', 'iv-1', { answer: 'maybe' }))).toMatchObject({ status: 400, code: 'VALIDATION_FAILED', field: 'answer' });
    });

    it('only his own interview (someone else\'s answers 404, nothing replied)', async () => {
      const { service, interviews } = setup({ own: null });
      expect(await errorOf(service.reply('acc-1', 'p-1', 'iv-9', { answer: 'yes' }))).toMatchObject({ status: 404 });
      expect(interviews.respondFromApp).not.toHaveBeenCalled();
    });

    it('yes goes through the offer-link rules and answers the journey; audited without personal data', async () => {
      const { service, interviews, audit, prisma } = setup();
      const out = await service.reply('acc-1', 'p-1', 'iv-1', { answer: 'yes' });
      expect(prisma.interview.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'iv-1', jobSeekerId: 'js-1' } }));
      expect(interviews.respondFromApp).toHaveBeenCalledWith('iv-1', true, null);
      expect(out).toHaveProperty('entries');
      expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'customer.offer_replied', actorId: 'customer:acc-1', entityCode: 'IV-00001' }));
    });

    it('no without confirmHit → 409 CONFIRM_HIT with his hits, nothing saved', async () => {
      const { service, interviews } = setup();
      expect(await errorOf(service.reply('acc-1', 'p-1', 'iv-1', { answer: 'no' }))).toMatchObject({ status: 409, code: 'CONFIRM_HIT', hitsNow: 1, hitsMax: 3 });
      expect(interviews.respondFromApp).not.toHaveBeenCalled();
    });

    it('no with confirmHit is recorded with the reason', async () => {
      const { service, interviews } = setup();
      await service.reply('acc-1', 'p-1', 'iv-1', { answer: 'no', confirmHit: true, reason: 'Too far' });
      expect(interviews.respondFromApp).toHaveBeenCalledWith('iv-1', false, 'Too far');
    });

    it('no to an offer below his guaranteed floor is no hit, so no warning is needed', async () => {
      const { service, interviews } = setup({ wouldBeHit: false });
      await service.reply('acc-1', 'p-1', 'iv-1', { answer: 'no' });
      expect(interviews.respondFromApp).toHaveBeenCalledWith('iv-1', false, null);
    });

    it('an offer no longer waiting for a reply → 409 NOT_ALLOWED', async () => {
      const respond = jest.fn(async () => { throw new BadRequestException('This interview is no longer awaiting a reply'); });
      const { service } = setup({ respond });
      expect(await errorOf(service.reply('acc-1', 'p-1', 'iv-1', { answer: 'yes' }))).toMatchObject({ status: 409, code: 'NOT_ALLOWED', message: 'This interview is no longer awaiting a reply' });
    });

    it('refuses phone or ID numbers in the reason', async () => {
      const { service } = setup();
      expect(await errorOf(service.reply('acc-1', 'p-1', 'iv-1', { answer: 'no', confirmHit: true, reason: 'call 9876543210' }))).toMatchObject({ status: 400, field: 'reason' });
    });
  });
});
