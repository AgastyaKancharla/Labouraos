import { Injectable, Logger, OnModuleInit, Optional } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { OtherIdDecisionHooks, type OtherIdApproved, type OtherIdFollowUp } from '../aadhaar-qr/other-id-decision-hooks';
import { ConsentLinkService } from '../consent/consent-link.service';

/**
 * 3 Dec 2026 (deep check item 25). A referral partner whose other ID (PAN,
 * driving licence, voter ID) waited for a Team Lead was told nothing when it
 * was approved, and his old link may have expired. Now, while his registration
 * is not finished (no UPI or bank on record), he gets referral_terms_link with a
 * fresh link that opens at his next step. Never undoes the decision.
 */
@Injectable()
export class ReferralIdApprovedListener implements OnModuleInit {
  private readonly logger = new Logger(ReferralIdApprovedListener.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly consentLinks: ConsentLinkService,
    @Optional() private readonly hooks?: OtherIdDecisionHooks,
  ) {}

  onModuleInit(): void {
    this.hooks?.onApproved('referral', (event) => this.afterApproved(event));
  }

  async afterApproved(event: OtherIdApproved): Promise<OtherIdFollowUp> {
    const partner = await this.prisma.referral.findUnique({ where: { id: event.subjectId }, select: { id: true, language: true, anonymisedAt: true } });
    if (!partner || partner.anonymisedAt) return { status: 'skipped', reason: 'not_found' };
    const done = await this.prisma.payoutAccount.findFirst({ where: { ownerType: 'referral', ownerId: partner.id, status: { not: 'superseded' } }, select: { id: true } });
    if (done) return { status: 'none', reason: null };
    const sent = await this.consentLinks.createReferralTermsLink(partner.id, event.actor.id, partner.language ?? undefined, { revokeOthers: false });
    if (!sent.success) {
      this.logger.warn(`Registration link after the approved ID was not sent to referral ${partner.id}`);
      return { status: 'skipped', reason: 'not_sent' };
    }
    return { status: 'sent', reason: null };
  }
}
