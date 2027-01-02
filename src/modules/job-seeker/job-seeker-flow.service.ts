import { Injectable, Logger, OnModuleInit, Optional } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { formatINR, refundGuaranteeDeadline } from '../../common/money/money';
import { publicPageLink } from '../../common/public-pages';
import { ConsentLinkService } from '../consent/consent-link.service';
import { ConsentService } from '../consent/consent.service';
import { MessagingService } from '../message/messaging.service';
import { NotificationService } from '../notification/notification.service';
import { NotificationSourcesService } from '../notification/notification-sources.service';
import { inQuietHours } from '../message/quiet-hours';
import { journeyIdleMs } from '../message/journey-idle';
import { jobSeekerLastActivityAt } from '../message/journey-activity';
import { notificationLink } from '../notification/notification.constants';
import { PricingService } from '../pricing/pricing.service';
import { OtherIdApproved, OtherIdDecisionHooks, OtherIdFollowUp } from '../aadhaar-qr/other-id-decision-hooks';
import { hasUnder18Stop, startGuaranteeIfReady, startGuaranteeWithoutId } from './guarantee-start';
import { RegistrationStepsPolicy } from '../registration-steps/registration-steps.policy';
import { loadForgedIdGuards } from './refund-id-not-verified';
import { openBanReview } from '../conduct/permanent-ban.check';
import {
  JobSeekerFlowEvents,
  JobSeekerIdFailedEvent,
  JobSeekerPaidEvent,
  JobSeekerSelfieSavedEvent,
} from './job-seeker-flow-events';
import { PAID_WAITING_ID } from './job-seeker.status';
import { linkTakesPayment } from './registration-journey';
import { calculateAge } from './job-seeker.validator';

/** The new automatic messages of the job seeker order (rev 211); texts in whatsapp-templates.ts. */
export const FLOW_TEMPLATES = {
  /** Details saved, consent (with the selfie) not done yet: "3 more steps" (owner, 10 Dec 2026). */
  stepsLeftDetails: 'js_steps_left_details',
  /** Consent and selfie done, not paid: "2 steps left: pay, check your ID" (owner, 10 Dec 2026; was details_saved_pay_next). */
  detailsSaved: 'js_steps_left_pay',
  paymentReceived: 'payment_received_id_left',
  guaranteeStarted: 'guarantee_started',
  /** The same news for someone whose ID was never checked (the check is off): it does not say "your ID is verified". */
  daysStarted: 'js_days_started',
  /** Owner, 20 Dec 2026: free registration done (consent, selfie, ID check) on a registration-only link, not paid. */
  registrationSuccessful: 'registration_successful',
  idFailed: 'id_check_failed_refund',
  reminder: 'id_check_reminder',
} as const;

/** What went wrong, in his words (id_check_failed_refund). */
export const ID_FAILED_REASON_TEXT: Record<JobSeekerIdFailedEvent['result'], string> = {
  under_18: 'the ID shows you are under 18, and you must be 18 or older to register',
  name_mismatch: 'the name on the ID does not match the name you registered with',
  rejected: 'the photo of your ID card could not be accepted',
};

/** "Paid but no ID check": one reminder a day, at most this many, then nothing more by itself (rev 211). */
export const ID_CHECK_REMINDERS_MAX = 3;
/** At least this long after the payment (or the last reminder) before the next one: one a day. */
export const ID_CHECK_REMINDER_GAP_MS = 20 * 60 * 60 * 1000;
/** Tries (sent or failed) per payment, so a number WhatsApp and SMS both refuse is not tried forever. */
const ID_CHECK_REMINDER_TRIES_MAX = 6;

/**
 * The "what is done, what is left" messages never go the moment a step finishes (he is on his link or in
 * the app, which already shows the next step: 7 Dec owner decision). They go only when he has done
 * nothing for this long: 7 minutes (owner, 10 Dec 2026, 21:23; WHATSAPP_REMINDER_IDLE_MINUTES,
 * journey-idle.ts). "Nothing" = no step moved and no sign of him in the app or on his registration page
 * (journey-activity.ts). The 2-minute WhatsApp sweep sends them, so it is 7 to 9 minutes.
 */
export const PROGRESS_IDLE_MS = journeyIdleMs();
/** Unpaid registrations at these statuses can get "3 more steps" (a lead, a consent in progress, waiting to pay). */
const REGISTERING_STATUSES = ['lead', 'consented', 'pending_activation'];
const DONE_TRIES_MAX = 3;
const DONE_RETRY_MS = 60 * 60 * 1000;
/** Older than this the daily ID check reminders (or his agent) own the follow-up, never a late progress message. */
export const PROGRESS_WINDOW_MS = 24 * 60 * 60 * 1000;

/** The status history reason kept when an approved other ID starts the 30 days (codes only). */
export const GUARANTEE_AFTER_OTHER_ID_REASON = 'guarantee_started_after_other_id';

function firstName(name: string | null | undefined): string {
  return (name ?? '').trim().split(/\s+/)[0] || 'there';
}

/** "12 Dec 2026", in IST. */
export function guaranteeEndLabel(date: Date): string {
  return new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' }).format(date);
}

/**
 * The job seeker order Consent → Selfie → Payment → ID check (Master Guide rev 211, 25 Nov), what
 * follows each step:
 *
 * - Details saved, consent and selfie left → "3 more steps" with his link; consent and selfie done →
 *   "2 steps left: pay ₹499, check your ID" with his link (both after 7 idle minutes, 10 Dec 2026).
 * - ₹499 received with no passed ID → "Payment received, only your ID check is left" with his link;
 *   with his ID already passed → "Your 30 days have started".
 * - The ID check passes (Aadhaar QR, or another ID approved by a Team Lead, Manager or the CEO) for a
 *   paid job seeker → he becomes active, the 30 days start, "Your 30 days have started" (end date).
 *   This replaces the 22 Nov automatic payment link after another ID was approved (the approval itself
 *   is unchanged).
 * - A failed check (under 18, name mismatch, another ID turned down) of a paid job seeker → what went
 *   wrong and "contact us for a full refund" (refunds are only on request: refund-id-not-verified.ts).
 *
 * Every message goes WhatsApp first with SMS as backup (sendPreferWhatsApp), never to a number marked
 * wrong number / do not call, and is never a contact attempt. A follow-up that fails is logged and never
 * undoes the step.
 */
@Injectable()
export class JobSeekerFlowService implements OnModuleInit {
  private readonly logger = new Logger(JobSeekerFlowService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly messaging: MessagingService,
    private readonly pricing: PricingService,
    @Optional() private readonly events?: JobSeekerFlowEvents,
    @Optional() private readonly hooks?: OtherIdDecisionHooks,
    @Optional() private readonly consentLinks?: ConsentLinkService,
    @Optional() private readonly consents?: ConsentService,
    @Optional() private readonly notifications?: NotificationService,
    @Optional() private readonly audit?: AuditService,
    @Optional() private readonly sources?: NotificationSourcesService,
    /** Owner, 21 Dec 2026: call-centre links ask only for consent while the switch is off. */
    @Optional() private readonly steps?: RegistrationStepsPolicy,
  ) {}

  onModuleInit(): void {
    // A4: the reminders ride the existing 5-minute notification sweep (no new schedule, no new Redis connection).
    this.sources?.registerRequestSource('id check reminders', async (now) => {
      // Owner, 21 Dec 2026: people waiting for an ID check that is now off are released first; the reminders then skip them.
      await this.releasePaidWaitingId(now);
      return this.sendIdCheckReminders(now);
    });
    this.hooks?.onApproved('job_seeker', (event) => this.afterOtherIdApproved(event));
    this.hooks?.onAnotherIdRequested((event) => this.afterAnotherIdRequested(event));
    this.events?.onIdPassed((event) => this.afterIdPassed(event.jobSeekerId, event.actor, event.now).then(() => undefined));
    this.events?.onConsentGiven((event) => this.afterConsentGiven(event));
    this.events?.onIdFailed((event) => this.afterIdFailed(event));
    // Paid after his ID already passed: "Your 30 days have started" still goes at once (the news that matters).
    // "Payment received, only your ID check is left" does not: the sweep sends it after 7 idle minutes.
    this.events?.onPaid(async (event) => {
      if (event.guaranteeStarted) await this.afterPaid(event);
    });
    // 7 Dec: no message while he is on his link or in the app. The "what is done, what is left" messages go from the
    // 2-minute WhatsApp sweep (WhatsAppInboxJob → sendProgressReminders) after 7 idle minutes (10 Dec 2026).
  }

  /** A fresh registration link that resumes at his first unfinished step (the earlier one keeps working). */
  private async continueLink(jobSeekerId: string, issuedTo: string): Promise<string | null> {
    if (!this.consentLinks) return null;
    const kind = await this.consentLinks.latestLinkKind(jobSeekerId);
    const issued = await this.consentLinks.createLink(jobSeekerId, { sms: false, revokeOthers: false, issuedTo, registrationOnly: kind.registrationOnly, firstPayment: kind.firstPayment });
    return publicPageLink('registration', issued.token);
  }

  /** Once per job seeker and template for this payment (or registration): a repeat event sends nothing. */
  /** "Registration successful" failed in the last hour, or 3 times in all: not again every 2 minutes (2 Jan 2027: 192 tries for 3 people). */
  private async triedLately(jobSeekerId: string, now: Date): Promise<boolean> {
    const failed = await this.prisma.messageLog.findMany({
      where: { subjectType: 'job_seeker', subjectId: jobSeekerId, template: FLOW_TEMPLATES.registrationSuccessful, status: 'failed' },
      orderBy: { createdAt: 'desc' },
      take: DONE_TRIES_MAX,
      select: { createdAt: true },
    });
    return failed.length >= DONE_TRIES_MAX || (failed.length > 0 && failed[0].createdAt.getTime() > now.getTime() - DONE_RETRY_MS);
  }

  private async alreadySent(jobSeekerId: string, template: string, relatedId: string | null, since?: Date): Promise<boolean> {
    const row = await this.prisma.messageLog.findFirst({
      where: {
        subjectType: 'job_seeker',
        subjectId: jobSeekerId,
        template,
        status: { notIn: ['failed', 'blocked'] },
        ...(relatedId ? { relatedId } : {}),
        ...(since ? { createdAt: { gte: since } } : {}),
      },
      select: { id: true },
    });
    return Boolean(row);
  }

  // ------------------------------------------------------------------ details saved

  /**
   * Details saved, the consent step (consent and selfie, one step for him: owner, 10 Dec 2026, 21:26)
   * not done, nothing for 7 minutes: "Your basic details are saved. 3 more steps: 1. consent and selfie
   * 2. pay ₹499 3. check your ID", with his link. Once. Only for someone really registering: a
   * registration link was sent to him, or he signed up in the Laboura app and ticked "Laboura may call
   * or WhatsApp me". Never under 18 by his typed date of birth (he stops at consent), never banned.
   */
  async afterDetailsSaved(event: { jobSeekerId: string; now: Date }): Promise<boolean> {
    const seeker = await this.prisma.jobSeeker.findUnique({
      where: { id: event.jobSeekerId },
      select: { id: true, code: true, name: true, status: true, paymentReceivedAt: true, photoTakenAt: true, dateOfBirth: true, anonymisedAt: true },
    });
    if (!seeker || seeker.anonymisedAt || seeker.paymentReceivedAt || !REGISTERING_STATUSES.includes(seeker.status)) return false;
    const policy = await this.pricing.current();
    if (seeker.dateOfBirth && policy.adultMinimumAge && calculateAge(seeker.dateOfBirth, event.now) < policy.adultMinimumAge) return false;
    // Consent and selfie both done: that is the "2 steps left" message (afterSelfie), not this one.
    if (seeker.photoTakenAt && this.consents && (await this.consents.hasAllRequired('job_seeker', seeker.id))) return false;
    if (!(await this.mayRemindRegistration(seeker.id))) return false;
    if (await this.alreadySent(seeker.id, FLOW_TEMPLATES.stepsLeftDetails, null)) return false;
    if (await this.messaging.messagingBlocked('job_seeker', seeker.id, FLOW_TEMPLATES.stepsLeftDetails)) return false;
    const link = await this.continueLink(seeker.id, 'steps_left_message');
    if (!link) return false;
    await this.messaging.sendPreferWhatsApp({
      template: FLOW_TEMPLATES.stepsLeftDetails,
      subjectType: 'job_seeker',
      subjectId: seeker.id,
      relatedType: 'registration_step',
      relatedId: 'consent',
      variables: { firstName: firstName(seeker.name), code: seeker.code, amount: formatINR(policy.activationFeePaise), link },
      contactAttempt: false,
    });
    return true;
  }

  /**
   * Is he in a registration we may remind him about? A registration link an agent (or a message) sent
   * him, or an app sign-up whose account ticked "Laboura may call or WhatsApp me". A link he only opened
   * from inside the app (issuedTo "customer:…") was never sent to him, so it does not count.
   */
  private async mayRemindRegistration(jobSeekerId: string): Promise<boolean> {
    const links = await this.prisma.publicLink.findMany({
      where: { purpose: 'registration', subjectType: 'job_seeker', subjectId: jobSeekerId },
      select: { metadata: true },
      take: 20,
    });
    const sent = links.some((link) => {
      const issuedTo = (link.metadata as { issuedTo?: unknown } | null)?.issuedTo;
      return !(typeof issuedTo === 'string' && issuedTo.startsWith('customer:'));
    });
    if (sent) return true;
    const ticked = await this.prisma.customerProfile.findFirst({
      where: { jobSeekerId, status: 'active', account: { contactMeConsent: true, status: 'active' } },
      select: { id: true },
    });
    return Boolean(ticked);
  }

  // ------------------------------------------------------------------ consent + selfie

  async afterSelfie(event: JobSeekerSelfieSavedEvent): Promise<boolean> {
    const seeker = await this.prisma.jobSeeker.findUnique({
      where: { id: event.jobSeekerId },
      select: { id: true, code: true, name: true, status: true, paymentReceivedAt: true, dateOfBirth: true, anonymisedAt: true },
    });
    if (!seeker || seeker.anonymisedAt || seeker.paymentReceivedAt || seeker.status === 'banned') return false;
    const policy = await this.pricing.current();
    // Under 18 by his typed date of birth stops at consent, before payment: never "pay next".
    if (seeker.dateOfBirth && policy.adultMinimumAge && calculateAge(seeker.dateOfBirth, event.now) < policy.adultMinimumAge) return false;
    if (this.consents && !(await this.consents.hasAllRequired('job_seeker', seeker.id))) return false;
    if (await this.alreadySent(seeker.id, FLOW_TEMPLATES.detailsSaved, null)) return false;
    if (await this.messaging.messagingBlocked('job_seeker', seeker.id, FLOW_TEMPLATES.detailsSaved)) return false;
    const link = await this.continueLink(seeker.id, 'details_saved_message');
    if (!link) return false;
    await this.messaging.sendPreferWhatsApp({
      template: FLOW_TEMPLATES.detailsSaved,
      subjectType: 'job_seeker',
      subjectId: seeker.id,
      variables: { firstName: firstName(seeker.name), code: seeker.code, amount: formatINR(policy.activationFeePaise), link, days: String(policy.jobSeekerGuaranteeDays) },
      contactAttempt: false,
    });
    return true;
  }

  // ------------------------------------------------------------------ payment

  async afterPaid(event: JobSeekerPaidEvent): Promise<boolean> {
    const seeker = await this.prisma.jobSeeker.findUnique({
      where: { id: event.jobSeekerId },
      select: { id: true, code: true, name: true, status: true, guaranteeStartsAt: true, anonymisedAt: true },
    });
    if (!seeker || seeker.anonymisedAt) return false;
    if (seeker.status === 'active' && seeker.guaranteeStartsAt) {
      await this.sendGuaranteeStarted(seeker, seeker.guaranteeStartsAt, event.paymentId);
      return false;
    }
    if (seeker.status !== PAID_WAITING_ID) return false;
    if (await this.alreadySent(seeker.id, FLOW_TEMPLATES.paymentReceived, event.paymentId)) return false;
    if (await this.messaging.messagingBlocked('job_seeker', seeker.id, FLOW_TEMPLATES.paymentReceived)) return false;
    const link = await this.continueLink(seeker.id, 'payment_received_message');
    if (!link) return false;
    const policy = await this.pricing.current();
    await this.messaging.sendPreferWhatsApp({
      template: FLOW_TEMPLATES.paymentReceived,
      subjectType: 'job_seeker',
      subjectId: seeker.id,
      relatedType: 'payment',
      relatedId: event.paymentId,
      variables: { firstName: firstName(seeker.name), code: seeker.code, link, days: String(policy.jobSeekerGuaranteeDays) },
      contactAttempt: false,
    });
    return true;
  }

  // ------------------------------------------------------------------ ID check switched off

  /**
   * Owner, 21 Dec 2026: the selfie and ID check are off for call-centre links, so someone "paid, waiting for ID"
   * on such a link has nothing left to wait for. He becomes active and his 30 days start from the day he PAID
   * (paymentReceivedAt, the confirmed time), not from now. Never released: an under-18 stop, an open
   * "registration suspect" flag, a forged-ID ban, an open possible-banned-person review. A person with no
   * paymentReceivedAt is skipped (and counted). Runs on the 5-minute sweep; does nothing while the switch is on.
   */
  async releasePaidWaitingId(now: Date): Promise<{ released: number; skipped: number; missingPaymentDate: number }> {
    const result = { released: 0, skipped: 0, missingPaymentDate: 0 };
    if (!this.steps || (await this.steps.switchOn())) return result;
    const candidates = await this.prisma.jobSeeker.findMany({
      where: { status: PAID_WAITING_ID, guaranteeStartsAt: null, anonymisedAt: null },
      select: { id: true, paymentReceivedAt: true },
      orderBy: { updatedAt: 'asc' },
      take: 500,
    });
    if (candidates.length === 0) return result;
    const required = await this.steps.requiredForSeekers(candidates.map((row) => row.id));
    for (const candidate of candidates) {
      if (required.get(candidate.id) !== false) continue;
      if (!candidate.paymentReceivedAt) {
        result.missingPaymentDate += 1;
        continue;
      }
      try {
        if ((await hasUnder18Stop(this.prisma, candidate.id)) || (await this.releaseBlocked(candidate.id))) {
          result.skipped += 1;
          continue;
        }
        const started = await this.prisma.$transaction((tx) => startGuaranteeWithoutId(tx, candidate.id, null, now));
        if (!started.started || !started.jobSeeker || !started.guaranteeStartsAt) {
          result.skipped += 1;
          continue;
        }
        result.released += 1;
        await this.audit?.log({
          actorId: 'system',
          action: 'job_seeker.guarantee_started',
          entityType: 'job_seeker',
          entityCode: started.jobSeeker.code,
          before: { status: PAID_WAITING_ID, guaranteeStartsAt: null },
          after: { status: 'active', guaranteeStartsAt: started.guaranteeStartsAt.toISOString(), via: 'id_check_off' },
          changedFields: ['status', 'guaranteeStartsAt'],
          city: started.jobSeeker.city,
        });
        await this.sendGuaranteeStarted(started.jobSeeker, started.guaranteeStartsAt, null);
      } catch (error) {
        result.skipped += 1;
        this.logger.warn(`Release of ${candidate.id} from "paid, waiting for ID" failed: ${(error as Error).message}`);
      }
    }
    if (result.released || result.skipped || result.missingPaymentDate) {
      this.logger.log(`ID check off: released ${result.released}, skipped ${result.skipped}, no payment date ${result.missingPaymentDate}`);
    }
    return result;
  }

  /** A fake-ID flag, a forged-ID ban or a possible-banned-person review stands: he is not released. */
  private async releaseBlocked(jobSeekerId: string): Promise<boolean> {
    const guards = await loadForgedIdGuards(this.prisma, jobSeekerId);
    if (guards.forgedIdBan || guards.openFakeIdFlag) return true;
    return Boolean(await openBanReview(this.prisma, 'job_seeker', jobSeekerId));
  }

  // ------------------------------------------------------------------ ID passed

  /**
   * The ID check passed: starts his 30 days when he has paid (the later of the payment and the ID
   * pass), audits it and sends "Your 30 days have started". True when it started now.
   */
  async afterIdPassed(jobSeekerId: string, actor: { id: string; role: string } | null, now: Date, reason?: string): Promise<boolean> {
    const result = await this.prisma.$transaction((tx) => startGuaranteeIfReady(tx, jobSeekerId, actor?.id ?? null, now));
    if (!result.started || !result.jobSeeker || !result.guaranteeStartsAt) {
      await this.sendRegistrationSuccessful(jobSeekerId);
      return false;
    }
    await this.audit?.log({
      actorId: actor?.id ?? 'system',
      action: 'job_seeker.guarantee_started',
      entityType: 'job_seeker',
      entityCode: result.jobSeeker.code,
      before: { status: PAID_WAITING_ID, guaranteeStartsAt: null },
      after: { status: 'active', guaranteeStartsAt: result.guaranteeStartsAt.toISOString(), ...(reason ? { via: reason } : {}) },
      changedFields: ['status', 'guaranteeStartsAt'],
      city: result.jobSeeker.city,
    });
    await this.sendGuaranteeStarted(result.jobSeeker, result.guaranteeStartsAt, null);
    return true;
  }

  /**
   * Owner, 20 Dec 2026: the free registration is done — consent, selfie and the ID check — and he has not paid.
   * One message, once: "your registration is successful, our team is finding a job for you". Only when his
   * latest registration link is the free one (registration only): a field agent's link, which keeps the payment
   * inside, is left as it was.
   */
  private async sendRegistrationSuccessful(jobSeekerId: string, options: { consentOnly?: boolean } = {}): Promise<void> {
    try {
      const seeker = await this.prisma.jobSeeker.findUnique({
        where: { id: jobSeekerId },
        select: { id: true, name: true, code: true, photoStoragePath: true, paymentReceivedAt: true, anonymisedAt: true },
      });
      if (!seeker || seeker.anonymisedAt || seeker.paymentReceivedAt || (!options.consentOnly && !seeker.photoStoragePath)) return;
      const [latestLink, consentDone, passed] = await Promise.all([
        this.prisma.publicLink.findFirst({
          where: { purpose: 'registration', subjectType: 'job_seeker', subjectId: seeker.id },
          orderBy: { createdAt: 'desc' },
          select: { metadata: true },
        }),
        this.consents ? this.consents.hasAllRequired('job_seeker', seeker.id) : Promise.resolve(false),
        options.consentOnly
          ? Promise.resolve({ id: 'not-needed' })
          : this.prisma.identityVerification.findFirst({ where: { jobSeekerId: seeker.id, status: 'verified', nameMatches: true, isAdult: true }, select: { id: true } }),
      ]);
      // Owner, 29 Dec 2026: consent on the payment link (₹99 / ₹499) is a finished registration too, so he is told as well.
      if (!latestLink || (!options.consentOnly && linkTakesPayment(latestLink.metadata)) || !consentDone || !passed) return;
      if (await this.alreadySent(seeker.id, FLOW_TEMPLATES.registrationSuccessful, null)) return;
      await this.messaging.sendPreferWhatsApp({
        template: FLOW_TEMPLATES.registrationSuccessful,
        subjectType: 'job_seeker',
        subjectId: seeker.id,
        variables: { firstName: firstName(seeker.name), code: seeker.code },
        contactAttempt: false,
      });
    } catch (error) {
      this.logger.warn(`"Registration successful" message not sent: ${(error as Error).message}`);
    }
  }

  /**
   * Owner, 29 Dec 2026 ("they should know the registration is done"): the free link has no step after the consent, so the message
   * goes at once, whatever the hour: he is on the page now. On a payment link the ₹99 / ₹499 page is next, so the sweep sends it
   * after 7 quiet minutes, only when he did not go on to pay (a payment has its own message).
   */
  async afterConsentGiven(event: { jobSeekerId: string; now: Date }): Promise<void> {
    if (!this.steps || (await this.steps.requiredForSeeker(event.jobSeekerId))) return;
    const [latestLink, seeker, policy] = await Promise.all([
      this.prisma.publicLink.findFirst({ where: { purpose: 'registration', subjectType: 'job_seeker', subjectId: event.jobSeekerId }, orderBy: { createdAt: 'desc' }, select: { metadata: true } }),
      this.prisma.jobSeeker.findUnique({ where: { id: event.jobSeekerId }, select: { dateOfBirth: true, status: true } }),
      this.pricing.current(),
    ]);
    if (!latestLink || linkTakesPayment(latestLink.metadata) || !seeker || seeker.status === 'banned') return;
    if (seeker.dateOfBirth && policy.adultMinimumAge && calculateAge(seeker.dateOfBirth, event.now) < policy.adultMinimumAge) return;
    if (await hasUnder18Stop(this.prisma, event.jobSeekerId)) return;
    await this.sendRegistrationSuccessful(event.jobSeekerId, { consentOnly: true });
  }

  private async sendGuaranteeStarted(seeker: { id: string; name: string }, startsAt: Date, relatedPaymentId: string | null): Promise<void> {
    try {
      if (await this.alreadySent(seeker.id, FLOW_TEMPLATES.guaranteeStarted, relatedPaymentId)) return;
      if (await this.alreadySent(seeker.id, FLOW_TEMPLATES.daysStarted, relatedPaymentId)) return;
      const policy = await this.pricing.current();
      const idPassed = await this.prisma.identityVerification.findFirst({ where: { jobSeekerId: seeker.id, status: 'verified' }, select: { id: true } });
      const message = {
        subjectType: 'job_seeker' as const,
        subjectId: seeker.id,
        ...(relatedPaymentId ? { relatedType: 'payment', relatedId: relatedPaymentId } : {}),
        variables: {
          firstName: firstName(seeker.name),
          days: String(policy.jobSeekerGuaranteeDays),
          endDate: guaranteeEndLabel(refundGuaranteeDeadline(startsAt, policy.jobSeekerGuaranteeDays)),
        },
      };
      if (idPassed) await this.messaging.sendPreferWhatsApp({ ...message, template: FLOW_TEMPLATES.guaranteeStarted, contactAttempt: false });
      // Owner, 29 Dec 2026: never "your ID is verified" to someone whose ID nobody checked.
      else await this.messaging.sendChatFirst({ ...message, template: FLOW_TEMPLATES.daysStarted });
    } catch (error) {
      this.logger.warn(`"30 days started" message not sent: ${(error as Error).message}`);
    }
  }

  /**
   * Another ID (PAN, driving licence, voter ID) approved by a Team Lead, Manager or the CEO
   * (rev 211, replaces the 22 Nov automatic payment link): when he has paid, his 30 days start and
   * he is told; the agent who holds him gets a bell. Before payment nothing is sent (his link already
   * leads with the payment).
   */
  async afterOtherIdApproved(event: OtherIdApproved): Promise<OtherIdFollowUp> {
    const started = await this.afterIdPassed(event.subjectId, event.actor, event.now, 'other_id_approved');
    if (!started) {
      const seeker = await this.prisma.jobSeeker.findUnique({ where: { id: event.subjectId }, select: { paymentReceivedAt: true, guaranteeStartsAt: true } });
      return { status: 'none', reason: !seeker?.paymentReceivedAt ? 'not_paid_yet' : seeker.guaranteeStartsAt ? 'already_started' : 'no_passed_id' };
    }
    await this.tellAgent(event);
    return { status: 'sent', reason: 'guarantee_started' };
  }

  /**
   * Aadhaar partly verified (4 Dec 2026, §5 E): the Team Lead asked for another ID. He gets his
   * registration link again (the existing consent_link message; WhatsApp first, SMS as backup), which
   * opens at the ID step where PAN, driving licence or voter ID are offered, and the agent who holds
   * him gets a bell. No new message template.
   */
  async afterAnotherIdRequested(event: OtherIdApproved): Promise<OtherIdFollowUp> {
    let status: OtherIdFollowUp['status'] = 'skipped';
    let reason: string | null = 'no_link_service';
    if (this.consentLinks) {
      try {
        const kind = await this.consentLinks.latestLinkKind(event.subjectId);
        const sent = await this.consentLinks.createLink(event.subjectId, { issuedTo: 'another_id_requested', channel: 'whatsapp', registrationOnly: kind.registrationOnly, firstPayment: kind.firstPayment });
        status = sent.sentBy ? 'sent' : 'skipped';
        reason = sent.sentBy ? 'registration_link' : 'not_sent';
      } catch (error) {
        // A "do not call" or wrong-number block refuses the send: the agent's bell still goes.
        reason = 'blocked';
        this.logger.warn(`Registration link after "ask for another ID" not sent: ${(error as Error).message}`);
      }
    }
    await this.tellAgentAnotherId(event);
    return { status, reason };
  }

  private async tellAgentAnotherId(event: OtherIdApproved): Promise<void> {
    if (!this.notifications) return;
    const seeker = await this.prisma.jobSeeker.findUnique({
      where: { id: event.subjectId },
      select: { id: true, code: true, name: true, assignedStaffId: true, registeredByStaffId: true },
    });
    const agentId = seeker ? seeker.assignedStaffId ?? seeker.registeredByStaffId : null;
    if (!seeker || !agentId || agentId === event.actor.id) return;
    const agent = await this.prisma.staff.findUnique({ where: { id: agentId }, select: { id: true, role: true, status: true } });
    if (!agent || agent.status !== 'active') return;
    try {
      await this.notifications.open(
        {
          recipientStaffId: agent.id,
          kind: 'agent_reminder',
          title: `Ask ${seeker.name.split(/\s+/)[0]} for another ID`,
          body: `${seeker.code} · the Team Lead could not confirm the Aadhaar photo. He was sent his link: PAN, driving licence or voter ID card photo.`,
          link: notificationLink(agent.role, 'agent_reminder', { id: seeker.id }),
          subjectType: 'another_id_request',
          subjectId: seeker.id,
        },
        event.now,
      );
    } catch (error) {
      this.logger.warn(`Bell for "ask for another ID" failed: ${(error as Error).message}`);
    }
  }

  private async tellAgent(event: OtherIdApproved): Promise<void> {
    if (!this.notifications) return;
    const seeker = await this.prisma.jobSeeker.findUnique({
      where: { id: event.subjectId },
      select: { id: true, code: true, name: true, assignedStaffId: true, registeredByStaffId: true },
    });
    const agentId = seeker ? seeker.assignedStaffId ?? seeker.registeredByStaffId : null;
    if (!seeker || !agentId || agentId === event.actor.id) return;
    const agent = await this.prisma.staff.findUnique({ where: { id: agentId }, select: { id: true, role: true, status: true } });
    if (!agent || agent.status !== 'active') return;
    try {
      await this.notifications.open(
        {
          recipientStaffId: agent.id,
          kind: 'guarantee_started',
          title: `${seeker.name}'s ID is approved: the 30 days have started`,
          body: `${seeker.code} · told by WhatsApp (or SMS) · can now be matched with jobs`,
          link: notificationLink(agent.role, 'guarantee_started', { id: seeker.id }),
          subjectType: 'job_seeker',
          subjectId: seeker.id,
        },
        event.now,
      );
    } catch (error) {
      this.logger.warn(`Bell for the 30 days started failed: ${(error as Error).message}`);
    }
  }

  // ------------------------------------------------------------------ ID failed

  async afterIdFailed(event: JobSeekerIdFailedEvent): Promise<void> {
    const seeker = await this.prisma.jobSeeker.findUnique({
      where: { id: event.jobSeekerId },
      select: { id: true, code: true, name: true, status: true, paymentReceivedAt: true, guaranteeStartsAt: true, anonymisedAt: true },
    });
    // Only a paid job seeker whose 30 days have not started has a refund to ask about.
    if (!seeker || seeker.anonymisedAt || !seeker.paymentReceivedAt || seeker.guaranteeStartsAt || seeker.status !== PAID_WAITING_ID) return;
    // Once per ₹499 paid, not once per failed check: a second failed try (another photo, another ID)
    // sent JS-00014 "ID check failed — refund" again (CEO browser test 5 Dec, NB-31).
    if (await this.alreadySent(seeker.id, FLOW_TEMPLATES.idFailed, null, seeker.paymentReceivedAt)) return;
    const policy = await this.pricing.current();
    await this.messaging.sendPreferWhatsApp({
      template: FLOW_TEMPLATES.idFailed,
      subjectType: 'job_seeker',
      subjectId: seeker.id,
      relatedType: 'identity_verification',
      relatedId: event.verificationId,
      variables: {
        firstName: firstName(seeker.name),
        code: seeker.code,
        reason: ID_FAILED_REASON_TEXT[event.result],
        amount: formatINR(policy.activationFeePaise),
      },
      contactAttempt: false,
    });
  }

  // ------------------------------------------------------------------ reminders

  /**
   * "What is done, what is left" (owner, 10 Dec 2026, 21:23): when he has done nothing for 7 minutes
   * (no step, not in the app, not on his registration page: journey-activity.ts), one message for the
   * stage he is at, once each, between 9 AM and 9 PM (quiet hours as every reminder):
   *
   * | Stage                                   | Message                                                     |
   * | details saved, consent and selfie left  | nothing since 20 Dec 2026 (was js_steps_left_details)       |
   * | consent and selfie done, not paid       | nothing since 20 Dec 2026 (was js_steps_left_pay)           |
   * | paid, ID check not passed               | payment_received_id_left: "only your ID check is left"      |
   * | ID passed (30 days started)             | guarantee_started, at once (afterIdPassed)                  |
   *
   * A later stage's message replaces the earlier one (he never gets an older stage after a newer one,
   * because each stage is read from the records now). Someone who carries on straight away (the usual
   * case) never gets any. Only the last day's registrations are looked at: older ones belong to the
   * 4-hour follow-ups, the daily ID check reminders and his agent. Runs every 2 minutes (WhatsAppInboxJob).
   */
  async sendProgressReminders(now: Date): Promise<{ sent: number; quietHours?: true }> {
    if (inQuietHours(now)) return { sent: 0, quietHours: true };
    const since = new Date(now.getTime() - PROGRESS_WINDOW_MS);
    let sent = 0;
    const idle = async (seeker: { id: string; createdAt: Date; photoTakenAt: Date | null; paymentReceivedAt: Date | null }) => {
      const last = await jobSeekerLastActivityAt(this.prisma, seeker);
      return Boolean(last && last.getTime() >= since.getTime() && now.getTime() - last.getTime() >= PROGRESS_IDLE_MS);
    };
    // Owner, 20 Dec 2026 ("stop the steps left"): no automatic "steps left" message before payment any more
    // (js_steps_left_details / js_steps_left_pay asked for the ₹499). Registration is free; the agent sends the
    // payment link by hand when a job is found. Only the paid-but-ID-left message below still goes.
    const paid = await this.prisma.jobSeeker.findMany({
      where: { status: PAID_WAITING_ID, guaranteeStartsAt: null, anonymisedAt: null, paymentReceivedAt: { gte: since } },
      select: { id: true, createdAt: true, photoTakenAt: true, paymentReceivedAt: true },
      orderBy: { paymentReceivedAt: 'asc' },
      take: 500,
    });
    const paidRequired = this.steps ? await this.steps.requiredForSeekers(paid.map((row) => row.id)) : new Map<string, boolean>();
    for (const seeker of paid) {
      try {
        // Owner, 21 Dec 2026: nobody waits for an ID check on a consent-only link ("only your ID check is left" would be wrong).
        if (paidRequired.get(seeker.id) === false) continue;
        const [payment, latestId, stop] = await Promise.all([
          this.prisma.payment.findFirst({
            where: { jobSeekerId: seeker.id, type: { in: ['activation', 'reactivation'] }, status: { in: ['succeeded', 'completed'] } },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            select: { id: true },
          }),
          this.prisma.identityVerification.findFirst({ where: { jobSeekerId: seeker.id }, orderBy: { createdAt: 'desc' }, select: { status: true } }),
          this.prisma.identityVerification.findFirst({
            where: { jobSeekerId: seeker.id, method: 'aadhaar_qr', vendor: 'uidai_secure_qr', isAdult: false, under18LiftedAt: null },
            select: { id: true },
          }),
        ]);
        if (!payment || stop || latestId?.status === 'pending') continue;
        if (!(await idle(seeker))) continue;
        if (await this.afterPaid({ jobSeekerId: seeker.id, paymentId: payment.id, guaranteeStarted: false, now })) sent += 1;
      } catch (error) {
        this.logger.warn(`Payment received reminder for ${seeker.id} failed: ${(error as Error).message}`);
      }
    }
    sent += await this.sendConsentOnlyDone(now, since, idle);
    return { sent };
  }

  /**
   * Owner, 21 Dec 2026: consent is the whole registration on a call-centre link (switch off). Someone who gave every
   * required consent in the last day and has not paid (29 Dec 2026: whichever link he has, free or payment) gets the
   * existing "registration successful" message once (the same approved template; `alreadySent` dedupes).
   */
  private async sendConsentOnlyDone(
    now: Date,
    since: Date,
    idle: (seeker: { id: string; createdAt: Date; photoTakenAt: Date | null; paymentReceivedAt: Date | null }) => Promise<boolean>,
  ): Promise<number> {
    if (!this.steps || (await this.steps.switchOn())) return 0;
    let sent = 0;
    const recent = await this.prisma.consent.findMany({
      where: { subjectType: 'job_seeker', purpose: 'job_updates', granted: true, withdrawnAt: null, grantedAt: { gte: since } },
      select: { subjectId: true },
      distinct: ['subjectId'],
      take: 500,
    });
    if (recent.length === 0) return 0;
    const seekers = await this.prisma.jobSeeker.findMany({
      where: { id: { in: recent.map((row) => row.subjectId) }, paymentReceivedAt: null, anonymisedAt: null, status: { notIn: ['banned'] } },
      select: { id: true, createdAt: true, photoTakenAt: true, paymentReceivedAt: true, dateOfBirth: true },
    });
    const required = await this.steps.requiredForSeekers(seekers.map((row) => row.id));
    const policy = await this.pricing.current();
    for (const seeker of seekers) {
      try {
        if (required.get(seeker.id) !== false) continue;
        if (seeker.dateOfBirth && policy.adultMinimumAge && calculateAge(seeker.dateOfBirth, now) < policy.adultMinimumAge) continue;
        if (await hasUnder18Stop(this.prisma, seeker.id)) continue;
        if (!(await idle(seeker))) continue;
        const before = await this.alreadySent(seeker.id, FLOW_TEMPLATES.registrationSuccessful, null);
        if (before || (await this.triedLately(seeker.id, now))) continue;
        await this.sendRegistrationSuccessful(seeker.id, { consentOnly: true });
        if (await this.alreadySent(seeker.id, FLOW_TEMPLATES.registrationSuccessful, null)) sent += 1;
      } catch (error) {
        this.logger.warn(`Consent-only "registration successful" for ${seeker.id} failed: ${(error as Error).message}`);
      }
    }
    return sent;
  }

  /**
   * Paid but no ID check (rev 211, A4): one reminder a day for 3 days ("id_check_reminder" with his
   * continue link), only between 9 AM and 9 PM, never to a number marked wrong number / do not call,
   * then nothing more by itself (he stays paused; nothing is refunded by itself). Nothing while
   * another ID waits for the Team Lead (nothing for him to do) or after an under-18 stop.
   */
  async sendIdCheckReminders(now: Date): Promise<{ sent: number; quietHours?: true }> {
    if (inQuietHours(now)) return { sent: 0, quietHours: true };
    const seekers = await this.prisma.jobSeeker.findMany({
      where: { status: PAID_WAITING_ID, guaranteeStartsAt: null, paymentReceivedAt: { not: null, lte: new Date(now.getTime() - ID_CHECK_REMINDER_GAP_MS) }, anonymisedAt: null },
      select: { id: true, name: true, paymentReceivedAt: true },
      orderBy: { paymentReceivedAt: 'asc' },
      take: 500,
    });
    let sent = 0;
    const required = this.steps ? await this.steps.requiredForSeekers(seekers.map((row) => row.id)) : new Map<string, boolean>();
    for (const seeker of seekers) {
      try {
        // Owner, 21 Dec 2026: "do your ID check" is wrong for someone whose link no longer asks for one.
        if (required.get(seeker.id) === false) continue;
        if (await this.remindOne(seeker, now)) sent += 1;
      } catch (error) {
        this.logger.warn(`ID check reminder for ${seeker.id} failed: ${(error as Error).message}`);
      }
    }
    return { sent };
  }

  private async remindOne(seeker: { id: string; name: string; paymentReceivedAt: Date | null }, now: Date): Promise<boolean> {
    if (!seeker.paymentReceivedAt) return false;
    const payment = await this.prisma.payment.findFirst({
      where: { jobSeekerId: seeker.id, type: { in: ['activation', 'reactivation'] }, status: { in: ['succeeded', 'completed'] } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { id: true },
    });
    if (!payment) return false;
    const [latestId, stop] = await Promise.all([
      this.prisma.identityVerification.findFirst({ where: { jobSeekerId: seeker.id }, orderBy: { createdAt: 'desc' }, select: { status: true } }),
      this.prisma.identityVerification.findFirst({
        where: { jobSeekerId: seeker.id, method: 'aadhaar_qr', vendor: 'uidai_secure_qr', isAdult: false, under18LiftedAt: null },
        select: { id: true },
      }),
    ]);
    if (stop || latestId?.status === 'pending') return false;
    const rows = await this.prisma.messageLog.findMany({
      where: { subjectType: 'job_seeker', subjectId: seeker.id, template: FLOW_TEMPLATES.reminder, relatedId: payment.id, status: { not: 'blocked' } },
      select: { status: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
    });
    const delivered = rows.filter((r) => r.status !== 'failed');
    if (delivered.length >= ID_CHECK_REMINDERS_MAX || rows.length >= ID_CHECK_REMINDER_TRIES_MAX) return false;
    const last = rows[0]?.createdAt ?? seeker.paymentReceivedAt;
    if (now.getTime() - last.getTime() < ID_CHECK_REMINDER_GAP_MS) return false;
    if (await this.messaging.messagingBlocked('job_seeker', seeker.id, FLOW_TEMPLATES.reminder)) return false;
    const link = await this.continueLink(seeker.id, 'id_check_reminder');
    if (!link) return false;
    const policy = await this.pricing.current();
    const result = await this.messaging.sendPreferWhatsApp({
      template: FLOW_TEMPLATES.reminder,
      subjectType: 'job_seeker',
      subjectId: seeker.id,
      relatedType: 'payment',
      relatedId: payment.id,
      variables: { firstName: firstName(seeker.name), days: String(policy.jobSeekerGuaranteeDays), link },
      contactAttempt: false,
    });
    return result.status === 'sent';
  }
}
