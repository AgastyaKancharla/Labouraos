import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { areaKmByName } from '../vacancy/travel-distance';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { BALANCE_PAYMENT_TYPE, paidInTotalFor } from '../../common/money/two-part-fee';
import { currentGuaranteeRefundWhere } from '../../common/money/current-guarantee-refund';
import { guaranteeDayOf, refundGuaranteeDeadline } from '../../common/money/money';
import { phoneProofHash } from '../../common/number-proof/number-proof.service';
import { mobileLookupValues, parseIndianMobile, phoneLast4 } from '../../common/phone/indian-mobile';
import { PrismaService } from '../../common/prisma/prisma.service';
import { seesMoney } from '../../common/rbac/money-visibility';
import { RECEIVED_STATUSES } from '../ceo-portal/ceo-common';
import { blocksFor } from '../call/contact-block';
import { COPIED_LINK } from '../consent/consent-link.service';
import { firstPaymentPaiseOf } from '../consent/first-payment';
import { MAX_EXTRA_NUMBERS } from '../extra-number/extra-number.rules';
import { loadJobSeekerRefundGuards } from '../job-seeker/job-seeker-refund-guards';
import { evaluateJobSeekerRefundEligibility } from '../job-seeker/job-seeker-refund-eligibility';
import { JobSeekerService } from '../job-seeker/job-seeker.service';
import { calculateAge } from '../job-seeker/job-seeker.validator';
import { PAID_WAITING_ID, PAID_WAITING_ID_LABEL } from '../job-seeker/job-seeker.status';
import { MatchesService } from '../matches/matches.service';
import { PayLinksService } from '../pay-links/pay-links.service';
import { PersonTimelineService } from '../person-timeline/person-timeline.service';
import { firstPaymentPrices } from '../pricing/first-payment-price';
import { PricingService } from '../pricing/pricing.service';
import { ProfileStuckService } from '../profile-stuck/profile-stuck.service';
import type {
  JobSeekerProfile, ProfileConsent, ProfileDoNow, ProfileInterview, ProfileInterviewStep, ProfileLinkKind, ProfileLinkRow,
  ProfileMatching, ProfilePayment, ProfilePerson, ProfileReach, ProfileRefundButton, ProfileStageDot, ProfileStepState,
} from './profile.types';

const REQUIRED_CONSENTS = ['job_matching', 'profile_sharing', 'call_recording', 'aadhaar_verification', 'job_updates'];
const ALL_CONSENTS = [...REQUIRED_CONSENTS, 'promotions'];
const SENIORS = ['team_lead', 'manager', 'ceo'];
const FAILED_PAYMENT = ['failed', 'rejected', 'cancelled', 'expired', 'reversed'];
const LINK_TEMPLATES = ['consent_link', 'js_consent_link', 'js_pay_first', 'js_pay_full', 'registration_link', 'payment_request', 'js_pay_balance'];
/** A link's message is written right after the link: the newest one in this window is its delivery. */
const LINK_MESSAGE_WINDOW_MS = 5 * 60 * 1000;
const STATUS_LABEL: Record<string, string> = {
  lead: 'Lead', consented: 'Consented', pending_activation: 'Payment left', active: 'Active', paused: 'Paused', placed: 'Placed',
  closed: 'Closed', refunded: 'Refunded', banned: 'Banned', [PAID_WAITING_ID]: PAID_WAITING_ID_LABEL,
};

const iso = (d: Date | null | undefined): string | null => (d ? d.toISOString() : null);
const day = (d: Date | null | undefined): string | null => (d ? d.toISOString().slice(0, 10) : null);
const istDayMonth = (d: Date): string => d.toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' });

type PaymentRow = { id: string; code: string; type: string; status: string; amount: number; expectedAmountPaise: number | null; createdAt: Date; confirmedAt: Date | null; paidAt: Date | null };
/** The audit's word for a copied job seeker link, as the profile's rows. */
/** A copied link and its audit row are written together. */
const COPY_GAP_MS = 60 * 1000;
const COPIED_KIND: Record<string, ProfileLinkKind> = { registration: 'consent', first_payment: 'first', payment: 'full', full_payment: 'full', balance: 'balance' };
const istDate = (d: Date): string => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

interface LinkSend {
  copy: boolean;
  at: Date;
  staffId: string | null;
  messageId: string | null;
  openedAt: Date | null;
  expiresAt: Date | null;
  channel: string | null;
  delivery: string | null;
}

/**
 * The one-page job seeker profile (owner, 28 Dec 2026). A read model only: every rule comes from the service that owns it
 * (who may open whom: PersonTimelineService; link buttons: PayLinksService; matching: MatchesService; refund: the shared
 * eligibility rules; hits: JobSeekerService). Money follows AGENTS.md §7 (profile.types.ts).
 */
@Injectable()
export class ProfileJobSeekerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly timeline: PersonTimelineService,
    private readonly payLinks: PayLinksService,
    private readonly matches: MatchesService,
    private readonly stuck: ProfileStuckService,
    private readonly jobSeekers: JobSeekerService,
    private readonly pricing: PricingService,
  ) {}

  /** The record inside the viewer's scope, else 404 (another tree or team, the matchmaker lane, anonymised). */
  async open(actor: JwtPayload, ref: string) {
    if (typeof ref !== 'string' || !/^[A-Za-z0-9-]{1,64}$/.test(ref)) throw new NotFoundException('Job seeker not found');
    const seeker = await this.prisma.jobSeeker.findFirst({
      where: { OR: [{ id: ref }, { code: ref.toUpperCase() }], anonymisedAt: null },
      include: {
        trades: { orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }] },
        languages: { orderBy: { createdAt: 'asc' } },
        referredBy: { select: { id: true, code: true, name: true } },
      },
    });
    if (!seeker) throw new NotFoundException('Job seeker not found');
    const allowed = await this.timeline.mayOpen({ id: actor.sub, role: actor.role }, 'job_seeker', seeker.id).catch((error: unknown) => {
      if (error instanceof ForbiddenException) return false;
      throw error;
    });
    if (!allowed) throw new NotFoundException('Job seeker not found');
    return seeker;
  }

  async profile(actor: JwtPayload, ref: string): Promise<JobSeekerProfile> {
    const s = await this.open(actor, ref);
    const now = new Date();
    const showPrices = seesMoney(actor.role);
    const ceo = actor.role === 'ceo';
    const subject = { subjectType: 'job_seeker', subjectId: s.id };

    const [policy, extras, payments, interviews, consents, identity, acceptance, links, hits, blocks, appAccounts, proofs, introductions, outcome] = await Promise.all([
      this.pricing.current(),
      this.prisma.extraContactNumber.findMany({ where: subject, select: { phone: true } }),
      this.prisma.payment.findMany({ where: { OR: [subject, { jobSeekerId: s.id }] }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] }),
      this.prisma.interview.findMany({
        where: { jobSeekerId: s.id, status: { not: 'rescheduled' } },
        orderBy: { createdAt: 'desc' },
        include: {
          vacancy: { select: { id: true, code: true, tradeSkill: true, salaryMinPaise: true, salaryMaxPaise: true } },
          business: { select: { id: true, code: true, name: true, locality: true } },
          placement: { select: { id: true, code: true, status: true, joiningDate: true, joinedDate: true, createdByStaffId: true, paidAt: true } },
        },
      }),
      this.prisma.consent.findMany({ where: { ...subject, granted: true, withdrawnAt: null }, orderBy: { grantedAt: 'asc' } }),
      this.prisma.identityVerification.findFirst({ where: { jobSeekerId: s.id }, orderBy: { createdAt: 'desc' }, select: { status: true, nameMatches: true, isAdult: true } }),
      this.prisma.legalAcceptance.findFirst({ where: { ...subject, documentKey: 'job_seeker_terms' }, orderBy: { acceptedAt: 'desc' }, select: { id: true } }),
      this.prisma.publicLink.findMany({ where: { ...subject, purpose: 'registration' }, orderBy: { createdAt: 'desc' }, take: 100 }),
      this.jobSeekers.listHits(s.id),
      blocksFor(this.prisma, { subjectType: 'job_seeker', subjectId: s.id }),
      this.prisma.customerProfile.count({ where: { jobSeekerId: s.id, status: 'active' } }),
      this.prisma.paymentProof.count({ where: subject }),
      this.prisma.candidateIntroduction.count({ where: { jobSeekerId: s.id } }),
      this.prisma.contactOutcome.findFirst({ where: { ...subject, note: { not: null } }, orderBy: { createdAt: 'desc' }, select: { note: true, staffId: true, createdAt: true } }),
    ]);

    const phones = [...new Set([s.phone, s.whatsappPhone, ...extras.map((e) => e.phone)].map((p) => (p ? parseIndianMobile(p) : null)).filter((p): p is string => p !== null))];
    const talk = await this.talk(actor, s.id, phones);
    const signupAgent = s.assignedStaffId || s.registeredByStaffId
      ? null
      : (await this.prisma.signupTracker.findFirst({ where: { ...subject, assignedStaffId: { not: null } }, orderBy: { updatedAt: 'desc' }, select: { assignedStaffId: true } }))?.assignedStaffId ?? null;
    const handledById = s.assignedStaffId ?? s.registeredByStaffId ?? signupAgent;

    const people = await this.people([
      handledById, s.registeredByStaffId, talk.chat?.assignedStaffId, outcome?.staffId,
      ...links.map((l) => l.createdByStaffId), ...talk.calls.map((c) => c.staffId),
      ...interviews.flatMap((i) => [i.proposedByStaffId, i.resultRecordedByStaffId, i.placement?.createdByStaffId]),
    ]);
    const person = (id: string | null | undefined): ProfilePerson | null => (id ? people.get(id) ?? null : null);
    const nameOf = (id: string | null | undefined): string | null => person(id)?.name ?? null;

    const prices = await firstPaymentPrices(this.prisma);
    const kindOf = (p: PaymentRow): ProfilePayment['kind'] => {
      if (p.type === 'refund') return 'refund';
      if (p.type === BALANCE_PAYMENT_TYPE) return 'balance';
      if (p.type !== 'activation' && p.type !== 'reactivation') return 'other';
      return [p.expectedAmountPaise, p.amount].some((v) => v !== null && prices.includes(v)) ? 'first' : 'full';
    };
    const received = payments.filter((p) => RECEIVED_STATUSES.includes(p.status));
    const paymentAt = (p: (typeof payments)[number]) => (RECEIVED_STATUSES.includes(p.status) ? p.confirmedAt ?? p.paidAt ?? p.createdAt : p.createdAt);
    /** The current guarantee's activation payment. */
    const activation = received.find((p) => p.type === 'activation' || p.type === 'reactivation') ?? null;
    const balancePaid = received.some((p) => p.type === BALANCE_PAYMENT_TYPE && (!activation || p.createdAt >= activation.createdAt));
    const paid = Boolean(s.paymentReceivedAt);
    const paidFirst = activation !== null && kindOf(activation) === 'first';

    const matching = await this.matching(actor, s.id, interviews);
    const rows = await this.linkRows(actor, s, {
      links, payments, consents, kindOf, nameOf, now, paid, paidFirst, activation, balancePaid,
    });

    // ---------------------------------------------------------------- consent
    const givenAt = new Map(consents.map((c) => [c.purpose, c.grantedAt ?? c.createdAt]));
    const items = ALL_CONSENTS.map((purpose) => ({ purpose, given: givenAt.has(purpose), at: iso(givenAt.get(purpose)) }));
    const lastConsent = consents[consents.length - 1] ?? null;
    const idCheck: ProfileConsent['idCheck'] = !identity ? 'none'
      : identity.status === 'verified' && identity.nameMatches === true && identity.isAdult === true ? 'verified'
        : identity.status === 'pending' ? 'pending' : 'failed';
    const consent: ProfileConsent = {
      items,
      given: items.filter((i) => i.given).length,
      of: items.length,
      at: lastConsent ? iso(lastConsent.grantedAt ?? lastConsent.createdAt) : null,
      method: lastConsent?.method ?? null,
      noticeVersion: lastConsent?.noticeVersion ?? null,
      signedPhoneLast4: lastConsent?.proofPhoneLast4 ?? (lastConsent ? phoneLast4(s.phone) : null),
      termsVersion: s.termsAcceptedVersion,
      termsAcceptedAt: iso(s.termsAcceptedAt),
      idCheck,
      acceptanceId: actor.role === 'manager' || ceo ? acceptance?.id ?? null : null,
    };

    // ---------------------------------------------------------------- header
    const placed = interviews.find((i) => i.placement && i.placement.status !== 'cancelled') ?? null;
    const selected = interviews.some((i) => i.result === 'selected') || placed !== null;
    const joined = interviews.some((i) => i.placement?.joinedDate);
    const interviewed = interviews.some((i) => !['cancelled', 'declined', 'no_reply'].includes(i.status));
    const hasMatch = interviews.length > 0 || introductions > 0 || (matching.matches ?? 0) > 0;
    const dot = (key: ProfileStageDot['key'], done: boolean, blocked = false): ProfileStageDot => ({ key, state: done ? 'done' : blocked ? 'blocked' : 'todo' });
    const stage: ProfileStageDot[] = [
      dot('consent', REQUIRED_CONSENTS.every((p) => givenAt.has(p))),
      dot('first_payment', paid),
      dot('match', hasMatch, matching.matches === 0),
      dot('interview', interviewed),
      dot('selected', selected),
      dot('balance', balancePaid || (paid && !paidFirst)),
      dot('joined', joined),
    ];
    const liveHits = hits.filter((h) => !h.reversedAt && !h.supersededAt);
    const statusLabel = s.status === 'deactivated'
      ? (s.hitCount >= policy.maxHits ? `Forfeited (${policy.maxHits} hits)` : 'Deactivated')
      : STATUS_LABEL[s.status] ?? s.status;

    const refund = await this.refund(actor, s, activation, policy.jobSeekerGuaranteeDays, now, showPrices);
    const promise = s.guaranteeStartsAt
      ? {
        day: guaranteeDayOf(s.guaranteeStartsAt, policy.jobSeekerGuaranteeDays, now),
        ofDays: policy.jobSeekerGuaranteeDays,
        endsAt: refundGuaranteeDeadline(s.guaranteeStartsAt, policy.jobSeekerGuaranteeDays).toISOString(),
        refundStillPossible: refund.stillPossible,
      }
      : null;

    // ---------------------------------------------------------------- do now
    const doNow: ProfileDoNow[] = [];
    if (talk.reach.waitingCount > 0) {
      const n = talk.reach.waitingCount;
      doNow.push({ key: 'reply_chat', label: `Reply to ${n} WhatsApp message${n === 1 ? '' : 's'}`, since: talk.reach.waiting[0]?.at ?? null });
    }
    const open = !['banned', 'deactivated', 'refunded', 'closed', 'placed'].includes(s.status);
    if (open && s.preferredLocalities.length === 0) doNow.push({ key: 'add_areas', label: 'Add preferred work areas', since: null });
    const trade = s.trades[0]?.trade ?? null;
    if (open && paid && matching.matches === 0 && trade) {
      doNow.push({ key: 'find_business', label: `No ${trade} vacancy · find a business${promise ? ` before ${istDayMonth(new Date(promise.endsAt))}` : ''}`, since: null });
    }
    if (open) {
      const where = await this.stuck.forJobSeeker(s.id);
      if (where.step !== 'complete' && where.step !== 'closed') {
        const words: Record<string, string> = { consent: 'consent', selfie: 'selfie', payment: 'payment', id_check: 'ID check' };
        doNow.push({ key: 'finish_registration', label: `Registration stopped at: ${words[where.step] ?? where.step}`, since: null, step: where.step, actions: where.actions });
      }
    }

    const fileMessage = talk.readableChatIds.length
      ? await this.prisma.whatsAppMessage.findFirst({ where: { conversationId: { in: talk.readableChatIds }, direction: 'in', mediaType: 'document' }, orderBy: { createdAt: 'desc' }, select: { createdAt: true, conversationId: true } })
      : null;

    return {
      id: s.id,
      code: s.code,
      viewer: { role: actor.role, seesPrices: showPrices, canEdit: true },
      header: {
        name: s.name,
        code: s.code,
        status: s.status,
        statusLabel,
        hasPhoto: Boolean(s.photoStoragePath),
        hasAppAccount: appAccounts > 0,
        stage,
        registeredAt: s.createdAt.toISOString(),
        registeredBy: person(s.registeredByStaffId),
        activeSince: iso(s.guaranteeStartsAt),
        promise,
      },
      refundButton: refund.button,
      contact: {
        phone: s.phone,
        whatsappPhone: s.whatsappPhone,
        sameNumberOnWhatsApp: !s.whatsappPhone || parseIndianMobile(s.whatsappPhone) === parseIndianMobile(s.phone),
        languages: s.languages.filter((l) => l.speaks).map((l) => l.language),
        bestTime: { from: s.preferredCallWindowStart, to: s.preferredCallWindowEnd },
        handledBy: person(handledById),
        chat: talk.chat ? { id: talk.chatReadable ? talk.chat.id : null, with: nameOf(talk.chat.assignedStaffId), readable: talk.chatReadable } : null,
        extraNumbers: extras.length,
        maxExtraNumbers: MAX_EXTRA_NUMBERS,
        doNotCall: blocks.has('do_not_call'),
        wrongNumber: blocks.has('wrong_number'),
        whatsappWorks: talk.whatsappWorks,
      },
      wants: {
        trades: s.trades.map((t) => ({ trade: t.trade, yearsExperience: t.yearsExperience, isPrimary: t.isPrimary })),
        minSalary: s.minSalary,
        maxSalary: s.maxSalary,
        salaryPeriod: s.salaryPeriod,
        shiftPreference: s.shiftPreference,
        jobType: s.jobType,
        locality: s.locality,
        pincode: s.pincode,
        travelDistanceKm: s.travelDistanceKm,
        preferredLocalities: s.preferredLocalities,
        preferredAreaKm: areaKmByName(s.preferredAreaKm, s.preferredLocalities),
        anywhereInCity: s.anywhereInCity,
        jobNeeds: s.jobNeeds,
        availableFrom: day(s.availableFrom),
      },
      about: {
        dateOfBirth: day(s.dateOfBirth),
        age: s.dateOfBirth ? calculateAge(s.dateOfBirth, now) : null,
        gender: s.gender,
        lastEmployer: s.lastEmployer,
        lastRole: s.lastRole,
        lastSalaryPaise: s.lastSalaryPaise,
        currentlyWorking: s.currentlyWorking,
        educationLevel: s.educationLevel ?? s.qualification,
        keySkills: s.keySkills,
        heardFrom: s.heardFrom,
        referredBy: s.referredBy,
        fileInChat: fileMessage ? { at: fileMessage.createdAt.toISOString(), chatId: fileMessage.conversationId } : null,
        note: outcome?.note ? { text: outcome.note, by: nameOf(outcome.staffId), at: outcome.createdAt.toISOString() } : null,
      },
      doNow,
      links: rows,
      payments: payments.filter((p) => p.type !== 'refund').map((p) => ({
        id: p.id,
        code: p.code,
        kind: kindOf(p),
        state: RECEIVED_STATUSES.includes(p.status) ? 'received' as const : FAILED_PAYMENT.includes(p.status) ? 'failed' as const : 'waiting' as const,
        at: paymentAt(p).toISOString(),
        utrLast4: p.bankUtr ? p.bankUtr.slice(-4) : null,
        confirmedBy: p.confirmedBy,
        ...(ceo ? { amountPaise: p.amount } : {}),
      })),
      refunds: payments.filter((p) => p.type === 'refund').length,
      proofs,
      consent,
      reach: { ...talk.reach, recentCalls: talk.calls.slice(0, 10).map((c) => ({ id: c.id, at: (c.startedAt ?? c.createdAt).toISOString(), answered: c.answered === true, by: nameOf(c.staffId) })) },
      matching,
      interviews: interviews.map((i) => this.interview(i, nameOf, { paid, paidFirst, balancePaid, payments, activation, showSalary: actor.role !== 'manager' })),
      hits: {
        count: s.hitCount,
        maxHits: policy.maxHits,
        list: hits.map((h) => ({
          id: h.id,
          reason: h.reason,
          note: h.note ?? null,
          manual: h.manual,
          recordedAt: h.recordedAt.toISOString(),
          recordedByName: h.recordedByName ?? (h.recordedBy === 'system' ? 'System' : null),
          reversedAt: iso(h.reversedAt),
          reversalReason: h.reversalReason,
          supersededAt: iso(h.supersededAt),
          // The server's own undo rules decide (a Team Lead: own team, third removal to the Manager); this only hides dead rows.
          canUndo: liveHits.some((l) => l.id === h.id) && (SENIORS.includes(actor.role)
            || (h.manual && h.recordedBy === actor.sub && s.status !== 'deactivated' && istDate(h.recordedAt) === istDate(now))),
        })),
      },
    };
  }

  private async people(ids: Array<string | null | undefined>): Promise<Map<string, ProfilePerson>> {
    const wanted = [...new Set(ids.filter((id): id is string => Boolean(id) && id !== 'system'))];
    if (!wanted.length) return new Map();
    const rows = await this.prisma.staff.findMany({ where: { id: { in: wanted } }, select: { id: true, code: true, name: true } });
    return new Map(rows.map((r) => [r.id, r]));
  }

  /** Chats and calls: who the chat is with, when the person was last reached, and what still waits for a reply. */
  private async talk(actor: JwtPayload, seekerId: string, phones: string[]) {
    const lookup = phones.flatMap((p) => mobileLookupValues(p));
    const [chats, chatStaff, calls] = await Promise.all([
      lookup.length ? this.prisma.whatsAppConversation.findMany({ where: { phone: { in: lookup } }, select: { id: true, assignedStaffId: true }, orderBy: { updatedAt: 'desc' } }) : [],
      this.timeline.chatStaff({ id: actor.sub, role: actor.role }),
      this.prisma.callRecord.findMany({
        where: {
          AND: [
            { providerStatus: { not: 'failed' } },
            { OR: [{ subjectType: 'job_seeker', subjectId: seekerId }, { customerPhoneHash: { in: phones.map((p) => phoneProofHash(p)) } }] },
          ],
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
        select: { id: true, createdAt: true, startedAt: true, answered: true, durationSec: true, staffId: true, direction: true },
      }),
    ]);
    const readable = chats.filter((c) => chatStaff === null || c.assignedStaffId === null || chatStaff.has(c.assignedStaffId));
    const chatIds = chats.map((c) => c.id);
    const readableChatIds = readable.map((c) => c.id);
    const [lastIn, lastReply, lastOut] = chatIds.length
      ? await Promise.all([
        this.prisma.whatsAppMessage.findFirst({ where: { conversationId: { in: chatIds }, direction: 'in' }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } }),
        this.prisma.whatsAppMessage.findFirst({ where: { conversationId: { in: chatIds }, direction: 'out', sentByStaffId: { not: null } }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } }),
        this.prisma.whatsAppMessage.findFirst({ where: { conversationId: { in: chatIds }, direction: 'out' }, orderBy: { createdAt: 'desc' }, select: { status: true } }),
      ])
      : [null, null, null];
    const reachedCall = calls.find((c) => c.answered === true) ?? null;
    const reachedAt = reachedCall ? reachedCall.startedAt ?? reachedCall.createdAt : null;
    // A call the person answered after their last message also answers it.
    const answeredUpTo = [lastReply?.createdAt, reachedAt].filter((d): d is Date => Boolean(d)).sort((a, b) => b.getTime() - a.getTime())[0];
    const waitingWhere = { conversationId: { in: chatIds }, direction: 'in', ...(answeredUpTo ? { createdAt: { gt: answeredUpTo } } : {}) };
    const [waitingCount, waitingRows] = chatIds.length
      ? await Promise.all([
        this.prisma.whatsAppMessage.count({ where: waitingWhere }),
        this.prisma.whatsAppMessage.findMany({ where: waitingWhere, orderBy: { createdAt: 'asc' }, take: 10, select: { id: true, createdAt: true, body: true, conversationId: true } }),
      ])
      : [0, []];
    const reach: Omit<ProfileReach, 'recentCalls'> = {
      lastReached: reachedAt ? { at: reachedAt.toISOString(), durationSec: reachedCall!.durationSec } : null,
      lastWroteAt: iso(lastIn?.createdAt),
      triesSince: calls.filter((c) => c.direction !== 'inbound' && c.answered !== true && (!reachedAt || c.createdAt > reachedAt)).length,
      waitingCount,
      waiting: waitingRows.map((m) => ({ id: m.id, at: m.createdAt.toISOString(), text: readableChatIds.includes(m.conversationId) ? (m.body ?? '').slice(0, 120) : '' })),
    };
    return {
      chat: chats[0] ?? null,
      chatReadable: chats[0] !== undefined && readableChatIds.includes(chats[0].id),
      readableChatIds,
      calls,
      reach,
      whatsappWorks: lastOut?.status === 'failed' ? false : lastIn || lastOut ? true : null,
    };
  }

  /** How many vacancies fit, from the Matches tab's own rules (its scope, its filters, its removals). */
  private async matching(actor: JwtPayload, seekerId: string, interviews: Array<{ status: string }>): Promise<ProfileMatching> {
    const [fits, openVacancies] = await Promise.all([
      this.matches.vacanciesForSeeker(actor, seekerId, {}).then((r) => r.total).catch((error: unknown) => {
        if (error instanceof NotFoundException) return null;
        throw error;
      }),
      this.prisma.vacancy.count({ where: { status: 'open', business: { anonymisedAt: null } } }),
    ]);
    return { matches: fits, offers: interviews.filter((i) => i.status === 'offered').length, interviews: interviews.length, openVacancies };
  }

  private async refund(
    actor: JwtPayload,
    s: { id: string; code: string; status: string; paymentReceivedAt: Date | null; guaranteeStartsAt: Date | null },
    activation: { id: string; amount: number; createdAt: Date } | null,
    guaranteeDays: number,
    now: Date,
    showPrices: boolean,
  ): Promise<{ stillPossible: boolean; button: ProfileRefundButton | null }> {
    const guards = await loadJobSeekerRefundGuards(this.prisma, s);
    const existing = await this.prisma.payment.findFirst({
      where: currentGuaranteeRefundWhere(s.id, { latestPaidActivationId: activation?.id ?? null, paymentReceivedAt: s.paymentReceivedAt }),
      select: { id: true },
    });
    const stillPossible = Boolean(s.paymentReceivedAt) && !existing && !guards.hasOfferRejectedHit
      && !['placed', 'deactivated', 'closed', 'refunded', 'banned'].includes(s.status);
    // The server approves a refund for the CEO and Finance only, and Finance does not open this page.
    if (actor.role !== 'ceo' || !showPrices || !activation || !s.paymentReceivedAt || existing) return { stillPossible, button: null };
    const amountPaise = await paidInTotalFor(this.prisma, s.id, activation);
    const due = evaluateJobSeekerRefundEligibility({
      code: s.code, paymentReceivedAt: s.paymentReceivedAt, guaranteeStartsAt: s.guaranteeStartsAt, status: s.status,
      hasOfferRejectedHit: guards.hasOfferRejectedHit, hasExistingRefund: false, activationPaymentPaise: amountPaise, guaranteeDays,
      refundCheckRecorded: guards.refundCheckRecorded, refundCheckWorkingElsewhere: guards.refundCheckWorkingElsewhere, hasOpenOfferReply: guards.hasOpenOfferReply,
    }, now).eligible;
    return { stillPossible, button: { mode: due ? 'rules' : 'goodwill', amountPaise } };
  }

  private async linkRows(
    actor: JwtPayload,
    seeker: { id: string; code: string },
    ctx: {
      links: Array<{ id: string; createdAt: Date; expiresAt: Date; revokedAt: Date | null; openedAt: Date | null; usedAt: Date | null; createdByStaffId: string | null; metadata: unknown }>;
      payments: PaymentRow[];
      consents: Array<{ purpose: string; grantedAt: Date | null; createdAt: Date }>;
      kindOf: (p: PaymentRow) => ProfilePayment['kind'];
      nameOf: (id: string | null | undefined) => string | null;
      now: Date;
      paid: boolean;
      paidFirst: boolean;
      activation: PaymentRow | null;
      balancePaid: boolean;
    },
  ): Promise<ProfileLinkRow[]> {
    const pay = await this.payLinks.jobSeeker(seeker.id, { id: actor.sub, role: actor.role });
    const { kindOf } = ctx;
    const paymentIds = ctx.payments.map((p) => p.id);
    const [messages, copies] = await Promise.all([
      this.prisma.messageLog.findMany({
        where: { subjectType: 'job_seeker', subjectId: seeker.id, channel: { in: ['whatsapp', 'sms'] }, OR: [{ template: { in: LINK_TEMPLATES } }, { relatedType: 'payment', relatedId: { in: paymentIds } }] },
        orderBy: { createdAt: 'desc' },
        take: 200,
        select: { id: true, channel: true, status: true, relatedType: true, relatedId: true, createdAt: true },
      }),
      this.prisma.auditLog.findMany({
        // The copy routes write the record's id or code here; a copied UPI request is written under its payment's code.
        where: {
          OR: [
            { entityType: 'job_seeker', action: 'job_seeker.link_copied', entityCode: { in: [seeker.id, seeker.code] } },
            { entityType: 'payment', action: 'payment.link_copied', entityCode: { in: ctx.payments.map((p) => p.code) } },
          ],
        },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: { createdAt: true, actorId: true, entityCode: true, after: true },
      }),
    ]);
    const meta = (l: { metadata: unknown }) => (l.metadata && typeof l.metadata === 'object' ? l.metadata : {}) as { registrationOnly?: boolean; issuedTo?: string; payKind?: string };
    const linkKind = (l: { metadata: unknown }): ProfileLinkKind => {
      if (firstPaymentPaiseOf(l.metadata) !== null) return 'first';
      const m = meta(l);
      return m.issuedTo === 'payment_link' ? 'full' : 'consent';
    };
    const copyIds = await this.names(copies.map((c) => c.actorId));

    const copyKind = (c: (typeof copies)[number]): string | undefined => {
      const after = (c.after ?? {}) as { kind?: string; paymentCode?: string };
      const known = COPIED_KIND[after.kind ?? ''];
      if (known) return known;
      const payment = ctx.payments.find((p) => p.code === (after.paymentCode ?? c.entityCode));
      return payment ? kindOf(payment) : undefined;
    };
    /** "Copy link" makes a link and sends it to nobody: it must not read as "sent". */
    const madeByCopy = (l: { createdAt: Date; createdByStaffId: string | null }) =>
      copies.some((c) => c.actorId === l.createdByStaffId && Math.abs(c.createdAt.getTime() - l.createdAt.getTime()) <= COPY_GAP_MS);

    const sendsOf = (kind: ProfileLinkKind): LinkSend[] => {
      const fromLinks = ctx.links.filter((l) => meta(l).issuedTo !== COPIED_LINK && linkKind(l) === kind).map((l): LinkSend => {
        const message = [...messages].reverse().find((m) => m.relatedType !== 'payment' && m.createdAt >= l.createdAt && m.createdAt.getTime() - l.createdAt.getTime() <= LINK_MESSAGE_WINDOW_MS);
        return { copy: madeByCopy(l), at: l.createdAt, staffId: l.createdByStaffId, messageId: message?.id ?? null, openedAt: l.openedAt, expiresAt: l.revokedAt ?? l.expiresAt, channel: message?.channel ?? null, delivery: message?.status ?? null };
      });
      const ids = new Set(ctx.payments.filter((p) => kind !== 'consent' && kindOf(p) === kind).map((p) => p.id));
      const fromRequests = messages.filter((m) => m.relatedType === 'payment' && m.relatedId && ids.has(m.relatedId)).map((m): LinkSend => (
        { copy: false, at: m.createdAt, staffId: null, messageId: m.id, openedAt: null, expiresAt: null, channel: m.channel, delivery: m.status }
      ));
      return [...fromLinks, ...fromRequests].sort((a, b) => b.at.getTime() - a.at.getTime());
    };

    const given = new Set(ctx.consents.map((c) => c.purpose));
    const consentAt = ctx.consents.length ? ctx.consents.map((c) => c.grantedAt ?? c.createdAt).sort((a, b) => b.getTime() - a.getTime())[0]! : null;
    const paidAt = (kind: ProfileLinkKind): Date | null => {
      const p = ctx.payments.find((row) => RECEIVED_STATUSES.includes(row.status) && kindOf(row) === kind && (kind !== 'balance' || !ctx.activation || row.createdAt >= ctx.activation.createdAt));
      return p ? p.confirmedAt ?? p.paidAt ?? p.createdAt : null;
    };

    const row = (kind: ProfileLinkKind): ProfileLinkRow => {
      const button = pay[kind] as { show: boolean; canSend: boolean; reason: string | null; amountPaise?: number; toNumbers: ProfileLinkRow['toNumbers'] };
      const sends = sendsOf(kind);
      const latest = sends[0] ?? null;
      let finished: Date | null = null;
      let notNeeded = false;
      if (kind === 'consent') {
        finished = button.show ? null : consentAt;
      } else if (kind === 'balance') {
        finished = ctx.balancePaid ? paidAt('balance') : null;
        notNeeded = ctx.paid && !ctx.paidFirst;
      } else if (ctx.paid) {
        finished = (kind === 'first') === ctx.paidFirst ? paidAt(kind) : null;
        notNeeded = finished === null;
      }
      const expired = latest?.expiresAt ? latest.expiresAt < ctx.now : false;
      const state = finished ? 'done' as const : notNeeded ? 'not_needed' as const : !latest ? 'not_sent' as const : expired ? 'expired' as const : 'waiting' as const;
      const press = state === 'done' || state === 'not_needed' || !button.show ? 'none' as const
        : state === 'not_sent' ? 'send' as const : state === 'expired' ? 'send_again' as const : 'resend' as const;
      const copy = copies.find((c) => copyKind(c) === kind) ?? null;
      const lastSent = sends.find((x) => !x.copy) ?? null;
      const opened = sends.find((x) => x.openedAt)?.openedAt ?? null;
      return {
        kind,
        state,
        button: press,
        canSend: press !== 'none' && button.canSend,
        reason: press === 'none' ? null : button.reason,
        sent: lastSent ? { at: lastSent.at.toISOString(), by: ctx.nameOf(lastSent.staffId), channel: lastSent.channel, delivery: lastSent.delivery } : null,
        opened: opened ? { at: opened.toISOString() } : null,
        finished: finished ? { at: finished.toISOString() } : null,
        copied: copy ? { at: copy.createdAt.toISOString(), by: copyIds.get(copy.actorId) ?? null } : null,
        ...(kind === 'consent' ? { consentGiven: { given: ALL_CONSENTS.filter((p) => given.has(p)).length, of: ALL_CONSENTS.length } } : {}),
        toNumbers: button.toNumbers,
        ...(button.amountPaise === undefined ? {} : { amountPaise: button.amountPaise }),
      };
    };
    return (['consent', 'first', 'full', 'balance'] as const).map(row);
  }

  private async names(ids: string[]): Promise<Map<string, string>> {
    const people = await this.people(ids);
    return new Map([...people].map(([id, p]) => [id, p.name]));
  }

  /** One interview as the seven steps of the profile page. */
  private interview(
    i: {
      id: string; code: string; status: string; result: string | null; proposedByStaffId: string; proposedAt: Date; offerSentAt: Date;
      candidateRespondedAt: Date | null; replyDueAt: Date; slotStartsAt: Date; interviewType: string | null; resultRecordedAt: Date | null;
      resultRecordedByStaffId: string | null; selectedSalaryPaise: number | null; selectedJoiningDate: Date | null; cancelledAt: Date | null;
      vacancy: { id: string; code: string; tradeSkill: string; salaryMinPaise: number | null; salaryMaxPaise: number | null };
      business: { id: string; code: string; name: string; locality: string | null };
      placement: { id: string; code: string; status: string; joiningDate: Date | null; joinedDate: Date | null; paidAt: Date | null } | null;
    },
    nameOf: (id: string | null | undefined) => string | null,
    ctx: {
      paid: boolean; paidFirst: boolean; balancePaid: boolean; showSalary: boolean; activation: unknown;
      payments: Array<{ type: string; status: string; createdAt: Date }>;
    },
  ): ProfileInterview {
    const step = (key: ProfileInterviewStep['key'], state: ProfileStepState, at: Date | null = null, by: string | null = null, detail: string | null = null): ProfileInterviewStep =>
      ({ key, state, at: iso(at), by, detail });
    const selected = i.result === 'selected';
    const over = ['declined', 'no_reply', 'cancelled', 'no_show'].includes(i.status) || (i.result !== null && !selected);
    const later = (): ProfileStepState => (over ? 'not_needed' : 'todo');

    const reply = i.status === 'declined' ? step('reply', 'failed', i.candidateRespondedAt, null, 'no')
      : i.status === 'no_reply' ? step('reply', 'failed', i.replyDueAt, null, 'no_reply')
        : i.status === 'offered' ? step('reply', 'waiting', i.replyDueAt)
          : i.status === 'cancelled' && !i.candidateRespondedAt ? step('reply', 'not_needed')
            : step('reply', 'done', i.candidateRespondedAt, null, 'yes');
    const interview = i.status === 'cancelled' ? step('interview', 'failed', i.cancelledAt, null, 'cancelled')
      : ['declined', 'no_reply'].includes(i.status) ? step('interview', 'not_needed')
        : step('interview', i.result || ['completed', 'no_show', 'no_result'].includes(i.status) ? 'done' : i.status === 'confirmed' ? 'waiting' : 'todo', i.slotStartsAt, null, i.interviewType);
    const result = i.result ? step('result', selected ? 'done' : 'failed', i.resultRecordedAt, nameOf(i.resultRecordedByStaffId), i.result)
      : step('result', i.status === 'confirmed' && i.slotStartsAt.getTime() < Date.now() ? 'waiting' : later());
    const balanceAsked = ctx.payments.some((p) => p.type === BALANCE_PAYMENT_TYPE && p.status === 'pending');
    const balance = !selected ? step('balance', later())
      : ctx.balancePaid || (ctx.paid && !ctx.paidFirst) ? step('balance', ctx.paidFirst ? 'done' : 'not_needed')
        : step('balance', balanceAsked ? 'waiting' : 'todo');
    const p = i.placement && i.placement.status !== 'cancelled' ? i.placement : null;
    const joiningDate = p?.joiningDate ?? i.selectedJoiningDate;
    const joining = !selected ? step('joining_date', later())
      : p && p.status !== 'awaiting_payment' && joiningDate ? step('joining_date', 'done', joiningDate)
        : step('joining_date', 'waiting', joiningDate);
    const joined = !selected ? step('joined', later()) : p?.joinedDate ? step('joined', 'done', p.joinedDate) : step('joined', p && p.status === 'confirmed' ? 'waiting' : 'todo');

    return {
      id: i.id,
      code: i.code,
      status: i.status,
      vacancy: { id: i.vacancy.id, code: i.vacancy.code, trade: i.vacancy.tradeSkill, salaryMinPaise: i.vacancy.salaryMinPaise, salaryMaxPaise: i.vacancy.salaryMaxPaise },
      business: i.business,
      ...(ctx.showSalary ? { selectedSalaryPaise: i.selectedSalaryPaise } : {}),
      steps: [step('offered', 'done', i.offerSentAt ?? i.proposedAt, nameOf(i.proposedByStaffId)), reply, interview, result, balance, joining, joined],
      placement: p ? { id: p.id, code: p.code, status: p.status, joiningDate: iso(p.joiningDate), joinedDate: iso(p.joinedDate) } : null,
    };
  }
}
