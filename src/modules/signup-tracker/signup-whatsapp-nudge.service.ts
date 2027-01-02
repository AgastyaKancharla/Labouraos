import { Injectable, Logger, Optional } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { publicPageLink } from '../../common/public-pages';
import { formatINR } from '../../common/money/money';
import { ConsentLinkService } from '../consent/consent-link.service';
import { MessagingService } from '../message/messaging.service';
import { STEP_WORDS } from '../message/whatsapp-templates';
import { PricingService } from '../pricing/pricing.service';
import { upfrontFirstHireDue } from '../first-hire/first-hire.rules';
import { SignupReminder } from './signup-reminder.port';

export type NudgeOutcome = 'sent' | 'skipped' | 'failed';

export type NudgeTemplate =
  | 'registration_stopped'
  | 'payment_stuck'
  | 'biz_steps_left_agreement'
  | 'biz_steps_left_pay'
  | 'rp_steps_left_terms'
  | 'rp_steps_left_selfie'
  | 'rp_steps_left_id'
  | 'rp_steps_left_upi';

/** What WhatsApp message (if any) an app sign-up gets at a reminder, and the step it is for. */
export interface NudgeChoice {
  template: NudgeTemplate;
  step: string;
}

function firstName(name: string | null | undefined): string {
  return (name ?? '').trim().split(/\s+/)[0] || 'there';
}

/** A referral partner's "steps left" message, by the first step he has not done (the steps as the app shows them). */
const PARTNER_STEPS_LEFT: Record<string, NudgeTemplate> = {
  terms: 'rp_steps_left_terms',
  selfie: 'rp_steps_left_selfie',
  id_check: 'rp_steps_left_id',
  upi: 'rp_steps_left_upi',
};

/**
 * The WhatsApp message for an app sign-up reminder (owner, 10 Dec 2026: "whole WhatsApp messages should
 * go as per the flow"; 21:23: after 7 minutes, "first we will check what all is done", then one message
 * saying what is done and which steps are left). The tracker decides when: 7 minutes after they stop
 * (no step, not in the app, not on their link page), then 4 hours; quiet hours 9 PM–9 AM. This says
 * which WhatsApp goes with the push, if any. Each one goes once per person and step.
 *
 * | Who        | Stopped at                           | 1st reminder (7 min)                     | 2nd (4 h)            |
 * | Job seeker | any step                             | nothing here: the job seeker flow sends "3 more steps" / "2 steps left" / "only your ID check" (job-seeker-flow, every 2 minutes) | |
 * | Job seeker | consent and selfie (stage B, C)      |                                          | registration_stopped |
 * | Job seeker | payment (stage D)                    |                                          | payment_stuck        |
 * | Business   | agreement not signed (stage B)       | biz_steps_left_agreement (a fresh link)  | (one reminder only)  |
 * | Business   | signed, first-hire ₹499 not paid     | biz_steps_left_pay (pay in the app)      |                      |
 * | Partner    | terms / selfie / ID / UPI left       | rp_steps_left_terms / _selfie / _id / _upi (the one link that resumes every partner step) | nothing more |
 *
 * Nothing before the person's record exists (stage A: only a role picked), nothing for a business
 * waiting for Laboura's own check or visit (nothing for them to do), nothing for a partner whose UPI is
 * added and waiting, nothing without the contact-me tick, nothing to a number marked "do not call" or
 * "wrong number", nothing for the monthly re-engagement.
 */
export function chooseNudge(profileKind: string, stage: string, missing: string[], reminder: SignupReminder['reminder']): NudgeChoice | null {
  if (reminder === 'reengage') return null;
  const step = missing[0];
  if (!step) return null;
  if (profileKind === 'job_seeker') {
    if (reminder !== 2) return null;
    if (stage === 'B' || stage === 'C') return step === 'consent' || step === 'selfie' ? { template: 'registration_stopped', step } : null;
    if (stage === 'D') return { template: 'payment_stuck', step: 'payment' };
    return null;
  }
  if (profileKind === 'business') {
    if (reminder !== 1) return null;
    if (stage === 'B' && step === 'agreement') return { template: 'biz_steps_left_agreement', step: 'agreement' };
    // Signed: the ₹499 first hire may still be due (send() checks the record; nothing if paid or not asked).
    if (stage === 'C' || stage === 'E') return { template: 'biz_steps_left_pay', step: 'first_hire_payment' };
    return null;
  }
  if (profileKind === 'referral') {
    if (reminder !== 1 || !['B', 'C', 'D'].includes(stage)) return null;
    const template = PARTNER_STEPS_LEFT[step];
    return template ? { template, step } : null;
  }
  return null;
}

@Injectable()
export class SignupWhatsAppNudgeService {
  private readonly logger = new Logger(SignupWhatsAppNudgeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly messaging: MessagingService,
    private readonly consentLinks: ConsentLinkService,
    @Optional() private readonly pricing?: PricingService,
  ) {}

  async nudge(reminder: SignupReminder): Promise<NudgeOutcome> {
    const tracker = await this.prisma.signupTracker.findUnique({
      where: { id: reminder.trackerId },
      select: { subjectType: true, subjectId: true, contactConsent: true, outcome: true },
    });
    if (!tracker?.subjectId || !tracker.subjectType || !tracker.contactConsent || tracker.outcome !== 'open') return 'skipped';
    const choice = chooseNudge(reminder.profileKind, reminder.stage, reminder.missing, reminder.reminder);
    if (!choice) return 'skipped';
    const subjectType = tracker.subjectType;
    const subjectId = tracker.subjectId;
    // Once per person and message, whichever path sent it (the registration link nudges use the same keys).
    const earlier = await this.prisma.messageLog.findFirst({
      where: { subjectType, subjectId, template: choice.template, relatedId: choice.step, status: { notIn: ['failed', 'blocked'] } },
      select: { id: true },
    });
    if (earlier) return 'skipped';
    // Automatic messages off (1 Jan 2027): no link is made for a message that will not go.
    if (await this.messaging.automaticStopped({ template: choice.template })) return 'skipped';
    if (await this.messaging.messagingBlocked(subjectType, subjectId, choice.template)) return 'skipped';
    try {
      return await this.send(choice, subjectType, subjectId);
    } catch (error) {
      this.logger.warn(`WhatsApp reminder ${choice.template} for sign-up ${reminder.trackerId} failed: ${(error as Error).message}`);
      return 'failed';
    }
  }

  private async amountText(kind: 'first_hire' | 'referral', override?: number | null): Promise<string | null> {
    if (override) return formatINR(override);
    const policy = this.pricing ? await this.pricing.current() : null;
    if (!policy) return null;
    return formatINR(kind === 'first_hire' ? policy.firstHireFeePaise : policy.referralPayoutPaise);
  }

  /** 'skipped' when the record says there is nothing to remind about; 'failed' when the send did not go out. */
  private async send(choice: NudgeChoice, subjectType: string, subjectId: string): Promise<NudgeOutcome> {
    const outcome = (result: { status: string }): NudgeOutcome => (result.status === 'sent' ? 'sent' : 'failed');
    const base = { subjectType, subjectId, relatedType: 'registration_step', relatedId: choice.step, contactAttempt: false } as const;
    if (choice.template === 'registration_stopped' || choice.template === 'payment_stuck') {
      const seeker = await this.prisma.jobSeeker.findUnique({ where: { id: subjectId }, select: { name: true, paymentReceivedAt: true, anonymisedAt: true } });
      if (!seeker || seeker.anonymisedAt || seeker.paymentReceivedAt) return 'skipped';
      // A fresh link that resumes at his step; the one he has open in the app keeps working.
      const issued = await this.consentLinks.createLink(subjectId, { sms: false, revokeOthers: false, issuedTo: 'whatsapp_nudge' });
      const link = publicPageLink('registration', issued.token);
      const variables: Record<string, string> = choice.template === 'payment_stuck'
        ? { firstName: firstName(seeker.name), link }
        : { firstName: firstName(seeker.name), step: STEP_WORDS[choice.step] ?? choice.step, link };
      return outcome(await this.messaging.sendPreferWhatsApp({ ...base, template: choice.template, variables }));
    }
    if (choice.template === 'biz_steps_left_agreement' || choice.template === 'biz_steps_left_pay') {
      const business = await this.prisma.business.findUnique({
        where: { id: subjectId },
        select: { name: true, code: true, ownerName: true, anonymisedAt: true, firstHireRequired: true, firstHirePaidAt: true, firstHirePlan: true, firstHireFeePaise: true },
      });
      if (!business || business.anonymisedAt) return 'skipped';
      const amount = await this.amountText('first_hire', business.firstHireFeePaise);
      if (!amount) return 'skipped';
      const who = { firstName: firstName(business.ownerName), businessName: business.name, code: business.code, amount };
      if (choice.template === 'biz_steps_left_pay') {
        // Only while the ₹499 first hire is asked and not paid (agreement 1.3 or later: firstHireRequired).
        // Owner, 20 Dec 2026: nothing is asked on the "15% at selection" plan (upfrontFirstHireDue).
        if (!upfrontFirstHireDue(business)) return 'skipped';
        return outcome(await this.messaging.sendPreferWhatsApp({ ...base, template: 'biz_steps_left_pay', variables: who }));
      }
      // Stage B (from the tracker's records) already says the agreement is not signed.
      const issued = await this.consentLinks.createAgreementLink(subjectId, null, undefined, { sms: false, issuedTo: 'whatsapp_nudge' });
      const link = publicPageLink('businessAgreement', issued.token);
      return outcome(await this.messaging.sendPreferWhatsApp({ ...base, template: 'biz_steps_left_agreement', variables: { ...who, link } }));
    }
    const partner = await this.prisma.referral.findUnique({ where: { id: subjectId }, select: { name: true, code: true, anonymisedAt: true } });
    if (!partner || partner.anonymisedAt) return 'skipped';
    // The one partner link resumes every step (terms → selfie → ID → UPI).
    const issued = await this.consentLinks.createReferralTermsLink(subjectId, null, undefined, { sms: false, revokeOthers: false, issuedTo: 'whatsapp_nudge' });
    const link = publicPageLink('referralRegistration', issued.token);
    const variables: Record<string, string> = { firstName: firstName(partner.name), referralCode: partner.code, link };
    if (choice.template === 'rp_steps_left_upi') {
      const amount = await this.amountText('referral');
      if (!amount) return 'skipped';
      variables.amount = amount;
    }
    return outcome(await this.messaging.sendPreferWhatsApp({ ...base, template: choice.template, variables }));
  }
}
