/**
 * The one-page business profile (28 Dec 2026). Composes what exists and keeps no second copy of a rule: scope is the
 * person page's (PersonTimelineService.mayOpen), the link buttons are the pay-links rule, the facts and meanings are
 * the Businesses list's, the money words per vacancy are Matches'. Read-only. The timeline stays on /person-timeline.
 */
import { Injectable, NotFoundException } from '@nestjs/common';
import { readDetails } from '../sales-bot/sales-bot.rules';
import { mobileLookupValues } from '../../common/phone/indian-mobile';
import { shownNumber } from '../../common/phone/shown-number';
import { PrismaService } from '../../common/prisma/prisma.service';
import { hideBanned, SEEKER_NOT_BANNED } from '../../common/banned/not-banned';
import { blocksFor } from '../call/contact-block';
import { LINK_SENDING_ROLES } from '../message/link-channel';
import { Actor, BusinessFact, BusinessFactsService, InterviewRow, PaymentRow, placementHasGuarantee, received } from '../business-list/business-facts.service';
import { paidFor } from '../business-list/business-list.service';
import {
  blockerOf, isLiveVacancy, liveVacancies, nowLine, peopleWanted, readyVacancies, StepState, tabOf, vacancyBucket, vacancyStuck,
  VacancyFact,
} from '../business-list/business.rules';
import { DAY_MS } from '../ceo-portal/ceo-common';
import { PayLinkButton, PayLinksService } from '../pay-links/pay-links.service';
import { PersonTimelineService } from '../person-timeline/person-timeline.service';
import { PricingPolicy, PricingService } from '../pricing/pricing.service';
import { ACCEPTED_INTERVIEW_STATUSES } from '../ceo-portal/job-seeker-funnel';
import { BusinessLink, BusinessProfile, DoNow, LinkButtonName, LinkStateName, ProfileVacancy, VacancyStep } from './profile.types';

const DEAD = ['failed', 'rejected', 'cancelled', 'expired', 'reversed'];
const SELECTION_TYPES = ['placement_fee', 'replacement_upgrade', 'guarantee_upgrade'];
const NO_BUTTON: PayLinkButton = { show: false, canSend: false, reason: null, toNumbers: [] };

type Seeker = { id: string; code: string; name: string };
type Message = { relatedId: string | null; template: string; channel: string; status: string; createdAt: Date };

const buttonFor = (state: LinkStateName): LinkButtonName =>
  state === 'not_sent' ? 'send' : state === 'waiting' ? 'resend' : state === 'expired' ? 'send_again' : 'none';

/** The staff the business asked Inyora for on WhatsApp, from its newest chat that names a work; shown only while no vacancy is saved. */
function askedOnChat(chats: Array<{ side: string; details: unknown; updatedAt: Date } | null>): BusinessProfile['plan']['askedOnChat'] {
  const newest = chats.flatMap((c) => (c?.side === 'business' ? [c] : [])).sort((a, z) => z.updatedAt.getTime() - a.updatedAt.getTime());
  for (const chat of newest) {
    const d = readDetails(chat.details);
    if (d.work) return { work: d.work, people: d.headcount ?? null, salaryPaise: d.salaryRupees ? d.salaryRupees * 100 : null, salaryPeriod: d.salaryPeriod ?? null };
  }
  return null;
}

@Injectable()
export class ProfileBusinessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly timeline: PersonTimelineService,
    private readonly facts: BusinessFactsService,
    private readonly payLinks: PayLinksService,
    private readonly pricing: PricingService,
  ) {}

  async profile(actor: Actor, ref: string, now: Date = new Date()): Promise<BusinessProfile> {
    if (!/^[A-Za-z0-9-]{1,64}$/.test(ref)) throw new NotFoundException('Not found');
    const found = await this.prisma.business.findFirst({ where: { OR: [{ id: ref }, { code: ref.toUpperCase() }], anonymisedAt: null }, select: { id: true } });
    if (!found || !(await this.timeline.mayOpen(actor, 'business', found.id))) throw new NotFoundException('Not found');
    const id = found.id;

    const wheres = await this.facts.sectionWheres(actor, 'all');
    const [{ facts }, policy] = await Promise.all([this.facts.load({ id }, wheres?.seeker ?? null, now), this.pricing.current()]);
    const b = facts[0];
    if (!b) throw new NotFoundException('Not found');

    const money = actor.role === 'ceo';
    const manager = actor.role === 'manager';
    const seekerIds = [...new Set(b.placements.map((p) => p.jobSeekerId))];
    const interviews = await this.prisma.interview.findMany({ where: { businessId: id, ...SEEKER_NOT_BANNED }, orderBy: { slotStartsAt: 'asc' }, select: { id: true, jobSeeker: { select: { id: true, code: true, name: true } } } });
    const [row, seekers, pay, links, messages, asked, ban, visits, assignments, extras, blocks, agreement, acceptance, owner, calls, chats] = await Promise.all([
      this.prisma.business.findUniqueOrThrow({
        where: { id },
        select: { verificationStatus: true, contactLanguage: true, employeeCount: true, shopNumber: true, street: true, landmark: true, address: true, gstNumber: true, fssaiNumber: true, openingTime: true, closingTime: true, workingDays: true, leadChannel: true, firstHireFeePaise: true },
      }),
      seekerIds.length ? this.prisma.jobSeeker.findMany({ where: hideBanned({ id: { in: seekerIds } }), select: { id: true, code: true, name: true } }) : [],
      this.payLinks.business(id, actor),
      this.prisma.publicLink.findMany({ where: { purpose: 'business_agreement', subjectType: 'business', subjectId: id, revokedAt: null }, orderBy: { createdAt: 'desc' }, take: 1, select: { createdAt: true, expiresAt: true, openedAt: true, lastSeenAt: true, createdByStaffId: true } }),
      this.prisma.messageLog.findMany({ where: { subjectType: 'business', subjectId: id, channel: { in: ['whatsapp', 'sms'] } }, orderBy: { createdAt: 'desc' }, take: 200, select: { relatedId: true, template: true, channel: true, status: true, createdAt: true } }),
      this.prisma.auditLog.findMany({ where: { entityType: 'Business', entityCode: b.code, action: 'business.first_hire_payment_requested' }, orderBy: { createdAt: 'desc' }, take: 1, select: { actorId: true } }),
      this.prisma.permanentBan.findFirst({ where: { subjectType: 'business', subjectId: id, liftedAt: null }, select: { id: true } }),
      this.prisma.businessVisit.findMany({ where: { businessId: id }, orderBy: { visitedAt: 'desc' }, take: 20, select: { id: true, visitedAt: true, staffId: true, outcome: true, spokeTo: true, purpose: true } }),
      this.prisma.visitAssignment.findMany({ where: { businessId: id, status: { in: ['pending', 'assigned'] } }, orderBy: { createdAt: 'desc' }, take: 10, select: { id: true, status: true, purpose: true, requestedFor: true, assignedStaffId: true } }),
      this.prisma.extraContactNumber.count({ where: { subjectType: 'business', subjectId: id } }),
      blocksFor(this.prisma, { subjectType: 'business', subjectId: id }),
      this.prisma.businessAgreement.findFirst({ where: { businessId: id }, orderBy: { signedAt: 'desc' }, select: { version: true, signedAt: true, signedName: true, signedRole: true, proofMethod: true, feePercent: true, gstPercent: true, noBypassMonths: true, noBypassPenaltyPercent: true } }),
      this.prisma.legalAcceptance.findFirst({ where: { subjectType: 'business', subjectId: id, documentKey: 'business_agreement' }, orderBy: { acceptedAt: 'desc' }, select: { id: true } }),
      this.prisma.businessOwnerCheck.findUnique({ where: { businessId: id }, select: { idResult: true, businessProofKind: true, addressResult: true } }),
      this.prisma.callRecord.findMany({ where: { subjectType: 'business', subjectId: id, providerStatus: { not: 'failed' } }, orderBy: { createdAt: 'desc' }, take: 50, select: { createdAt: true, answered: true } }),
      this.prisma.whatsAppConversation.findMany({
        where: { OR: [{ subjectType: 'business', subjectId: id }, { phone: { in: [b.phone, b.whatsappPhone].filter((p): p is string => Boolean(p)).flatMap((p) => mobileLookupValues(p)) } }] },
        select: { status: true, waitingSince: true, lastInboundAt: true, salesBotChat: { select: { side: true, details: true, updatedAt: true } } },
      }),
    ]);

    const link = links[0] ?? null;
    const staff = await this.facts.staff([
      b.accountAgentId, b.addedById, link?.createdByStaffId, asked[0]?.actorId,
      ...visits.map((v) => v.staffId), ...assignments.map((a) => a.assignedStaffId),
    ]);
    const nameOf = (sid: string | null | undefined) => (sid ? staff.get(sid)?.name ?? null : null);
    const person = (sid: string | null) => (sid ? staff.get(sid) ?? null : null);
    const seekerOf = new Map<string, Seeker>(seekers.map((s) => [s.id, s]));
    // A permanently banned person is named nowhere: their rows are left out of the named lists, the counts stay.
    const interviewSeeker = new Map(interviews.map((i) => [i.id, i.jobSeeker]));

    const vacancies = b.vacancies.map((v): ProfileVacancy => this.vacancy(b, v, seekerOf, interviewSeeker));
    const live = liveVacancies(b);
    const ready = readyVacancies(b);
    const acceptedInterviews = b.interviews.filter((i) => ACCEPTED_INTERVIEW_STATUSES.includes(i.status)).length;
    const paidSelections = b.placements.filter((p) => p.paidAt).length;
    const chip = (state: StepState, count: number | null = null) => ({ state, count });

    return {
      showsMoney: money,
      header: {
        id: b.id, code: b.code, name: b.name,
        verificationStatus: row.verificationStatus,
        verified: row.verificationStatus === 'verified',
        ready: ready.length > 0,
        paused: b.paused,
        suspended: b.suspended,
        banned: Boolean(ban),
        tab: tabOf(b),
        now: nowLine(b),
        chips: [
          { key: 'agreement', ...chip(b.signed ? 'done' : 'blocked') },
          { key: 'first_fee', ...chip(b.paid499 || b.link499 === 'at_selection' ? 'done' : b.link499 === 'link_sent' ? 'waiting' : 'none') },
          { key: 'vacancies_confirmed', ...chip(ready.length ? 'done' : live.length ? 'blocked' : 'none', ready.length) },
          { key: 'interview', ...chip(acceptedInterviews ? 'done' : 'none', acceptedInterviews) },
          { key: 'selected', ...chip(b.selected ? 'done' : 'none', b.selected) },
          { key: 'fee_paid', ...chip(paidSelections ? 'done' : b.selected ? 'waiting' : 'none', paidSelections) },
          { key: 'joined', ...chip(b.joined ? 'done' : 'none', b.joined) },
        ],
        registeredAt: b.createdAt,
        registeredBy: person(b.addedById),
        // Active from the agreement and the first fee both (nothing is due first on "percentage at selection").
        activeSince: b.signedAt && (b.paid499At || b.plan === 'full_at_selection') ? new Date(Math.max(b.signedAt.getTime(), b.paid499At?.getTime() ?? 0)) : null,
      },
      contact: {
        phone: shownNumber(b.phone),
        whatsappPhone: b.whatsappPhone ? shownNumber(b.whatsappPhone) : null,
        personName: b.contactName,
        personRole: b.contactRole,
        ownerName: b.ownerName,
        language: row.contactLanguage,
        accountAgent: person(b.accountAgentId),
        addedBy: person(b.addedById),
        otherNumbers: extras,
        doNotCall: blocks.has('do_not_call'),
        wrongNumber: blocks.has('wrong_number'),
      },
      about: {
        legalName: b.legalName,
        type: b.type,
        typeOther: b.typeOther,
        sizeBand: b.size,
        employeeCount: row.employeeCount,
        address: row.address ?? ([row.shopNumber, row.street, row.landmark].filter(Boolean).join(', ') || null),
        area: b.area,
        pincode: b.pincode,
        minimumWageZone: b.zone,
        gstNumber: row.gstNumber,
        fssaiNumber: row.fssaiNumber,
        openingTime: row.openingTime,
        closingTime: row.closingTime,
        workingDays: row.workingDays,
        visited: b.visited,
        heardFrom: b.heardFrom,
        leadChannel: row.leadChannel,
      },
      plan: { ...this.planBlock(b, row.firstHireFeePaise, agreement, policy, manager), askedOnChat: live.length ? null : askedOnChat(chats.map((c) => c.salesBotChat)) },
      promise15: b.promise ? { ...b.promise, blocker: blockerOf(b), autoRefund: !b.promise.recordedByHand } : null,
      doNow: this.doNow(b, chats.filter((c) => c.status === 'open' && c.waitingSince).length, nameOf(b.accountAgentId), link !== null),
      links: this.linksBlock(b, pay, link, messages, nameOf(link?.createdByStaffId), nameOf(asked[0]?.actorId), row.firstHireFeePaise ?? policy.firstHireFeePaise, actor.role, blocks.has('do_not_call') ? 'do_not_call' : blocks.has('wrong_number') ? 'wrong_number' : null, now),
      vacancies,
      placed: this.placed(b, seekerOf, policy, now),
      payments: b.payments
        .filter((p) => p.amount > 0 || (p.expectedAmountPaise ?? 0) > 0)
        .reverse()
        .map((p) => ({
          id: p.id, code: p.code, type: p.type,
          state: received(p) ? 'received' as const : DEAD.includes(p.status) ? 'failed' as const : 'waiting' as const,
          at: (received(p) ? p.confirmedAt ?? p.paidAt : null) ?? p.createdAt,
          placementId: p.placementId,
          ...(money ? { amountPaise: p.amount || (p.expectedAmountPaise ?? 0) } : {}),
        })),
      refunds: {
        asked: b.payments.filter((p) => p.type === 'refund' && !DEAD.includes(p.status)).length,
        paidBack: b.payments.filter((p) => p.type === 'refund' && received(p)).length,
      },
      agreement: agreement
        ? {
          version: agreement.version,
          signedAt: agreement.signedAt,
          signedName: agreement.signedName,
          signedRole: agreement.signedRole,
          proofMethod: agreement.proofMethod,
          noBypassMonths: agreement.noBypassMonths,
          // A Manager sees no fee percentage (owner, 4 Dec 2026).
          ...(manager ? {} : { feePercent: agreement.feePercent, gstPercent: agreement.gstPercent, noBypassPercent: bypassPercent(agreement.feePercent, agreement.noBypassPenaltyPercent) }),
          ...(manager || money ? { acceptanceId: acceptance?.id ?? null } : {}),
        }
        : null,
      idAndProofs: { gstSaved: b.hasGst, fssaiSaved: b.hasFssai, ownerIdResult: owner?.idResult ?? null, businessProof: owner?.businessProofKind ?? null, addressResult: owner?.addressResult ?? null },
      fieldVisits: {
        visits: visits.map((v) => ({ id: v.id, at: v.visitedAt, by: nameOf(v.staffId), outcome: v.outcome, spokeTo: v.spokeTo, purpose: v.purpose })),
        asked: assignments.map((a) => ({ id: a.id, status: a.status, purpose: a.purpose, requestedFor: a.requestedFor, assignedTo: nameOf(a.assignedStaffId) })),
      },
      reach: {
        lastReachedAt: calls.find((c) => c.answered)?.createdAt ?? null,
        lastWroteAt: chats.reduce<Date | null>((latest, c) => (c.lastInboundAt && (!latest || c.lastInboundAt > latest) ? c.lastInboundAt : latest), null),
        waitingChats: chats.filter((c) => c.status === 'open' && c.waitingSince).length,
        triesSinceReached: calls.findIndex((c) => c.answered) === -1 ? calls.length : calls.findIndex((c) => c.answered),
      },
    };
  }

  private planBlock(
    b: BusinessFact,
    frozenFee: number | null,
    agreement: { feePercent: number; gstPercent: number; noBypassMonths: number; noBypassPenaltyPercent: number } | null,
    policy: PricingPolicy,
    manager: boolean,
  ): Omit<BusinessProfile['plan'], 'askedOnChat'> {
    const feePercent = agreement?.feePercent ?? policy.placementFeePercent;
    return {
      plan: b.plan,
      vacancies: liveVacancies(b).length,
      people: peopleWanted(b),
      noBypassMonths: agreement?.noBypassMonths ?? policy.noBypassMonths,
      ...(manager
        ? {}
        : {
          firstHireFeePaise: frozenFee ?? policy.firstHireFeePaise,
          feePercent,
          gstPercent: agreement?.gstPercent ?? policy.gstPercent,
          noBypassPercent: bypassPercent(feePercent, agreement?.noBypassPenaltyPercent ?? policy.noBypassPenaltyPercent),
        }),
    };
  }

  private vacancy(b: BusinessFact, v: VacancyFact, seekerOf: Map<string, Seeker>, interviewSeeker: Map<string, Seeker>): ProfileVacancy {
    const mine = b.interviews.filter((i) => i.vacancyId === v.id);
    const placed = b.placements.filter((p) => p.vacancyId === v.id);
    const offered = mine.filter((i) => i.status !== 'cancelled');
    const booked = mine.filter((i) => ACCEPTED_INTERVIEW_STATUSES.includes(i.status));
    const held = booked.filter((i: InterviewRow) => i.result !== null);
    const paid = placed.filter((p) => p.paidAt);
    const joined = placed.filter((p) => p.joinedDate);
    const confirmed = v.confirmedAt !== null || v.status === 'open' || v.status === 'filled';
    const step = (key: VacancyStep['key'], state: StepState, count: number | null = null, at: Date | null = null): VacancyStep => ({ key, state, count, at });
    return {
      id: v.id, code: v.code, trade: v.trade, roleTitle: v.roleTitle, headcount: v.headcount, filled: placed.length,
      salaryMinPaise: v.salaryMinPaise, salaryMaxPaise: v.salaryMaxPaise, salaryPeriod: v.salaryPeriod,
      status: v.status, createdAt: v.createdAt,
      state: isLiveVacancy(v) ? vacancyBucket(b, v) : 'filled',
      stuck: isLiveVacancy(v) ? vacancyStuck(b, v) : [],
      accessBlocker: v.accessBlocker,
      paidFor: paidFor(b, v.id),
      jobSeekers: v.pool,
      steps: [
        step('confirmed', confirmed ? 'done' : 'blocked', null, v.confirmedAt),
        step('fits', v.pool.paid > 0 ? 'done' : v.pool.total > 0 ? 'waiting' : 'blocked', v.pool.total),
        step('offered', offered.length ? 'done' : 'none', offered.length),
        step('interview', held.length ? 'done' : booked.length ? 'waiting' : 'none', booked.length, booked.at(-1)?.slotStartsAt ?? null),
        step('selected', placed.length ? 'done' : 'none', placed.length, placed.at(-1)?.createdAt ?? null),
        step('fee_paid', placed.length === 0 ? 'none' : paid.length === placed.length ? 'done' : 'waiting', paid.length, paid.at(-1)?.paidAt ?? null),
        step('joined', joined.length ? 'done' : paid.length ? 'waiting' : 'none', joined.length, joined.at(-1)?.joinedDate ?? null),
      ],
      interviews: mine.flatMap((i) => {
        const jobSeeker = interviewSeeker.get(i.id);
        return jobSeeker ? [{ id: i.id, status: i.status, result: i.result, slotStartsAt: i.slotStartsAt, jobSeeker }] : [];
      }),
      placements: placed.flatMap((p) => {
        const jobSeeker = seekerOf.get(p.jobSeekerId);
        return jobSeeker ? [{ id: p.id, code: p.code, status: p.status, jobSeeker, paid: p.paidAt !== null, joiningDate: p.joiningDate, joinedDate: p.joinedDate }] : [];
      }),
    };
  }

  private placed(b: BusinessFact, seekerOf: Map<string, Seeker>, policy: PricingPolicy, now: Date): BusinessProfile['placed'] {
    return b.placements
      .filter((p) => p.joinedDate !== null && seekerOf.has(p.jobSeekerId))
      .map((p) => {
        const root = p.rootPlacementId ?? p.id;
        const chain = b.placements.filter((x) => (x.rootPlacementId ?? x.id) === root);
        // The guarantee runs from the first employee's joining date; replacements share its clock.
        const start = chain.find((x) => x.id === root)?.joinedDate ?? p.joinedDate!;
        const guarantee = placementHasGuarantee(chain.find((x) => x.id === root) ?? p);
        return {
          placementId: p.id,
          code: p.code,
          jobSeeker: seekerOf.get(p.jobSeekerId)!,
          trade: b.vacancies.find((v) => v.id === p.vacancyId)?.trade ?? '',
          status: p.status,
          joinedDate: p.joinedDate!,
          hasGuarantee: guarantee,
          guaranteeDaysLeft: guarantee ? Math.max(0, policy.replacementWindowDays - Math.floor((now.getTime() - start.getTime()) / DAY_MS)) : null,
          replacementsUsed: chain.filter((x) => x.replacementNumber > 0 && x.countsAsReplacement).length,
          replacementsMax: policy.maxFreeReplacements,
        };
      });
  }

  private linksBlock(
    b: BusinessFact,
    pay: Awaited<ReturnType<PayLinksService['business']>>,
    link: { createdAt: Date; expiresAt: Date; openedAt: Date | null; lastSeenAt: Date | null } | null,
    messages: Message[],
    agreementSentBy: string | null,
    firstFeeSentBy: string | null,
    firstFeePaise: number,
    role: string,
    blocked: string | null,
    now: Date,
  ): BusinessLink[] {
    const manager = role === 'manager';
    const make = (kind: BusinessLink['kind'], state: LinkStateName, button: PayLinkButton, extra: Partial<BusinessLink> = {}): BusinessLink => ({
      kind, state,
      // A button only where the pay-links rule shows one.
      button: button.show ? buttonFor(state) : 'none',
      sentAt: null, sentBy: null, channel: null, openedAt: null, finishedAt: null, late: false, placementId: null, placementCode: null,
      canSend: button.canSend, reason: button.reason, toNumbers: button.toNumbers,
      ...extra,
    });
    const price = (paise: number | undefined) => (manager || paise === undefined ? {} : { amountPaise: paise });

    const agreementState: LinkStateName = b.signed ? 'done' : !link ? 'not_sent' : link.expiresAt <= now ? 'expired' : 'waiting';
    const out: BusinessLink[] = [
      make('agreement', agreementState, pay.agreement, {
        sentAt: link?.createdAt ?? null,
        sentBy: agreementSentBy,
        channel: messages.find((m) => m.template === 'agreement_link')?.channel ?? null,
        openedAt: link ? link.openedAt ?? link.lastSeenAt : null,
        finishedAt: b.signedAt,
      }),
    ];

    const request = b.payments.filter((p) => p.type === 'first_hire_fee' && !DEAD.includes(p.status)).at(-1) ?? null;
    const sent = request ? messages.find((m) => m.relatedId === request.id && m.status !== 'failed' && m.status !== 'blocked') ?? null : null;
    const firstState: LinkStateName = b.paid499 ? 'done' : b.link499 === 'at_selection' ? 'not_needed' : b.link499 === 'link_sent' ? 'waiting' : 'not_sent';
    out.push(make('first_fee', firstState, pay.firstHire, {
      sentAt: sent?.createdAt ?? b.link499At,
      sentBy: request ? firstFeeSentBy : null,
      channel: sent?.channel ?? null,
      finishedAt: b.paid499At,
      ...price(request ? request.expectedAmountPaise ?? request.amount : pay.firstHire.amountPaise ?? firstFeePaise),
    }));

    // One line per selection that has a fee to pay or paid (a fee covered by the first payment is a zero row, not a link).
    const fees = b.payments.filter((p) => SELECTION_TYPES.includes(p.type) && !DEAD.includes(p.status) && (p.expectedAmountPaise ?? p.amount) > 0 && p.placementId);
    const latest = new Map<string, PaymentRow>(fees.map((p) => [`${p.placementId}:${p.type}`, p]));
    for (const p of latest.values()) {
      const placement = b.placements.find((x) => x.id === p.placementId);
      const message = messages.find((m) => m.relatedId === p.id && m.status !== 'failed' && m.status !== 'blocked') ?? null;
      const state: LinkStateName = received(p) ? 'done' : message ? 'waiting' : 'not_sent';
      const due = pay.atSelection.find((a) => a.placementId === p.placementId);
      // The pay-links rule lists what is open for this placement; its send is POST /placements/:id/resend-payment.
      const reason = blocked ?? ((LINK_SENDING_ROLES as readonly string[]).includes(role) ? null : 'role');
      const button: PayLinkButton = due ? { show: true, canSend: reason === null, reason, toNumbers: pay.agreement.toNumbers } : NO_BUTTON;
      out.push(make('selection', state, button, {
        placementId: p.placementId,
        placementCode: placement?.code ?? null,
        sentAt: message?.createdAt ?? null,
        channel: message?.channel ?? null,
        finishedAt: received(p) ? p.confirmedAt ?? p.paidAt : null,
        late: !received(p) && Boolean(placement?.paymentDueAt && placement.paymentDueAt < now),
        ...price(p.expectedAmountPaise ?? p.amount),
      }));
    }
    if (pay.guaranteeUpgrade && !out.some((l) => l.placementId === pay.guaranteeUpgrade!.placementId && l.state !== 'done')) {
      const up = pay.guaranteeUpgrade;
      out.push(make('guarantee_upgrade', 'not_sent', up, { placementId: up.placementId, placementCode: up.code, ...price(up.amountPaise) }));
    }
    return out;
  }

  /** What to do next, most urgent first. */
  private doNow(b: BusinessFact, waitingChats: number, accountAgent: string | null, linkSent: boolean): DoNow[] {
    const out: DoNow[] = [];
    const add = (code: DoNow['code'], level: DoNow['level'], v: VacancyFact | null = null, count: number | null = null) =>
      out.push({ code, level, vacancyId: v?.id ?? null, trade: v?.trade ?? null, count, by: b.promise?.state === 'running' ? b.promise.deadline : null });
    const live = liveVacancies(b);
    const ready = readyVacancies(b);
    if (waitingChats) add('reply_to_chat', 'now', null, waitingChats);
    if (!b.signed) add('resend_agreement', 'now', null, linkSent ? 1 : 0);
    if (!live.length && !b.selected) add('add_vacancy', 'now');
    if (b.signed) for (const v of live) if (v.status === 'draft' || v.status === 'awaiting_confirmation') add('confirm_vacancy', 'now', v);
    if (b.signed && !b.paid499 && b.link499 !== 'at_selection') add(b.link499 === 'link_sent' ? 'resend_first_fee' : 'send_first_fee', 'now');
    const open = !b.paused && !b.suspended && (b.paid499 || b.link499 === 'at_selection');
    for (const v of ready) {
      if (v.pool.total === 0) add('find_people', 'next', v);
      else if (v.pool.paid === 0) add('ask_to_pay', 'next', v, v.pool.total);
      else if (open) add('book_interviews', 'now', v, v.pool.paid);
    }
    if (!accountAgent) add('assign_account_agent', 'next');
    return out.sort((a, z) => (a.level === z.level ? 0 : a.level === 'now' ? -1 : 1));
  }
}

/** The no-bypass charge as a share of the first month's salary: the fee plus the penalty on top of the fee. */
export const bypassPercent = (feePercent: number, penaltyPercent: number) => (feePercent * (100 + penaltyPercent)) / 100;
