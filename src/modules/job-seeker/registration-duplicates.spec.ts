import { withSendingRules } from '../../test-support/messaging-double';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { JobSeekerService } from './job-seeker.service';
import { ReferralService } from '../referral/referral.service';
import { CreateJobSeekerDto } from './dto/create-job-seeker.dto';
import { recordFullNumberSearch } from '../../common/phone/full-number-search';

// Security L1: the 409 is also counted as a full-number search (covered in security-l1-l2-full-number.spec.ts).
jest.mock('../../common/phone/full-number-search', () => ({
  ...jest.requireActual('../../common/phone/full-number-search'),
  recordFullNumberSearch: jest.fn().mockResolvedValue(undefined),
}));

/**
 * Guide (Forms): "a number already registered shows 'Already registered —
 * open it' instead of creating a second record". The 409 must name the
 * existing record so the screen can open it.
 */
const NOW = new Date('2026-11-11T05:30:00.000Z');

const registration: CreateJobSeekerDto = {
  name: 'Kavya Reddy',
  phone: '9845012345',
  otpRequestId: 'otp-1',
  messageLanguage: 'kn',
  bestTimeToCall: '15-18',
  dateOfBirth: '1998-03-14',
  gender: 'female',
  heardFrom: 'toll_free_missed_call',
  locality: 'BTM Layout 2nd Stage',
  pincode: '560076',
  latitude: 12.9166,
  longitude: 77.6101,
  travelDistanceKm: 8,
  trades: [{ trade: 'Housekeeping', yearsExperience: 3 }],
  availableFrom: '2026-11-12',
  lookingSince: '2026-10-01',
  minSalary: 1300000,
  maxSalary: 1600000,
  salaryPeriod: 'monthly',
  shiftPreference: 'day',
  jobType: 'full_time',
  spokenLanguages: ['Kannada'],
};

function jobSeekerService(prisma: Record<string, unknown>, extra: { publicLinks?: unknown; messaging?: unknown; audit?: unknown } = {}) {
  const otp = { isVerified: jest.fn().mockResolvedValue(true), consumeVerified: jest.fn() };
  const pricing = { current: jest.fn().mockResolvedValue({ adultMinimumAge: 18, salaryDaysPerMonth: 26 }) };
  const audit = extra.audit ?? { log: jest.fn() };
  const service = new JobSeekerService(
    prisma as never, {} as never, audit as never, otp as never, {} as never, pricing as never, {} as never, {} as never,
    {} as never, {} as never, undefined, undefined, { now: () => NOW } as never, undefined,
    extra.publicLinks as never, extra.messaging as never,
    // Terms accepted (the re-consent guard is required).
    { status: jest.fn().mockResolvedValue({ needsReconsent: false }) } as never,
  );
  return { service, otp };
}

describe('Duplicate registrations name the existing record', () => {
  it('answers a second job seeker with the same number with existingJobSeekerCode', async () => {
    const { service, otp } = jobSeekerService({
      jobSeeker: { findFirst: jest.fn().mockResolvedValue({ id: 's1', code: 'JS-01042', phone: '+919845012345' }) },
    });
    const error = await service.create(registration, 'staff-1').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConflictException);
    expect((error as ConflictException).getResponse()).toMatchObject({
      statusCode: 409,
      existingJobSeekerCode: 'JS-01042',
      message: expect.stringContaining('Already registered — open it'),
    });
    expect(otp.consumeVerified).not.toHaveBeenCalled();
    expect(recordFullNumberSearch).toHaveBeenCalledWith(expect.anything(), expect.anything(), { id: 'staff-1' }, 'job_seeker_create', '+919845012345');
  });

  it('answers a second referral partner with the same number with existingReferralCode', async () => {
    const prisma = { referral: { findFirst: jest.fn().mockResolvedValue({ id: 'r1', code: 'RF-00042' }) } };
    const otp = { isVerified: jest.fn().mockResolvedValue(true), consumeVerified: jest.fn() };
    const service = new ReferralService(prisma as never, {} as never, { log: jest.fn() } as never, otp as never, {} as never);
    const error = await service
      .create({
        name: 'Raju Kumar', phone: '9945670011', type: 'individual', individualRole: 'auto_driver', whatsappPhone: '9945670011',
        language: 'kn', locality: 'Madiwala', pincode: '560068', heardFrom: 'walk_in', otpRequestId: 'otp-2',
      }, 'staff-1')
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConflictException);
    expect((error as ConflictException).getResponse()).toMatchObject({ existingReferralCode: 'RF-00042' });
    expect(otp.consumeVerified).not.toHaveBeenCalled();
  });
});

describe('Duplicate checks see one number in every spelling', () => {
  it.each(['9845012345', '+91 98450 12345', '919845012345', '09845012345'])(
    'looks for an existing job seeker saved as +919845012345 when the number is typed as %j',
    async (typed) => {
      const findFirst = jest.fn().mockResolvedValue({ id: 's1', code: 'JS-01042', phone: '+919845012345' });
      const { service, otp } = jobSeekerService({ jobSeeker: { findFirst } });
      const error = await service.create({ ...registration, phone: typed }, 'staff-1').catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ConflictException);
      expect((error as ConflictException).getResponse()).toMatchObject({ existingJobSeekerCode: 'JS-01042' });
      const where = findFirst.mock.calls[0][0].where as { phone: { in: string[] } };
      expect(where.phone.in[0]).toBe('+919845012345');
      // OTP is checked against the saved format too.
      expect(otp.isVerified).toHaveBeenCalledWith('otp-1', '+919845012345');
    },
  );

  it('refuses a number that is not a 10-digit Indian mobile before any lookup', async () => {
    const findFirst = jest.fn();
    const { service, otp } = jobSeekerService({ jobSeeker: { findFirst } });
    for (const typed of ['98450123', '1234567890', '+1 415 555 0101', '98450123456']) {
      const error = await service.create({ ...registration, phone: typed }, 'staff-1').catch((e: unknown) => e);
      expect(error).toBeInstanceOf(BadRequestException);
      expect((error as BadRequestException).getResponse()).toMatchObject({ message: 'Enter a 10-digit mobile number' });
    }
    expect(findFirst).not.toHaveBeenCalled();
    expect(otp.isVerified).not.toHaveBeenCalled();
  });

  it('looks for an existing referral partner by the saved format and saves both numbers that way', async () => {
    const findFirst = jest.fn().mockResolvedValue(null);
    const create = jest.fn().mockImplementation(({ data }) => ({ id: 'r9', ...data }));
    const prisma = { referral: { findFirst, create } };
    const otp = { isVerified: jest.fn().mockResolvedValue(true), consumeVerified: jest.fn().mockResolvedValue(true) };
    const service = new ReferralService(
      prisma as never, { generateCode: jest.fn().mockResolvedValue('RF-00099') } as never, { log: jest.fn() } as never, otp as never, {} as never,
    );
    await service.create({
      name: 'Raju Kumar', phone: '99456 70011', type: 'individual', individualRole: 'auto_driver', whatsappPhone: '099456-70012',
      language: 'kn', locality: 'Madiwala', pincode: '560068', heardFrom: 'walk_in', otpRequestId: 'otp-2',
    }, 'staff-1');
    expect(findFirst.mock.calls[0][0].where.phone.in[0]).toBe('+919945670011');
    expect(create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ phone: '+919945670011', whatsappPhone: '+919945670012' }),
    }));
  });
});

describe('Payment link to another number records who it is (CA08e)', () => {
  const previousUrl = process.env.PUBLIC_APP_URL;
  beforeAll(() => {
    process.env.PUBLIC_APP_URL = previousUrl || 'https://app.laboura.in';
  });
  afterAll(() => {
    if (previousUrl === undefined) delete process.env.PUBLIC_APP_URL;
    else process.env.PUBLIC_APP_URL = previousUrl;
  });
  const seeker = { id: 's1', code: 'JS-01042', name: 'Kavya Reddy', phone: '9845012345', messageLanguage: 'kn', city: 'Bengaluru' };
  const prisma = () => ({
    jobSeeker: { findUnique: jest.fn().mockResolvedValue(seeker) },
    payment: { findMany: jest.fn().mockResolvedValue([{ id: 'p1', expectedAmountPaise: 49900 }]) },
    // Owner, 28 Dec 2026: staff send only to a number saved on his record; the payer's is saved as an extra number.
    extraContactNumber: { findMany: jest.fn().mockResolvedValue([{ id: 'x1', name: 'Brother', phone: '+919886041207' }]) },
    // The ID gate before any ₹499 (L-5): a verified ID, no under-18 stop.
    identityVerification: {
      findFirst: jest.fn(async (args: { where: Record<string, unknown> }) => (args.where.status === 'verified' ? { id: 'idv-1' } : null)),
    },
  });

  it('stores the relation with the link and in the audit row', async () => {
    const publicLinks = { revokeActive: jest.fn(), create: jest.fn().mockResolvedValue({ token: 'tok' }) };
    const messaging = withSendingRules({ send: jest.fn() });
    const audit = { log: jest.fn() };
    const { service } = jobSeekerService(prisma(), { publicLinks, messaging, audit });
    const result = await service.createPaymentOnlyLink('s1', '9886041207', 'staff-1', 'brother');
    expect(result.expiresAt).toEqual(new Date(NOW.getTime() + 15 * 60_000));
    expect(publicLinks.create).toHaveBeenCalledWith(expect.objectContaining({ metadata: { paymentId: 'p1', relation: 'brother' } }));
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ after: expect.objectContaining({ relation: 'brother' }) }));
  });

  it('still works without a relation', async () => {
    const publicLinks = { revokeActive: jest.fn(), create: jest.fn().mockResolvedValue({ token: 'tok' }) };
    const { service } = jobSeekerService(prisma(), { publicLinks, messaging: withSendingRules({ send: jest.fn() }) });
    await service.createPaymentOnlyLink('s1', '9886041207', 'staff-1');
    expect(publicLinks.create).toHaveBeenCalledWith(expect.objectContaining({ metadata: { paymentId: 'p1' } }));
  });

  it('saves the payer number as +91 and 10 digits and refuses the job seeker\'s own number in another spelling', async () => {
    const publicLinks = { revokeActive: jest.fn(), create: jest.fn().mockResolvedValue({ token: 'tok' }) };
    const messaging = withSendingRules({ send: jest.fn() });
    const { service } = jobSeekerService(prisma(), { publicLinks, messaging });
    await service.createPaymentOnlyLink('s1', '098860-41207', 'staff-1');
    expect(publicLinks.create).toHaveBeenCalledWith(expect.objectContaining({ phone: '+919886041207' }));
    expect(messaging.send).toHaveBeenCalledWith(expect.objectContaining({ recipientPhone: '+919886041207' }));
    await expect(service.createPaymentOnlyLink('s1', '+91 98450 12345', 'staff-1')).rejects.toThrow('The payment-only link must use another number');
    await expect(service.createPaymentOnlyLink('s1', '12345', 'staff-1')).rejects.toThrow('Enter a 10-digit mobile number');
  });

  it('refuses a payer number that is not saved on his record: nothing is made or sent', async () => {
    const publicLinks = { revokeActive: jest.fn(), create: jest.fn() };
    const messaging = withSendingRules({ send: jest.fn() });
    const { service } = jobSeekerService(prisma(), { publicLinks, messaging });
    await expect(service.createPaymentOnlyLink('s1', '9886000000', 'staff-1')).rejects.toMatchObject({ response: { code: 'SAVE_NUMBER_FIRST' } });
    expect(publicLinks.create).not.toHaveBeenCalled();
    expect(messaging.send).not.toHaveBeenCalled();
  });

  it('refuses a relation outside the fixed list', async () => {
    const { service } = jobSeekerService(prisma(), { publicLinks: {}, messaging: {} });
    await expect(service.createPaymentOnlyLink('s1', '9886041207', 'staff-1', 'neighbour of uncle')).rejects.toBeInstanceOf(BadRequestException);
  });
});
