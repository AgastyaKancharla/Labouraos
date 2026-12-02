import { Injectable, OnModuleInit, Optional } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { ConsentLinkService } from '../consent/consent-link.service';
import { OtherIdApproved, OtherIdDecisionHooks, OtherIdFollowUp } from '../aadhaar-qr/other-id-decision-hooks';

/**
 * Item 25 (3 Dec 2026): a referral partner who used a PAN, driving licence or voter ID waits for the
 * Team Lead's check, and nobody told them when it was approved, so they might never come back to add
 * their UPI. When it is approved, they get `referral_terms_link` again ("Your Laboura referral
 * partner ID is … Finish your registration here: …") with a fresh link that opens at the next step.
 * Nothing is sent when their payout details are already saved or the partner is paused.
 */
@Injectable()
export class ReferralIdApprovedFollowUp implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly consentLinks: ConsentLinkService,
    @Optional() private readonly hooks?: OtherIdDecisionHooks,
  ) {}

  onModuleInit(): void {
    this.hooks?.onApproved('referral', (event) => this.afterApproved(event));
  }

  async afterApproved(event: OtherIdApproved): Promise<OtherIdFollowUp> {
    const referral = await this.prisma.referral.findUnique({ where: { id: event.subjectId }, select: { id: true, pausedAt: true } });
    if (!referral) return { status: 'skipped', reason: 'not_found' };
    if (referral.pausedAt) return { status: 'skipped', reason: 'paused' };
    const hasPayout = await this.prisma.payoutAccount.count({ where: { ownerType: 'referral', ownerId: referral.id, status: { not: 'superseded' } } });
    if (hasPayout > 0) return { status: 'none', reason: null };
    const link = await this.consentLinks.createReferralTermsLink(referral.id, event.actor.id);
    return link.sentBy ? { status: 'sent', reason: null } : { status: 'skipped', reason: 'not_delivered' };
  }
}
