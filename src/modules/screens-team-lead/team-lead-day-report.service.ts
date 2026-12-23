import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AttendanceClock } from '../attendance/attendance-clock';
import { istDayKey, istStartOfDay } from '../ceo-portal/ceo-common';
import { NotificationService } from '../notification/notification.service';
import { notificationLink } from '../notification/notification.constants';
import { ReportingScopeService } from '../staff/reporting-scope.service';
import { ScorecardService } from '../target/scorecard.service';
import { Actor, TeamLeadScreensService } from './team-lead-screens.service';
import { TeamLeadTodayService } from './team-lead-today.service';

/** The three boxes of the note. */
export const DAY_NOTE_FIELDS = ['wentWell', 'stuck', 'needFromManager'] as const;
export type DayNoteField = (typeof DAY_NOTE_FIELDS)[number];
export const DAY_NOTE_MAX_LENGTH = 500;
/** The note is due before the 6:30 PM logout (IST); one sent later is kept and marked late. */
export const DAY_NOTE_DUE_MINUTES = 18 * 60 + 30;
const DAY_MS = 24 * 3600 * 1000;

/**
 * The Team Lead's Day report and end-of-day note to the Manager (Team Lead redesign, owner 21 Dec 2026).
 *
 * The page: today's numbers per agent in scorecard words (the scorecard's own counting, `ScorecardService.callDayBoard`),
 * what is still open at close (from the Today board), tomorrow (interviews booked, who is on leave) and the note:
 * three short boxes (went well / stuck / need from you). One note per Team Lead per IST day, changed freely until it
 * is sent, then fixed. Sending rings the Manager's bell (no text in the bell) and the Manager reads it on the team
 * page (MG-TL). The words are free text: the audit log gets the date, the field names and lengths only, never the
 * words. No money anywhere: counts and points only.
 */
@Injectable()
export class TeamLeadDayReportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: AttendanceClock,
    private readonly screens: TeamLeadScreensService,
    private readonly today: TeamLeadTodayService,
    private readonly scorecards: ScorecardService,
    private readonly scope: ReportingScopeService,
    private readonly notifications: NotificationService,
    private readonly audit: AuditService,
  ) {}

  private dateOf(day: string): Date {
    return new Date(`${day}T00:00:00.000Z`);
  }

  private noteView(row: { wentWell: string; stuck: string; needFromManager: string; sentAt: Date | null; sentLate: boolean; updatedAt: Date } | null) {
    if (!row) return null;
    return { wentWell: row.wentWell, stuck: row.stuck, needFromManager: row.needFromManager, sent: Boolean(row.sentAt), sentAt: row.sentAt?.toISOString() ?? null, sentLate: row.sentLate, savedAt: row.updatedAt.toISOString() };
  }

  /** GET /team-lead/day-report: the day so far and today's note. */
  async get(actor: Actor) {
    const team = await this.screens.members(actor);
    const now = this.clock.now();
    const day = istDayKey(now);
    const tracked = team.filter((m) => !m.isOwnerAccount);
    const callAgents = tracked.filter((m) => m.role === 'call_agent');
    const ids = team.map((m) => m.id);
    const tomorrowStart = new Date(istStartOfDay(day).getTime() + DAY_MS);
    const tomorrowDate = this.dateOf(istDayKey(tomorrowStart));
    const [board, dayBoard, row, chain, interviewsTomorrow, leaveTomorrow] = await Promise.all([
      this.today.board(actor),
      this.scorecards.callDayBoard(callAgents.map((m) => m.id), { now }),
      this.prisma.teamLeadDayReport.findUnique({ where: { staffId_date: { staffId: actor.id, date: this.dateOf(day) } } }),
      this.scope.chainOf(actor.id),
      this.prisma.interview.count({
        where: { slotStartsAt: { gte: tomorrowStart, lt: new Date(tomorrowStart.getTime() + DAY_MS) }, status: { notIn: ['cancelled', 'declined', 'rescheduled'] }, OR: [{ proposedByStaffId: { in: [...ids, actor.id] } }, { business: { accountAgentId: { in: [...ids, actor.id] } } }] },
      }),
      this.prisma.leaveRequest.findMany({ where: { staffId: { in: ids }, status: 'approved', fromDate: { lte: tomorrowDate }, toDate: { gte: tomorrowDate } }, select: { staffId: true, half: true } }),
    ]);
    const agents = callAgents.map((m) => {
      const d = dayBoard.days.get(m.id);
      const floor = board.floor.find((c) => c.staff.id === m.id);
      const holding = floor && floor.kind === 'call_agent' ? floor.holding : null;
      return {
        staff: { id: m.id, code: m.code, name: m.name, role: m.role },
        jobSeekersOnboarded: d?.jobSeekersOnboarded ?? 0,
        jobSeekerPayments: d?.jobSeekerPayments ?? 0,
        businessOnboarded: d?.businessOnboarded ?? 0,
        businessPayments: d?.businessPayments ?? 0,
        interviewsHeld: d?.interviewsHeld ?? 0,
        chatsIn5Percent: d?.chatsIn5Percent ?? null,
        missedCallsIn30Percent: d?.missedCallsIn30Percent ?? null,
        missedPeopleReached: d?.missedPeopleReached ?? 0,
        missedPeopleTotal: d?.missedPeopleTotal ?? 0,
        recordsCompletePercent: d?.recordsCompletePercent ?? null,
        stillOpen: { chatsWaiting: holding?.chatsWaiting ?? 0, missedCalls: holding?.missedCalls ?? 0, noOutcome: holding?.noOutcome ?? 0 },
      };
    });
    const fieldAgents = board.floor.filter((c) => c.kind === 'field_agent').map((c) => ({ staff: c.staff, ...(c.kind === 'field_agent' ? c.today : {}) }));
    const minutesNow = Math.floor((now.getTime() - istStartOfDay(day).getTime()) / 60_000);
    return {
      date: day,
      asOf: now.toISOString(),
      teamName: board.teamName,
      manager: chain.manager ? { id: chain.manager.id, name: chain.manager.name } : null,
      agents,
      fieldAgents,
      stillOpen: {
        chatsWaiting: board.counts.chatsWaiting,
        chatsWithNobody: board.counts.chatsWithNobody,
        missedCalls: board.counts.missedCallsWaiting,
        missedCallsWithNobody: board.counts.missedCallsWithNobody,
        noOutcome: agents.reduce((sum, a) => sum + a.stillOpen.noOutcome, 0),
      },
      week: board.week,
      tomorrow: {
        date: istDayKey(tomorrowStart),
        interviewsBooked: interviewsTomorrow,
        onLeave: [...new Set(leaveTomorrow.map((l) => l.staffId))].map((id) => ({ id, name: team.find((m) => m.id === id)?.name ?? '', halfDay: leaveTomorrow.filter((l) => l.staffId === id).every((l) => Boolean(l.half)) })),
      },
      note: this.noteView(row),
      noteRules: { maxLength: DAY_NOTE_MAX_LENGTH, dueBy: '18:30', pastDue: minutesNow >= DAY_NOTE_DUE_MINUTES },
    };
  }

  private textOf(body: Record<string, unknown>, field: DayNoteField): string {
    const raw = body[field];
    if (raw === undefined || raw === null) return '';
    if (typeof raw !== 'string') throw new BadRequestException(`${field} must be text`);
    const text = raw.trim();
    if (text.length > DAY_NOTE_MAX_LENGTH) throw new BadRequestException(`Keep each box to ${DAY_NOTE_MAX_LENGTH} characters`);
    // A note is about the day, not about a customer: no phone number goes in it.
    if (/(?<!\d)(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}(?!\d)/.test(text)) throw new BadRequestException('Do not put a phone number in the note');
    return text;
  }

  /**
   * POST /team-lead/day-report `{ wentWell, stuck, needFromManager, send? }`: saves today's note; with `send: true`
   * it goes to the Manager and can no longer be changed.
   */
  async save(actor: Actor, body: Record<string, unknown>) {
    this.screens.assertTeamLead(actor);
    const now = this.clock.now();
    const day = istDayKey(now);
    const date = this.dateOf(day);
    const texts = { wentWell: this.textOf(body, 'wentWell'), stuck: this.textOf(body, 'stuck'), needFromManager: this.textOf(body, 'needFromManager') };
    const send = body.send === true;
    const existing = await this.prisma.teamLeadDayReport.findUnique({ where: { staffId_date: { staffId: actor.id, date } } });
    if (existing?.sentAt) throw new ConflictException({ message: 'Today’s note is already sent. It cannot be changed.', reason: 'ALREADY_SENT' });
    const chain = send ? await this.scope.chainOf(actor.id) : null;
    if (send) {
      if (!DAY_NOTE_FIELDS.some((f) => texts[f])) throw new BadRequestException('Write at least one line before you send');
      if (!chain?.manager) throw new ConflictException({ message: 'You have no Manager above you to send the note to. The CEO sets who you report to.', reason: 'NO_MANAGER' });
    }
    const minutesNow = Math.floor((now.getTime() - istStartOfDay(day).getTime()) / 60_000);
    const counts = send ? await this.snapshot(actor) : null;
    const lead = await this.prisma.staff.findUniqueOrThrow({ where: { id: actor.id }, select: { code: true, name: true } });
    let saved;
    if (existing) {
      // Only a note not sent yet changes: two sends at once cannot both go through.
      const changed = await this.prisma.teamLeadDayReport.updateMany({
        where: { id: existing.id, sentAt: null },
        data: {
          wentWell: texts.wentWell,
          stuck: texts.stuck,
          needFromManager: texts.needFromManager,
          // `undefined` leaves a column as it is (a save that is not a send).
          sentAt: send ? now : undefined,
          sentToStaffId: send ? chain!.manager!.id : undefined,
          sentLate: send ? minutesNow >= DAY_NOTE_DUE_MINUTES : undefined,
          counts: counts ?? undefined,
        },
      });
      if (changed.count === 0) throw new ConflictException({ message: 'Today’s note is already sent. It cannot be changed.', reason: 'ALREADY_SENT' });
      saved = await this.prisma.teamLeadDayReport.findUniqueOrThrow({ where: { id: existing.id } });
    } else {
      saved = await this.prisma.teamLeadDayReport.create({
        data: {
          staffId: actor.id,
          date,
          wentWell: texts.wentWell,
          stuck: texts.stuck,
          needFromManager: texts.needFromManager,
          sentAt: send ? now : null,
          sentToStaffId: send ? chain!.manager!.id : null,
          sentLate: send ? minutesNow >= DAY_NOTE_DUE_MINUTES : false,
          counts: counts ?? undefined,
        },
      });
    }
    // Never the words: which boxes are filled and how long each is.
    await this.audit.log({
      actorId: actor.id,
      action: send ? 'team_lead.day_note_sent' : 'team_lead.day_note_saved',
      entityType: 'team_lead_day_report',
      entityCode: `${lead.code} ${day}`,
      after: { date: day, lengths: { wentWell: texts.wentWell.length, stuck: texts.stuck.length, needFromManager: texts.needFromManager.length }, sentToStaffId: send ? chain!.manager!.id : null, sentLate: saved.sentLate },
      changedFields: DAY_NOTE_FIELDS.filter((f) => (existing ? existing[f] !== texts[f] : Boolean(texts[f]))),
    });
    if (send && chain?.manager) {
      await this.notifications
        .open(
          {
            recipientStaffId: chain.manager.id,
            kind: 'team_lead_day_note',
            title: `${lead.name} sent the day note`,
            body: 'Went well, stuck, and what is needed from you. Open the team page to read it.',
            link: notificationLink('manager', 'team_lead_day_note', { id: actor.id }),
            subjectType: 'team_lead_day_report',
            subjectId: saved.id,
            once: true,
          },
          now,
        )
        .catch(() => null);
    }
    return { date: day, note: this.noteView(saved) };
  }

  /** The day's numbers kept with a sent note: counts and points only. */
  private async snapshot(actor: Actor) {
    const view = await this.get(actor);
    const sum = (pick: (a: (typeof view.agents)[number]) => number) => view.agents.reduce((total, a) => total + pick(a), 0);
    return {
      callAgents: view.agents.length,
      jobSeekersOnboarded: sum((a) => a.jobSeekersOnboarded),
      jobSeekerPayments: sum((a) => a.jobSeekerPayments),
      businessOnboarded: sum((a) => a.businessOnboarded),
      businessPayments: sum((a) => a.businessPayments),
      interviewsHeld: sum((a) => a.interviewsHeld),
      chatsWaiting: view.stillOpen.chatsWaiting,
      missedCalls: view.stillOpen.missedCalls,
      noOutcome: view.stillOpen.noOutcome,
      weekPoints: view.week.points,
      weekPointsTarget: view.week.pointsTarget,
    };
  }
}
