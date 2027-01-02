import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../../common/audit/audit.service';
import { CustomerAuthClock } from '../../common/customer-auth/customer-auth.clock';
import { CUSTOMER_ERROR_CODES } from '../../common/customer-auth/customer-auth.errors';
import { CustomerScopeService, type ScopedProfile } from '../../common/customer-auth/customer-scope.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { APP_REQUESTS_SWITCH } from '../../common/runtime-switch/runtime-switch.keys';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { canReopenNow, isOpen } from '../complaints/complaint-rules';
import { ComplaintsService } from '../complaints/complaints.service';
import type { CustomerHomeService } from '../customer-app/customer-home.service';
import { PAID_WAITING_ID } from '../job-seeker/job-seeker.status';
import { appSwitchOn, fail, featureOff, invalid, notAllowed } from './app-blue.switches';

type Body = Record<string, unknown> | null | undefined;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Complaints one account may send a day: enough for anyone, too few to flood the team. */
export const COMPLAINTS_PER_DAY = 5;

/** What the app's page offers, and the category of the complaints process (complaint-rules.ts) each one is. */
export const COMPLAINT_TOPICS = {
  money_asked: { category: 'money_taken', label: 'Someone asked me for money', urgent: true },
  unsafe: { category: 'harassment', label: 'I feel unsafe', urgent: true },
  job: { category: 'offer', label: 'Job', urgent: false },
  payment: { category: 'payment_not_showing', label: 'Payment', urgent: false },
  interview: { category: 'offer', label: 'Interview', urgent: false },
  business: { category: 'other', label: 'A business', urgent: false },
  person: { category: 'other', label: 'A person', urgent: false },
  app: { category: 'other', label: 'The app', urgent: false },
  my_data: { category: 'privacy', label: 'My data', urgent: false },
} as const;
export type ComplaintTopic = keyof typeof COMPLAINT_TOPICS;

type RefundView = { state: string; dueOn: string | null; paidAt: Date | null; reference: string | null };

/** Free text of a customer that staff read: no ID or phone number in it (never a raw Aadhaar). */
function words(value: unknown, field: string, min: number, max: number): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (text.length < min) throw invalid(`Write at least ${min} letters`, field);
  if (text.length > max) throw invalid(`Keep it under ${max} letters`, field);
  if (/\d{9,}/.test(text.replace(/[\s-]/g, ''))) throw invalid('Do not write ID or phone numbers here', field);
  return text;
}

/**
 * What people ask for in the new app beside a chat (docs/customer-app-api.md §30.7; switch app_requests, off by default: 404
 * FEATURE_OFF). Each lands in a process staff already have: the complaints page, the call list, Finance. Nothing here decides,
 * pays, confirms a joining or unlinks anyone.
 */
@Injectable()
export class AppRequestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: CustomerScopeService,
    private readonly switches: RuntimeSwitchService,
    private readonly audit: AuditService,
    private readonly clock: CustomerAuthClock,
    private readonly complaints: ComplaintsService,
  ) {}

  private async assertOn(): Promise<void> {
    if (!(await appSwitchOn(this.switches, APP_REQUESTS_SWITCH))) throw featureOff();
  }

  // ─── Complaints ───────────────────────────────────────────────────────

  private async subjectOf(profile: ScopedProfile) {
    if (profile.kind === 'job_seeker') {
      const row = await this.prisma.jobSeeker.findUniqueOrThrow({ where: { id: profile.jobSeekerId! }, select: { id: true, code: true, city: true, assignedStaffId: true, registeredByStaffId: true } });
      return { kind: 'job_seeker' as const, id: row.id, code: row.code, city: row.city, agentId: row.assignedStaffId ?? row.registeredByStaffId };
    }
    if (profile.kind === 'business') {
      const row = await this.prisma.business.findUniqueOrThrow({ where: { id: profile.businessId! }, select: { id: true, code: true, city: true, accountAgentId: true } });
      return { kind: 'business' as const, id: row.id, code: row.code, city: row.city, agentId: row.accountAgentId };
    }
    const row = await this.prisma.referral.findUniqueOrThrow({ where: { id: profile.referralId! }, select: { id: true, code: true, city: true } });
    return { kind: 'partner' as const, id: row.id, code: row.code, city: row.city, agentId: null };
  }

  async listComplaints(accountId: string, profileId: string) {
    await this.assertOn();
    const profile = await this.scope.profile(accountId, profileId);
    return {
      topics: Object.entries(COMPLAINT_TOPICS).map(([topic, { label, urgent }]) => ({ topic, label, urgent })),
      complaints: (await this.mine(profile.id)).map((row) => this.view(row)),
    };
  }

  private mine(profileId: string) {
    return this.prisma.complaint.findMany({ where: { customerProfileId: profileId }, orderBy: { createdAt: 'desc' }, take: 50 });
  }

  /** Sent, being checked, answered. What staff wrote for themselves (the outcome, the notes) is never here. */
  private view(row: { id: string; code: string; category: string; summary: string; status: string; createdAt: Date; acknowledgedAt: Date | null; resolvedAt: Date | null; closedAt: Date | null; dueAt: Date }) {
    const now = this.clock.now();
    const label = /^\[([^\]]+)\] /.exec(row.summary)?.[1] ?? null;
    return {
      id: row.id,
      number: row.code,
      topic: label,
      text: row.summary.replace(/^\[[^\]]+\] /, ''),
      state: isOpen(row.status) ? (row.status === 'waiting_for_customer' ? 'waiting_for_you' : row.acknowledgedAt ? 'checking' : 'sent') : row.status === 'resolved' ? 'answered' : 'solved',
      sentAt: row.createdAt,
      checkingSince: row.acknowledgedAt,
      answeredAt: row.resolvedAt,
      answerBy: isOpen(row.status) ? row.dueAt : null,
      canAdd: isOpen(row.status),
      canSaySolved: row.status === 'resolved',
      canSayNotSolved: canReopenNow(row, now),
    };
  }

  async complain(accountId: string, profileId: string, body: Body) {
    await this.assertOn();
    const profile = await this.scope.profile(accountId, profileId);
    const topic = typeof body?.topic === 'string' && Object.prototype.hasOwnProperty.call(COMPLAINT_TOPICS, body.topic) ? COMPLAINT_TOPICS[body.topic as ComplaintTopic] : null;
    if (!topic) throw invalid('Pick what it is about', 'topic');
    const text = words(body?.text, 'text', 10, 500);
    const now = this.clock.now();
    const sent = await this.prisma.complaint.count({ where: { loggedByStaffId: `customer:${accountId}`, createdAt: { gte: new Date(now.getTime() - DAY_MS) } } });
    if (sent >= COMPLAINTS_PER_DAY) throw fail(HttpStatus.TOO_MANY_REQUESTS, CUSTOMER_ERROR_CODES.LIMIT_REACHED, 'You sent many complaints today. Add to one of them, or write to us in Help.');
    const row = await this.complaints.logFromApp({ accountId, profileId: profile.id, ...(await this.subjectOf(profile)) }, topic.category, `[${topic.label}] ${text}`, now);
    return this.view(row);
  }

  async sayOnComplaint(accountId: string, profileId: string, complaintId: string, body: Body) {
    await this.assertOn();
    const profile = await this.scope.profile(accountId, profileId);
    const row = await this.prisma.complaint.findFirst({ where: { id: complaintId, customerProfileId: profile.id } });
    if (!row) throw fail(HttpStatus.NOT_FOUND, CUSTOMER_ERROR_CODES.NOT_ALLOWED, 'Complaint not found');
    const says = body?.says;
    if (says !== 'more' && says !== 'not_solved' && says !== 'solved') throw invalid('says must be more, not_solved or solved', 'says');
    const note = says === 'solved' ? null : words(body?.text, 'text', 3, 400);
    const allowed = says === 'more' ? isOpen(row.status) : says === 'solved' ? row.status === 'resolved' : canReopenNow(row, this.clock.now());
    if (!allowed) throw notAllowed('This complaint is not open for that any more');
    await this.complaints.customerSays(row.id, accountId, says, note, this.clock.now());
    return this.view(await this.prisma.complaint.findUniqueOrThrow({ where: { id: row.id } }));
  }

  // ─── Money back ───────────────────────────────────────────────────────

  /**
   * Where the job seeker's money stands. `home.refund` decides whether it is due (the rule every screen uses); asking puts one call on the
   * team's list, and Finance checks, approves and pays as for every refund.
   */
  async moneyBack(accountId: string, profileId: string, homes: Pick<CustomerHomeService, 'jobSeekerHome'>) {
    await this.assertOn();
    return this.moneyView(await this.scope.profile(accountId, profileId, 'job_seeker'), homes);
  }

  private async moneyView(profile: ScopedProfile, homes: Pick<CustomerHomeService, 'jobSeekerHome'>) {
    const [home, asked, account] = await Promise.all([
      homes.jobSeekerHome(profile),
      this.prisma.customerCallbackRequest.findFirst({ where: { accountId: profile.accountId, profileId: profile.id, topic: 'money_back' }, orderBy: { createdAt: 'desc' }, select: { createdAt: true, status: true } }),
      this.prisma.payoutAccount.findFirst({ where: { ownerType: 'job_seeker', ownerId: profile.jobSeekerId!, status: { not: 'superseded' } }, orderBy: { createdAt: 'desc' }, select: { method: true, maskedValue: true, activeFrom: true } }),
    ]);
    const refund = home.refund as RefundView;
    const paidAt = home.payment.confirmedAt ? new Date(home.payment.confirmedAt) : null;
    // An earlier payment's request does not count for this one.
    const askedNow = asked && (!paidAt || asked.createdAt.getTime() >= paidAt.getTime()) ? asked : null;
    // The ID could not be checked (or shows under 18): he may ask for all of it back.
    const idStopped = home.status === PAID_WAITING_ID && (home.stopped !== null || ['failed', 'name_mismatch', 'under_18'].includes(home.idCheck.lastResult));
    const may = refund.state === 'due' || (idStopped && refund.state === 'none');
    const state = refund.state === 'paid' ? 'sent' : refund.state === 'with_finance' ? 'checking' : askedNow && may ? 'asked' : may ? 'can_ask' : refund.state === 'not_owed' ? 'not_owed' : 'not_due';
    return {
      state,
      canAsk: state === 'can_ask',
      why: may ? (refund.state === 'due' ? 'no_offer' : 'id_not_checked') : null,
      amountPaise: home.money.paidPaise,
      guaranteeEndsAt: home.guarantee.endsAt,
      askedAt: askedNow?.createdAt ?? null,
      sentAt: refund.paidAt,
      reference: refund.reference,
      sentTo: account ? { type: account.method === 'bank' ? 'bank' : 'upi', masked: account.maskedValue, activeFrom: account.activeFrom } : null,
    };
  }

  async askMoneyBack(accountId: string, profileId: string, homes: Pick<CustomerHomeService, 'jobSeekerHome'>) {
    await this.assertOn();
    const profile = await this.scope.profile(accountId, profileId, 'job_seeker');
    const before = await this.moneyView(profile, homes);
    if (before.state === 'asked' || before.state === 'checking' || before.state === 'sent') return before;
    if (!before.canAsk) throw notAllowed('The money back is not due now', { state: before.state, guaranteeEndsAt: before.guaranteeEndsAt });
    const { code, city } = await this.subjectOf(profile);
    await this.askTeam(accountId, profile.id, 'money_back', `${code}: asks for the money back in the app (${before.why === 'no_offer' ? 'no suitable offer' : 'ID could not be checked'})`);
    await this.audit.log({ actorId: `customer:${accountId}`, action: 'customer.app_money_back_asked', entityType: 'job_seeker', entityCode: code, city, after: { why: before.why }, changedFields: ['refundAsked'] });
    return this.moneyView(profile, homes);
  }

  /** One open call on the team's list for each topic and profile. Codes only in the note. */
  private async askTeam(accountId: string, profileId: string, topic: 'money_back' | 'not_me' | 'person_joined', note: string): Promise<boolean> {
    const open = await this.prisma.customerCallbackRequest.findFirst({ where: { accountId, profileId, topic, note, status: { in: ['open', 'assigned'] } }, select: { id: true } });
    if (open) return false;
    await this.prisma.customerCallbackRequest.create({ data: { accountId, profileId, topic, note } });
    return true;
  }

  // ─── "This is not me" ─────────────────────────────────────────────────

  /** A number can get a new owner. Only a request: nothing is unlinked, hidden or deleted until staff spoke with the person. */
  async notMe(accountId: string, profileId: string) {
    await this.assertOn();
    const profile = await this.scope.profile(accountId, profileId);
    const subject = await this.subjectOf(profile);
    const isNew = await this.askTeam(accountId, profile.id, 'not_me', `${subject.code}: says "This is not me" in the app. Check on a call who has this number now.`);
    if (isNew) {
      await this.audit.log({ actorId: `customer:${accountId}`, action: 'customer.app_not_me', entityType: subject.kind === 'partner' ? 'referral' : subject.kind, entityCode: subject.code, city: subject.city, after: { asked: true }, changedFields: [] });
    }
    return { asked: true, alreadyAsked: !isNew };
  }

  // ─── "The person joined" ──────────────────────────────────────────────

  /**
   * The business says the person it selected came to work. Kept with its day and put on the team's call list. The joining itself (and with
   * it the replacement days) is still recorded by staff after an answered call with both, as for every placement.
   */
  async joined(accountId: string, profileId: string, placementId: string, body: Body) {
    await this.assertOn();
    const profile = await this.scope.profile(accountId, profileId, 'business');
    const placement = await this.prisma.placement.findFirst({
      where: { id: placementId, businessId: profile.businessId!, ...(profile.branchId ? { vacancy: { branchId: profile.branchId } } : {}) },
      select: { id: true, code: true, status: true, joiningDate: true, joinedDate: true, businessSaidJoinedOn: true, business: { select: { city: true } } },
    });
    if (!placement) throw fail(HttpStatus.NOT_FOUND, CUSTOMER_ERROR_CODES.NOT_ALLOWED, 'Worker not found');
    const view = (on: Date | null) => ({ placementId: placement.id, saidJoinedOn: on?.toISOString().slice(0, 10) ?? null, confirmed: placement.joinedDate !== null });
    if (placement.joinedDate || placement.businessSaidJoinedOn) return view(placement.businessSaidJoinedOn);
    if (placement.status !== 'confirmed') throw notAllowed('This cannot be told now. Talk to Laboura in Help.');
    const day = typeof body?.joinedOn === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.joinedOn) && !Number.isNaN(Date.parse(body.joinedOn)) ? body.joinedOn : null;
    const now = this.clock.now();
    const today = new Date(now.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);
    if (!day || day > today) throw invalid('Pick the day the person came, today or earlier', 'joinedOn');
    const on = new Date(`${day}T00:00:00.000Z`);
    const saved = await this.prisma.placement.updateMany({ where: { id: placement.id, businessSaidJoinedOn: null }, data: { businessSaidJoinedOn: on, businessSaidJoinedAt: now } });
    if (saved.count === 1) {
      await this.askTeam(accountId, profile.id, 'person_joined', `${placement.code}: the business says the person joined on ${day}. Call both to confirm the joining.`);
      await this.audit.log({ actorId: `customer:${accountId}`, action: 'customer.app_said_joined', entityType: 'placement', entityCode: placement.code, city: placement.business.city, after: { joinedOn: day }, changedFields: ['businessSaidJoinedOn'] });
    }
    return view(on);
  }
}
