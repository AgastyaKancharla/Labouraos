/**
 * "Whose money is this?" (owner, 28 Dec 2026). A bank line carries only a UTR, so for each unmatched credit the software
 * ranks the people it most likely came from, by fixed rules (no AI), and says why in plain words. It only suggests: a person
 * (CEO or Finance) presses "Link to". Nothing here writes.
 */
import { Prisma, PricingPolicy } from '@prisma/client';
import * as firstPaymentModule from '../consent/first-payment';
import { BALANCE_PAYMENT_TYPE } from '../../common/money/two-part-fee';
import { seekerPayState } from '../../common/money/pay-gates';
import { FIRST_HIRE_PAYMENT_TYPE, agreementAsksFirstHirePayment, firstHireRequestAmount } from '../first-hire/first-hire.rules';
import { hasVacancyWithoutAdvance } from '../first-hire/later-vacancy';
import { creditHasDateOnly, matchWindowEnd } from './money-dates';
import { istDay } from './finance-rules';
import { hideBanned } from '../../common/banned/not-banned';

export type SeekerKind = 'first' | 'full' | 'balance';
/** open_request: a waiting request of exactly this amount that is not one of the fixed link amounts (e.g. a placement fee). */
/** next_vacancy: the ₹499 a business pays upfront for a vacancy after its first (owner, 31 Dec 2026). */
export type LinkKind = SeekerKind | 'first_hire' | 'next_vacancy' | 'open_request';

export const SEEKER_REQUEST_TYPES = ['activation', 'reactivation', BALANCE_PAYMENT_TYPE];
const BUSINESS_REQUEST_TYPES = [FIRST_HIRE_PAYMENT_TYPE, 'guarantee_upgrade', 'position_fee', 'placement_fee', 'replacement_upgrade', 'bypass_charge'];
/** Requests closed because another amount was asked: the person may still have paid the old link. */
const REPLACED_REASONS = ['replaced_by_other_amount', 'replaced_on_bank_match'];
const WINDOW_DAYS = 30;
/** Two suggestions this close need a written reason before either is linked. */
export const CLOSE_CALL_POINTS = 10;

export const POINTS = { exactAmount: 50, linkAsked: 30, typedUtr: 100, firstName: 20, timedCredit: 15, sameDay: 5, proof: 25 } as const;

/** The job seeker amounts, from the Pricing page: the first part, the full fee and what is left after the first part. */
export function linkAmounts(policy: PricingPolicy): Record<SeekerKind, number> {
  // PricingPolicy.firstPaymentPaise arrives with the pay-links server change; until then the constant the links use.
  const first =
    (policy as { firstPaymentPaise?: number | null }).firstPaymentPaise ?? (firstPaymentModule as { FIRST_PAYMENT_PAISE?: number }).FIRST_PAYMENT_PAISE;
  if (!first) throw new Error('The first payment amount is not set');
  return { first, full: policy.activationFeePaise, balance: policy.activationFeePaise - first };
}

export interface SeekerForLink {
  status: string;
  paymentReceivedAt: Date | null;
}

/** What this job seeker may still pay in this cycle. Empty: paid in full already, or his record takes no money. */
export function allowedSeekerKinds(
  seeker: SeekerForLink,
  payments: { type: string; status: string; amount: number; createdAt: Date; id?: string; refundsPaymentId?: string | null }[],
  amounts: Record<SeekerKind, number>,
): SeekerKind[] {
  if (['banned', 'deactivated', 'closed', 'refunded'].includes(seeker.status)) return [];
  const state = seekerPayState(seeker, payments, [amounts.first]);
  if (state === 'unpaid') return ['first', 'full'];
  return state === 'first' ? ['balance'] : [];
}

/**
 * The business's first-hire amount still due (the ₹499 plus any GST of its agreement), or null when none is: already paid,
 * the "15% at selection" plan, or no agreement that asks for it. The same rule the payment request uses.
 */
export async function firstHireDuePaise(
  db: Pick<Prisma.TransactionClient, 'businessAgreement'>,
  business: { id: string; firstHireRequired: boolean; firstHirePlan: string | null; firstHirePaidAt: Date | null; firstHireFeePaise: number | null },
  policy: PricingPolicy,
): Promise<number | null> {
  if (!business.firstHireRequired || business.firstHirePaidAt || business.firstHirePlan === 'full_at_selection') return null;
  const agreement = await db.businessAgreement.findFirst({ where: { businessId: business.id }, orderBy: { signedAt: 'desc' }, select: { version: true, gstPercent: true } });
  if (!agreement || !agreementAsksFirstHirePayment(agreement.version)) return null;
  return firstHireRequestAmount(business.firstHireFeePaise ?? policy.firstHireFeePaise, agreement.gstPercent ?? policy.gstPercent).amountPaise;
}

/**
 * The ₹499 (plus any GST) a business may pay upfront for its next vacancy, or null: its first ₹499 is not paid yet, or it has
 * no vacancy without one. The money is already in the bank here, so a missing agreement does not stop it being recorded.
 */
export async function nextVacancyDuePaise(
  db: Pick<Prisma.TransactionClient, 'businessAgreement' | 'payment' | 'vacancy'>,
  business: { id: string; firstHirePaidAt: Date | null; firstHireFeePaise: number | null },
  policy: PricingPolicy,
): Promise<number | null> {
  if (!business.firstHirePaidAt || !(await hasVacancyWithoutAdvance(db, business.id))) return null;
  const agreement = await db.businessAgreement.findFirst({ where: { businessId: business.id }, orderBy: { signedAt: 'desc' }, select: { gstPercent: true } });
  return firstHireRequestAmount(business.firstHireFeePaise ?? policy.firstHireFeePaise, agreement?.gstPercent ?? policy.gstPercent).amountPaise;
}

export interface Signals {
  exactAmount: boolean;
  linkAsked: boolean;
  typedUtr: boolean;
  firstName: boolean;
  /** Minutes from the link being sent, opened or seen to the money (timed credit), when within the hour. */
  minutesFromLink: number | null;
  /** A date-only credit: the link was used the same day. */
  sameDay: boolean;
  proof: boolean;
}

export function scoreSignals(signals: Signals, amountText: string): { score: number; reasons: string[] } {
  const reasons: string[] = [];
  let score = 0;
  const add = (points: number, words: string) => {
    score += points;
    reasons.push(words);
  };
  if (signals.typedUtr) add(POINTS.typedUtr, 'Gave this UTR');
  if (signals.exactAmount) add(POINTS.exactAmount, `Was asked for ${amountText}`);
  if (signals.linkAsked) add(POINTS.linkAsked, `Their link asked ${amountText}`);
  if (signals.proof) add(POINTS.proof, 'Their payment screenshot shows this amount and day');
  if (signals.firstName) add(POINTS.firstName, 'Same first name as the payer');
  if (signals.minutesFromLink !== null) add(POINTS.timedCredit, `Used their link ${signals.minutesFromLink} min from the time of the money`);
  else if (signals.sameDay) add(POINTS.sameDay, 'Used their link the same day');
  return { score, reasons };
}

export function rupeeWords(paise: number): string {
  return `₹${(paise / 100).toLocaleString('en-IN')}`;
}

export interface Suggestion {
  subjectType: 'job_seeker' | 'business';
  subjectId: string;
  code: string;
  name: string;
  kind: LinkKind;
  /** Set for open_request only: the waiting request the credit pays. */
  paymentId: string | null;
  amountPaise: number;
  /** The amounts they were asked for that are not this one. */
  askedPaise: number[];
  /** No waiting request of this amount: linking closes the other request and makes this one. Needs a reason. */
  differsFromRequest: boolean;
  score: number;
  reasons: string[];
  needsReason: boolean;
}

export interface CreditForSuggestion {
  bankUtr: string;
  amountPaise: number;
  receivedAt: Date;
  payerName: string | null;
  source: string;
  receivedDateOnly?: boolean | null;
}

const firstWord = (name: string | null | undefined) => (name ?? '').trim().split(/\s+/)[0]?.toLowerCase() ?? '';

/** The amount a payment link asked for, from what was saved on it; null for a link that asks no money. */
function linkAskedPaise(metadata: unknown, amounts: Record<SeekerKind, number>): number | null {
  const m = metadata && typeof metadata === 'object' ? (metadata as Record<string, unknown>) : {};
  if (typeof m.amountPaise === 'number') return m.amountPaise;
  if (typeof m.firstPaymentPaise === 'number') return m.firstPaymentPaise;
  return m.issuedTo === 'payment_link' && m.registrationOnly !== true ? amounts.full : null;
}

/** Every person who could have sent this credit, best first. The caller shows the first three. */
export async function suggestForCredit(prisma: Prisma.TransactionClient, credit: CreditForSuggestion, policy: PricingPolicy): Promise<Suggestion[]> {
  const amounts = linkAmounts(policy);
  const since = new Date(credit.receivedAt.getTime() - WINDOW_DAYS * 86_400_000);
  const until = matchWindowEnd(credit);
  const requests = await prisma.payment.findMany({
    where: {
      status: { in: ['pending', 'failed'] },
      type: { in: [...SEEKER_REQUEST_TYPES, ...BUSINESS_REQUEST_TYPES] },
      createdAt: { gte: since, lte: until },
    },
    orderBy: { createdAt: 'desc' },
    take: 2000,
    select: {
      id: true, type: true, status: true, amount: true, expectedAmountPaise: true, createdAt: true, payerUtrHint: true,
      jobSeekerId: true, businessId: true, placement: { select: { businessId: true } },
    },
  });
  const failedIds = requests.filter((r) => r.status === 'failed').map((r) => r.id);
  const replaced = new Set(
    failedIds.length
      ? (await prisma.statusHistory.findMany({ where: { subjectType: 'payment', subjectId: { in: failedIds }, reason: { in: REPLACED_REASONS } }, select: { subjectId: true } })).map((h) => h.subjectId)
      : [],
  );
  const open = requests.filter((r) => r.status === 'pending' || replaced.has(r.id));
  const proofs = await prisma.paymentProof.findMany({ where: { OR: [{ utr: credit.bankUtr }, { amountPaise: credit.amountPaise, createdAt: { gte: since } }] } });

  const seekerIds = new Set<string>();
  const businessIds = new Set<string>();
  const nextVacancy = new Set<string>();
  const businessOf = (r: (typeof open)[number]) => r.businessId ?? r.placement?.businessId ?? null;
  for (const r of open) {
    if (SEEKER_REQUEST_TYPES.includes(r.type) && r.jobSeekerId) seekerIds.add(r.jobSeekerId);
    else if (businessOf(r)) businessIds.add(businessOf(r)!);
  }
  for (const p of proofs.filter((x) => x.utr === credit.bankUtr)) (p.subjectType === 'job_seeker' ? seekerIds : businessIds).add(p.subjectId);

  // Nobody is asked for the ₹499 of a later vacancy, so there is no request to find those businesses by.
  if (credit.amountPaise >= policy.firstHireFeePaise) {
    const paidFirst = await prisma.business.findMany({
      where: { firstHirePaidAt: { not: null }, anonymisedAt: null, vacancies: { some: { status: { not: 'cancelled' }, replacementForPlacementId: null } } },
      select: { id: true, firstHirePaidAt: true, firstHireFeePaise: true },
    });
    for (const b of paidFirst) if ((await nextVacancyDuePaise(prisma, b, policy)) === credit.amountPaise) nextVacancy.add(b.id);
    for (const id of nextVacancy) businessIds.add(id);
  }

  const ids = [...seekerIds, ...businessIds];
  if (!ids.length) return [];
  const [seekers, businesses, seekerPayments, links] = await Promise.all([
    // Owner, 23 Dec 2026: a banned person is never suggested.
    prisma.jobSeeker.findMany({ where: hideBanned({ id: { in: [...seekerIds] } }), select: { id: true, code: true, name: true, status: true, paymentReceivedAt: true } }),
    prisma.business.findMany({
      where: { id: { in: [...businessIds] } },
      select: { id: true, code: true, name: true, ownerName: true, firstHireRequired: true, firstHirePlan: true, firstHirePaidAt: true, firstHireFeePaise: true },
    }),
    prisma.payment.findMany({
      where: { jobSeekerId: { in: [...seekerIds] } },
      select: { id: true, jobSeekerId: true, type: true, status: true, amount: true, createdAt: true, refundsPaymentId: true },
    }),
    prisma.publicLink.findMany({ where: { subjectId: { in: ids }, createdAt: { gte: since, lte: until } }, select: { subjectId: true, metadata: true, createdAt: true, openedAt: true, lastSeenAt: true } }),
  ]);

  const dateOnly = creditHasDateOnly(credit);
  const creditDay = istDay(credit.receivedAt);
  const amount = credit.amountPaise;

  const build = (
    subjectType: 'job_seeker' | 'business',
    person: { id: string; code: string; name: string; names: string[] },
    mine: typeof open,
    kind: LinkKind,
    paymentId: string | null,
  ): Suggestion => {
    const myLinks = links.filter((l) => l.subjectId === person.id);
    const myProofs = proofs.filter((p) => p.subjectType === subjectType && p.subjectId === person.id);
    const owed = (r: (typeof open)[number]) => r.expectedAmountPaise ?? r.amount;
    const times = [...mine.map((r) => r.createdAt), ...myLinks.flatMap((l) => [l.createdAt, l.openedAt, l.lastSeenAt])].filter((t): t is Date => Boolean(t));
    const nearest = times.length ? Math.min(...times.map((t) => Math.abs(credit.receivedAt.getTime() - t.getTime()) / 60_000)) : null;
    const payer = firstWord(credit.payerName);
    const signals: Signals = {
      exactAmount: mine.some((r) => owed(r) === amount),
      linkAsked: subjectType === 'job_seeker' && myLinks.some((l) => linkAskedPaise(l.metadata, amounts) === amount),
      typedUtr: mine.some((r) => r.payerUtrHint === credit.bankUtr) || myProofs.some((p) => p.utr === credit.bankUtr),
      firstName: payer.length >= 3 && person.names.some((n) => firstWord(n) === payer),
      minutesFromLink: !dateOnly && nearest !== null && nearest <= 60 ? Math.round(nearest) : null,
      sameDay: dateOnly && times.some((t) => istDay(t) === creditDay),
      proof: myProofs.some((p) => p.amountPaise === amount && istDay(p.paidAtShown ?? p.createdAt) === creditDay),
    };
    const differs = kind !== 'open_request' && !mine.some((r) => r.status === 'pending' && owed(r) === amount);
    return {
      subjectType, subjectId: person.id, code: person.code, name: person.name, kind, paymentId, amountPaise: amount,
      askedPaise: [...new Set(mine.map(owed).filter((x) => x !== amount))],
      differsFromRequest: differs,
      ...scoreSignals(signals, rupeeWords(amount)),
      needsReason: false,
    };
  };

  const out: Suggestion[] = [];
  for (const seeker of seekers) {
    const kinds = allowedSeekerKinds(seeker, seekerPayments.filter((p) => p.jobSeekerId === seeker.id), amounts);
    const kind = kinds.find((k) => amounts[k] === amount);
    if (!kind) continue;
    const mine = open.filter((r) => SEEKER_REQUEST_TYPES.includes(r.type) && r.jobSeekerId === seeker.id);
    out.push(build('job_seeker', { ...seeker, names: [seeker.name] }, mine, kind, null));
  }
  for (const business of businesses) {
    const mine = open.filter((r) => !SEEKER_REQUEST_TYPES.includes(r.type) && businessOf(r) === business.id);
    const person = { id: business.id, code: business.code, name: business.name, names: [business.name, business.ownerName].filter((x): x is string => Boolean(x)) };
    if ((await firstHireDuePaise(prisma, business, policy)) === amount) {
      out.push(build('business', person, mine, 'first_hire', null));
      continue;
    }
    const exact = mine.filter((r) => r.status === 'pending' && r.type !== FIRST_HIRE_PAYMENT_TYPE && (r.expectedAmountPaise ?? r.amount) === amount);
    // Two waiting requests of this amount: the list of waiting payments below shows both.
    if (exact.length === 1) out.push(build('business', person, mine, 'open_request', exact[0].id));
    else if (!exact.length && nextVacancy.has(business.id)) {
      const guess = build('business', person, mine, 'next_vacancy', null);
      out.push({ ...guess, reasons: ['Paid for the first vacancy; another vacancy has no payment yet', ...guess.reasons] });
    }
  }
  out.sort((a, b) => b.score - a.score || a.code.localeCompare(b.code));
  const closeCall = out.length > 1 && out[0].score - out[1].score <= CLOSE_CALL_POINTS;
  return out.map((s, i) => ({ ...s, needsReason: s.differsFromRequest || i > 0 || closeCall }));
}
