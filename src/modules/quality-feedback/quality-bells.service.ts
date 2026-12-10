import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AttendanceClock } from '../attendance/attendance-clock';
import {
  AUDIT_TYPE_LABELS,
  AuditType,
  CRITICAL_ITEMS,
  QUALITY_COACHING_WORKING_DAYS,
  QUALITY_RECHECK_DEFAULT_DAYS,
  QUALITY_RECHECK_LOOKBACK_DAYS,
  auditTypeOf,
  bandOf,
} from '../screens-team-lead/quality';
import { ClearInfo, NotificationDraft, NotificationService } from '../notification/notification.service';
import { notificationLink } from '../notification/notification.constants';
import { NotificationSourcesService, istDateTimeLabel } from '../notification/notification-sources.service';

/** The notification subject for everything about one audit. */
export const AUDIT_SUBJECT = 'call_quality_audit';
const DAY_MS = 24 * 3600 * 1000;
/** The people whose calls are audited and who read the result in "My quality" (a Team Lead reads the audits the auditor or Manager wrote of his own calls). */
const AGENT_ROLES = ['call_agent', 'field_agent', 'team_lead'];

/** The link to his own audit: a Team Lead's "My quality" is not the page his team's reviews use. */
function ownAuditLink(role: string, kind: 'quality_audit_message' | 'quality_review_decided' | 'quality_audit_shared', auditId: string): string | null {
  return notificationLink(role, role === 'team_lead' ? 'quality_audit_shared' : kind, { id: auditId });
}
const BAND_WORDS: Record<string, string> = { excellent: 'Excellent', good: 'Good', needs_coaching: 'Needs coaching', below_standard: 'Below standard', fail: 'FAIL' };

export interface SavedAuditFacts {
  id: string;
  callRecordId: string;
  callCode: string;
  /** When the call happened. */
  callAt: Date;
  /** The agent whose call it was. */
  agentId: string;
  /** The auditor and his role when he saved it. */
  auditorId: string;
  auditorName: string;
  auditorRole: string;
  score: number;
  criticalFails: string[];
}

/**
 * The bells for audit feedback (9 Dec 2026 plan, 4.3), kept in one place:
 *  - the agent hears about every audit of his calls (`quality_audit_shared`, for info; a critical fail is the To-do
 *    `quality_audit_failed` that stays until he presses "I have read this");
 *  - his Team Lead hears about every audit of his agents that someone else wrote (`quality_agent_audited`, for info)
 *    and, after a critical fail, gets the To-do `quality_coaching_due` that clears when he saves a linked coaching note;
 *  - the auditor gets `quality_recheck_due` once the follow-up date of a critical fail has come, until a re-check
 *    audit of that agent is saved (a state-derived bell, swept with the others).
 * Bell text carries the score and band only, never a comment, never a phone number. A bell never blocks the work: a
 * failure is logged and the audit is still saved.
 */
@Injectable()
export class QualityBellsService implements OnModuleInit {
  private readonly logger = new Logger(QualityBellsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: AttendanceClock,
    private readonly notifications: NotificationService,
    private readonly sources: NotificationSourcesService,
  ) {}

  onModuleInit(): void {
    this.sources.registerRequestSource('quality re-check reminders', (now) => this.syncRecheckDue(now));
  }

  private async safely(label: string, run: () => Promise<unknown>): Promise<void> {
    try {
      await run();
    } catch (error) {
      this.logger.warn(`Quality bell "${label}" failed: ${(error as Error).message}`);
    }
  }

  private clearInfo(byStaffId: string | null, reason: string): ClearInfo {
    return { byStaffId, reason };
  }

  private firstName(name: string): string {
    return name.split(' ')[0] || name;
  }

  // ------------------------------------------------------------ when an audit is saved (or changed)

  /**
   * Makes the bells match the audit as saved: the agent's (info or critical To-do, never both), the Team Lead's info
   * and, after a critical fail, his coaching To-do. A change that removes the fail clears the To-dos; one that adds a
   * fail turns the info bell into the To-do.
   */
  async onAuditSaved(a: SavedAuditFacts): Promise<void> {
    await this.safely('audit saved', async () => {
      const now = this.clock.now();
      const agent = await this.prisma.staff.findUnique({ where: { id: a.agentId }, select: { id: true, name: true, role: true, status: true, teamLeadId: true } });
      if (!agent) return;
      const criticalFail = a.criticalFails.length > 0;
      const when = istDateTimeLabel(a.callAt);
      const subject = { subjectType: AUDIT_SUBJECT, subjectId: a.id };
      const type = (auditTypeOf(a.auditorRole) ?? 'team_lead') as AuditType;

      // The agent (call agents and field agents; a Team Lead audited by a Manager has no screen for it yet).
      const stored = await this.prisma.callQualityScore.findUnique({ where: { id: a.id }, select: { acknowledgedAt: true } });
      if (AGENT_ROLES.includes(agent.role) && agent.status === 'active') {
        if (criticalFail && stored?.acknowledgedAt) {
          // He already pressed "I have read this" on an earlier version: there is nothing more for him to press.
          await this.notifications.clear({ kind: 'quality_audit_failed', ...subject, recipientStaffId: agent.id }, this.clearInfo(null, 'acknowledged'), now);
        } else if (criticalFail) {
          await this.notifications.open(
            { recipientStaffId: agent.id, kind: 'quality_audit_failed', title: `Your call on ${when} was reviewed: FAIL. Please read it and talk to your Team Lead.`, body: `Reviewed by ${a.auditorName} (${AUDIT_TYPE_LABELS[type]}).`, link: notificationLink(agent.role, 'quality_audit_failed', { id: a.id }), ...subject },
            now,
          );
          await this.notifications.clear({ kind: 'quality_audit_shared', ...subject, recipientStaffId: agent.id }, this.clearInfo(null, 'superseded'), now);
        } else {
          const band = BAND_WORDS[bandOf(a.score, false)];
          await this.notifications.open(
            { recipientStaffId: agent.id, kind: 'quality_audit_shared', title: `Your call on ${when} was reviewed: ${a.score} / 100 · ${band}.`, body: `Reviewed by ${a.auditorName} (${AUDIT_TYPE_LABELS[type]}).`, link: notificationLink(agent.role, 'quality_audit_shared', { id: a.id }), once: true, ...subject },
            now,
          );
          await this.notifications.clear({ kind: 'quality_audit_failed', ...subject, recipientStaffId: agent.id }, this.clearInfo(null, 'no_longer_failed'), now);
        }
      }

      // His Team Lead: told about an audit someone else wrote; coaches after a critical fail.
      const lead = agent.teamLeadId ? await this.prisma.staff.findUnique({ where: { id: agent.teamLeadId }, select: { id: true, role: true, status: true } }) : null;
      if (lead && lead.role === 'team_lead' && lead.status === 'active') {
        if (lead.id !== a.auditorId) {
          const band = criticalFail ? 'FAIL' : `${a.score} / 100 · ${BAND_WORDS[bandOf(a.score, false)]}`;
          await this.notifications.open(
            { recipientStaffId: lead.id, kind: 'quality_agent_audited', title: `${this.firstName(agent.name)}'s call on ${when} was audited by ${a.auditorName} (${AUDIT_TYPE_LABELS[type]}): ${band}.`, link: notificationLink('team_lead', 'quality_agent_audited', { staffId: agent.id }), once: true, ...subject },
            now,
          );
        }
        if (criticalFail) {
          const failed = a.criticalFails.map((key) => CRITICAL_ITEMS.find((c) => c.key === key)?.label ?? key).join('; ');
          await this.notifications.open(
            { recipientStaffId: lead.id, kind: 'quality_coaching_due', title: `Coach ${this.firstName(agent.name)} on his failed call (${a.callCode}) within ${QUALITY_COACHING_WORKING_DAYS} working days.`, body: `Failed: ${failed}. Talk to him, then write down what you agreed in his notes.`, link: notificationLink('team_lead', 'quality_coaching_due', { staffId: agent.id }), ...subject },
            now,
          );
        } else {
          await this.notifications.clear({ kind: 'quality_coaching_due', ...subject }, this.clearInfo(null, 'no_longer_failed'), now);
        }
      }
    });
  }

  // ------------------------------------------------------------ when the agent opens or acknowledges

  /** He opened the review: the info bell has done its work. */
  async onOpened(agentId: string, auditId: string): Promise<void> {
    await this.onReviewOpened(agentId, auditId);
    await this.safely('opened', () => this.notifications.clear({ kind: 'quality_audit_shared', subjectType: AUDIT_SUBJECT, subjectId: auditId, recipientStaffId: agentId }, this.clearInfo(agentId, 'seen'), this.clock.now()));
  }

  /** He opened "My quality": the Monday and monthly summary bells have done their work. */
  async onSummariesOpened(staffId: string): Promise<void> {
    await this.safely('summaries opened', async () => {
      const now = this.clock.now();
      const open = await this.prisma.notification.findMany({
        where: { recipientStaffId: staffId, clearedAt: null, kind: { in: ['quality_weekly_summary', 'quality_monthly_summary'] } },
        select: { kind: true, subjectType: true, subjectId: true },
      });
      for (const row of open) {
        await this.notifications.clear({ kind: row.kind as 'quality_weekly_summary' | 'quality_monthly_summary', subjectType: row.subjectType, subjectId: row.subjectId, recipientStaffId: staffId }, this.clearInfo(staffId, 'seen'), now);
      }
    });
  }

  /** "I have read this": the critical To-do is done (the info bell too, if it is still there). */
  async onAcknowledged(agentId: string, auditId: string): Promise<void> {
    await this.safely('acknowledged', async () => {
      const now = this.clock.now();
      await this.notifications.clear({ kind: 'quality_audit_failed', subjectType: AUDIT_SUBJECT, subjectId: auditId, recipientStaffId: agentId }, this.clearInfo(agentId, 'acknowledged'), now);
      await this.notifications.clear({ kind: 'quality_audit_shared', subjectType: AUDIT_SUBJECT, subjectId: auditId, recipientStaffId: agentId }, this.clearInfo(agentId, 'seen'), now);
    });
  }

  // ------------------------------------------------------------ the audit's chat

  /**
   * Someone posted in an audit's chat: every other participant (the agent, his Team Lead, the auditors of the call and
   * anyone who already posted there) has ONE open bell for the audit. The bell never carries the message.
   */
  async onThreadMessage(a: { auditId: string; callRecordId: string; agentId: string; authorId: string }): Promise<void> {
    await this.safely('thread message', async () => {
      const now = this.clock.now();
      const agent = await this.prisma.staff.findUnique({ where: { id: a.agentId }, select: { id: true, name: true, teamLeadId: true } });
      if (!agent) return;
      const [auditors, posters] = await Promise.all([
        this.prisma.callQualityScore.findMany({ where: { callRecordId: a.callRecordId }, select: { scoredByStaffId: true } }),
        this.prisma.callQualityAuditMessage.findMany({ where: { callQualityScoreId: a.auditId }, select: { authorStaffId: true }, distinct: ['authorStaffId'] }),
      ]);
      const ids = new Set<string>([agent.id, ...(agent.teamLeadId ? [agent.teamLeadId] : []), ...auditors.map((r) => r.scoredByStaffId), ...posters.map((r) => r.authorStaffId)]);
      ids.delete(a.authorId);
      const people = await this.prisma.staff.findMany({ where: { id: { in: [...ids] }, status: 'active' }, select: { id: true, role: true } });
      for (const person of people) {
        const mine = person.id === agent.id;
        await this.notifications.open(
          {
            recipientStaffId: person.id,
            kind: 'quality_audit_message',
            title: mine ? 'New message on your call review' : `New message on a call review of ${this.firstName(agent.name)}`,
            link: mine ? ownAuditLink(person.role, 'quality_audit_message', a.auditId) : notificationLink(person.role, 'quality_audit_message', { id: a.auditId }),
            subjectType: AUDIT_SUBJECT,
            subjectId: a.auditId,
          },
          now,
        );
      }
    });
  }

  /** He opened the audit's chat: his message bell has done its work. */
  async onThreadOpened(staffId: string, auditId: string): Promise<void> {
    await this.safely('thread opened', () => this.notifications.clear({ kind: 'quality_audit_message', subjectType: AUDIT_SUBJECT, subjectId: auditId, recipientStaffId: staffId }, this.clearInfo(staffId, 'seen'), this.clock.now()));
  }

  // ------------------------------------------------------------ the three-way review

  /**
   * The agent asked for a review of an audit: the person who decides has the To-do "Decide the review"; his Team Lead
   * and the audit's author (when they are not the decider) are told. The text carries no reason.
   */
  async onReviewRequested(a: { reviewId: string; auditId: string; agentId: string; deciderId: string; teamLeadId: string | null; authorId: string; callAt: Date }): Promise<void> {
    await this.safely('review requested', async () => {
      const now = this.clock.now();
      const subject = { subjectType: AUDIT_SUBJECT, subjectId: a.auditId };
      const [agent, decider] = await Promise.all([
        this.prisma.staff.findUnique({ where: { id: a.agentId }, select: { name: true } }),
        this.prisma.staff.findUnique({ where: { id: a.deciderId }, select: { id: true, role: true, status: true } }),
      ]);
      const who = this.firstName(agent?.name ?? 'An agent');
      const when = istDateTimeLabel(a.callAt);
      if (decider && decider.status === 'active') {
        await this.notifications.open(
          {
            recipientStaffId: decider.id,
            kind: 'quality_review_requested',
            title: `${who} asked for a review of his call audit (${when}). Please decide it.`,
            body: 'Read his reason, talk to him and the Team Lead, then keep the score or change it.',
            link: notificationLink(decider.role, 'quality_review_requested', { id: a.reviewId }),
            ...subject,
          },
          now,
        );
      }
      const told = new Set<string>([a.deciderId]);
      for (const id of [a.teamLeadId, a.authorId]) {
        if (!id || told.has(id)) continue;
        told.add(id);
        const person = await this.prisma.staff.findUnique({ where: { id }, select: { id: true, role: true, status: true } });
        if (!person || person.status !== 'active') continue;
        await this.notifications.open(
          {
            recipientStaffId: person.id,
            kind: 'quality_review_opened',
            title: `${who} asked for a review of his call audit (${when}).`,
            link: notificationLink(person.role, 'quality_review_opened', { id: a.reviewId }),
            ...subject,
          },
          now,
        );
      }
    });
  }

  /**
   * The review has an answer (`final` false = the Team Lead may still ask the Manager). The decider's To-do and every
   * reminder are done; the agent, his Team Lead, the audit's author, the decider and the Manager hear the result (info).
   */
  async onReviewDecided(a: { reviewId: string; auditId: string; agentId: string; teamLeadId: string | null; authorId: string; deciderId: string; managerId: string | null; outcome: 'kept' | 'changed'; score: number; final: boolean; byId: string }): Promise<void> {
    await this.safely('review decided', async () => {
      const now = this.clock.now();
      const subject = { subjectType: AUDIT_SUBJECT, subjectId: a.auditId };
      for (const kind of ['quality_review_requested', 'quality_review_waiting', 'quality_review_tiebreak'] as const) {
        await this.notifications.clear({ kind, ...subject }, this.clearInfo(a.byId, 'review_decided'), now);
      }
      const word = a.outcome === 'kept' ? 'kept' : 'changed';
      const ids = [a.agentId, a.teamLeadId, a.authorId, a.deciderId, a.managerId].filter((id): id is string => Boolean(id) && id !== a.byId);
      const staff = await this.prisma.staff.findMany({ where: { id: { in: [...new Set(ids)] }, status: 'active' }, select: { id: true, name: true, role: true } });
      const agent = await this.prisma.staff.findUnique({ where: { id: a.agentId }, select: { name: true } });
      for (const person of staff) {
        const mine = person.id === a.agentId;
        await this.notifications.open(
          {
            recipientStaffId: person.id,
            kind: 'quality_review_decided',
            title: mine
              ? `Your review was decided: the score was ${word}, ${a.score} / 100.${a.final ? '' : ' Your Team Lead may still ask the Manager.'}`
              : `Review of ${this.firstName(agent?.name ?? 'an agent')}'s call audit decided: score ${word}, ${a.score} / 100${a.final ? '' : ' (the Team Lead may still ask the Manager)'}.`,
            link: mine ? ownAuditLink(person.role, 'quality_review_decided', a.auditId) : notificationLink(person.role, 'quality_review_decided', { id: a.reviewId }),
            ...subject,
          },
          now,
        );
      }
    });
  }

  /** The Team Lead did not agree and sent the review up: the Manager (or the CEO) has the To-do; the decider is told. */
  async onReviewEscalated(a: { reviewId: string; auditId: string; agentId: string; tieBreakerId: string; deciderId: string; byId: string }): Promise<void> {
    await this.safely('review escalated', async () => {
      const now = this.clock.now();
      const subject = { subjectType: AUDIT_SUBJECT, subjectId: a.auditId };
      const [agent, tie, decider] = await Promise.all([
        this.prisma.staff.findUnique({ where: { id: a.agentId }, select: { name: true } }),
        this.prisma.staff.findUnique({ where: { id: a.tieBreakerId }, select: { id: true, role: true, status: true } }),
        this.prisma.staff.findUnique({ where: { id: a.deciderId }, select: { id: true, role: true, status: true } }),
      ]);
      const who = this.firstName(agent?.name ?? 'An agent');
      if (tie && tie.status === 'active') {
        await this.notifications.open(
          { recipientStaffId: tie.id, kind: 'quality_review_tiebreak', title: `The Team Lead and the reviewer disagree on ${who}'s call audit. Please decide the review.`, link: notificationLink(tie.role, 'quality_review_tiebreak', { id: a.reviewId }), ...subject },
          now,
        );
      }
      if (decider && decider.status === 'active' && decider.id !== a.byId) {
        await this.notifications.open(
          { recipientStaffId: decider.id, kind: 'quality_review_opened', title: `The Team Lead asked the Manager to look again at ${who}'s call audit.`, link: notificationLink(decider.role, 'quality_review_opened', { id: a.reviewId }), ...subject },
          now,
        );
      }
    });
  }

  /** Someone opened a review (or the agent opened his audit): the info bells about it have done their work. */
  async onReviewOpened(staffId: string, auditId: string): Promise<void> {
    await this.safely('review opened', async () => {
      const now = this.clock.now();
      for (const kind of ['quality_review_opened', 'quality_review_decided'] as const) {
        await this.notifications.clear({ kind, subjectType: AUDIT_SUBJECT, subjectId: auditId, recipientStaffId: staffId }, this.clearInfo(staffId, 'seen'), now);
      }
    });
  }

  // ------------------------------------------------------------ the coaching step

  /** The Team Lead saved a coaching note linked to the audit: the "Coach the agent" To-do is done. */
  async onCoachingNote(teamLeadId: string, auditId: string): Promise<void> {
    await this.safely('coaching note', () => this.notifications.clear({ kind: 'quality_coaching_due', subjectType: AUDIT_SUBJECT, subjectId: auditId }, this.clearInfo(teamLeadId, 'coaching_note_saved'), this.clock.now()));
  }

  // ------------------------------------------------------------ the re-check reminder

  /**
   * Swept with the other bells: for every recent critical fail whose follow-up date has come (no date: 7 days after the
   * audit), the auditor who wrote it has the To-do "Audit a re-check" of that agent, until a re-check audit of that
   * agent (`isRecheck`) saved after the fail exists. A fail that was edited into a pass, an agent who left, or an
   * auditor who left (or is no longer a Team Lead or Manager) clears it.
   */
  async syncRecheckDue(now: Date): Promise<{ opened: number; cleared: number }> {
    const since = new Date(now.getTime() - QUALITY_RECHECK_LOOKBACK_DAYS * DAY_MS);
    const failed = await this.prisma.callQualityScore.findMany({
      where: { createdAt: { gte: since }, sharedAt: { not: null }, NOT: { criticalFails: { isEmpty: true } }, isRecheck: false },
      select: { id: true, staffId: true, scoredByStaffId: true, followUpOn: true, createdAt: true },
    });
    const drafts: NotificationDraft[] = [];
    if (failed.length) {
      const people = await this.prisma.staff.findMany({ where: { id: { in: [...new Set(failed.flatMap((f) => [f.staffId, f.scoredByStaffId]))] } }, select: { id: true, name: true, role: true, status: true } });
      const byId = new Map(people.map((p) => [p.id, p]));
      const rechecks = await this.prisma.callQualityScore.findMany({ where: { isRecheck: true, staffId: { in: [...new Set(failed.map((f) => f.staffId))] }, createdAt: { gte: since } }, select: { staffId: true, createdAt: true } });
      for (const f of failed) {
        const due = f.followUpOn ?? new Date(f.createdAt.getTime() + QUALITY_RECHECK_DEFAULT_DAYS * DAY_MS);
        if (due.getTime() > now.getTime()) continue;
        if (rechecks.some((r) => r.staffId === f.staffId && r.createdAt.getTime() > f.createdAt.getTime())) continue;
        const agent = byId.get(f.staffId);
        const auditor = byId.get(f.scoredByStaffId);
        if (!agent || agent.status !== 'active' || !AGENT_ROLES.includes(agent.role)) continue;
        if (!auditor || auditor.status !== 'active' || !['team_lead', 'manager'].includes(auditor.role)) continue;
        drafts.push({
          recipientStaffId: auditor.id,
          kind: 'quality_recheck_due',
          title: `Audit one more call of ${this.firstName(agent.name)}: the follow-up after his critical fail is due.`,
          body: 'Pick a different call from the list, and mark it as a re-check.',
          link: notificationLink(auditor.role, 'quality_recheck_due', { staffId: agent.id }),
          subjectType: AUDIT_SUBJECT,
          subjectId: f.id,
        });
      }
    }
    return this.notifications.reconcileKind('quality_recheck_due', drafts, () => this.clearInfo(null, 'recheck_done_or_not_needed'), now);
  }
}
