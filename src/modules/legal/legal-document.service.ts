import type { TickProof } from '../../common/page-gate/page-gate.service';
import { Injectable, Optional } from '@nestjs/common';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { APP_INTERVIEWS_SWITCH } from '../../common/runtime-switch/runtime-switch.keys';
import type { BusinessPlanKey, JobSeekerPaymentKind } from './content/two-part-terms.en';
import { Prisma, PricingPolicy } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { PricingService } from '../pricing/pricing.service';
import { CONSENT_NOTICES, GUARANTEE_START_NOTICE } from '../consent/consent-notices';
import {
  DEFAULT_NOTICE_VERSION,
  JOB_SEEKER_CONSENT_PURPOSES,
  JOB_SEEKER_REQUIRED_CONSENT_PURPOSES,
} from '../consent/consent.constants';
import {
  grievanceContact,
  LEGAL_DOCUMENT_VERSIONS,
  LegalCompanyDetails,
  LegalDocumentKey,
  LegalNumbers,
  renderLegalDocument,
  RenderedLegalDocument,
} from './legal-documents';
import { LegalLanguage } from './legal-document.types';
import { legalStatusOf, LegalStatus, LegalSubjectType } from './legal-status';

export const TERMS_TWO_PART_SWITCH = 'terms_two_part';

type Client = PrismaService | Prisma.TransactionClient;
export type { LegalStatus, LegalSubjectType } from './legal-status';

export type AcceptedText = Pick<RenderedLegalDocument, 'hash' | 'key' | 'version' | 'language' | 'html'>;

export interface RecordAcceptanceInput {
  subjectType: LegalSubjectType;
  subjectId: string;
  rendered: AcceptedText;
  context: 'registration' | 'payment_terms' | 'agreement' | 'partner_terms' | 'reconsent';
  method: string;
  otpRequestId?: string | null;
  /** NO_CODE_PROOF: how the number was proved when no code was typed, with the link, hashed IP and device. Absent: as before. */
  proof?: TickProof | null;
  noticeVersion?: string | null;
  purposes?: string[];
  acceptedAt: Date;
}


export function legalNumbersFrom(policy: PricingPolicy): LegalNumbers {
  return {
    activationFeePaise: policy.activationFeePaise,
    firstPartPaise: policy.firstPaymentPaise,
    jobSeekerGuaranteeDays: policy.jobSeekerGuaranteeDays,
    offerReplyHours: policy.offerReplyHours,
    maxHits: policy.maxHits,
    firstHireFeePaise: policy.firstHireFeePaise,
    firstHireRefundDays: policy.firstHireRefundDays,
    firstHireRefundTurnDowns: policy.firstHireRefundTurnDowns,
    registrationLinkValidHours: policy.registrationLinkValidHours,
    paymentOnlyLinkMinutes: policy.paymentOnlyLinkMinutes,
    placementFeePercent: policy.placementFeePercent,
    gstPercent: policy.gstPercent,
    placementPaymentDueHours: policy.placementPaymentDueHours,
    interviewResultEscalateHours: policy.interviewResultEscalateHours,
    replacementWindowDays: policy.replacementWindowDays,
    maxFreeReplacements: policy.maxFreeReplacements,
    maxReplacementRejections: policy.maxReplacementRejections,
    replacementSearchDays: policy.replacementSearchDays,
    claimReportDays: policy.claimReportDays,
    claimDecisionHours: policy.claimDecisionHours,
    noBypassMonths: policy.noBypassMonths,
    noBypassPenaltyPercent: policy.noBypassPenaltyPercent,
    referralPayoutPaise: policy.referralPayoutPaise,
    payoutDetailsCoolingHours: policy.payoutDetailsCoolingHours,
    appSeekerInterviews: policy.appSeekerInterviews,
    appSeekerPayHours: policy.appSeekerPayHours,
    appFullPlanPeople: policy.appFullPlanPeople,
    appFreeRebookings: policy.appFreeRebookings,
  };
}

/** What the consent page's short box says in numbers (see jobSeekerShortNumbers). Money in paise. */
export interface JobSeekerShortNumbers {
  feePaise: number;
  /** null while the terms say "paid once" (switch terms_two_part off). */
  firstPartPaise: number | null;
  secondPartPaise: number | null;
  guaranteeDays: number;
  offerReplyHours: number;
}

/** prisma: PricingPolicy.companyLegalName @default. */
const SETTINGS_DEFAULT_LEGAL_NAME = 'Laboura Private Limited';

/** A setting's text, or null when it is not set (blank counts as not set). */
function envText(key: string): string | null {
  const v = process.env[key]?.trim();
  return v ? v : null;
}

/** The CEO's Settings value wins; the server setting is the fallback; blank is "not set". */
function pick(settingsValue: string | null | undefined, envKey: string): string | null {
  const v = typeof settingsValue === 'string' ? settingsValue.trim() : '';
  return v ? v : envText(envKey);
}

/**
 * The company details for invoices, legal texts and the customer app (10 Dec 2026): the CEO's
 * Settings win, then the server settings COMPANY_LEGAL_NAME, COMPANY_CIN, COMPANY_ADDRESS,
 * COMPANY_GSTIN, GRIEVANCE_OFFICER_NAME, GRIEVANCE_OFFICER_PHONE and GRIEVANCE_OFFICER_EMAIL.
 */
export function legalCompanyFrom(policy: Pick<PricingPolicy, 'companyLegalName' | 'companyGstin' | 'companyAddress'> & Partial<PricingPolicy>): LegalCompanyDetails {
  return {
    // The Settings column defaults to "Laboura Private Limited"; that default never hides COMPANY_LEGAL_NAME.
    legalName: pick(policy.companyLegalName === SETTINGS_DEFAULT_LEGAL_NAME ? null : policy.companyLegalName, 'COMPANY_LEGAL_NAME') || SETTINGS_DEFAULT_LEGAL_NAME,
    cin: pick(policy.companyCin, 'COMPANY_CIN'),
    registeredOffice: pick(policy.companyAddress, 'COMPANY_ADDRESS'),
    gstin: pick(policy.companyGstin, 'COMPANY_GSTIN'),
    grievanceOfficerName: pick(policy.grievanceOfficerName, 'GRIEVANCE_OFFICER_NAME'),
    grievanceOfficerPhone: pick(policy.grievanceOfficerPhone, 'GRIEVANCE_OFFICER_PHONE'),
    grievanceOfficerEmail: pick(policy.grievanceOfficerEmail, 'GRIEVANCE_OFFICER_EMAIL'),
  };
}

/** What GET /customer-api/v1/config shows about the company: public facts only, null when not set. */
export interface PublicCompanyDetails {
  legalName: string;
  cin: string | null;
  registeredOffice: string | null;
  gstin: string | null;
  grievanceOfficer: { name: string | null; phone: string | null; email: string | null };
}

export function publicCompanyDetails(policy: (Pick<PricingPolicy, 'companyLegalName' | 'companyGstin' | 'companyAddress'> & Partial<PricingPolicy>) | null): PublicCompanyDetails {
  const c = legalCompanyFrom(policy ?? { companyLegalName: SETTINGS_DEFAULT_LEGAL_NAME, companyGstin: null, companyAddress: null });
  return {
    legalName: c.legalName,
    cin: c.cin,
    registeredOffice: c.registeredOffice,
    gstin: c.gstin,
    grievanceOfficer: { name: c.grievanceOfficerName, phone: c.grievanceOfficerPhone, email: c.grievanceOfficerEmail },
  };
}

/**
 * The legal documents as the software shows them (Master Guide rev 176):
 * rendered from the versioned content with today's Settings, recorded with
 * the exact text each time someone accepts, and the check for who must
 * accept a newer version.
 */
@Injectable()
export class LegalDocumentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    @Optional() private readonly switches?: RuntimeSwitchService,
  ) {}

  /** Switch terms_two_part (default off). A switch that cannot be read counts as off: the text stays as before. */
  async twoPartOn(): Promise<boolean> {
    if (!this.switches) return false;
    try {
      return await this.switches.isOn(TERMS_TWO_PART_SWITCH);
    } catch {
      return false;
    }
  }

  /**
   * The numbers in the consent page's short box (30 Dec 2026): the same Settings, the same switch and the same rounding as the
   * terms on that page, so the box can never name another amount. The two parts are there only while the terms name them.
   */
  async jobSeekerShortNumbers(): Promise<JobSeekerShortNumbers> {
    const [policy, twoPart] = await Promise.all([this.pricing.current(), this.twoPartOn()]);
    const n = legalNumbersFrom(policy);
    const first = n.firstPartPaise;
    return {
      feePaise: n.activationFeePaise,
      firstPartPaise: twoPart && typeof first === 'number' ? first : null,
      secondPartPaise: twoPart && typeof first === 'number' ? Math.max(0, n.activationFeePaise - first) : null,
      guaranteeDays: n.jobSeekerGuaranteeDays,
      offerReplyHours: n.offerReplyHours,
    };
  }

  /** Switch app_interviews. A switch that cannot be read counts as off: the text stays as before. */
  async appInterviewsOn(): Promise<boolean> {
    return this.switches ? this.switches.isOn(APP_INTERVIEWS_SWITCH).catch(() => false) : false;
  }

  async company(): Promise<LegalCompanyDetails> {
    return legalCompanyFrom(await this.pricing.current());
  }

  /** The public company block: every public page footer and the app's Privacy screen. */
  async publicCompany(language: LegalLanguage = 'en') {
    const company = await this.company();
    return {
      legalName: company.legalName,
      cin: company.cin,
      registeredOffice: company.registeredOffice,
      gstin: company.gstin,
      grievanceOfficer: {
        name: company.grievanceOfficerName,
        phone: company.grievanceOfficerPhone,
        email: company.grievanceOfficerEmail,
      },
      grievanceContact: grievanceContact(company, language),
      versions: LEGAL_DOCUMENT_VERSIONS,
      noticeVersion: DEFAULT_NOTICE_VERSION,
    };
  }

  /**
   * Renders a document. `numbers` can carry figures frozen earlier (the
   * business agreement keeps the fee and no-bypass numbers of the day its
   * link was sent); everything else comes from today's Settings. A caller
   * that has already read Settings passes that policy, so one link is built
   * from one reading of Settings.
   */
  async render(
    key: LegalDocumentKey,
    language: LegalLanguage,
    numbers: Partial<LegalNumbers> = {},
    policyRead?: Parameters<typeof legalNumbersFrom>[0] & Parameters<typeof legalCompanyFrom>[0],
    /** Switch terms_two_part: the link's payment kind (job seeker) or plan (business), which puts the box in the text. Ignored while the switch is off. */
    boxFor: { payment?: JobSeekerPaymentKind; plan?: BusinessPlanKey; /** Shown or accepted inside the Laboura app: the paid-interviews wording while `app_interviews` is on. */ app?: boolean } = {},
  ): Promise<RenderedLegalDocument> {
    const policy = policyRead ?? (await this.pricing.current());
    if (boxFor.app && (await this.appInterviewsOn())) {
      return renderLegalDocument(key, language, { ...legalNumbersFrom(policy), ...numbers }, legalCompanyFrom(policy), { twoPart: false, app: true });
    }
    const twoPart = await this.twoPartOn();
    return renderLegalDocument(
      key, language, { ...legalNumbersFrom(policy), ...numbers }, legalCompanyFrom(policy),
      twoPart ? { twoPart: true, ...(boxFor.payment ? { payment: boxFor.payment } : {}), ...(boxFor.plan ? { plan: boxFor.plan } : {}) } : undefined,
    );
  }

  /** The document plus, for job seekers and partners, the itemised ticks (consent-notices.ts). */
  async publicDocument(key: LegalDocumentKey, language: LegalLanguage, app = false) {
    const rendered = await this.render(key, language, {}, undefined, { app });
    return {
      key: rendered.key,
      version: rendered.version,
      language: rendered.language,
      title: rendered.title,
      summary: rendered.summary,
      summaryHtml: rendered.summaryHtml,
      bodyHtml: rendered.bodyHtml,
      hash: rendered.hash,
      noticeVersion: key === 'job_seeker_terms' ? DEFAULT_NOTICE_VERSION : null,
      /** Notice 1.3 (rev 211): the line shown above the job seeker's ticks, word for word. */
      consentNotice: key === 'job_seeker_terms' ? GUARANTEE_START_NOTICE : null,
      consents: consentTicks(key, language, app && (await this.appInterviewsOn())),
      /** Business sign-up in the app: what Laboura may use, asked apart from the agreement and stored with these words. */
      ...(key === 'business_agreement' && app ? { signupPermissions: BUSINESS_SIGNUP_PERMISSIONS, signupNoticeVersion: BUSINESS_SIGNUP_NOTICE_VERSION } : {}),
    };
  }

  /** Stores the exact text (once per hash) and the acceptance. */
  async recordAcceptance(input: RecordAcceptanceInput, client: Client = this.prisma) {
    const { rendered } = input;
    await client.legalDocumentText.upsert({
      where: { hash: rendered.hash },
      create: { hash: rendered.hash, documentKey: rendered.key, version: rendered.version, language: rendered.language, html: rendered.html },
      update: {},
    });
    return client.legalAcceptance.create({
      data: {
        subjectType: input.subjectType,
        subjectId: input.subjectId,
        documentKey: rendered.key,
        version: rendered.version,
        language: rendered.language,
        textHash: rendered.hash,
        context: input.context,
        method: input.method,
        otpRequestId: input.otpRequestId ?? null,
        proofMethod: input.proof?.method ?? null,
        proofRef: input.proof?.ref ?? null,
        proofLinkId: input.proof?.linkId ?? null,
        proofPhoneLast4: input.proof?.phoneLast4 ?? null,
        proofIpHash: input.proof?.ipHash ?? null,
        proofDevice: input.proof?.device ?? null,
        noticeVersion: input.noticeVersion ?? null,
        purposes: input.purposes ?? [],
        acceptedAt: input.acceptedAt,
      },
    });
  }

  /** Stores a signed copy's exact HTML (the business agreement keeps its own copy too). */
  async storeText(rendered: AcceptedText, client: Client = this.prisma) {
    await client.legalDocumentText.upsert({
      where: { hash: rendered.hash },
      create: { hash: rendered.hash, documentKey: rendered.key, version: rendered.version, language: rendered.language, html: rendered.html },
      update: {},
    });
  }

  async acceptances(subjectType: LegalSubjectType, subjectId: string) {
    return this.prisma.legalAcceptance.findMany({
      where: { subjectType, subjectId },
      orderBy: { acceptedAt: 'desc' },
      select: { id: true, documentKey: true, version: true, language: true, context: true, method: true, otpRequestId: true, noticeVersion: true, purposes: true, acceptedAt: true, textHash: true },
    });
  }

  /** Item 12 (3 Dec 2026): what the signed-copy page shows: the exact text, which document, and when. */
  async acceptanceForCopy(id: string): Promise<{ html: string; documentKey: string; version: string; acceptedAt: Date } | null> {
    const row = await this.prisma.legalAcceptance.findUnique({ where: { id }, select: { documentKey: true, version: true, acceptedAt: true, text: { select: { html: true } } } });
    return row ? { html: row.text.html, documentKey: row.documentKey, version: row.version, acceptedAt: row.acceptedAt } : null;
  }

  /** The latest acceptance of one document by one person (the copy the app and pages link to). */
  latestAcceptanceId(subjectType: LegalSubjectType, subjectId: string, documentKey: string): Promise<string | null> {
    return this.prisma.legalAcceptance
      .findFirst({ where: { subjectType, subjectId, documentKey }, orderBy: { acceptedAt: 'desc' }, select: { id: true } })
      .then((row) => row?.id ?? null);
  }

  async acceptanceText(id: string): Promise<string | null> {
    const row = await this.prisma.legalAcceptance.findUnique({ where: { id }, select: { text: { select: { html: true } } } });
    return row?.text.html ?? null;
  }

  /** Has this person accepted the current version? (legal-status.ts) */
  status(subjectType: LegalSubjectType, subjectId: string): Promise<LegalStatus> {
    return legalStatusOf(this.prisma, subjectType, subjectId);
  }
}

/** The ticks a document asks for, in the person's language, from consent-notices.ts. */
export function consentTicks(key: LegalDocumentKey, language: LegalLanguage, app = false) {
  const purposes: { purpose: string; required: boolean }[] =
    key === 'job_seeker_terms'
      ? JOB_SEEKER_CONSENT_PURPOSES.map((purpose) => ({ purpose, required: (JOB_SEEKER_REQUIRED_CONSENT_PURPOSES as readonly string[]).includes(purpose) }))
      : key === 'referral_terms'
        ? [
            { purpose: 'agreement_terms', required: true },
            { purpose: 'call_recording', required: true },
            { purpose: 'aadhaar_verification', required: true },
          ]
        : [
            { purpose: 'agreement_terms', required: true },
            { purpose: 'agreement_authority', required: true },
            { purpose: 'call_recording', required: true },
          ];
  const notices = key === 'job_seeker_terms' ? CONSENT_NOTICES : key === 'referral_terms' ? REFERRAL_CONSENT_NOTICES : app ? BUSINESS_APP_CONSENT_NOTICES : BUSINESS_CONSENT_NOTICES;
  return purposes.map((p) => ({ ...p, title: notices[p.purpose][language].title, description: notices[p.purpose][language].description, withdrawal: notices[p.purpose][language].withdrawal ?? null }));
}

type Notice = Record<LegalLanguage, { title: string; description: string; withdrawal?: string }>;

/** Referral Partner Terms v1.0, "Your consent". */
export const REFERRAL_CONSENT_NOTICES: Record<string, Notice> = {
  agreement_terms: {
    en: { title: 'Referral Partner Terms', description: 'I agree to these Referral Partner Terms, including that I am not a Laboura employee or agent, that I will never take money from job seekers or promise jobs, and the payout and TDS rules.' },
  },
  call_recording: {
    en: { title: 'Call recording', description: 'I consent to calls with Laboura being recorded for verification, coordination and quality.' },
  },
  aadhaar_verification: {
    en: { title: 'ID check and selfie', description: 'I consent to Laboura checking my ID (Aadhaar Secure QR or another ID) and taking a live selfie, keeping only what clause 9.2 lists.' },
  },
};

/** The business's sign-up in the Laboura app (27 Dec 2026): the agreement and the use of data are asked apart. */
export const BUSINESS_SIGNUP_NOTICE_VERSION = 'app-1.0';
export const BUSINESS_SIGNUP_PERMISSIONS = [
  { purpose: 'business_matching', required: true, title: 'Use my details', description: 'Laboura may use my business details, my name and my mobile number to find people who fit, fix interviews and take payments.' },
  { purpose: 'business_profile_sharing', required: true, title: 'Show my business', description: 'Laboura may show my kind of business and area to job seekers. They see the name, the address and who to ask for only after an interview is fixed. They never see my number.' },
] as const;

/** The same ticks as below, in the words of an owner who agrees inside the app. */
export const BUSINESS_APP_CONSENT_NOTICES: Record<string, Notice> = {
  agreement_terms: {
    en: { title: 'I agree to the Business Hiring Agreement', description: 'I had the chance to read all of it, with the two ways to pay, the replacement rules and the no-bypass rule.' },
  },
  agreement_authority: {
    en: { title: 'I am the owner', description: 'I own this business, or I have the right to agree for it.' },
  },
  call_recording: {
    en: { title: 'Record my calls', description: 'Laboura may record my calls with Laboura, and the calls it connects with workers, to check quality and settle complaints.' },
  },
};

/** Business Hiring Agreement v1.1, "Signing by OTP". */
export const BUSINESS_CONSENT_NOTICES: Record<string, Notice> = {
  agreement_terms: {
    en: { title: 'I agree to these terms', description: 'On behalf of the business, including the fee plus GST, payment at selection, the guarantee and its claim reasons, and the no-bypass rule.' },
  },
  agreement_authority: {
    en: { title: 'I have authority', description: 'I have authority to agree on the business’s behalf (as owner, manager, HR or an authorised person).' },
  },
  call_recording: {
    en: { title: 'I agree my calls with Laboura are recorded', description: 'Including calls Laboura connects with candidates, for quality, service and resolving disputes.' },
  },
};
