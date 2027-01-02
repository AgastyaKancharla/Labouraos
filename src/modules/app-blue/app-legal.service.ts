import { HttpStatus, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { AuditService } from '../../common/audit/audit.service';
import { CustomerAuthClock } from '../../common/customer-auth/customer-auth.clock';
import { supportContact } from '../../common/customer-auth/customer-app.constants';
import { CUSTOMER_ERROR_CODES } from '../../common/customer-auth/customer-auth.errors';
import { CustomerScopeService } from '../../common/customer-auth/customer-scope.service';
import { customerPhoneProven } from '../../common/customer-auth/customer-signin-mode';
import { PrismaService } from '../../common/prisma/prisma.service';
import { APP_BLUE_TERMS_SWITCH } from '../../common/runtime-switch/runtime-switch.keys';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { formatDateTime12IST } from '../../common/time/clock12';
import { BusinessVerificationService } from '../business/business-verification.service';
import { AGREEMENT_DOCUMENT_STORAGE, type AgreementDocumentStorage } from '../consent/agreement-document.storage';
import { maskAgreementPhone, renderSignedAgreementDocument } from '../consent/business-agreement.template';
import { legalCopyLink } from '../legal/legal-copy-link';
import { legalCompanyFrom, legalNumbersFrom } from '../legal/legal-document.service';
import { PricingService } from '../pricing/pricing.service';
import { appSwitchOn, fail, featureOff, invalid, notAllowed } from './app-blue.switches';
import { isAppLegalKey, renderAppLegal, type RenderedAppLegal } from './app-legal';
import { APP_LEGAL_VERSION, type AppLegalKey } from './app-legal.keys';

type Body = Record<string, unknown> | null | undefined;
type Client = PrismaService | Prisma.TransactionClient;
/** What each side agrees to. The data notice is only read: its permissions are asked one by one (§30.4). */
const KEY_FOR = { job_seeker: 'app_job_seeker_terms', business: 'app_business_agreement' } as const;

/**
 * The new app's own data notice, job seeker terms and business agreement, DRAFT 2.0 (docs/customer-app-api.md §30.5; switch
 * app_blue_terms, off by default: 404 FEATURE_OFF). Filled with today's Settings, and kept word for word (LegalDocumentText,
 * LegalAcceptance) when someone agrees, like the three documents in use today, which this service never touches.
 */
@Injectable()
export class AppLegalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly switches: RuntimeSwitchService,
    private readonly scope: CustomerScopeService,
    private readonly audit: AuditService,
    private readonly clock: CustomerAuthClock,
    private readonly verification: BusinessVerificationService,
    @Inject(AGREEMENT_DOCUMENT_STORAGE) private readonly agreements: AgreementDocumentStorage,
  ) {}

  on(): Promise<boolean> {
    return appSwitchOn(this.switches, APP_BLUE_TERMS_SWITCH);
  }

  async render(key: AppLegalKey): Promise<RenderedAppLegal> {
    const policy = await this.pricing.current();
    return renderAppLegal(key, legalNumbersFrom(policy), legalCompanyFrom(policy), supportContact().email);
  }

  /** Public: the text itself, no personal data. English only until the approved text is translated. */
  async document(key: string) {
    if (!(await this.on())) throw featureOff();
    if (!isAppLegalKey(key)) throw new NotFoundException('No such legal document');
    const text = await this.render(key);
    return {
      key: text.key, version: text.version, draft: true, language: text.language, title: text.title,
      summary: text.summary, sections: text.sections, hash: text.hash, openPlaces: text.openPlaces,
    };
  }

  /** What this profile agreed to, and whether it is asked now. */
  async status(accountId: string, profileId: string) {
    if (!(await this.on())) throw featureOff();
    const profile = await this.scope.profile(accountId, profileId);
    if (profile.kind === 'referral') throw notAllowed('A referral partner agrees to the partner terms in their own steps');
    const subjectId = (profile.jobSeekerId ?? profile.businessId)!;
    const last = await this.latest(profile.kind, subjectId);
    return {
      key: KEY_FOR[profile.kind],
      currentVersion: APP_LEGAL_VERSION,
      acceptedVersion: last?.version ?? null,
      acceptedAt: last?.acceptedAt ?? null,
      /** Nothing agreed yet, or an older version: the text comes before the next payment. */
      needed: last?.version !== APP_LEGAL_VERSION,
      copyUrl: last ? legalCopyLink(last.id, this.clock.now()) : null,
    };
  }

  private latest(kind: 'job_seeker' | 'business', subjectId: string) {
    return this.prisma.legalAcceptance.findFirst({
      where: { subjectType: kind, subjectId, documentKey: KEY_FOR[kind] }, orderBy: { acceptedAt: 'desc' }, select: { id: true, version: true, acceptedAt: true },
    });
  }

  /** The app's agreement comes before this business pays: only while the switch is on and the current version is not agreed. */
  async businessMustAgree(businessId: string): Promise<boolean> {
    if (!(await this.on())) return false;
    return (await this.latest('business', businessId))?.version !== APP_LEGAL_VERSION;
  }

  /** The text on the screen is the text that is kept: the app sends its hash. */
  async textFor(key: AppLegalKey, textHash: unknown): Promise<RenderedAppLegal> {
    const text = await this.render(key);
    if (text.hash !== textHash) throw fail(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.TEXT_CHANGED, 'This text changed. Load it again.', { field: 'textHash' });
    return text;
  }

  async keep(
    text: RenderedAppLegal,
    input: { subjectType: 'job_seeker' | 'business'; subjectId: string; context: 'payment_terms' | 'agreement' | 'reconsent'; purposes: string[]; sessionId: string; phone: string | null; at: Date },
    client: Client = this.prisma,
  ) {
    await client.legalDocumentText.upsert({
      where: { hash: text.hash }, create: { hash: text.hash, documentKey: text.key, version: text.version, language: text.language, html: text.html }, update: {},
    });
    return client.legalAcceptance.create({
      data: {
        subjectType: input.subjectType, subjectId: input.subjectId, documentKey: text.key, version: text.version, language: text.language, textHash: text.hash,
        context: input.context, method: 'in_app', otpRequestId: null, proofMethod: 'app_session', proofRef: `customer-session:${input.sessionId}`,
        proofPhoneLast4: input.phone?.slice(-4) ?? null, purposes: input.purposes, acceptedAt: input.at,
      },
    });
  }

  /**
   * The owner agrees to the business agreement in the app: two ticks (keep people's details safe; read and agree), on a number a
   * code has proven. It makes the same signed record as the agreement on a link, so every rule that asks "is it signed?" holds.
   * Call recording is not part of it: that is the person's own permission (§30.4).
   */
  async signAgreement(accountId: string, sessionId: string, profileId: string, body: Body) {
    if (!(await this.on())) throw featureOff();
    const profile = await this.scope.profile(accountId, profileId, 'business');
    this.scope.assertBusinessOwner(profile);
    if (body?.keepDetailsSafe !== true) throw invalid('Tick that you keep people\'s details safe', 'keepDetailsSafe');
    if (body?.agree !== true) throw invalid('Tick that you have read the agreement and agree', 'agree');
    const text = await this.textFor('app_business_agreement', body.textHash);
    const businessId = profile.businessId!;
    const [account, business, policy, previous] = await Promise.all([
      this.prisma.customerAccount.findUniqueOrThrow({ where: { id: accountId }, select: { phone: true, phoneVerifiedAt: true, status: true } }),
      this.prisma.business.findUniqueOrThrow({ where: { id: businessId } }),
      this.pricing.current(),
      this.latest('business', businessId),
    ]);
    if (account.status === 'deletion_requested') throw fail(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.DELETION_PENDING, 'This account is being deleted. Cancel the deletion first.');
    if (!customerPhoneProven(account)) throw fail(HttpStatus.FORBIDDEN, CUSTOMER_ERROR_CODES.PHONE_REQUIRED, 'Confirm your mobile number with a code first');
    if (previous?.version === APP_LEGAL_VERSION) return { signed: true, version: previous.version, signedAt: previous.acceptedAt, alreadySigned: true, copyUrl: legalCopyLink(previous.id, this.clock.now()) };

    const at = this.clock.now();
    const ticks = ['agreement_terms', 'agreement_authority', 'candidate_data_terms'];
    const signedName = business.ownerName?.trim() || business.name;
    const maskedPhone = maskAgreementPhone(account.phone!);
    const copy = renderSignedAgreementDocument(text.html, {
      businessName: business.legalName || business.name, businessCode: business.code, signedName, signedRole: business.contactRole ?? 'owner', maskedPhone,
      otpRequestId: null, proofMethod: 'app_session', signedAtIst: formatDateTime12IST(at), version: text.version, language: 'en', ticks, onboardedBy: null,
      billingEmail: business.billingEmail ?? null, planLabel: null,
    });
    const documentStoragePath = `business-agreements/${businessId}/app-${text.version}-${at.getTime()}.html`;
    await this.agreements.put(documentStoragePath, Buffer.from(copy, 'utf8'), 'text/html; charset=utf-8');
    const acceptance = await this.prisma.$transaction(async (tx) => {
      // Two taps at once: the second finds the first one's signature.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`app-agreement:${businessId}`}))`;
      const done = await tx.legalAcceptance.findFirst({ where: { subjectType: 'business', subjectId: businessId, documentKey: text.key, version: text.version } });
      if (done) return done;
      await tx.businessAgreement.create({
        data: {
          businessId, version: text.version, termsHash: text.hash, noBypassMonths: policy.noBypassMonths, noBypassPenaltyPercent: policy.noBypassPenaltyPercent,
          feePercent: policy.placementFeePercent, gstPercent: policy.gstPercent, signedName, signedPhone: maskedPhone, signedRole: business.contactRole ?? 'owner',
          otpRequestId: null, proofMethod: 'app_session', proofRef: `customer-session:${sessionId}`, proofPhoneLast4: account.phone!.slice(-4), signedAt: at, documentStoragePath,
        },
      });
      // As on a link: candidates outside the app come only after the first hire fee.
      await tx.business.update({ where: { id: businessId }, data: { firstHireRequired: true, firstHireFeePaise: policy.firstHireFeePaise } });
      return this.keep(text, { subjectType: 'business', subjectId: businessId, context: previous ? 'reconsent' : 'agreement', purposes: ticks, sessionId, phone: account.phone, at }, tx);
    });
    if (business.appCheckStatus === 'passed') await this.verification.advanceToPendingTlCheckIfReady(businessId);
    await this.audit.log({
      actorId: `customer:${accountId}`, action: 'business_agreement.signed_in_app', entityType: 'business', entityCode: business.code, city: business.city,
      after: { version: text.version, termsHash: text.hash, ticks }, changedFields: ['agreement'],
    });
    return { signed: true, version: acceptance.version, signedAt: acceptance.acceptedAt, alreadySigned: false, copyUrl: legalCopyLink(acceptance.id, at) };
  }
}
