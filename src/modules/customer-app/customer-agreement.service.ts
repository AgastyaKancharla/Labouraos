import { APP_LEGAL_VERSION } from '../app-blue/app-legal.keys';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CustomerAuthClock } from '../../common/customer-auth/customer-auth.clock';
import { CustomerScopeService } from '../../common/customer-auth/customer-scope.service';
import { PricingService } from '../pricing/pricing.service';
import { LegalDocumentService } from '../legal/legal-document.service';
import { legalCopyLink } from '../legal/legal-copy-link';

export interface AgreementSummary {
  firstHireFeePaise: number | null;
  placementFeePercent: number;
  gstPercent: number;
  guaranteeDays: number;
  freeReplacements: number;
  replacementRefundDays: number;
  claimReportDays: number;
  bypassMonths: number;
  bypassPenaltyPercent: number;
}

/**
 * "My agreement" for the business owner (owner, 7 Dec 2026; docs/customer-app-api.md §22):
 * when he signed, which version, the numbers that bind him and a signed, expiring link to the
 * exact text he accepted (the "Download your signed copy" page, legal-copy-link.ts, item 12).
 *
 * The numbers frozen with the signed agreement are used — never today's Settings for them:
 * the fee and GST percent and the no-bypass months and penalty (`BusinessAgreement`), and the
 * ₹499 first hire (`Business.firstHireFeePaise`, frozen on signing 1.3). The guarantee days, free
 * replacements, the 15 days before a refund and the days to report a claim are not frozen on any
 * record: the claim and refund rules apply today's Settings for them, so the summary shows those.
 */
@Injectable()
export class CustomerAgreementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: CustomerScopeService,
    private readonly clock: CustomerAuthClock,
    private readonly pricing: PricingService,
    private readonly legal: LegalDocumentService,
  ) {}

  async agreement(accountId: string, profileId: string) {
    const profile = await this.scope.profile(accountId, profileId, 'business');
    // The owner only (no branch): a manager or branch profile → 403 NOT_ALLOWED.
    this.scope.assertBusinessOwner(profile);
    const businessId = profile.businessId!;
    const [agreement, business, policy, linkAcceptanceId, appAcceptanceId] = await Promise.all([
      // (the last two: the signed text of a link, and of the new app's own agreement)
      this.prisma.businessAgreement.findFirst({
        where: { businessId },
        orderBy: [{ signedAt: 'desc' }, { createdAt: 'desc' }],
        select: { version: true, signedAt: true, feePercent: true, gstPercent: true, noBypassMonths: true, noBypassPenaltyPercent: true },
      }),
      this.prisma.business.findUniqueOrThrow({ where: { id: businessId }, select: { firstHireRequired: true, firstHireFeePaise: true } }),
      this.pricing.current(),
      this.legal.latestAcceptanceId('business', businessId, 'business_agreement'),
      this.legal.latestAcceptanceId('business', businessId, 'app_business_agreement'),
    ]);
    if (!agreement) return { signedAt: null, version: null, summary: null, signedCopyUrl: null };
    const acceptanceId = agreement.version === APP_LEGAL_VERSION ? appAcceptanceId ?? linkAcceptanceId : linkAcceptanceId;
    const summary: AgreementSummary = {
      // Only an agreement with the ₹499 first hire (1.3 on) has one; the amount frozen on signing (else today's, as first-hire.service).
      firstHireFeePaise: business.firstHireRequired || business.firstHireFeePaise !== null ? business.firstHireFeePaise ?? policy.firstHireFeePaise : null,
      placementFeePercent: agreement.feePercent,
      gstPercent: agreement.gstPercent,
      guaranteeDays: policy.replacementWindowDays,
      freeReplacements: policy.maxFreeReplacements,
      replacementRefundDays: policy.replacementSearchDays,
      claimReportDays: policy.claimReportDays,
      bypassMonths: agreement.noBypassMonths,
      bypassPenaltyPercent: agreement.noBypassPenaltyPercent,
    };
    return {
      signedAt: agreement.signedAt,
      version: agreement.version,
      summary,
      // A fresh signed link each time (7 days); null when the signing kept no acceptance record (before rev 176).
      signedCopyUrl: acceptanceId ? legalCopyLink(acceptanceId, this.clock.now()) : null,
    };
  }
}
