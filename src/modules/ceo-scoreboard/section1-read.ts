import type { PrismaService } from '../../common/prisma/prisma.service';
import { isBanned } from '../../common/banned/not-banned';
import { FIRST_HIRE_PAYMENT_TYPE } from '../first-hire/first-hire.rules';
import { BALANCE_PAYMENT_TYPE } from '../../common/money/two-part-fee';
import { firstPaymentPrices } from '../pricing/first-payment-price';
import { funnelCohort } from '../ceo-portal/job-seeker-funnel';
import { buildJourneyStatus } from '../job-seeker/registration-journey';
import type { BusinessRow, SeekerRow, SeekerState } from './section1';

/** Reads the rows behind section 1's Job seekers and Businesses tiles. `range.to` is exclusive (IST days). */
type Range = { from: Date; to: Date };

/** Bank-confirmed money: never a request that is still open, a failed one or a refunded one. */
const CONFIRMED = ['succeeded', 'completed'];

/** Job seeker records saved in the days, each as they stand now. Banned people are kept here and shown on their own line. */
export async function seekerRows(prisma: PrismaService, range: Range): Promise<SeekerRow[]> {
  // The registration funnel's group (TEST records and the number check), but with the banned kept: they have their own line.
  const cohort = funnelCohort({ from: range.from, to: new Date(range.to.getTime() - 1) });
  delete cohort.status;
  const seekers = await prisma.jobSeeker.findMany({
    where: { ...cohort, anonymisedAt: null },
    orderBy: { createdAt: 'asc' },
    select: { id: true, code: true, name: true, phone: true, status: true, createdAt: true, paymentReceivedAt: true, termsAcceptedAt: true },
  });
  if (!seekers.length) return [];
  const ids = seekers.map((s) => s.id);
  const [consents, payments, prices] = await Promise.all([
    prisma.consent.findMany({ where: { subjectType: 'job_seeker', subjectId: { in: ids }, granted: true, withdrawnAt: null }, select: { subjectId: true, purpose: true } }),
    prisma.payment.findMany({
      where: { jobSeekerId: { in: ids }, type: { in: ['activation', BALANCE_PAYMENT_TYPE] }, status: { in: CONFIRMED } },
      select: { type: true, amount: true, id: true, jobSeekerId: true, status: true, upiReference: true, expectedAmountPaise: true, payerUtrHint: true, confirmedAt: true },
    }),
    firstPaymentPrices(prisma),
  ]);
  const purposes = new Map<string, string[]>();
  for (const c of consents) purposes.set(c.subjectId, [...(purposes.get(c.subjectId) ?? []), c.purpose]);
  const paidRow = new Map(payments.filter((p) => p.type === 'activation').map((p) => [p.jobSeekerId as string, p]));
  /** Who has a bank-confirmed payment that passes this test. */
  const who = (test: (p: (typeof payments)[number]) => boolean) => new Set(payments.filter(test).map((p) => p.jobSeekerId as string));
  // The registration fee is paid in two parts (the first payment, then the balance after the job), or whole at once:
  // an activation payment bigger than the first part is the whole fee, whatever the price was then.
  const first = who((p) => p.type === 'activation' && prices.includes(p.amount));
  const rest = who((p) => p.type === BALANCE_PAYMENT_TYPE);
  const full = who((p) => p.type === 'activation' && !prices.includes(p.amount) && p.amount > Math.min(...prices));
  return seekers.map((s) => {
    // The registration link's own rule says whether consent is done and whether the money is in.
    const { steps } = buildJourneyStatus({
      seeker: {
        name: s.name,
        code: s.code,
        phone: s.phone,
        messageLanguage: null,
        photoStoragePath: null,
        paymentReceivedAt: s.paymentReceivedAt,
        termsAcceptedAt: s.termsAcceptedAt,
        guaranteeFloorPaise: null,
        isUnder18ByDateOfBirth: false,
      },
      grantedPurposes: purposes.get(s.id) ?? [],
      latestVerification: null,
      latestPayment: paidRow.get(s.id) ?? null,
      activationFeePaise: 0,
      guaranteeDays: 0,
      under18Stop: false,
    });
    const state: SeekerState = isBanned(s) ? 'banned' : steps.payment ? 'paid' : !steps.consent ? 'consent' : 'payment';
    return { id: s.id, code: s.code, name: s.name, phone: s.phone, at: s.createdAt, state, paidFirst: first.has(s.id), paidRest: rest.has(s.id), paidFull: full.has(s.id) };
  });
}

/** Business records saved in the days, each as they stand now. */
export async function businessRows(prisma: PrismaService, range: Range): Promise<BusinessRow[]> {
  const businesses = await prisma.business.findMany({
    where: { anonymisedAt: null, createdAt: { gte: range.from, lt: range.to } },
    orderBy: { createdAt: 'asc' },
    select: { id: true, code: true, name: true, phone: true, createdAt: true },
  });
  if (!businesses.length) return [];
  const ids = businesses.map((b) => b.id);
  const [payments, vacancies, agreements, placements] = await Promise.all([
    prisma.payment.findMany({ where: { businessId: { in: ids }, type: FIRST_HIRE_PAYMENT_TYPE, status: { in: CONFIRMED }, amount: { gt: 0 } }, select: { businessId: true } }),
    prisma.vacancy.findMany({ where: { businessId: { in: ids }, status: { not: 'cancelled' } }, select: { businessId: true, confirmedAt: true } }),
    prisma.businessAgreement.findMany({ where: { businessId: { in: ids } }, select: { businessId: true } }),
    prisma.placement.findMany({ where: { businessId: { in: ids }, joinedDate: { not: null }, status: { not: 'cancelled' } }, select: { businessId: true } }),
  ]);
  const paid = new Set(payments.map((p) => p.businessId as string));
  const saved = new Set(vacancies.map((v) => v.businessId));
  const confirmed = new Set(vacancies.filter((v) => v.confirmedAt).map((v) => v.businessId));
  const signed = new Set(agreements.map((a) => a.businessId));
  const joined = new Set(placements.map((p) => p.businessId));
  return businesses.map((b) => ({
    id: b.id,
    code: b.code,
    name: b.name,
    phone: b.phone,
    at: b.createdAt,
    paid: paid.has(b.id),
    vacancy: confirmed.has(b.id) ? 'confirmed' : saved.has(b.id) ? 'not_confirmed' : 'none',
    signed: signed.has(b.id),
    joined: joined.has(b.id),
  }));
}

/** Vacancies open right now (confirmed, not filled, not closed), all businesses and all days. */
export function openVacancyRows(prisma: PrismaService) {
  return prisma.vacancy.findMany({
    where: { status: 'open', business: { anonymisedAt: null } },
    orderBy: { createdAt: 'asc' },
    select: { id: true, headcount: true, tradeSkill: true, createdAt: true, business: { select: { id: true, code: true, name: true, phone: true } } },
  });
}
