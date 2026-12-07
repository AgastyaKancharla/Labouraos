import { RegistrationJourneyService } from './registration-journey.service';
import type { PrismaService } from '../../common/prisma/prisma.service';
import type { PricingService } from '../pricing/pricing.service';
import type { ConsentClock } from '../consent/consent-clock';

/**
 * The locked answer (link opened without the code): `paymentConfirmed` says the ₹499 is
 * bank-confirmed and still his (#202), separate from `registrationComplete` (30 days started).
 */
describe('Registration status without the code: paymentConfirmed', () => {
  const seeker = (over: Record<string, unknown>) => ({
    id: 'js1', name: 'Ravi', code: 'JS-1', phone: '+919100000001', messageLanguage: 'en', photoStoragePath: null,
    paymentReceivedAt: null, guaranteeStartsAt: null, termsAcceptedAt: null, guaranteeFloorPaise: null, dateOfBirth: null, status: 'lead',
    ...over,
  });
  // The locked answer now also lists the finished steps, so it reads the same few tables as the opened one.
  const db = (row: Record<string, unknown>) => ({
    jobSeeker: { findUnique: jest.fn().mockResolvedValue(row) },
    consent: { findMany: jest.fn().mockResolvedValue([]) },
    identityVerification: { findFirst: jest.fn().mockResolvedValue(null) },
    payment: { findFirst: jest.fn().mockResolvedValue(null) },
  }) as unknown as PrismaService;
  const pricing = { current: jest.fn().mockResolvedValue({ activationFeePaise: 49900, jobSeekerGuaranteeDays: 30, adultMinimumAge: 18 }) } as unknown as PricingService;
  const clock = { now: () => new Date('2026-12-06T10:00:00Z') } as unknown as ConsentClock;
  const service = (row: Record<string, unknown>) => new RegistrationJourneyService(db(row), pricing, clock);
  const paid = new Date('2026-11-29T06:30:00Z');

  it('paid, waiting for the ID check: payment confirmed, not complete', async () => {
    const res = await service(seeker({ paymentReceivedAt: paid, status: 'paid_waiting_id' })).status('js1', false);
    expect(res).toMatchObject({ otpRequired: true, paymentConfirmed: true, registrationComplete: false, registrationClosed: false });
  });

  it('refunded ("ID not verified") or banned: never "payment received" (#202 review)', async () => {
    for (const status of ['refunded', 'banned']) {
      const res = await service(seeker({ paymentReceivedAt: paid, status })).status('js1', false);
      expect(res).toMatchObject({ otpRequired: true, paymentConfirmed: false, registrationComplete: false, registrationClosed: true });
    }
  });

  it('not paid: neither', async () => {
    const res = await service(seeker({})).status('js1', false);
    expect(res).toMatchObject({ paymentConfirmed: false, registrationComplete: false });
  });

  // 3 Dec (bug 5 of 2 Dec): a link sent for new terms said only "already complete" before the code.
  it('agreed to older terms: termsUpdateDue, so the page says the terms changed before the code', async () => {
    const legal = (needsReconsent: boolean) => ({ status: jest.fn().mockResolvedValue({ needsReconsent }) });
    const row = seeker({ paymentReceivedAt: paid, guaranteeStartsAt: paid, status: 'active', termsAcceptedAt: paid });
    const make = (needs: boolean) =>
      new RegistrationJourneyService(
        db(row),
        pricing,
        clock,
        legal(needs) as never,
      );
    expect(await make(true).status('js1', false)).toMatchObject({ registrationComplete: true, termsUpdateDue: true });
    expect(await make(false).status('js1', false)).toMatchObject({ termsUpdateDue: false });
    expect(await service(seeker({})).status('js1', false)).toMatchObject({ termsUpdateDue: false });
  });

  it('4 Dec 2026: consent given under older terms with the selfie still to do (not paid yet) is told too', async () => {
    const row = seeker({ status: 'lead', termsAcceptedAt: null });
    const svc = new RegistrationJourneyService(
      db(row),
      pricing,
      clock,
      { status: jest.fn().mockResolvedValue({ needsReconsent: true }) } as never,
    );
    expect(await svc.status('js1', false)).toMatchObject({ termsUpdateDue: true, registrationComplete: false });
  });
});
