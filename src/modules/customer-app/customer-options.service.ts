import { BUSINESS_TYPE_GROUPS, BUSINESS_TYPE_OTHER_MAX, PICKABLE_BUSINESS_TYPES } from '../business/business-types';
import { HttpStatus, Injectable } from '@nestjs/common';
import { legalMinimumByZone, legalMinimumFor, minimumWageTable } from '../trade/minimum-wage';
import { LegalDocumentService } from '../legal/legal-document.service';
import { LEGAL_DOCUMENT_FOR_SUBJECT } from '../legal/legal-documents';
import { isLegalLanguage } from '../legal/legal-document.types';
import { CustomerSignInService } from '../customer-account/customer-sign-in.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CustomerScopeService } from '../../common/customer-auth/customer-scope.service';
import { CUSTOMER_ERROR_CODES, CustomerApiError } from '../../common/customer-auth/customer-auth.errors';
import { CUSTOMER_BUSINESS_ROLES, CUSTOMER_LANGUAGES } from '../../common/customer-auth/customer-app.constants';
import { PricingService } from '../pricing/pricing.service';
import { loadTradeResolver } from '../trade/related-trades';
import { monthlyAmount } from '../vacancy/matching.service';
import { CustomerAuthClock } from '../../common/customer-auth/customer-auth.clock';
import { findPlaces, placesAround } from '../../common/geo/indian-places';
import { JOB_TYPES, REGISTRATION_WINDOWS, SHIFT_PREFERENCES } from '../job-seeker/job-seeker.validator';
import {
  EMPLOYEE_COUNT_BANDS,
  HIRING_FREQUENCIES,
  YEARS_RUNNING_BANDS,
} from '../business/business.constants';
import { VACANCY_EXTRAS } from '../vacancy/vacancy.constants';
import { ConsentLinkService } from '../consent/consent-link.service';
import { legalCopyLink } from '../legal/legal-copy-link';

/** Languages people commonly speak in Bengaluru: suggestions; the form also takes others. */
/** The furthest anyone can choose to travel in the app. */
const AROUND_KM = 20;
/** "Shops have paid up to": vacancies saved this many days back, and no figure from fewer than this many of them. */
const PAID_MAX_DAYS = 180;
const PAID_MAX_MIN_VACANCIES = 2;

function pointOf(lat: unknown, lng: unknown): { latitude: number; longitude: number } | null {
  const latitude = typeof lat === 'string' && lat.trim() ? Number(lat) : Number.NaN;
  const longitude = typeof lng === 'string' && lng.trim() ? Number(lng) : Number.NaN;
  return Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 ? { latitude, longitude } : null;
}

const SPOKEN_LANGUAGE_SUGGESTIONS = ['Kannada', 'Hindi', 'English', 'Tamil', 'Telugu', 'Malayalam', 'Marathi', 'Bengali', 'Odia', 'Urdu'];
const REFERRAL_INDIVIDUAL_ROLES = ['auto_driver', 'shop_staff', 'shop_owner', 'security_guard', 'existing_worker', 'other'];
const CALLBACK_TOPICS = ['signup', 'payment', 'interview', 'refund', 'payout', 'vacancy', 'profile_change', 'other'];

/**
 * What the app's registration and vacancy forms need to show (Agent B's ask):
 * the managed area and trade lists with the market salary ranges, the legal
 * minimum wage per level, and the fixed choices of the agent's forms. Only
 * data that is fine for any signed-in customer to see — no people, no money
 * beyond the published wage figures. Also "My papers": a person's own signed
 * documents.
 */
@Injectable()
export class CustomerOptionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly scope: CustomerScopeService,
    private readonly consentLinks: ConsentLinkService,
    private readonly legal: LegalDocumentService,
    private readonly signIn: CustomerSignInService,
    private readonly clock: CustomerAuthClock,
  ) {}

  /** GET /me/profiles/:profileId/legal: the current terms for this profile, "In short" + full text + ticks. */
  async legalDocument(accountId: string, profileId: string, lang: unknown) {
    const profile = await this.scope.profile(accountId, profileId);
    const subjectType = profile.kind as 'job_seeker' | 'business' | 'referral';
    const subjectId = (profile.jobSeekerId ?? profile.referralId ?? profile.businessId)!;
    const key = LEGAL_DOCUMENT_FOR_SUBJECT[subjectType];
    const language = isLegalLanguage(lang) ? lang : 'en';
    const [status, document] = await Promise.all([this.legal.status(subjectType, subjectId), this.legal.publicDocument(key, language)]);
    return { status, document };
  }

  /**
   * POST /me/profiles/:profileId/legal/accept: re-consent in the app, proved
   * by a fresh OTP (step-up 'accept_terms'). A business signs the new
   * agreement on its business_agreement link instead.
   */
  async acceptLegal(accountId: string, sessionId: string, profileId: string, body: Record<string, unknown>) {
    const profile = await this.scope.profile(accountId, profileId);
    if (profile.kind === 'business') {
      throw new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.NOT_ALLOWED, 'Sign the updated business agreement on its link');
    }
    const language = isLegalLanguage(body.language) ? body.language : 'en';
    const purposes = Array.isArray(body.purposes) ? body.purposes.filter((p): p is string => typeof p === 'string') : [];
    await this.signIn.consumeStepUp(sessionId, 'accept_terms');
    const subjectType = profile.kind === 'job_seeker' ? 'job_seeker' : 'referral';
    const subjectId = (profile.jobSeekerId ?? profile.referralId)!;
    const textHash = typeof body.textHash === 'string' ? body.textHash : null;
    return this.consentLinks.recordReconsent(subjectType, subjectId, { purposes, language, method: 'in_app', otpRequestId: `customer-step-up:${sessionId}`, textHash });
  }

  places(q: unknown, lat: unknown, lng: unknown) {
    const query = typeof q === 'string' ? q.slice(0, 60) : '';
    return { places: findPlaces(query, pointOf(lat, lng), 25).map(({ name, city, latitude, longitude }) => ({ name, city, latitude, longitude })) };
  }

  placesAround(lat: unknown, lng: unknown) {
    const point = pointOf(lat, lng);
    if (!point) throw new CustomerApiError(HttpStatus.BAD_REQUEST, CUSTOMER_ERROR_CODES.VALIDATION, 'lat and lng are needed', { field: 'lat' });
    // The areas people know (suburbs and their phases); the hundreds of small ones would only make the list long.
    return { areas: placesAround(point, AROUND_KM).filter((p) => p.rank <= 2).map(({ name, km }) => ({ name, km })) };
  }

  async formOptions() {
    const [policy, areas, trades] = await Promise.all([
      this.pricing.current(),
      this.prisma.area.findMany({
        where: { active: true, mergedIntoId: null },
        orderBy: { name: 'asc' },
        select: { name: true, pincode: true, latitude: true, longitude: true },
      }),
      this.prisma.trade.findMany({
        // A trade with no group is one staff typed on a call ("Could Engineer"): customers never see it (owner, 26 Dec 2026).
        where: { active: true, category: { not: null } },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        select: { name: true, category: true, alsoCalled: true, salaryMinPaise: true, salaryMaxPaise: true, minimumWageLevel: true, fresherMaxPaise: true, experiencedMaxPaise: true, experiencedFromYears: true },
      }),
    ]);
    const paidMax = await this.paidMaxByTrade(policy.salaryDaysPerMonth);
    const legalMinimumWagePaise: Record<string, number> = {
      unskilled: policy.legalMinimumWageUnskilledPaise,
      semi_skilled: policy.legalMinimumWageSemiSkilledPaise,
      skilled: policy.legalMinimumWageSkilledPaise,
      highly_skilled: policy.legalMinimumWageHighlySkilledPaise,
    };
    return {
      languages: { app: CUSTOMER_LANGUAGES, spokenSuggestions: SPOKEN_LANGUAGE_SUGGESTIONS },
      areas,
      trades: trades.map((t) => ({
        name: t.name,
        /** The group it is listed under and the other words people use for it, so typing "mali" finds Gardener. */
        category: t.category,
        alsoCalled: t.alsoCalled,
        marketSalaryMinPaise: t.salaryMinPaise,
        marketSalaryMaxPaise: t.salaryMaxPaise,
        /** The highest monthly pay a shop offered in this work lately, or null when fewer than two vacancies say. */
        paidMaxPaise: paidMax(t.name),
        /** The top pay for someone new, and for someone with `experiencedFromYears` or more (28 Dec 2026: one top for all misled new people). */
        fresherMaxPaise: t.fresherMaxPaise,
        experiencedMaxPaise: t.experiencedMaxPaise,
        experiencedFromYears: t.experiencedFromYears,
        minimumWageLevel: t.minimumWageLevel,
        /** Zone 1's figure (the default); `legalMinimumPaiseByZone` has the business's (profile `minimumWageZone`). */
        legalMinimumPaise: legalMinimumFor(policy, 1, t.minimumWageLevel),
        legalMinimumPaiseByZone: legalMinimumByZone(policy, t.minimumWageLevel),
      })),
      /** Zone 1's figures by level. An unlisted trade ("Other") is checked against the unskilled figure. */
      legalMinimumWagePaise,
      /** All twelve figures (rev 193): zone → level → paise a month. */
      legalMinimumWagePaiseByZone: minimumWageTable(policy),
      legalMinimumWageEffectiveFrom: policy.legalMinimumWageEffectiveFrom,
      salaryDaysPerMonth: policy.salaryDaysPerMonth,
      adultMinimumAge: policy.adultMinimumAge,
      jobSeeker: {
        bestTimeToCall: Object.keys(REGISTRATION_WINDOWS),
        shiftPreferences: SHIFT_PREFERENCES,
        jobTypes: JOB_TYPES,
        salaryPeriods: ['monthly', 'daily'],
        maxTrades: 3,
        /** What he may ask for besides the pay (`wantedExtras`), the same list as a vacancy's `extras`. */
        wantedExtras: VACANCY_EXTRAS,
      },
      business: {
        // Households stay hidden in the app until the guide decides (C24).
        // 22 Nov (rev 207): the full grouped list; older values stay valid but are not offered.
        businessTypes: PICKABLE_BUSINESS_TYPES.filter((type) => type !== 'household'),
        businessTypeGroups: BUSINESS_TYPE_GROUPS.map((g) => ({ ...g, types: g.types.filter((type) => type.value !== 'household') })),
        /** "Other (type it)": send businessTypeOther with it. */
        businessTypeOtherMax: BUSINESS_TYPE_OTHER_MAX,
        contactRoles: CUSTOMER_BUSINESS_ROLES,
        employeeCountBands: EMPLOYEE_COUNT_BANDS,
        yearsRunningBands: YEARS_RUNNING_BANDS,
        hiringFrequencies: HIRING_FREQUENCIES,
      },
      /** rewardPaise: what a partner earns when someone they referred joins a job (PricingPolicy, CEO; ₹150 from 28 Nov). */
      referral: { types: ['individual', 'business'], individualRoles: REFERRAL_INDIVIDUAL_ROLES, rewardPaise: policy.referralPayoutPaise },
      vacancy: { extras: VACANCY_EXTRAS, interviewTypes: ['walk_in', 'scheduled'], salaryPeriods: ['monthly', 'daily'] },
      callbackTopics: CALLBACK_TOPICS,
    };
  }

  /**
   * The highest monthly maximum among the vacancies of each trade saved in the last 180 days. Drafts and cancelled ones
   * (typed by mistake) and the store review shops are out. Figures only: never whose vacancy it was.
   */
  private async paidMaxByTrade(daysPerMonth: number): Promise<(trade: string) => number | null> {
    const since = new Date(this.clock.now().getTime() - PAID_MAX_DAYS * 24 * 60 * 60 * 1000);
    const [rows, trades] = await Promise.all([
      this.prisma.vacancy.findMany({
        where: {
          createdAt: { gte: since },
          status: { notIn: ['draft', 'cancelled'] },
          business: { storeReview: false },
          OR: [{ salaryMaxPaise: { not: null } }, { salaryMinPaise: { not: null } }],
        },
        select: { tradeSkill: true, salaryMinPaise: true, salaryMaxPaise: true, salaryPeriod: true },
      }),
      loadTradeResolver(this.prisma),
    ]);
    const found = new Map<string, { count: number; max: number }>();
    for (const row of rows) {
      const key = trades.key(row.tradeSkill);
      const monthly = monthlyAmount((row.salaryMaxPaise ?? row.salaryMinPaise)!, row.salaryPeriod, daysPerMonth);
      const sofar = found.get(key);
      found.set(key, { count: (sofar?.count ?? 0) + 1, max: Math.max(sofar?.max ?? 0, monthly) });
    }
    return (trade) => {
      const hit = found.get(trades.key(trade));
      return hit && hit.count >= PAID_MAX_MIN_VACANCIES ? hit.max : null;
    };
  }

  /** GET /me/profiles/:profileId/documents: my own signed papers (proposal 2.1 "My documents", 2.3, 9). */
  async documents(accountId: string, profileId: string) {
    const profile = await this.scope.profile(accountId, profileId);
    const subjectType = profile.kind;
    const subjectId = profile.jobSeekerId ?? profile.referralId ?? profile.businessId!;
    // Consents belong to the whole business: a branch manager does not see them.
    const consents = profile.branchId ? [] : await this.prisma.consent.findMany({
      where: { subjectType, subjectId, granted: true },
      orderBy: { grantedAt: 'asc' },
      select: { purpose: true, noticeVersion: true, language: true, method: true, grantedAt: true, withdrawnAt: true },
    });
    // Item 12 (3 Dec 2026): each signed document has `copyUrl`, a signed link (7 days) to a printable
    // page of the exact text accepted ("Print or save as PDF"), for the app's browser sheet.
    const documents: Array<{ kind: string; title: string; signedAt: Date | null; download: string | null; copyUrl: string | null }> = [];
    const copyOf = async (subject: 'job_seeker' | 'referral' | 'business', id: string, key: string) => {
      const acceptanceId = await this.legal.latestAcceptanceId(subject, id, key);
      return acceptanceId ? legalCopyLink(acceptanceId) : null;
    };
    if (profile.kind === 'job_seeker') {
      const accepted = await this.prisma.legalAcceptance.findFirst({ where: { subjectType: 'job_seeker', subjectId: profile.jobSeekerId!, documentKey: 'job_seeker_terms' }, orderBy: { acceptedAt: 'desc' }, select: { id: true, acceptedAt: true } });
      if (accepted) documents.push({ kind: 'job_seeker_terms', title: 'Job seeker terms', signedAt: accepted.acceptedAt, download: `documents/job_seeker_terms`, copyUrl: legalCopyLink(accepted.id) });
    }
    if (profile.kind === 'referral') {
      const terms = await this.signedReferralTerms(profile.referralId!);
      if (terms) documents.push({ kind: 'referral_terms', title: 'Referral partner terms', signedAt: terms.signedAt, download: `documents/referral_terms`, copyUrl: await copyOf('referral', profile.referralId!, 'referral_terms') });
    }
    if (profile.kind === 'business' && profile.role === 'owner' && !profile.branchId) {
      const agreement = await this.prisma.businessAgreement.findFirst({ where: { businessId: profile.businessId! }, orderBy: { signedAt: 'desc' }, select: { signedAt: true } });
      if (agreement) documents.push({ kind: 'business_agreement', title: 'Business agreement', signedAt: agreement.signedAt, download: `documents/business_agreement`, copyUrl: await copyOf('business', profile.businessId!, 'business_agreement') });
    }
    return { consents, documents };
  }

  /** The terms text the partner agreed to: kept on the link they signed with. */
  private async signedReferralTerms(referralId: string): Promise<{ html: string; signedAt: Date | null } | null> {
    // Signed under the v1.0 full text (rev 176): the exact text kept with the acceptance.
    const accepted = await this.prisma.legalAcceptance.findFirst({
      where: { subjectType: 'referral', subjectId: referralId, documentKey: 'referral_terms' },
      orderBy: { acceptedAt: 'desc' },
      select: { acceptedAt: true, text: { select: { html: true } } },
    });
    if (accepted) return { html: accepted.text.html, signedAt: accepted.acceptedAt };
    // The terms on the link the partner actually completed, never a newer unused link.
    const link = await this.prisma.publicLink.findFirst({
      where: { purpose: 'referral_registration', subjectType: 'referral', subjectId: referralId, usedAt: { not: null } },
      orderBy: { usedAt: 'desc' },
      select: { metadata: true, usedAt: true },
    });
    const signed = await this.prisma.consent.findFirst({
      where: { subjectType: 'referral', subjectId: referralId, purpose: 'agreement_terms', granted: true },
      orderBy: { grantedAt: 'desc' },
      select: { grantedAt: true, noticeVersion: true },
    });
    const terms = (link?.metadata as { terms?: { termsHtml?: unknown; version?: unknown } } | null)?.terms;
    if (!signed || typeof terms?.termsHtml !== 'string' || terms.version !== signed.noticeVersion) return null;
    return { html: terms.termsHtml, signedAt: signed.grantedAt };
  }

  /** GET /me/profiles/:profileId/documents/:kind: the signed document itself (HTML). */
  async document(accountId: string, profileId: string, kind: string): Promise<string> {
    const profile = await this.scope.profile(accountId, profileId);
    if (kind === 'job_seeker_terms' && profile.kind === 'job_seeker') {
      const accepted = await this.prisma.legalAcceptance.findFirst({ where: { subjectType: 'job_seeker', subjectId: profile.jobSeekerId!, documentKey: 'job_seeker_terms' }, orderBy: { acceptedAt: 'desc' }, select: { text: { select: { html: true } } } });
      if (accepted) return accepted.text.html;
    }
    if (kind === 'referral_terms' && profile.kind === 'referral') {
      const terms = await this.signedReferralTerms(profile.referralId!);
      if (terms) return terms.html;
    }
    if (kind === 'business_agreement' && profile.kind === 'business') {
      this.scope.assertBusinessOwner(profile);
      const signed = await this.consentLinks.getSignedAgreementDocument(profile.businessId!).catch(() => null);
      if (signed) return Buffer.isBuffer(signed.body) ? signed.body.toString('utf8') : String(signed.body);
    }
    throw new CustomerApiError(HttpStatus.NOT_FOUND, CUSTOMER_ERROR_CODES.PROFILE_NOT_FOUND, 'No signed document of this kind');
  }
}
