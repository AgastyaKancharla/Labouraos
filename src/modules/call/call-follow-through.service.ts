import { Injectable, Logger, Optional } from '@nestjs/common';
import { CallRecord, Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { LiveEventsService } from '../../common/live/live-events.service';
import { PricingService } from '../pricing/pricing.service';
import { MessagingService } from '../message/messaging.service';
import { ReviewFlagService } from '../review-flag/review-flag.service';
import { FINAL_CALL_STATUSES } from './call-status';
import { nextDayRetryAt, nextRetryAt } from './call-retry-time';
import { CALL_TASK_KIND_SIGNUP_HELP } from '../../common/customer-auth/customer-app.constants';
import { NO_ANSWER_OUTCOMES } from './call-outcomes';
import { isMatchmakerChaseKind } from '../follow-up/follow-up.constants';
import { messagesBlocked } from './contact-block';
import { decryptDialledNumber } from '../whatsapp-inbox/dialled-number';
import { mobileLookupValues } from '../../common/phone/indian-mobile';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';

/** Purposes whose call belongs to a follow-up task (retried the next day, Team Lead told after 3). */
const FOLLOW_UP_PURPOSES = ['follow_up', 'check_in', 'refund_check', 'exit_call'];
export const FOLLOW_UP_UNANSWERED_LIMIT = 3;
/**
 * 21 Nov fixes: every kind of retry stops after this many unanswered tries in a
 * row (callbacks, missed calls called back, automatic retries) and the Team
 * Lead is told — the follow-up pattern, for all.
 */
export const RETRY_UNANSWERED_LIMIT = 3;
export const NO_ANSWER_WHATSAPP_TEMPLATE = 'call_attempt_notice';

/** A call to a number with no record closes only missed calls from the last 14 days. */
const MISSED_CALL_LOOKBACK_MS = 14 * 24 * 60 * 60 * 1000;
const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function istDayStart(at: Date): Date {
  const ist = at.getTime() + IST_OFFSET_MS;
  return new Date(Math.floor(ist / DAY_MS) * DAY_MS - IST_OFFSET_MS);
}

/**
 * What the system does after the calling company reports on a call, so the
 * agent never types it (Master Guide, "What happens when things don't go to
 * plan"):
 * - tells the agent's open screens straight away (live channel);
 * - an answered call closes the person's open callback/retry tasks;
 * - an unanswered call: a WhatsApp goes out to a job seeker (once a day), and
 *   a retry is put on the agent's list; a follow-up call is moved to the next
 *   day instead, and after 3 unanswered tries the Team Lead is told.
 *
 * Runs only when a webhook changed the call, so a repeated webhook is a no-op;
 * the retry is also unique per call.
 */
@Injectable()
export class CallFollowThroughService {
  private readonly logger = new Logger(CallFollowThroughService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly messaging: MessagingService,
    private readonly reviewFlags: ReviewFlagService,
    private readonly live: LiveEventsService,
    // 23 Dec 2026: switch reach_rule; optional only for specs built by hand (absent = the old behaviour).
    @Optional() private readonly switches?: RuntimeSwitchService,
  ) {}

  async onStatusChanged(before: { answered: boolean } | null, call: CallRecord): Promise<void> {
    const final = (FINAL_CALL_STATUSES as readonly string[]).includes(call.providerStatus);
    if (call.staffId) {
      this.live.publish(call.staffId, 'call_status', {
        callRecordId: call.id,
        status: call.providerStatus,
        answered: call.answered,
        final,
      });
    }
    if (!call.subjectType || !call.subjectId) {
      // A call to a number with no record (dial pad, "Call again" on a missed row) still closes
      // that number's open missed calls; nothing else here applies without a record.
      if (final && call.direction === 'outbound' && call.staffId && call.dialledPhoneEncrypted) {
        try {
          await this.closeCalledBackMissedCallsByNumber(call);
        } catch (err) {
          this.logger.error(`Missed-call close (no record) failed for call ${call.id}: ${(err as Error).message}`);
        }
      }
      return;
    }
    if (call.answered && !before?.answered) {
      await this.closeOpenTasks(call);
    }
    if (final && call.direction === 'outbound' && call.staffId) {
      try {
        await this.closeCalledBackMissedCalls(call);
      } catch (err) {
        this.logger.error(`Missed-call close failed for call ${call.id}: ${(err as Error).message}`);
      }
    }
    if (final && !call.answered && call.direction === 'outbound' && call.staffId) {
      try {
        await this.onNoAnswer(call);
      } catch (err) {
        // The call status itself is already saved; never fail the webhook over a follow-up.
        this.logger.error(`No-answer follow-through failed for call ${call.id}: ${(err as Error).message}`);
      }
    }
  }

  /**
   * The agent said "busy" or "switched off" on a call the phone system saw as
   * answered (a network message picked up): the retry rules apply as for no
   * answer. Never a contact attempt or a hit: those come only from the phone
   * system.
   */
  async onAgentNoAnswer(call: CallRecord): Promise<void> {
    if (!call.subjectType || !call.subjectId || !call.staffId || call.direction !== 'outbound') return;
    await this.onNoAnswer(call);
  }

  /**
   * The agent called the person back (answered or not): his open missed calls
   * are done — the first try is recorded (target: within 30 minutes) and an
   * unanswered one carries on as an ordinary retry, with the 3-try limit.
   * With the switch reach_rule on, only an ANSWERED call closes them (closeMissedCalls).
   */
  private async closeCalledBackMissedCalls(call: CallRecord): Promise<void> {
    const phone = await this.subjectPhone(call.subjectType!, call.subjectId!);
    const digits = phone ? phone.replace(/\D/g, '').slice(-10) : '';
    const or: Prisma.CallbackTaskWhereInput[] = [];
    if (call.subjectType === 'job_seeker') or.push({ jobSeekerId: call.subjectId! });
    if (digits.length === 10) or.push({ phone: { endsWith: digits } });
    await this.closeMissedCalls(call, or);
  }

  /**
   * A call back to a number with no record: the sealed number kept on the call
   * is opened and matched exactly (every spelling of it) against the open
   * missed calls, last 14 days only. A call with no sealed number (kept
   * 90 days, then cleared) or one that cannot be opened closes nothing: the
   * last 4 digits alone are never enough to close a missed call.
   */
  private async closeCalledBackMissedCallsByNumber(call: CallRecord): Promise<void> {
    let number: string;
    try {
      number = decryptDialledNumber(call.dialledPhoneEncrypted!);
    } catch {
      return;
    }
    const values = mobileLookupValues(number);
    if (!values.length) return;
    const at = call.startedAt ?? call.createdAt;
    await this.closeMissedCalls(call, [{ phone: { in: values } }], new Date(at.getTime() - MISSED_CALL_LOOKBACK_MS));
  }

  private async closeMissedCalls(call: CallRecord, or: Prisma.CallbackTaskWhereInput[], notBefore?: Date): Promise<void> {
    const at = call.startedAt ?? call.createdAt;
    const ended = call.endedAt ?? at;
    const created = notBefore ? { gte: notBefore, lte: at } : { lte: at };
    await this.prisma.callbackTask.updateMany({
      where: { status: { in: ['pending', 'assigned'] }, createdAt: created, firstAttemptAt: null, OR: or },
      data: { firstAttemptAt: at },
    });
    // Switch reach_rule (owner, 23 Dec 2026): a missed call is done only when we REACHED the person. An unanswered try still
    // stamped the first-try time above (scorecard metric 8, "called back within 30 minutes", reads it) but closes nothing.
    // "Busy" and "switched off" said by the agent on a call the phone system saw as answered are not reached either.
    if (this.switches && (await this.switches.isOn('reach_rule'))) {
      const reached = call.answered && !(call.agentOutcome && NO_ANSWER_OUTCOMES.includes(call.agentOutcome));
      if (!reached) return;
      await this.prisma.callbackTask.updateMany({
        where: { status: { in: ['pending', 'assigned'] }, createdAt: created, OR: or },
        data: { status: 'completed', completedAt: ended, closedReason: 'reached_call' },
      });
      return;
    }
    await this.prisma.callbackTask.updateMany({
      where: { status: { in: ['pending', 'assigned'] }, createdAt: created, OR: or },
      data: { status: 'completed', completedAt: ended },
    });
  }

  private async subjectPhone(subjectType: string, subjectId: string): Promise<string | null> {
    if (subjectType === 'job_seeker') return (await this.prisma.jobSeeker.findUnique({ where: { id: subjectId }, select: { phone: true } }))?.phone ?? null;
    if (subjectType === 'business') return (await this.prisma.business.findUnique({ where: { id: subjectId }, select: { phone: true } }))?.phone ?? null;
    if (subjectType === 'referral') return (await this.prisma.referral.findUnique({ where: { id: subjectId }, select: { phone: true } }))?.phone ?? null;
    return null;
  }

  /** The person was reached: every open callback or retry for them is done. */
  private async closeOpenTasks(call: CallRecord): Promise<void> {
    await this.prisma.callTask.updateMany({
      where: {
        subjectType: call.subjectType!,
        subjectId: call.subjectId!,
        status: 'open',
        OR: [{ sourceCallRecordId: null }, { sourceCallRecordId: { not: call.id } }],
      },
      data: { status: 'done', doneAt: call.answeredAt ?? new Date(), doneCallRecordId: call.id },
    });
  }

  private async onNoAnswer(call: CallRecord): Promise<void> {
    const missedAt = call.endedAt ?? call.startedAt ?? call.createdAt;
    // An app sign-up help call has its own tries (3 over 3 working days, signup-tracker):
    // no automatic retry and no no-answer WhatsApp on top of them.
    if (await this.isSignupHelpCall(call)) return;
    // Wrong number or do not call: no retry and no message, ever (until lifted).
    if (await messagesBlocked(this.prisma, { subjectType: call.subjectType!, subjectId: call.subjectId! })) return;
    if (call.subjectType === 'job_seeker') {
      await this.sendWhatsAppOncePerDay(call.subjectId!, missedAt);
    }
    if (call.purpose && FOLLOW_UP_PURPOSES.includes(call.purpose) && call.relatedType === 'follow_up_task' && call.relatedId) {
      await this.rescheduleFollowUp(call, missedAt);
      return;
    }
    await this.scheduleRetry(call, missedAt);
  }

  private async isSignupHelpCall(call: CallRecord): Promise<boolean> {
    const task = await this.prisma.callTask.findFirst({
      where: {
        staffId: call.staffId!,
        subjectType: call.subjectType!,
        subjectId: call.subjectId!,
        kind: CALL_TASK_KIND_SIGNUP_HELP,
        status: 'open',
      },
      select: { id: true },
    });
    return Boolean(task);
  }

  private async sendWhatsAppOncePerDay(jobSeekerId: string, missedAt: Date): Promise<void> {
    const sentToday = await this.prisma.messageLog.findFirst({
      where: {
        subjectType: 'job_seeker',
        subjectId: jobSeekerId,
        template: NO_ANSWER_WHATSAPP_TEMPLATE,
        createdAt: { gte: istDayStart(missedAt) },
        status: { not: 'failed' },
      },
      select: { id: true },
    });
    if (sentToday) return;
    const seeker = await this.prisma.jobSeeker.findUnique({
      where: { id: jobSeekerId },
      select: { name: true, trades: { select: { trade: true, isPrimary: true } } },
    });
    if (!seeker) return;
    const trade = seeker.trades.find((t) => t.isPrimary)?.trade ?? seeker.trades[0]?.trade ?? '';
    // An exception to WhatsApp first (rev 211): "we tried to call you" always goes on WhatsApp and SMS.
    await this.messaging.sendBoth({
      template: NO_ANSWER_WHATSAPP_TEMPLATE,
      subjectType: 'job_seeker',
      subjectId: jobSeekerId,
      // Meta refuses an empty parameter.
      variables: { candidateName: seeker.name, trade: trade || 'suitable' },
    });
  }

  /**
   * Unanswered tries in a row for this person (any agent), newest first, up to
   * the last time he was reached. "Busy" and "switched off" count as no answer.
   */
  async unansweredInARow(subjectType: string, subjectId: string): Promise<number> {
    const calls = await this.prisma.callRecord.findMany({
      where: { subjectType, subjectId, direction: 'outbound', providerStatus: { in: [...FINAL_CALL_STATUSES] } },
      orderBy: { createdAt: 'desc' },
      take: RETRY_UNANSWERED_LIMIT + 5,
      select: { answered: true, agentOutcome: true },
    });
    let count = 0;
    for (const c of calls) {
      const reached = c.answered && !(c.agentOutcome && NO_ANSWER_OUTCOMES.includes(c.agentOutcome));
      if (reached) break;
      count += 1;
    }
    return count;
  }

  /** After 3 unanswered tries: no more retries, open ones cancelled, and the Team Lead told (once). */
  private async stopRetries(call: CallRecord, missedAt: Date, tries: number): Promise<void> {
    await this.prisma.callTask.updateMany({
      where: { subjectType: call.subjectType!, subjectId: call.subjectId!, kind: 'retry', status: 'open' },
      data: { status: 'cancelled', doneAt: missedAt },
    });
    const open = await this.prisma.reviewFlag.findFirst({
      where: { kind: 'calls_unanswered', subjectType: call.subjectType!, subjectId: call.subjectId!, status: 'open' },
      select: { id: true },
    });
    if (open) return;
    await this.reviewFlags.raise({
      kind: 'calls_unanswered',
      subjectType: call.subjectType!,
      subjectId: call.subjectId!,
      raisedForStaffId: call.staffId,
      details: { unansweredCalls: tries, lastCallRecordId: call.id, purpose: call.purpose },
    });
  }

  private async scheduleRetry(call: CallRecord, missedAt: Date): Promise<void> {
    const tries = await this.unansweredInARow(call.subjectType!, call.subjectId!);
    if (tries >= RETRY_UNANSWERED_LIMIT) {
      await this.stopRetries(call, missedAt, tries);
      return;
    }
    // A few hours later, at any time of day (owner decision, 5 Dec 2026: no calling window).
    const dueAt = nextRetryAt(missedAt);
    // 1 Dec (owner): a field agent's in-shop call about a liked job that goes unanswered is
    // retried by the job seeker's own call agent, who tells him about that job.
    const owner = await this.retryOwner(call);
    try {
      await this.prisma.callTask.create({
        data: {
          staffId: owner,
          subjectType: call.subjectType!,
          subjectId: call.subjectId!,
          kind: 'retry',
          dueAt,
          sourceCallRecordId: call.id,
        },
      });
    } catch (err) {
      if ((err as Prisma.PrismaClientKnownRequestError)?.code !== 'P2002') throw err;
    }
    // One open retry per person and agent: older ones are replaced by this one.
    await this.prisma.callTask.updateMany({
      where: {
        staffId: owner,
        subjectType: call.subjectType!,
        subjectId: call.subjectId!,
        kind: 'retry',
        status: 'open',
        sourceCallRecordId: { not: call.id },
      },
      data: { status: 'cancelled', doneAt: missedAt },
    });
  }

  /**
   * Whose list the retry goes on: the caller's, except a field agent's call about a vacancy
   * (the owner liked the candidate in the shop) — that goes to the job seeker's call agent
   * (the one a Team Lead assigned, else the one who registered him), when there is one.
   */
  private async retryOwner(call: CallRecord): Promise<string> {
    if (call.subjectType !== 'job_seeker' || call.purpose !== 'offer' || call.relatedType !== 'vacancy' || !call.subjectId) return call.staffId!;
    const caller = await this.prisma.staff.findUnique({ where: { id: call.staffId! }, select: { role: true } });
    if (caller?.role !== 'field_agent') return call.staffId!;
    const seeker = await this.prisma.jobSeeker.findUnique({
      where: { id: call.subjectId },
      select: {
        assignedStaff: { select: { id: true, role: true, status: true } },
        registeredBy: { select: { id: true, role: true, status: true } },
      },
    });
    for (const agent of [seeker?.assignedStaff, seeker?.registeredBy]) {
      if (agent && agent.role === 'call_agent' && agent.status === 'active') return agent.id;
    }
    return call.staffId!;
  }

  /** Follow-up calls that go unanswered are retried the next day; after 3 tries the Team Lead is told. */
  private async rescheduleFollowUp(call: CallRecord, missedAt: Date): Promise<void> {
    const task = await this.prisma.followUpTask.findUnique({ where: { id: call.relatedId! } });
    if (!task || task.status !== 'pending') return;
    const unanswered = await this.prisma.callRecord.count({
      where: {
        relatedType: 'follow_up_task',
        relatedId: task.id,
        answered: false,
        providerStatus: { in: [...FINAL_CALL_STATUSES] },
      },
    });
    const policy = await this.pricing.current();
    const dueAt = nextDayRetryAt(missedAt, policy.shiftStart);
    // 21 Nov fixes: retries stop after 3 tries — the follow-up is closed as missed
    // (as the follow-up sweep does after the grace days) and the Team Lead is told.
    // A matchmaker chase is never closed as missed: it stays until the result is recorded or the fee is paid (12 Dec 2026).
    if (unanswered >= FOLLOW_UP_UNANSWERED_LIMIT && !isMatchmakerChaseKind(task.kind)) {
      await this.prisma.followUpTask.updateMany({ where: { id: task.id, status: 'pending' }, data: { status: 'missed' } });
    } else {
      await this.prisma.followUpTask.update({ where: { id: task.id }, data: { dueAt } });
    }
    if (unanswered === FOLLOW_UP_UNANSWERED_LIMIT) {
      await this.reviewFlags.raise({
        kind: 'follow_up_unanswered',
        subjectType: task.subjectType,
        subjectId: task.subjectId,
        raisedForStaffId: call.staffId,
        details: { followUpTaskId: task.id, followUpTaskCode: task.code, kind: task.kind, unansweredCalls: unanswered },
      });
    }
  }
}
