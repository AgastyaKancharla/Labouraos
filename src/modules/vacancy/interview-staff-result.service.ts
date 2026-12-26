import { BadRequestException, ForbiddenException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { codedError } from '../../common/http/coded-error';
import { otpChannel } from '../../common/otp/otp.controller';
import { createHash } from 'crypto';
import { interviewStaffResultOtpPurpose } from '../../common/otp/bound-otp-purposes';
import { testModeFields } from '../../common/otp/otp-test-mode';
import { OtpService } from '../../common/otp/otp.service';
import { normaliseIndianMobile, phoneLast4 } from '../../common/phone/indian-mobile';
import { shownNumber } from '../../common/phone/shown-number';
import { PrismaService } from '../../common/prisma/prisma.service';
import { getCalendarPartsInTimezone } from '../../common/time/period-boundary';
import { formatINR } from '../../common/money/money';
import { ConsentClock } from '../consent/consent-clock';
import { MessagingService } from '../message/messaging.service';
import { InterviewService, NOT_SELECTED_REASONS } from './interview.service';
import {
  RESULT_NOTE_MAX_LENGTH,
  RESULT_NOTE_MIN_LENGTH,
  RESULT_SOURCE_AGENT_CALL,
  RESULT_SOURCE_AGENT_OTP,
  STAFF_RESULT_ROLES,
} from './interview-result-source';

const DATE_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;

export type StaffResultDecision = 'selected' | 'not_selected' | 'candidate_no_show';
const DECISIONS: readonly string[] = ['selected', 'not_selected', 'candidate_no_show'];

export interface StaffResultBody {
  decision?: string;
  /** Selected: the monthly salary the owner agreed, in paise (a job salary, not a Laboura fee). */
  salaryPaise?: number;
  /** Selected: YYYY-MM-DD. */
  joiningDate?: string;
  /** Not selected: one of the fixed reasons. */
  reason?: string;
  /** Selected below the legal minimum wage: the owner was told (21 Dec 2026, the vacancy form's tick). */
  ownerToldMinimumWage?: boolean;
  /** Mode A: the code request and the code the owner read out. */
  otpRequestId?: string;
  code?: string;
  channel?: string;
  /** Mode B: the agent's own answered call to the business (default: his latest since the interview ended), and his note. */
  callRecordId?: string;
  note?: string;
}

type Actor = { id: string; role: string };

type InterviewFull = Prisma.InterviewGetPayload<{ include: { business: true; jobSeeker: true; vacancy: { include: { branch: true } } } }>;

/** A short fingerprint of what the owner is told he confirms: the code is bound to it (an edited salary, date or reason breaks it). */
export function resultDetailsHash(body: StaffResultBody): string {
  const parts = body.decision === 'selected'
    ? ['selected', String(body.salaryPaise), String(body.joiningDate)]
    : body.decision === 'not_selected'
      ? ['not_selected', String(body.reason)]
      : [String(body.decision)];
  return createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 16);
}

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name.trim();
}

function istDateKey(instant: Date): string {
  const p = getCalendarPartsInTimezone(instant, 'Asia/Kolkata');
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

function istDayText(dateKey: string): string {
  return new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium' }).format(new Date(`${dateKey}T06:30:00.000Z`));
}

/**
 * Matchmaker console (owner decision 12 Dec 2026): an office agent records the owner's interview result.
 *
 * Mode A (preferred): the owner reads the code out on the call; same proof as the field agent's in-shop flow
 * (a code bound to this interview, `interview_result_confirm_details` says what he is confirming).
 * Mode B (no code): only on the agent's OWN answered call to that business after the slot ended, with a note.
 * A no-show in mode B costs the job seeker a hit and his refund, so it is refused when a field agent marked
 * him arrived or when he said "offered: yes".
 *
 * Call agents see no money: the answer carries no fee, GST or amount, only whether the payment link went out.
 */
@Injectable()
export class InterviewStaffResultService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly interviews: InterviewService,
    private readonly otp: OtpService,
    private readonly messaging: MessagingService,
    private readonly clock: ConsentClock,
  ) {}

  /** Sends the owner his code, with the text saying what he is confirming. */
  async sendOtp(interviewId: string, actor: Actor, body: StaffResultBody) {
    const interview = await this.load(interviewId, actor);
    this.assertAwaiting(interview);
    const decision = this.validate(body);
    // 21 Dec 2026: below the legal minimum needs the owner-told tick before a code is sent.
    await this.interviews.assertSelectedSalaryAllowed(interview, { result: decision, selectedSalaryPaise: body.salaryPaise, ownerToldMinimumWage: body.ownerToldMinimumWage });
    const contact = this.contactOf(interview);
    const result = await this.otp.sendBoundOtp(contact.phone, interviewStaffResultOtpPurpose(interview.id, resultDetailsHash(body)), actor.id, body.otpRequestId, otpChannel(body.channel));
    if (!body.otpRequestId) {
      const candidateFirstName = firstName(interview.jobSeeker.name);
      const variables: Record<string, string> = decision === 'selected'
        ? {
          candidateFirstName,
          decision: 'selected',
          salary: formatINR(body.salaryPaise as number),
          joiningDate: istDayText(body.joiningDate as string),
          result: `selected, salary ${formatINR(body.salaryPaise as number)}, joining ${istDayText(body.joiningDate as string)}`,
        }
        : decision === 'not_selected'
          ? { candidateFirstName, decision: 'not_selected', reason: body.reason as string, result: `not selected (${String(body.reason).replace(/_/g, ' ')})` }
          : { candidateFirstName, decision: 'candidate_no_show', result: 'did not come to the interview' };
      await this.messaging.sendPreferWhatsApp({
        template: 'interview_result_confirm_details',
        subjectType: 'business',
        subjectId: interview.businessId,
        relatedType: 'interview',
        relatedId: interview.id,
        recipientPhone: contact.phone,
        variables,
      });
    }
    return {
      otpRequestId: result.requestId,
      sentToLast4: phoneLast4(contact.phone),
      // 18 Dec 2026 (whole numbers for staff, 17 Dec): the number the code went to, as the field agent's in-shop code shows it.
      sentToPhone: shownNumber(contact.phone),
      contactName: contact.name,
      contactRole: contact.role,
      resendAvailableAt: result.resendAvailableAt,
      resendsLeft: result.resendsLeft,
      ...testModeFields(result),
    };
  }

  /** Records the result: mode A when a code is given, otherwise mode B (own answered call + note). */
  async record(interviewId: string, actor: Actor, body: StaffResultBody) {
    const interview = await this.load(interviewId, actor);
    this.assertAwaiting(interview);
    const decision = this.validate(body);
    const note = this.cleanNote(body.note);
    // 21 Dec 2026: checked before the owner's code is used up.
    await this.interviews.assertSelectedSalaryAllowed(interview, { result: decision, selectedSalaryPaise: body.salaryPaise, ownerToldMinimumWage: body.ownerToldMinimumWage });
    const modeA = Boolean(body.otpRequestId || body.code);
    let source: typeof RESULT_SOURCE_AGENT_OTP | typeof RESULT_SOURCE_AGENT_CALL;
    let otpRequestId: string | null = null;
    let callRecordId: string | null = null;
    let reason: string;
    if (modeA) {
      if (!body.otpRequestId || !body.code) throw new BadRequestException('Type the code the owner reads out');
      const contact = this.contactOf(interview);
      const verified = await this.otp.verifyOtp(body.otpRequestId, body.code, actor.id);
      if (!verified || !(await this.otp.consumeVerified(body.otpRequestId, normaliseIndianMobile(contact.phone), interviewStaffResultOtpPurpose(interview.id, resultDetailsHash(body))))) {
        throw new BadRequestException("That code is not right for the owner's phone. Check it, or resend.");
      }
      source = RESULT_SOURCE_AGENT_OTP;
      otpRequestId = body.otpRequestId;
      reason = 'Owner read the code out on a call and the agent recorded the result';
    } else {
      if (!note || note.length < RESULT_NOTE_MIN_LENGTH) throw new BadRequestException('Write what the owner told you on the call (a note is required without a code)');
      if (decision === 'candidate_no_show') this.assertNoShowAllowedWithoutCode(interview);
      callRecordId = await this.ownAnsweredCall(interview, actor, body.callRecordId);
      source = RESULT_SOURCE_AGENT_CALL;
      reason = 'Agent recorded the result on his own answered call to the owner, without a code';
    }
    let result: Awaited<ReturnType<InterviewService['applyOwnerResult']>>;
    try {
      result = await this.interviews.applyOwnerResult(interview.id, {
        result: decision,
        resultReason: decision === 'not_selected' ? body.reason : undefined,
        selectedSalaryPaise: decision === 'selected' ? body.salaryPaise : undefined,
        selectedJoiningDate: decision === 'selected' ? `${body.joiningDate}T00:00:00.000Z` : undefined,
        ownerToldMinimumWage: body.ownerToldMinimumWage === true,
      }, { otpRequestId, recordedByStaffId: actor.id, reason, source, callRecordId, note, guardNoShowAgainstCandidate: source === RESULT_SOURCE_AGENT_CALL }, interview);
    } catch (error) {
      // Two people recording at once: the loser gets the same 409 as a late second record.
      const fresh = await this.prisma.interview.findUnique({ where: { id: interview.id }, select: { resultRecordedAt: true, candidateArrivedAt: true, candidateCheckAnswer: true } });
      if (fresh?.resultRecordedAt) throw this.alreadyRecorded();
      // The write itself refused a no-show: the candidate was marked arrived or said "offered yes" after we read the interview.
      if (decision === 'candidate_no_show' && source === RESULT_SOURCE_AGENT_CALL && fresh) this.assertNoShowAllowedWithoutCode(fresh);
      throw error;
    }
    const placement = result.placement as { code: string; status: string } | null;
    // No fee, GST or amount here: call agents see no money. Only whether the payment link went out.
    return {
      interviewId: interview.id,
      decision,
      source,
      placementCode: placement?.code ?? null,
      paymentLinkSent: placement?.status === 'awaiting_payment',
    };
  }

  // ------------------------------------------------------------------ helpers

  private async load(interviewId: string, actor: Actor): Promise<InterviewFull> {
    if (!(STAFF_RESULT_ROLES as readonly string[]).includes(actor.role)) throw new ForbiddenException('This staff role cannot record an interview result');
    const interview = await this.prisma.interview.findUnique({
      where: { id: interviewId },
      include: { business: true, jobSeeker: true, vacancy: { include: { branch: true } } },
    });
    if (!interview) throw new NotFoundException('Interview not found');
    await this.interviews.assertCanResendResultLink(interview, actor);
    return interview;
  }

  private assertAwaiting(interview: { status: string; resultRecordedAt: Date | null }) {
    if (interview.status !== 'confirmed' || interview.resultRecordedAt) throw this.alreadyRecorded();
  }

  private alreadyRecorded() {
    return codedError(HttpStatus.CONFLICT, 'RESULT_NOT_AWAITED', "This interview is no longer waiting for the owner's result");
  }

  private contactOf(interview: InterviewFull): { phone: string; name: string | null; role: string | null } {
    const branch = interview.vacancy.branch;
    return branch
      ? { phone: branch.contactPersonPhone, name: branch.contactPersonName, role: branch.contactPersonRole }
      : { phone: interview.business.phone, name: interview.business.additionalContactName ?? interview.business.ownerName, role: interview.business.contactRole };
  }

  private validate(body: StaffResultBody): StaffResultDecision {
    if (!DECISIONS.includes(body?.decision ?? '')) throw new BadRequestException('decision must be selected, not_selected or candidate_no_show');
    if (body.decision === 'selected') {
      if (!Number.isSafeInteger(body.salaryPaise) || (body.salaryPaise ?? 0) <= 0) throw new BadRequestException('The monthly salary must be a positive whole number of paise');
      if (!DATE_KEY.test(body.joiningDate ?? '')) throw new BadRequestException('Pick the joining date from the calendar');
      if ((body.joiningDate as string) < istDateKey(this.clock.now())) throw new BadRequestException('The joining date cannot be in the past');
    } else if (body.decision === 'not_selected' && !(NOT_SELECTED_REASONS as readonly string[]).includes(body.reason ?? '')) {
      throw new BadRequestException('Pick the reason from the list');
    }
    return body.decision as StaffResultDecision;
  }

  private cleanNote(note: unknown): string | null {
    if (typeof note !== 'string') return null;
    return note.trim().slice(0, RESULT_NOTE_MAX_LENGTH) || null;
  }

  /** "Didn't come" costs the job seeker a hit and his refund: never on the agent's word alone against two other signals. */
  private assertNoShowAllowedWithoutCode(interview: { candidateArrivedAt: Date | null; candidateCheckAnswer: string | null }) {
    if (interview.candidateArrivedAt) {
      throw codedError(HttpStatus.CONFLICT, 'CANDIDATE_ARRIVED', 'A field agent marked the candidate as arrived, so "did not come" cannot be recorded without the owner\'s code');
    }
    if (interview.candidateCheckAnswer === 'offered_yes') {
      throw codedError(HttpStatus.CONFLICT, 'CANDIDATE_SAID_OFFERED', 'The candidate said he was offered the job, so "did not come" cannot be recorded without the owner\'s code');
    }
  }

  /** The agent's own answered call to this business after the slot ended (his latest, or the one he names). */
  private async ownAnsweredCall(interview: InterviewFull, actor: Actor, callRecordId: unknown): Promise<string> {
    const refusal = new ForbiddenException('Record it on your own answered call to this business after the interview, or ask the owner for the code');
    if (this.clock.now().getTime() < interview.slotEndsAt.getTime()) {
      throw new BadRequestException('Without the owner\'s code the result can be recorded once the interview time is over');
    }
    const wanted = typeof callRecordId === 'string' && callRecordId ? callRecordId : null;
    const call = wanted
      ? await this.prisma.callRecord.findUnique({ where: { id: wanted } })
      : await this.prisma.callRecord.findFirst({
        where: { staffId: actor.id, subjectType: 'business', subjectId: interview.businessId, answered: true, startedAt: { gte: interview.slotEndsAt } },
        orderBy: { startedAt: 'desc' },
      });
    if (!call || call.staffId !== actor.id || call.subjectType !== 'business' || call.subjectId !== interview.businessId || !call.answered
      || (call.startedAt ?? call.createdAt).getTime() < interview.slotEndsAt.getTime()) {
      throw refusal;
    }
    return call.id;
  }
}
