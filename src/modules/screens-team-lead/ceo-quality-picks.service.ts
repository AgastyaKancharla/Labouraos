import { isHoldingAccount } from '../missed-call-rule/holding-account';
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { shownNumber } from '../../common/phone/shown-number';
import { AttendanceClock } from '../attendance/attendance-clock';
import { istDayKey, istStartOfDay } from '../ceo-portal/ceo-common';
import { PICK_LABELS, PAYMENT_LINK_TEMPLATES, PickKind, WEEKLY_PICK_TOTAL, pickWeekly, weekRange } from './quality-picks';
import { TeamLeadQualityService } from './team-lead-quality.service';
import { Actor, TeamLeadScreensService } from './team-lead-screens.service';

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 3600 * 1000;
const PICKED_ROLES = ['call_agent', 'field_agent'];
/** Phone interviews (3-way, nobody from Laboura talks) are never audited. */
const NOT_PHONE_INTERVIEW: Prisma.CallRecordWhereInput = { OR: [{ purpose: null }, { purpose: { not: 'phone_interview' } }] };

function last4(phone: string | null | undefined): string | null {
  const digits = (phone ?? '').replace(/\D/g, '');
  return digits.length >= 4 ? digits.slice(-4) : null;
}

/**
 * CEO "Quality" page (owner, 22 Dec 2026): this week's 5 picks per agent, chosen by the software (quality-picks.ts), with
 * how many of the 5 are scored. Read-only: playing a recording and saving a score use the existing routes
 * (GET /calls/:id/recording, POST /ceo/quality/calls/:id/audit), so every play and every audit is audit-logged as before.
 * CEO only. No rupee amounts anywhere; phone numbers are the shown form from the existing audit screens.
 */
@Injectable()
export class CeoQualityPicksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: AttendanceClock,
    private readonly quality: TeamLeadQualityService,
    private readonly screens: TeamLeadScreensService,
  ) {}

  /** Every agent's picks, or one agent's (`staffId`). `week` is any IST day key in the wanted week (default: this week). */
  async picks(actor: Actor, query: { week?: unknown; staffId?: string }) {
    if (actor.role !== 'ceo') throw new ForbiddenException('Only the CEO sees the weekly picks');
    const raw = typeof query.week === 'string' && query.week ? query.week : null;
    if (raw && (!DAY_KEY.test(raw) || Number.isNaN(istStartOfDay(raw).getTime()))) throw new BadRequestException('week must be a date like 2026-12-21');
    const now = this.clock.now();
    const week = weekRange(raw ?? istDayKey(now));
    const { members } = await this.quality.scope(actor);
    // CA-00005 holds all the chats and is not scored: no quality picks for it.
    let agents = members.filter((m) => PICKED_ROLES.includes(m.role) && !isHoldingAccount(m));
    if (query.staffId) {
      agents = agents.filter((m) => m.id === query.staffId);
      if (!agents.length) throw new NotFoundException('Not a call agent or field agent');
    }
    const ids = agents.map((a) => a.id);

    const calls = ids.length
      ? await this.prisma.callRecord.findMany({
          where: { staffId: { in: ids }, answered: true, recordingStoragePath: { not: null }, recordingDeletedAt: null, createdAt: { gte: week.start, lt: week.end }, AND: [NOT_PHONE_INTERVIEW] },
          orderBy: { createdAt: 'asc' },
        })
      : [];
    const scoredRows = calls.length ? await this.prisma.callQualityScore.findMany({ where: { callRecordId: { in: calls.map((c) => c.id) } }, select: { callRecordId: true, scoredByStaffId: true } }) : [];
    const ceoScored = new Set(scoredRows.filter((s) => s.scoredByStaffId === actor.id).map((s) => s.callRecordId));
    const paymentCalls = await this.paymentLinkCalls(calls);

    const chosen = agents.map((agent) => {
      const mine = calls.filter((c) => c.staffId === agent.id);
      const picks = pickWeekly({ agentId: agent.id, weekKey: week.weekKey, calls: mine, paymentLinkCallIds: paymentCalls, scoredCallIds: ceoScored });
      return { agent, picks };
    });

    const byId = new Map(calls.map((c) => [c.id, c]));
    const pickedCalls = chosen.flatMap((c) => c.picks.map((p) => byId.get(p.callId))).filter((c): c is NonNullable<typeof c> => Boolean(c));
    const audits = await this.quality.auditBriefs(pickedCalls.map((c) => c.id), actor.id);
    const subjects = await this.screens.subjectNames(pickedCalls);
    const phones = await this.phones(pickedCalls);

    const rows = chosen
      // A field agent with nothing recorded this week has nothing to score, so he is not listed.
      .filter(({ agent, picks }) => agent.role === 'call_agent' || picks.length > 0 || Boolean(query.staffId))
      .map(({ agent, picks }) => {
        const items = picks.map((p) => {
          const call = byId.get(p.callId)!;
          const key = `${call.subjectType}:${call.subjectId}`;
          const mineAudits = audits.get(call.id) ?? [];
          const phone = phones.get(key) ?? null;
          return {
            callId: call.id,
            code: call.code,
            kind: p.kind as PickKind,
            label: PICK_LABELS[p.kind],
            at: (call.startedAt ?? call.createdAt).toISOString(),
            direction: call.direction,
            durationSec: call.durationSec,
            outcome: call.agentOutcome,
            callType: call.subjectType,
            with: subjects.get(key) ?? null,
            phoneLast4: last4(phone),
            phone: phone ? shownNumber(phone) : null,
            scored: mineAudits.length > 0,
            audits: mineAudits,
          };
        });
        const done = items.filter((i) => i.scored).length;
        return {
          staff: { id: agent.id, code: agent.code, name: agent.name, role: agent.role },
          teamLead: agent.teamLeadName,
          target: WEEKLY_PICK_TOTAL,
          available: items.length,
          done,
          picks: items,
        };
      });
    return {
      week: { from: week.weekKey, to: week.lastDayKey },
      target: WEEKLY_PICK_TOTAL,
      summary: { agents: rows.length, picks: rows.reduce((s, r) => s + r.available, 0), done: rows.reduce((s, r) => s + r.done, 0) },
      agents: rows,
    };
  }

  /**
   * Calls that led to a payment link: a payment-link message (or a payment-only link made by this agent) to the call's
   * person, sent between the call's start and the end of that IST day.
   */
  private async paymentLinkCalls(calls: Array<{ id: string; staffId: string | null; subjectType: string | null; subjectId: string | null; startedAt: Date | null; createdAt: Date }>): Promise<Set<string>> {
    const withSubject = calls.filter((c) => c.subjectType && c.subjectId);
    const out = new Set<string>();
    if (!withSubject.length) return out;
    const subjectIds = [...new Set(withSubject.map((c) => c.subjectId as string))];
    const first = new Date(Math.min(...withSubject.map((c) => (c.startedAt ?? c.createdAt).getTime())));
    const last = new Date(Math.max(...withSubject.map((c) => (c.startedAt ?? c.createdAt).getTime())) + 2 * DAY_MS);
    const [messages, links] = await Promise.all([
      this.prisma.messageLog.findMany({
        where: { template: { in: PAYMENT_LINK_TEMPLATES }, subjectId: { in: subjectIds }, status: { notIn: ['failed', 'blocked'] }, createdAt: { gte: first, lt: last } },
        select: { subjectType: true, subjectId: true, createdAt: true },
      }),
      this.prisma.publicLink.findMany({
        where: { purpose: 'payment_only', subjectId: { in: subjectIds }, createdAt: { gte: first, lt: last } },
        select: { subjectType: true, subjectId: true, createdAt: true, createdByStaffId: true },
      }),
    ]);
    for (const call of withSubject) {
      const at = call.startedAt ?? call.createdAt;
      const dayEnd = new Date(istStartOfDay(istDayKey(at)).getTime() + DAY_MS);
      const inWindow = (d: Date) => d.getTime() >= at.getTime() && d.getTime() < dayEnd.getTime();
      const sameWho = (r: { subjectType: string; subjectId: string }) => r.subjectType === call.subjectType && r.subjectId === call.subjectId;
      if (messages.some((m) => sameWho(m) && inWindow(m.createdAt)) || links.some((l) => sameWho(l) && l.createdByStaffId === call.staffId && inWindow(l.createdAt))) out.add(call.id);
    }
    return out;
  }

  private async phones(rows: Array<{ subjectType: string | null; subjectId: string | null }>): Promise<Map<string, string | null>> {
    const out = new Map<string, string | null>();
    const ofType = (type: string) => rows.filter((r) => r.subjectType === type && r.subjectId).map((r) => r.subjectId as string);
    const seekers = ofType('job_seeker');
    const businesses = ofType('business');
    const partners = ofType('referral');
    if (seekers.length) for (const s of await this.prisma.jobSeeker.findMany({ where: { id: { in: seekers } }, select: { id: true, phone: true } })) out.set(`job_seeker:${s.id}`, s.phone ?? null);
    if (businesses.length) for (const b of await this.prisma.business.findMany({ where: { id: { in: businesses } }, select: { id: true, phone: true } })) out.set(`business:${b.id}`, b.phone ?? null);
    if (partners.length) for (const p of await this.prisma.referral.findMany({ where: { id: { in: partners } }, select: { id: true, phone: true } })) out.set(`referral:${p.id}`, p.phone ?? null);
    return out;
  }
}
