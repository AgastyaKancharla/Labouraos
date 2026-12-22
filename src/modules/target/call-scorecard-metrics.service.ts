import { Injectable, Optional } from '@nestjs/common';
import { RegistrationStepsPolicy } from '../registration-steps/registration-steps.policy';
import { PrismaService } from '../../common/prisma/prisma.service';
import { mobileLookupValues } from '../../common/phone/indian-mobile';
import { JOB_SEEKER_REQUIRED_CONSENT_PURPOSES } from '../consent/consent.constants';
import { creditOwner } from './work-credit';
import { recordsCompleteFor } from './records-complete';
import { OffDay, officeMinutesBetween, Shift } from './scorecard-weeks';

const PAID = ['succeeded', 'completed'];
const DAY_MS = 24 * 60 * 60 * 1000;
const NOT_HELD_RESULTS = ['no_show', 'candidate_no_show', 'cancelled'];
const NOT_HELD_STATUSES = ['no_show', 'cancelled', 'declined', 'no_reply', 'rescheduled', 'offered'];

/** What one call agent did in a period: raw counts, before targets. Nothing here is money. */
export interface RawCallMetrics {
  jobSeekersOnboarded: number;
  jsLeads: number;
  jsPayStep1: number;
  jsPayStep2: number;
  jsPayStep3: number;
  businessOnboarded: number;
  businessLeads: number;
  bizFirstHire: number;
  bizFullAtSelection: number;
  bizBalance: number;
  interviewsHeld: number;
  /** Fractional: a joining is shared 50/50. */
  joinings: number;
  chatsTotal: number;
  chatsFast: number;
  missedTotal: number;
  missedFast: number;
  recordsTotal: number;
  recordsDone: number;
  qualityAvg: number | null;
  qualityBasis: number;
}

export interface MetricsContext {
  now: Date;
  off: OffDay;
  shiftOf: (staffId: string) => Shift;
}

/** Audits count once each; a critical fail is 0 (the rule of every other quality figure). */
function auditAverage(audits: Array<{ score: number; criticalFails: string[] }>): number | null {
  if (audits.length === 0) return null;
  return Math.round(audits.reduce((s, a) => s + (a.criticalFails.length > 0 ? 0 : a.score), 0) / audits.length);
}

const emptyRaw = (): RawCallMetrics => ({
  jobSeekersOnboarded: 0, jsLeads: 0, jsPayStep1: 0, jsPayStep2: 0, jsPayStep3: 0, businessOnboarded: 0, businessLeads: 0,
  bizFirstHire: 0, bizFullAtSelection: 0, bizBalance: 0, interviewsHeld: 0, joinings: 0, chatsTotal: 0, chatsFast: 0,
  missedTotal: 0, missedFast: 0, recordsTotal: 0, recordsDone: 0, qualityAvg: null, qualityBasis: 0,
});

/** The last 10 digits: one person however the number was written. */
export const phoneKey = (phone: string | null | undefined): string | null => {
  const digits = String(phone ?? '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : null;
};

type Range = { start: Date; end: Date };

/**
 * The 10 call agent metrics from records already in the database (owner, 20-21 Dec 2026). Every query is for a set of
 * agents over one period, so a team table is a handful of queries, not one set per agent.
 */
@Injectable()
export class CallScorecardMetricsService {
  constructor(
    private readonly prisma: PrismaService,
    /** Owner, 21 Dec 2026 (Q2): consent-only job seekers count as onboarded at consent. */
    @Optional() private readonly registrationSteps?: RegistrationStepsPolicy,
  ) {}

  async compute(agentIds: string[], range: Range, ctx: MetricsContext): Promise<Map<string, RawCallMetrics>> {
    const out = new Map<string, RawCallMetrics>(agentIds.map((id) => [id, emptyRaw()]));
    if (agentIds.length === 0) return out;
    const bump = (id: string | null | undefined, field: keyof RawCallMetrics, by = 1) => {
      const row = id ? out.get(id) : undefined;
      if (row) (row[field] as number) += by;
    };

    await this.onboardedAndPayments(agentIds, range, bump);
    await this.businessSide(agentIds, range, bump);
    await this.interviewsAndJoinings(agentIds, range, ctx, bump);
    await this.responseTimes(agentIds, range, ctx, bump);
    await this.leads(agentIds, range, out);

    const records = await recordsCompleteFor(this.prisma, agentIds, range);
    for (const [id, r] of records) {
      bump(id, 'recordsTotal', r.total);
      bump(id, 'recordsDone', r.done);
    }
    const audits = await this.prisma.callQualityScore.findMany({
      where: { staffId: { in: agentIds }, createdAt: { gte: range.start, lt: range.end }, sharedAt: { not: null } },
      select: { staffId: true, score: true, criticalFails: true },
    });
    const byAgent = new Map<string, Array<{ score: number; criticalFails: string[] }>>();
    for (const a of audits) byAgent.set(a.staffId, [...(byAgent.get(a.staffId) ?? []), a]);
    for (const [id, list] of byAgent) {
      const row = out.get(id);
      if (row) {
        row.qualityAvg = auditAverage(list);
        row.qualityBasis = list.length;
      }
    }
    return out;
  }

  /** Who a job seeker's work counts for: assigned/registering agent, else the agent his first chat went to, else the app sign-up's assigned agent. */
  async jobSeekerOwners(ids: string[]): Promise<Map<string, string | null>> {
    const out = new Map<string, string | null>();
    if (ids.length === 0) return out;
    const rows = await this.prisma.jobSeeker.findMany({ where: { id: { in: ids } }, select: { id: true, registeredByStaffId: true, assignedStaffId: true } });
    const missing: string[] = [];
    for (const r of rows) {
      const owner = creditOwner(r) ?? r.assignedStaffId;
      out.set(r.id, owner);
      if (!owner) missing.push(r.id);
    }
    if (missing.length) {
      const chats = await this.prisma.whatsAppConversation.findMany({
        where: { subjectType: 'job_seeker', subjectId: { in: missing }, assignedStaffId: { not: null } },
        orderBy: { assignedAt: 'asc' },
        select: { subjectId: true, assignedStaffId: true },
      });
      for (const c of chats) if (!out.get(c.subjectId!)) out.set(c.subjectId!, c.assignedStaffId);
      const still = missing.filter((id) => !out.get(id));
      if (still.length) {
        const trackers = await this.prisma.signupTracker.findMany({
          where: { subjectType: 'job_seeker', subjectId: { in: still }, assignedStaffId: { not: null } },
          select: { subjectId: true, assignedStaffId: true },
        });
        for (const t of trackers) if (!out.get(t.subjectId!)) out.set(t.subjectId!, t.assignedStaffId);
      }
    }
    return out;
  }

  /** Metrics 1 and 2. */
  private async onboardedAndPayments(agentIds: string[], range: Range, bump: (id: string | null | undefined, f: keyof RawCallMetrics, by?: number) => void) {
    const inRange = { gte: range.start, lt: range.end };
    // 1. Registration complete = every required consent + selfie + ID check passed, on the day the last of them happened.
    const consentIds = (await this.prisma.consent.findMany({
      where: { subjectType: 'job_seeker', granted: true, withdrawnAt: null, grantedAt: inRange },
      select: { subjectId: true },
    })).map((c) => c.subjectId);
    const candidates = await this.prisma.jobSeeker.findMany({
      where: {
        OR: [
          { photoTakenAt: inRange },
          { identityVerifications: { some: { status: 'verified', verifiedAt: inRange } } },
          { id: { in: [...new Set(consentIds)] } },
        ],
      },
      select: {
        id: true, photoTakenAt: true, photoStoragePath: true, updatedAt: true,
        identityVerifications: { where: { status: 'verified', nameMatches: true, isAdult: true, verifiedAt: { not: null } }, orderBy: { verifiedAt: 'asc' }, take: 1, select: { verifiedAt: true } },
      },
    });
    if (candidates.length) {
      const consents = await this.prisma.consent.findMany({
        where: { subjectType: 'job_seeker', subjectId: { in: candidates.map((c) => c.id) }, granted: true, withdrawnAt: null, purpose: { in: [...JOB_SEEKER_REQUIRED_CONSENT_PURPOSES] } },
        select: { subjectId: true, purpose: true, grantedAt: true },
      });
      const byJs = new Map<string, Map<string, number>>();
      for (const c of consents) {
        if (!c.grantedAt) continue;
        const m = byJs.get(c.subjectId) ?? new Map<string, number>();
        const prev = m.get(c.purpose);
        if (prev === undefined || c.grantedAt.getTime() < prev) m.set(c.purpose, c.grantedAt.getTime());
        byJs.set(c.subjectId, m);
      }
      const done: string[] = [];
      // Owner, 21 Dec 2026: on a consent-only link (switch off, latest link a call-centre link) consent is the whole registration.
      const required = this.registrationSteps ? await this.registrationSteps.requiredForSeekers(candidates.map((c) => c.id)) : new Map<string, boolean>();
      for (const js of candidates) {
        const m = byJs.get(js.id);
        if (required.get(js.id) === false) {
          if (!m || !JOB_SEEKER_REQUIRED_CONSENT_PURPOSES.every((p) => m.has(p))) continue;
          const lastConsent = Math.max(...m.values());
          if (lastConsent >= range.start.getTime() && lastConsent < range.end.getTime()) done.push(js.id);
          continue;
        }
        const selfie = js.photoTakenAt ?? (js.photoStoragePath ? js.updatedAt : null);
        const idAt = js.identityVerifications[0]?.verifiedAt;
        if (!selfie || !idAt || !m || !JOB_SEEKER_REQUIRED_CONSENT_PURPOSES.every((p) => m.has(p))) continue;
        const last = Math.max(selfie.getTime(), idAt.getTime(), ...m.values());
        if (last >= range.start.getTime() && last < range.end.getTime()) done.push(js.id);
      }
      const owners = await this.jobSeekerOwners(done);
      for (const id of done) bump(owners.get(id), 'jobSeekersOnboarded');
    }

    // 2. ₹499 bank-confirmed in the period, by confirmed time, credited to the job seeker's owner; step by when it was paid.
    const payments = await this.prisma.payment.findMany({
      where: {
        type: 'activation', status: { in: PAID }, reactivation: false, jobSeekerId: { not: null },
        OR: [{ confirmedAt: inRange }, { confirmedAt: null, paidAt: inRange }],
      },
      select: { jobSeekerId: true, confirmedAt: true, paidAt: true, createdAt: true },
    });
    if (payments.length) {
      const ids = [...new Set(payments.map((p) => p.jobSeekerId as string))];
      const owners = await this.jobSeekerOwners(ids);
      const wanted = payments.filter((p) => agentIds.includes(owners.get(p.jobSeekerId as string) ?? ''));
      if (wanted.length) {
        const wantedIds = [...new Set(wanted.map((p) => p.jobSeekerId as string))];
        const interviews = await this.prisma.interview.findMany({ where: { jobSeekerId: { in: wantedIds } }, select: { jobSeekerId: true, proposedAt: true } });
        const placements = await this.prisma.placement.findMany({ where: { jobSeekerId: { in: wantedIds }, joinedDate: { not: null } }, select: { jobSeekerId: true, joinedDate: true } });
        const firstInterview = new Map<string, number>();
        for (const i of interviews) firstInterview.set(i.jobSeekerId, Math.min(firstInterview.get(i.jobSeekerId) ?? Infinity, i.proposedAt.getTime()));
        const firstJoin = new Map<string, number>();
        for (const p of placements) firstJoin.set(p.jobSeekerId, Math.min(firstJoin.get(p.jobSeekerId) ?? Infinity, p.joinedDate!.getTime()));
        for (const p of wanted) {
          const at = (p.confirmedAt ?? p.paidAt ?? p.createdAt).getTime();
          const js = p.jobSeekerId as string;
          const field: keyof RawCallMetrics =
            (firstJoin.get(js) ?? Infinity) <= at ? 'jsPayStep3' : (firstInterview.get(js) ?? Infinity) >= at ? 'jsPayStep1' : 'jsPayStep2';
          bump(owners.get(js), field);
        }
      }
    }
  }

  /** Metrics 3 (the count) and 4. */
  private async businessSide(agentIds: string[], range: Range, bump: (id: string | null | undefined, f: keyof RawCallMetrics, by?: number) => void) {
    const inRange = { gte: range.start, lt: range.end };
    // 3. Businesses onboarded = saved with a vacancy the owner confirmed in the period (once per business).
    const vacancies = await this.prisma.vacancy.findMany({
      where: { confirmedAt: inRange },
      select: { businessId: true, confirmedAt: true, business: { select: { accountAgentId: true, leadCreatedByStaffId: true, leadChannel: true, inPersonOnboardedAt: true } } },
      orderBy: { confirmedAt: 'asc' },
    });
    const seen = new Set<string>();
    for (const v of vacancies) {
      if (seen.has(v.businessId)) continue;
      seen.add(v.businessId);
      if (this.collectedInPerson(v.business)) continue;
      const owner = v.business.leadCreatedByStaffId ?? v.business.accountAgentId;
      bump(owner, 'businessOnboarded');
    }

    // 4. Business payments: first-hire ₹499, 15% at selection, 15% balance; bank-confirmed in the period.
    const payments = await this.prisma.payment.findMany({
      where: {
        type: { in: ['first_hire_fee', 'placement_fee'] }, status: { in: PAID }, businessId: { not: null },
        OR: [{ confirmedAt: inRange }, { confirmedAt: null, paidAt: inRange }],
      },
      select: {
        type: true, placementId: true,
        business: { select: { accountAgentId: true, leadCreatedByStaffId: true, leadChannel: true, inPersonOnboardedAt: true } },
        placement: { select: { firstHirePlan: true, vacancy: { select: { capturedByStaffId: true } } } },
      },
    });
    for (const p of payments) {
      const b = p.business!;
      if (this.collectedInPerson(b)) continue; // the field agent gets it
      if (p.type === 'first_hire_fee') {
        bump(b.leadCreatedByStaffId ?? b.accountAgentId, 'bizFirstHire');
      } else {
        const owner = p.placement?.vacancy?.capturedByStaffId ?? b.leadCreatedByStaffId ?? b.accountAgentId;
        // 15% of a guarantee-plan hire is the balance after the ₹499; any other plan pays the whole 15% at selection.
        bump(owner, p.placement?.firstHirePlan === 'guarantee' ? 'bizBalance' : 'bizFullAtSelection');
      }
    }
  }

  private collectedInPerson(b: { leadChannel: string | null; inPersonOnboardedAt: Date | null }): boolean {
    return b.leadChannel === 'field_visit' || b.inPersonOnboardedAt !== null;
  }

  /** Metrics 5 and 6. */
  private async interviewsAndJoinings(agentIds: string[], range: Range, ctx: MetricsContext, bump: (id: string | null | undefined, f: keyof RawCallMetrics, by?: number) => void) {
    // 5. Slot over, result recorded, not a no-show or cancellation; the agent who booked it.
    const end = range.end < ctx.now ? range.end : ctx.now;
    const interviews = await this.prisma.interview.findMany({
      where: {
        proposedByStaffId: { in: agentIds }, slotEndsAt: { gte: range.start, lt: end }, resultRecordedAt: { not: null },
        status: { notIn: NOT_HELD_STATUSES },
      },
      select: { proposedByStaffId: true, result: true },
    });
    for (const i of interviews) if (!NOT_HELD_RESULTS.includes(i.result ?? '')) bump(i.proposedByStaffId, 'interviewsHeld');

    // 6. Joined, and still working 7 days after the joining date; the 7th day falls in the period.
    const from = new Date(range.start.getTime() - 7 * DAY_MS);
    const to = new Date((end.getTime()) - 7 * DAY_MS);
    if (to.getTime() <= from.getTime()) return;
    const placements = await this.prisma.placement.findMany({
      where: { joinedDate: { gte: from, lt: to }, status: { not: 'cancelled' }, dropoutReportedAt: null },
      select: { id: true, joinedDate: true, jobSeekerId: true, vacancy: { select: { capturedByStaffId: true, business: { select: { leadCreatedByStaffId: true, accountAgentId: true } } } } },
    });
    if (placements.length === 0) return;
    const ids = placements.map((p) => p.id);
    const left = new Set<string>();
    for (const r of await this.prisma.customerWorkerLeftReport.findMany({ where: { placementId: { in: ids } }, select: { placementId: true, workerLeftOn: true } })) left.add(r.placementId);
    for (const r of await this.prisma.replacementClaim.findMany({ where: { placementId: { in: ids } }, select: { placementId: true } })) left.add(r.placementId);
    const jsOwners = await this.jobSeekerOwners([...new Set(placements.map((p) => p.jobSeekerId))]);
    for (const p of placements) {
      if (left.has(p.id)) continue;
      const jsOwner = jsOwners.get(p.jobSeekerId) ?? null;
      const vOwner = p.vacancy.capturedByStaffId ?? p.vacancy.business.leadCreatedByStaffId ?? p.vacancy.business.accountAgentId ?? null;
      if (jsOwner && jsOwner === vOwner) bump(jsOwner, 'joinings', 1);
      else {
        bump(jsOwner, 'joinings', 0.5);
        bump(vOwner, 'joinings', 0.5);
      }
    }
  }

  /** Metrics 7 and 8, in office time. */
  private async responseTimes(agentIds: string[], range: Range, ctx: MetricsContext, bump: (id: string | null | undefined, f: keyof RawCallMetrics, by?: number) => void) {
    const inRange = { gte: range.start, lt: range.end };
    const chats = await this.prisma.whatsAppConversation.findMany({
      where: { assignedStaffId: { in: agentIds }, assignedAt: inRange },
      select: { id: true, assignedStaffId: true, assignedAt: true },
    });
    if (chats.length) {
      const msgs = await this.prisma.whatsAppMessage.findMany({
        where: { conversationId: { in: chats.map((c) => c.id) }, direction: 'out', sentByStaffId: { in: agentIds } },
        orderBy: { createdAt: 'asc' },
        select: { conversationId: true, sentByStaffId: true, createdAt: true },
      });
      for (const c of chats) {
        const staffId = c.assignedStaffId as string;
        const from = c.assignedAt as Date;
        const reply = msgs.find((m) => m.conversationId === c.id && m.sentByStaffId === staffId && m.createdAt >= from);
        const waited = officeMinutesBetween(from, reply ? reply.createdAt : ctx.now, ctx.shiftOf(staffId), ctx.off);
        if (reply) {
          bump(staffId, 'chatsTotal');
          if (waited <= 5) bump(staffId, 'chatsFast');
        } else if (waited > 5) {
          bump(staffId, 'chatsTotal'); // still unanswered and already past 5 office minutes: counted as late
        }
      }
    }
    const missed = await this.prisma.callbackTask.findMany({
      where: { assignedToStaffId: { in: agentIds }, assignedAt: inRange },
      select: { assignedToStaffId: true, assignedAt: true, firstAttemptAt: true },
    });
    for (const t of missed) {
      const staffId = t.assignedToStaffId as string;
      const from = t.assignedAt as Date;
      const waited = officeMinutesBetween(from, t.firstAttemptAt ?? ctx.now, ctx.shiftOf(staffId), ctx.off);
      if (t.firstAttemptAt) {
        bump(staffId, 'missedTotal');
        if (waited <= 30) bump(staffId, 'missedFast');
      } else if (waited > 30) {
        bump(staffId, 'missedTotal');
      }
    }
  }

  /**
   * The leads each agent received that answered, once per phone: job seeker leads (the cap of metric 1) and business leads
   * (the denominator of metric 3 and the cap of metric 4).
   */
  private async leads(agentIds: string[], range: Range, out: Map<string, RawCallMetrics>) {
    const inRange = { gte: range.start, lt: range.end };
    const job = new Map<string, Set<string>>(agentIds.map((id) => [id, new Set()]));
    const biz = new Map<string, Set<string>>(agentIds.map((id) => [id, new Set()]));
    const add = (m: Map<string, Set<string>>, id: string | null, phone: string | null | undefined, fallback?: string) => {
      const key = phoneKey(phone) ?? fallback ?? null;
      if (id && key) m.get(id)?.add(key);
    };
    // Leads he created himself: job seekers he registered, businesses he saved as leads.
    for (const j of await this.prisma.jobSeeker.findMany({ where: { registeredByStaffId: { in: agentIds }, createdAt: inRange }, select: { registeredByStaffId: true, phone: true } })) add(job, j.registeredByStaffId, j.phone);
    for (const b of await this.prisma.business.findMany({ where: { leadCreatedByStaffId: { in: agentIds }, createdAt: inRange }, select: { leadCreatedByStaffId: true, phone: true, id: true } })) add(biz, b.leadCreatedByStaffId, b.phone, b.id);
    // WhatsApp chats handed to him: "staff wanted" chats are business leads, the rest job seeker leads.
    for (const c of await this.prisma.whatsAppConversation.findMany({ where: { assignedStaffId: { in: agentIds }, assignedAt: inRange }, select: { assignedStaffId: true, phone: true, subjectType: true, botAnswers: true } })) {
      const kind = (c.botAnswers as { kind?: string } | null)?.kind;
      add(kind === 'staff' || c.subjectType === 'business' ? biz : job, c.assignedStaffId, c.phone);
    }
    // Missed calls handed to him that he called back: a business number is a business lead.
    const tasks = await this.prisma.callbackTask.findMany({ where: { assignedToStaffId: { in: agentIds }, assignedAt: inRange, firstAttemptAt: { not: null } }, select: { assignedToStaffId: true, phone: true } });
    if (tasks.length) {
      const known = await this.prisma.business.findMany({ where: { phone: { in: [...new Set(tasks.flatMap((t) => mobileLookupValues(t.phone)))] } }, select: { phone: true } });
      const bizKeys = new Set(known.map((b) => phoneKey(b.phone)));
      for (const t of tasks) add(bizKeys.has(phoneKey(t.phone)) ? biz : job, t.assignedToStaffId, t.phone);
    }
    // Partner leads handed to him: a business lead counts once he has called it.
    for (const l of await this.prisma.referralLead.findMany({ where: { assignedStaffId: { in: agentIds }, assignedAt: inRange }, select: { assignedStaffId: true, phone: true, lookingFor: true, firstCalledAt: true } })) {
      if (l.lookingFor === 'staff') {
        if (l.firstCalledAt) add(biz, l.assignedStaffId, l.phone);
      } else add(job, l.assignedStaffId, l.phone);
    }
    for (const id of agentIds) {
      const row = out.get(id)!;
      row.jsLeads = job.get(id)!.size;
      row.businessLeads = biz.get(id)!.size;
    }
  }
}
