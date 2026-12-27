import { CustomerHomeService } from './customer-home.service';
import { SEEDED_PRICING_POLICY } from '../../test-support/seeded-pricing';

/**
 * No-bypass on the job seeker's Home (guide: the business name must never show
 * before an interview is booked). An offer waiting for a reply shows the time
 * only; once the booking details were sent, the business and address appear.
 */
describe('Job seeker Home: no business before the interview is booked', () => {
  const now = new Date('2026-11-28T06:00:00.000Z');
  const interview = {
    id: 'iv1',
    status: 'offered',
    resultRecordedAt: null as Date | null,
    needsNewTimeAt: null as Date | null,
    slotStartsAt: new Date('2026-11-29T05:30:00.000Z'),
    replyDueAt: new Date('2026-11-30T06:00:00.000Z'),
    businessDetailsSentAt: null as Date | null,
    business: { name: 'Sri Sai Bakery', address: '12, 4th Cross, Jayanagar', latitude: 12.93, longitude: 77.58 },
    interviewType: 'phone' as string | null,
    vacancy: { locality: 'Jayanagar', interviewType: 'scheduled' as string | null },
  };
  const prisma = {
    jobSeeker: { findUniqueOrThrow: jest.fn().mockResolvedValue({ code: 'JS-00001', name: 'Ravi Kumar', status: 'active', hitCount: 1, paymentReceivedAt: new Date('2026-11-20T06:00:00.000Z'), guaranteeStartsAt: new Date('2026-11-20T06:00:00.000Z') }) },
    jobSeekerHit: { findFirst: jest.fn().mockResolvedValue(null) },
    consent: { findFirst: jest.fn().mockResolvedValue(null), findMany: jest.fn().mockResolvedValue([]) },
    payment: { findFirst: jest.fn().mockResolvedValue(null), findMany: jest.fn().mockResolvedValue([]) },
    interview: { findFirst: jest.fn() },
    followUpTask: { count: jest.fn().mockResolvedValue(0) },
  };
  const journey = {
    status: jest.fn().mockResolvedValue({
      otpRequired: false,
      currentStep: 'complete',
      steps: { consent: true, selfie: true, idCheck: true, payment: true },
      idCheck: { waitingForTeamLead: false, lastResult: 'verified' },
      stopped: null,
      termsAcceptedAt: new Date('2026-11-20T05:00:00.000Z'),
      payment: { state: 'confirmed', amountPaise: 49900, confirmedAt: new Date('2026-11-20T06:00:00.000Z') },
    }),
  };
  const service = new CustomerHomeService(
    prisma as never,
    { now: () => now } as never,
    {} as never,
    { current: jest.fn().mockResolvedValue(SEEDED_PRICING_POLICY), firstPaymentPrices: jest.fn().mockResolvedValue([9900]) } as never,
    journey as never,
  );
  const profile = { id: 'p1', accountId: 'a1', kind: 'job_seeker' as const, role: 'self', jobSeekerId: 'js1', businessId: null, branchId: null, referralId: null };

  it('an offer waiting for a reply shows the time, never the business', async () => {
    prisma.interview.findFirst.mockResolvedValue({ ...interview });
    const home = await service.jobSeekerHome(profile);
    expect(home.interview).toEqual(expect.objectContaining({ state: 'offered', businessName: null, address: null, area: null, latitude: null }));
    expect(JSON.stringify(home)).not.toContain('Sri Sai Bakery');
    expect(home.nextAction).toBe('reply_to_offer');
    expect(home.guarantee).toEqual(expect.objectContaining({ active: true, day: 9, days: 30 }));
    expect(home.hits).toEqual({ count: 1, max: 3 });
  });

  it('the money is his own: what was received, what is left, the open request', async () => {
    prisma.interview.findFirst.mockResolvedValue(null);
    prisma.payment.findMany.mockResolvedValueOnce([
      { id: 'pay-1', type: 'activation', status: 'succeeded', amount: 9900, expectedAmountPaise: 9900, createdAt: new Date('2026-11-20T06:00:00.000Z'), confirmedAt: new Date('2026-11-20T06:00:00.000Z'), refundsPaymentId: null },
      { id: 'pay-2', type: 'activation_balance', status: 'pending', amount: 40000, expectedAmountPaise: 40000, createdAt: new Date('2026-11-25T06:00:00.000Z'), confirmedAt: null, refundsPaymentId: null },
    ]);
    const home = await service.jobSeekerHome(profile);
    expect(home.money).toEqual({
      state: 'first', feePaise: SEEDED_PRICING_POLICY.activationFeePaise, paidPaise: 9900, leftPaise: 40000,
      paidAt: new Date('2026-11-20T06:00:00.000Z'), balanceRequest: { paymentId: 'pay-2', amountPaise: 40000 },
    });
    expect(prisma.payment.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: expect.objectContaining({ jobSeekerId: 'js1' }) }));
  });

  it('5 Dec: he said yes but the details have not gone out — "accepted", no reply deadline, still no business', async () => {
    prisma.interview.findFirst.mockResolvedValue({ ...interview, status: 'confirmed', businessDetailsSentAt: null });
    const home = await service.jobSeekerHome(profile);
    expect(home.interview).toEqual(expect.objectContaining({ state: 'accepted', replyBy: null, businessName: null, address: null }));
    expect(JSON.stringify(home)).not.toContain('Sri Sai Bakery');
    expect(home.nextAction).toBe('wait_for_interview_details');
  });

  it('his own selfie comes as a short private link; none, or storage not answering, is null and Home still opens', async () => {
    const signedUrl = jest.fn().mockResolvedValue('https://files.test/selfie?token=x');
    const withPhotos = new CustomerHomeService(
      prisma as never,
      { now: () => now } as never,
      {} as never,
      { current: jest.fn().mockResolvedValue(SEEDED_PRICING_POLICY), firstPaymentPrices: jest.fn().mockResolvedValue([9900]) } as never,
      journey as never,
    );
    (withPhotos as unknown as { candidatePhotos: unknown }).candidatePhotos = { signedUrl };
    prisma.interview.findFirst.mockResolvedValue(null);
    const seeker = await prisma.jobSeeker.findUniqueOrThrow();
    expect((await withPhotos.jobSeekerHome(profile)).photoUrl).toBeNull();
    expect(signedUrl).not.toHaveBeenCalled();
    prisma.jobSeeker.findUniqueOrThrow.mockResolvedValueOnce({ ...seeker, photoStoragePath: 'job-seekers/js1/profile-photo' });
    expect((await withPhotos.jobSeekerHome(profile)).photoUrl).toBe('https://files.test/selfie?token=x');
    expect(signedUrl).toHaveBeenCalledWith('job-seekers/js1/profile-photo', 300);
    signedUrl.mockRejectedValue(new Error('storage down'));
    prisma.jobSeeker.findUniqueOrThrow.mockResolvedValueOnce({ ...seeker, photoStoragePath: 'job-seekers/js1/profile-photo' });
    expect((await withPhotos.jobSeekerHome(profile)).photoUrl).toBeNull();
  });

  it('a booked interview shows the business and address', async () => {
    prisma.interview.findFirst.mockResolvedValue({ ...interview, status: 'confirmed', businessDetailsSentAt: new Date('2026-11-28T05:00:00.000Z') });
    const home = await service.jobSeekerHome(profile);
    expect(home.interview).toEqual(expect.objectContaining({ state: 'booked', businessName: 'Sri Sai Bakery', address: '12, 4th Cross, Jayanagar', interviewType: 'phone' }));
    expect(home.nextAction).toBe('go_to_interview');
  });

  it('4 Dec 2026: an upcoming interview offers "Ask to change the time" and says when he already asked', async () => {
    prisma.interview.findFirst.mockResolvedValue({ ...interview });
    let home = await service.jobSeekerHome(profile);
    expect(home.interview).toEqual(expect.objectContaining({ id: 'iv1', canAskTimeChange: true, timeChangeRequested: false }));
    prisma.followUpTask.count.mockResolvedValueOnce(1);
    home = await service.jobSeekerHome(profile);
    expect(home.interview).toEqual(expect.objectContaining({ timeChangeRequested: true }));
  });

  it('4 Dec 2026: a yes after the interview time passed waits for a new time (no reply asked, nothing to change from the app)', async () => {
    prisma.interview.findFirst.mockResolvedValue({ ...interview, slotStartsAt: new Date('2026-11-28T04:30:00.000Z'), needsNewTimeAt: new Date('2026-11-28T05:50:00.000Z') });
    const home = await service.jobSeekerHome(profile);
    expect(home.interview).toEqual(expect.objectContaining({ state: 'needs_new_time', replyBy: null, canAskTimeChange: false }));
    expect(home.nextAction).toBe('none');
  });

  it('PR 270 review: a late yes stays on Home past the 24 hours after the slot, until the time is changed or it is cancelled', async () => {
    prisma.interview.findFirst.mockReset();
    // No upcoming interview (the slot ended 3 days ago) → the waiting-for-a-new-time one is read.
    prisma.interview.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ ...interview, slotStartsAt: new Date('2026-11-25T04:30:00.000Z'), needsNewTimeAt: new Date('2026-11-25T08:00:00.000Z') });
    const home = await service.jobSeekerHome(profile);
    expect(home.interview).toEqual(expect.objectContaining({ id: 'iv1', state: 'needs_new_time', replyBy: null }));
    expect(prisma.interview.findFirst).toHaveBeenNthCalledWith(2, expect.objectContaining({
      where: { jobSeekerId: 'js1', status: 'offered', needsNewTimeAt: { not: null } },
    }));
    // A moved (rescheduled) or cancelled interview is no longer 'offered', so it is not found.
    prisma.interview.findFirst.mockReset();
    prisma.interview.findFirst.mockResolvedValue(null);
    expect((await service.jobSeekerHome(profile)).interview).toBeNull();
  });

  it('an upcoming interview comes first: the waiting one is looked up only when there is none', async () => {
    prisma.interview.findFirst.mockReset();
    prisma.interview.findFirst.mockResolvedValue({ ...interview });
    const home = await service.jobSeekerHome(profile);
    expect(home.interview).toEqual(expect.objectContaining({ state: 'offered' }));
    expect(prisma.interview.findFirst).toHaveBeenCalledTimes(1);
  });

  it('after day 30 with no forfeit, the refund is due (status only)', async () => {
    prisma.interview.findFirst.mockResolvedValue(null);
    prisma.jobSeeker.findUniqueOrThrow.mockResolvedValueOnce({ code: 'JS-00001', name: 'Ravi Kumar', status: 'active', hitCount: 0, paymentReceivedAt: new Date('2026-10-20T06:00:00.000Z'), guaranteeStartsAt: new Date('2026-10-20T06:00:00.000Z') });
    const home = await service.jobSeekerHome(profile);
    expect(home.refund).toEqual(expect.objectContaining({ state: 'due' }));
    expect(home.guarantee.active).toBe(false);
  });

  it('another ID waiting for a Team Lead\'s check: the Home says to wait for the ID check (no outside-company "service down" state)', async () => {
    prisma.interview.findFirst.mockResolvedValue(null);
    journey.status.mockResolvedValueOnce({
      otpRequired: false,
      currentStep: 'id_check',
      steps: { consent: true, selfie: true, idCheck: false, payment: false },
      idCheck: { waitingForTeamLead: true, lastResult: 'pending' },
      stopped: null,
      termsAcceptedAt: null,
      payment: { state: 'not_started', amountPaise: 49900, confirmedAt: null },
    });
    const home = await service.jobSeekerHome(profile);
    expect(home.nextAction).toBe('wait_for_id_check');
    expect(home.idCheck).toEqual({ waitingForTeamLead: true, lastResult: 'pending' });
    expect(JSON.stringify(home)).not.toMatch(/serviceDown|waitingForService/);
  });

  it('a declined offer ends the refund', async () => {
    prisma.interview.findFirst.mockResolvedValue(null);
    prisma.jobSeekerHit.findFirst.mockResolvedValueOnce({ id: 'hit' });
    const home = await service.jobSeekerHome(profile);
    expect(home.refund.state).toBe('not_owed');
    expect(home.guarantee.active).toBe(false);
  });
});

/**
 * The partner's "paid this year" counts from 1 April, 00:00 IST. At 00:10 IST on
 * 1 April 2027 UTC is still 31 March (18:40), so the old UTC-month rule kept the
 * year that had just ended and counted last year's payouts.
 */
describe('Referral partner Home: the financial year starts at midnight IST on 1 April', () => {
  const originalUrl = process.env.PUBLIC_APP_URL;
  beforeAll(() => {
    process.env.PUBLIC_APP_URL = 'https://app.example.test';
  });
  afterAll(() => {
    if (originalUrl === undefined) delete process.env.PUBLIC_APP_URL;
    else process.env.PUBLIC_APP_URL = originalUrl;
  });

  const homeAt = async (now: Date) => {
    const prisma = {
      referral: {
        findUniqueOrThrow: jest.fn().mockResolvedValue({ code: 'RF-00001', name: 'Test Partner', pausedAt: null, photoStoragePath: null }),
        findUnique: jest.fn().mockResolvedValue({ shareSlug: 'slug-1' }),
      },
      referralIdentityVerification: { findFirst: jest.fn().mockResolvedValue(null) },
      payoutAccount: { findFirst: jest.fn().mockResolvedValue(null) },
      consent: { findFirst: jest.fn().mockResolvedValue(null) },
      jobSeeker: { findMany: jest.fn().mockResolvedValue([]) },
      payment: {
        findMany: jest.fn().mockResolvedValue([
          // paid at 10:00 IST on 15 March 2027: last financial year
          { amount: 15000, status: 'succeeded', createdAt: new Date('2027-03-15T04:30:00Z'), paidAt: new Date('2027-03-15T04:30:00Z'), bankUtr: 'U1', gatewayReference: null },
        ]),
      },
    };
    const service = new CustomerHomeService(
      prisma as never,
      { now: () => now } as never,
      {} as never,
      { current: jest.fn().mockResolvedValue(SEEDED_PRICING_POLICY), firstPaymentPrices: jest.fn().mockResolvedValue([9900]) } as never,
      {} as never,
    );
    const profile = { id: 'p2', accountId: 'a2', kind: 'referral' as const, role: 'self', jobSeekerId: null, businessId: null, branchId: null, referralId: 'rf1' };
    return service.referralHome(profile);
  };

  it('at 00:10 IST on 1 April the new year has begun: March payouts are not this year', async () => {
    const home = await homeAt(new Date('2027-03-31T18:40:00Z'));
    expect(home.money.paidPaise).toBe(15000);
    expect(home.money.yearTotalPaise).toBe(0);
  });

  it('at 23:55 IST on 31 March they still count', async () => {
    const home = await homeAt(new Date('2027-03-31T18:25:00Z'));
    expect(home.money.yearTotalPaise).toBe(15000);
  });
});
