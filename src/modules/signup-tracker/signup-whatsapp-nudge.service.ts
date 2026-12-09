import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { publicPageLink } from '../../common/public-pages';
import { ConsentLinkService } from '../consent/consent-link.service';
import { MessagingService } from '../message/messaging.service';
import { STEP_WORDS } from '../message/whatsapp-templates';
import { SignupReminder } from './signup-reminder.port';

export type NudgeOutcome = 'sent' | 'skipped' | 'failed';

/** What WhatsApp message (if any) an app sign-up gets at a reminder, and the step it is for. */
export interface NudgeChoice {
  template: 'registration_stopped' | 'payment_stuck' | 'agreement_link' | 'referral_terms_link';
  step: string;
}

function firstName(name: string | null | undefined): string {
  return (name ?? '').trim().split(/\s+/)[0] || 'there';
}

/**
 * The WhatsApp message for an app sign-up reminder (10 Dec 2026, owner: "whole WhatsApp messages
 * should go as per the flow"; "when they are in the flow, don't send any message"). The tracker
 * decides when (15 minutes after they stop, then 4 hours, quiet hours 9 PM–9 AM); this says which
 * WhatsApp goes with the push, if any. Each one goes once per person and step.
 *
 * | Who        | Stopped at                         | 1st reminder (15 min)  | 2nd (4 h)     |
 * | Job seeker | consent or selfie (stage B, C)     | registration_stopped   | nothing more  |
 * | Job seeker | payment (stage D)                  | nothing: "details saved, pay next" goes from the job seeker flow | payment_stuck |
 * | Job seeker | paid, ID left (stage E)            | nothing: "payment received, ID left" and the daily ID reminders go from the job seeker flow |
 * | Business   | agreement not signed (stage B)     | agreement_link (a fresh link) | nothing more |
 * | Partner    | terms, selfie, ID or UPI left      | referral_terms_link (the one link that resumes every partner step) | nothing more |
 *
 * Nothing before the person's record exists (stage A: only a role picked), nothing for a business
 * waiting for Laboura's own check (nothing for them to do), nothing without the contact-me tick,
 * nothing to a number marked "do not call" or "wrong number", nothing for the monthly re-engagement.
 */
export function chooseNudge(profileKind: string, stage: string, missing: string[], reminder: SignupReminder['reminder']): NudgeChoice | null {
  if (reminder === 'reengage') return null;
  const step = missing[0];
  if (!step) return null;
  if (profileKind === 'job_seeker') {
    if (stage === 'B' || stage === 'C') return reminder === 1 && (step === 'consent' || step === 'selfie') ? { template: 'registration_stopped', step } : null;
    if (stage === 'D') return reminder === 2 ? { template: 'payment_stuck', step: 'payment' } : null;
    return null;
  }
  if (profileKind === 'business') {
    return reminder === 1 && stage === 'B' && step === 'agreement' ? { template: 'agreement_link', step: 'agreement' } : null;
  }
  if (profileKind === 'referral') {
    return reminder === 1 && ['B', 'C', 'D'].includes(stage) ? { template: 'referral_terms_link', step } : null;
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
    // Once per person and step, whichever path sent it (the registration link nudges use the same keys).
    const earlier = await this.prisma.messageLog.findFirst({
      where: { subjectType, subjectId, template: choice.template, relatedId: choice.step, status: { notIn: ['failed', 'blocked'] } },
      select: { id: true },
    });
    if (earlier) return 'skipped';
    if (await this.messaging.messagingBlocked(subjectType, subjectId, choice.template)) return 'skipped';
    try {
      const sent = await this.send(choice, subjectType, subjectId);
      return sent ? 'sent' : 'failed';
    } catch (error) {
      this.logger.warn(`WhatsApp reminder ${choice.template} for sign-up ${reminder.trackerId} failed: ${(error as Error).message}`);
      return 'failed';
    }
  }

  private async send(choice: NudgeChoice, subjectType: string, subjectId: string): Promise<boolean> {
    const base = { subjectType, subjectId, relatedType: 'registration_step', relatedId: choice.step, contactAttempt: false } as const;
    if (choice.template === 'registration_stopped' || choice.template === 'payment_stuck') {
      const seeker = await this.prisma.jobSeeker.findUnique({ where: { id: subjectId }, select: { name: true, paymentReceivedAt: true, anonymisedAt: true } });
      if (!seeker || seeker.anonymisedAt || seeker.paymentReceivedAt) return false;
      // A fresh link that resumes at his step; the one he has open in the app keeps working.
      const issued = await this.consentLinks.createLink(subjectId, { sms: false, revokeOthers: false, issuedTo: 'whatsapp_nudge' });
      const link = publicPageLink('registration', issued.token);
      const variables: Record<string, string> = choice.template === 'payment_stuck'
        ? { firstName: firstName(seeker.name), link }
        : { firstName: firstName(seeker.name), step: STEP_WORDS[choice.step] ?? choice.step, link };
      return (await this.messaging.sendPreferWhatsApp({ ...base, template: choice.template, variables })).status === 'sent';
    }
    if (choice.template === 'agreement_link') {
      // Stage B (from the tracker's records) already says the agreement is not signed.
      const business = await this.prisma.business.findUnique({ where: { id: subjectId }, select: { anonymisedAt: true } });
      if (!business || business.anonymisedAt) return false;
      const issued = await this.consentLinks.createAgreementLink(subjectId, null, undefined, { sms: false, issuedTo: 'whatsapp_nudge' });
      const link = publicPageLink('businessAgreement', issued.token);
      return (await this.messaging.sendPreferWhatsApp({ ...base, template: 'agreement_link', variables: { token: issued.token, link } })).status === 'sent';
    }
    const partner = await this.prisma.referral.findUnique({ where: { id: subjectId }, select: { code: true, anonymisedAt: true } });
    if (!partner || partner.anonymisedAt) return false;
    const issued = await this.consentLinks.createReferralTermsLink(subjectId, null, undefined, { sms: false, revokeOthers: false, issuedTo: 'whatsapp_nudge' });
    const link = publicPageLink('referralRegistration', issued.token);
    return (await this.messaging.sendPreferWhatsApp({ ...base, template: 'referral_terms_link', variables: { token: issued.token, link, referralCode: partner.code } })).status === 'sent';
  }
}
