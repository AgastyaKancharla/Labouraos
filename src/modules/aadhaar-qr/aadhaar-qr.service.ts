import { BadRequestException, HttpException, HttpStatus, Inject, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { aadhaarFingerprint, assertNoOpenBanReview, assertNotBanned } from '../conduct/permanent-ban.check';
import { partnerIdCheckConsentId } from '../consent/partner-id-consent';
import { assertTermsCurrent } from '../legal/legal-status';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { PricingService } from '../pricing/pricing.service';
import { ReviewFlagService } from '../review-flag/review-flag.service';
import { IdCheckPhotoService } from './id-check-photo.service';
import { checkIdName } from './id-name-check';
import { jpeg2000Diagnosis, jpeg2000ToJpeg } from './qr-photo';
import {
  areaAndPincode,
  genderFromQr,
  isAdultOn,
  issuedWithinValidity,
  maskedAadhaarReference,
  newestCertificateEnd,
  parseQrDateOfBirth,
  parseSecureQr,
  PhoneLink,
  phoneLinkStatus,
  qrIssuedAt,
  SECURE_QR_MESSAGES,
  SecureQrError,
  TrustedKey,
  verifySecureQrSignature,
  diagnoseSecureQrSignature,
} from './secure-qr.parser';
import { loadUidaiCertificates } from './uidai-certificates';
import { Under18StopService } from './under18-stop.service';
import { JobSeekerFlowEvents } from '../job-seeker/job-seeker-flow-events';
import { replacedChecksDone } from './team-lead-review';

/** Lets the tests trust a throw-away key instead of UIDAI's certificates. Refused in production. */
export const AADHAAR_QR_TRUSTED_KEYS = 'AADHAAR_QR_TRUSTED_KEYS';

/** Attempts per person (link and Laboura Field together) before the check pauses. */
export const QR_ATTEMPTS_PER_HOUR = 10;
export const QR_ATTEMPTS_PER_DAY = 30;
/** Invalid-signature attempts in 24 hours that raise a fraud flag for the Team Lead (once per person). */
export const QR_BAD_SIGNATURES_BEFORE_FLAG = 3;
/** A QR made in the last this-many days counts as "recent" for the key-change alert. */
export const RECENT_QR_DAYS = 30;
/** Different people with a failed signature on a recent QR in 24 hours before the CEO is alerted (UIDAI may have changed its key). */
export const KEY_ROTATION_PEOPLE = 3;

/** Under 18 on a signed Aadhaar (the stop is sticky even when the name doesn't match: a minor must not switch to an adult's card). */
export const UNDER_18_RESULT_MESSAGE =
  "Registration stops here: this Aadhaar shows the person is under 18. If it was a family member's card by mistake, a Manager can lift this.";
/** The date of birth can't be read: treated as under 18 (the safe side), and said so. */
export const DOB_UNREADABLE_MESSAGE =
  'The date of birth on this Aadhaar could not be read, so registration stops here. A Manager can review it.';
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export type QrSubjectType = 'job_seeker' | 'referral';
export type QrChannel = 'link' | 'field';
/** A genuine Aadhaar waiting for the Team Lead, replaced by a newer scan (3 Dec 2026). */
export const AADHAAR_REPLACED_REASON = 'Replaced by a newer Aadhaar scan';

export type QrResult = 'verified' | 'name_mismatch' | 'under_18' | 'bad_signature' | 'cert_missing' | 'old_qr' | 'unreadable';

/**
 * What the page gets back: the result, never the QR's raw data. The person's
 * own page also gets the name, date of birth and gender read from the card to
 * show on the green result; Laboura Field (an agent) does not.
 */
export interface AadhaarQrOutcome {
  verificationId: string | null;
  method: 'aadhaar_qr';
  status: 'verified' | 'failed';
  result: QrResult;
  verifiedByUidai: boolean;
  nameMatches: boolean | null;
  isAdult: boolean | null;
  phoneLinked: PhoneLink | null;
  maskedReference: string | null;
  person: { name: string; dateOfBirth: string; gender: string | null } | null;
  failureReason: string | null;
  /** Under 18 only because the date of birth on the card could not be read (a Manager can review it). */
  dateOfBirthUnreadable: boolean;
  /** Another ID is offered whenever the QR can't be used or the name doesn't match. */
  offerOtherId: boolean;
}

interface Subject {
  type: QrSubjectType;
  id: string;
  code: string;
  name: string;
  /** His OTP-verified phone, or '' when it isn't verified. */
  phone: string;
  city: string;
  registeredByStaffId: string | null;
}

interface Context {
  channel: QrChannel;
  staffId?: string | null;
  now?: Date;
}

/**
 * The in-house Aadhaar Secure QR check (Master Guide, "Aadhaar verification",
 * 14 Nov). The page reads the QR on the phone and sends only its text; this
 * service checks UIDAI's signature with UIDAI's public key, 18+, the name
 * against the registered name, and whether his OTP-verified phone is the one
 * linked to that Aadhaar (not linked: a flag for the Team Lead, not a block).
 *
 * Kept: verified yes/no, the method, the time, the QR's reference (last 4
 * digits + its time stamp), the name / phone / 18+ results and the consent
 * record; for a QR that passes every check also name, date of birth, gender,
 * area and pincode, and the QR photo until the Team Lead's check. Never kept,
 * logged or sent anywhere: the QR text, the inflated bytes, the full address,
 * the email/mobile hashes or any full Aadhaar number (the QR doesn't carry one).
 */
@Injectable()
export class AadhaarQrService {
  private readonly logger = new Logger(AadhaarQrService.name);
  private readonly keys: TrustedKey[];
  private readonly newestCertEnd: Date | null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly pricing: PricingService,
    private readonly flags: ReviewFlagService,
    private readonly idPhotos: IdCheckPhotoService,
    private readonly stops: Under18StopService,
    @Optional() @Inject(AADHAAR_QR_TRUSTED_KEYS) keys?: TrustedKey[],
    @Optional() private readonly flowEvents?: JobSeekerFlowEvents,
  ) {
    if (keys?.length && process.env.NODE_ENV === 'production') {
      throw new Error('Test keys for the Aadhaar QR check are never allowed in production');
    }
    this.keys = keys && keys.length ? keys : loadUidaiCertificates();
    this.newestCertEnd = newestCertificateEnd(this.keys);
    if (!this.keys.length) {
      // Without a certificate every genuine card would be called tampered: never start like that in production.
      if (process.env.NODE_ENV === 'production') throw new Error('Refusing to start: no UIDAI certificate loaded for the Aadhaar QR check (src/modules/aadhaar-qr/certs)');
      this.logger.error('No UIDAI certificates found: every Aadhaar QR will fail its signature check');
    }
  }

  /** The job seeker's own link or Laboura Field. Requires his aadhaar_verification consent and the selfie. */
  async checkJobSeeker(jobSeekerId: string, qrText: unknown, context: Context): Promise<AadhaarQrOutcome> {
    const seeker = await this.prisma.jobSeeker.findUnique({
      where: { id: jobSeekerId },
      select: { id: true, code: true, name: true, phone: true, phoneVerified: true, city: true, registeredByStaffId: true, anonymisedAt: true, photoStoragePath: true },
    });
    if (!seeker || seeker.anonymisedAt) throw new NotFoundException('Job seeker not found');
    // Review H3: no ID check while he must accept the updated terms (RECONSENT_REQUIRED).
    await assertTermsCurrent(this.prisma, 'job_seeker', seeker.id);
    // H2 (rev 181): a possible match with a banned person waits for a Manager or the CEO.
    await assertNoOpenBanReview(this.prisma, 'job_seeker', seeker.id);
    const consent = await this.prisma.consent.findFirst({
      where: { subjectType: 'job_seeker', subjectId: seeker.id, purpose: 'aadhaar_verification', granted: true, grantedAt: { not: null }, withdrawnAt: null },
      orderBy: { grantedAt: 'desc' },
      select: { id: true },
    });
    if (!consent) throw new BadRequestException('Consent for aadhaar_verification is required before the ID check');
    if (!seeker.photoStoragePath) throw new BadRequestException('Take the selfie first');
    await this.stops.assertNotStopped('job_seeker', seeker.id);
    return this.check(
      { type: 'job_seeker', id: seeker.id, code: seeker.code, name: seeker.name, phone: seeker.phoneVerified ? seeker.phone : '', city: seeker.city, registeredByStaffId: seeker.registeredByStaffId },
      consent.id,
      qrText,
      context,
    );
  }

  /** The referral partner's link: the same ID step (consent there is the agreed referral terms). */
  async checkReferral(referralId: string, qrText: unknown, context: Context): Promise<AadhaarQrOutcome> {
    const referral = await this.prisma.referral.findUnique({
      where: { id: referralId },
      select: { id: true, code: true, name: true, phone: true, phoneVerified: true, city: true, registeredByStaffId: true, anonymisedAt: true },
    });
    if (!referral || referral.anonymisedAt) throw new NotFoundException('Referral partner not found');
    // Review H3 / M6: a partner on the older short terms accepts v1.0 first (RECONSENT_REQUIRED).
    await assertTermsCurrent(this.prisma, 'referral', referral.id);
    await assertNoOpenBanReview(this.prisma, 'referral', referral.id);
    // S2 (rev 176): the partner's separate ID-check consent.
    const consentId = await partnerIdCheckConsentId(this.prisma, referral.id);
    if (!consentId) throw new BadRequestException('The ID-check consent is required before ID verification');
    const consent = { id: consentId };
    await this.stops.assertNotStopped('referral', referral.id);
    return this.check(
      { type: 'referral', id: referral.id, code: referral.code, name: referral.name, phone: referral.phoneVerified ? referral.phone : '', city: referral.city, registeredByStaffId: referral.registeredByStaffId },
      consent.id,
      qrText,
      context,
    );
  }

  /**
   * 25 Nov (rev 212, B9): a small business owner's Aadhaar, read on his agreement page. The same
   * in-house check (UIDAI's signature with UIDAI's key, 18+, the name against the owner's name,
   * the permanent-ban fingerprint), but nothing is written here: the caller keeps only the
   * result, the last 4 digits and the name (BusinessOwnerCheck). Never the QR text or a photo.
   */
  async checkBusinessOwner(ownerName: string, qrText: unknown, now: Date = new Date()): Promise<{ result: QrResult; verified: boolean; last4: string | null; nameOnId: string | null; failureReason: string | null }> {
    let parsed;
    try {
      parsed = parseSecureQr(qrText);
    } catch (error) {
      if (!(error instanceof SecureQrError)) throw error;
      const result: QrResult = error.code === 'old_unsigned_qr' ? 'old_qr' : 'unreadable';
      return { result, verified: false, last4: null, nameOnId: null, failureReason: error.message };
    }
    const signer = verifySecureQrSignature(parsed, this.keys);
    if (!signer) {
      const issued = qrIssuedAt(parsed);
      if (issued && this.newestCertEnd && issued.getTime() > this.newestCertEnd.getTime()) {
        await this.flagCertificateMissing(now);
        return { result: 'cert_missing', verified: false, last4: null, nameOnId: null, failureReason: SECURE_QR_MESSAGES.cert_missing };
      }
      this.logSignatureDiagnosis(parsed);
      return { result: 'bad_signature', verified: false, last4: null, nameOnId: null, failureReason: SECURE_QR_MESSAGES.bad_signature };
    }
    const policy = await this.pricing.current();
    const dob = parseQrDateOfBirth(parsed.dateOfBirth);
    if (dob) await assertNotBanned(this.prisma, { idFingerprints: [aadhaarFingerprint(parsed.referenceLast4, dob.value, parsed.name)] });
    const isAdult = isAdultOn(dob, now, policy.adultMinimumAge);
    const name = checkIdName(ownerName, parsed.name);
    const result: QrResult = !isAdult ? 'under_18' : !name.matches ? 'name_mismatch' : 'verified';
    const verified = result === 'verified';
    return {
      result,
      verified,
      last4: verified ? parsed.referenceLast4 : null,
      nameOnId: verified ? parsed.name : null,
      failureReason: result === 'under_18' ? 'The owner must be 18 or older' : result === 'name_mismatch' ? "The name on the Aadhaar does not match the owner's name" : null,
    };
  }

  /** Why a signature failed, without personal data (diagnoseSecureQrSignature). Never throws. */
  private logSignatureDiagnosis(parsed: Parameters<typeof diagnoseSecureQrSignature>[0]): void {
    try {
      this.logger.warn(`Aadhaar QR signature failed: ${JSON.stringify(diagnoseSecureQrSignature(parsed, this.keys))}`);
    } catch {
      // a diagnosis must never break the answer
    }
  }

  private async check(subject: Subject, consentId: string, qrText: unknown, context: Context): Promise<AadhaarQrOutcome> {
    const now = context.now ?? new Date();
    const attemptId = await this.claimAttempt(subject, context, now);

    let parsed;
    try {
      parsed = parseSecureQr(qrText);
    } catch (error) {
      if (!(error instanceof SecureQrError)) throw error;
      const result: QrResult = error.code === 'old_unsigned_qr' ? 'old_qr' : 'unreadable';
      await this.finishAttempt(attemptId, result);
      return this.failed(result, error.message);
    }
    const signer = verifySecureQrSignature(parsed, this.keys);
    if (!signer) {
      // A code made after the newest certificate we hold: UIDAI has a newer key we don't have yet.
      const issued = qrIssuedAt(parsed);
      if (issued && this.newestCertEnd && issued.getTime() > this.newestCertEnd.getTime()) {
        await this.finishAttempt(attemptId, 'cert_missing');
        await this.flagCertificateMissing(now);
        return this.failed('cert_missing', SECURE_QR_MESSAGES.cert_missing);
      }
      const recentQr = Boolean(issued && issued.getTime() <= now.getTime() + DAY_MS && now.getTime() - issued.getTime() <= RECENT_QR_DAYS * DAY_MS);
      this.logSignatureDiagnosis(parsed);
      await this.finishAttempt(attemptId, 'bad_signature', { recentQr });
      await this.flagRepeatedBadSignatures(subject, context, now);
      if (recentQr) await this.flagPossibleKeyRotation(now);
      return this.failed('bad_signature', SECURE_QR_MESSAGES.bad_signature);
    }
    // Only a note for us (no personal data): a genuine signature on a QR dated outside its certificate's dates.
    if (issuedWithinValidity(qrIssuedAt(parsed), signer) === false) {
      this.logger.warn(`Aadhaar QR signed with ${signer.name} carries a time stamp outside that certificate's validity`);
    }

    const policy = await this.pricing.current();
    const dob = parseQrDateOfBirth(parsed.dateOfBirth);
    // D11 (rev 176): the same Aadhaar as a permanently banned person cannot register again.
    if (dob) await assertNotBanned(this.prisma, { idFingerprints: [aadhaarFingerprint(parsed.referenceLast4, dob.value, parsed.name)] });
    const isAdult = isAdultOn(dob, now, policy.adultMinimumAge);
    const name = checkIdName(subject.name, parsed.name);
    const phoneLinked = phoneLinkStatus(parsed, subject.phone);
    const result: QrResult = !isAdult ? 'under_18' : !name.matches ? 'name_mismatch' : 'verified';
    const passed = result === 'verified';
    // 3 Dec 2026 (Agastya): a genuine Aadhaar of an adult job seeker whose name differs (initials,
    // spelling, surname order) waits for the Team Lead, who compares the QR photo with the selfie and
    // the names; it is kept like a passed check until the decision (a rejection keeps only results).
    // Someone already verified stays verified (L-5): a later mismatch is only a name check, no review.
    const alreadyVerified =
      result === 'name_mismatch' && subject.type === 'job_seeker'
        ? Boolean(await this.prisma.identityVerification.findFirst({ where: { jobSeekerId: subject.id, status: 'verified' }, select: { id: true } }))
        : false;
    const teamLeadReview = result === 'name_mismatch' && isAdult && subject.type === 'job_seeker' && !alreadyVerified;
    const kept = passed || teamLeadReview;
    const dateOfBirthUnreadable = result === 'under_18' && !dob;
    const failureReason =
      result === 'under_18'
        ? dateOfBirthUnreadable ? DOB_UNREADABLE_MESSAGE : UNDER_18_RESULT_MESSAGE
        : result === 'name_mismatch'
          ? 'Name on the Aadhaar does not match the registered name'
          : null;
    const verificationId = randomUUID();
    const issuedAt = qrIssuedAt(parsed);
    const row = {
      id: verificationId,
      method: 'aadhaar_qr',
      vendor: 'uidai_secure_qr',
      // A check that didn't pass keeps only its results (owner rule): no last 4, no QR reference, no QR time stamp.
      vendorReference: kept ? parsed.referenceId.slice(0, 4 + 17) : null,
      // As for every ID check: "verified" only when all the checks pass. A row with
      // vendor uidai_secure_qr exists only when UIDAI's signature passed.
      status: passed ? 'verified' : teamLeadReview ? 'pending' : 'failed',
      last4: kept ? parsed.referenceLast4 : null,
      nameMatches: name.matches,
      isAdult,
      phoneLinked,
      qrIssuedAt: kept ? issuedAt : null,
      consentId,
      verifiedAt: passed ? now : null,
      failureReason,
    };
    // Name, date of birth, gender, area and pincode only for a QR that passed every check.
    const { area, pincode } = areaAndPincode(parsed.address);
    const gender = genderFromQr(parsed.gender);
    const detailId = randomUUID();
    let replacedIds: string[] = [];
    await this.prisma.$transaction(async (tx) => {
      if (subject.type === 'job_seeker') {
        // A newer scan replaces an Aadhaar still waiting for the Team Lead (it keeps only its results).
        replacedIds = (await tx.identityVerification.findMany({ where: { jobSeekerId: subject.id, status: 'pending', vendor: 'uidai_secure_qr' }, select: { id: true } })).map((r) => r.id);
        if (replacedIds.length) {
          await tx.identityVerification.updateMany({
            where: { id: { in: replacedIds } },
            data: { status: 'failed', failureReason: AADHAAR_REPLACED_REASON, last4: null, vendorReference: null, qrIssuedAt: null },
          });
        }
        await tx.identityVerification.create({ data: { ...row, jobSeekerId: subject.id } });
      } else await tx.referralIdentityVerification.create({ data: { ...row, referralId: subject.id } });
      if (kept) {
        await tx.idCheckDetail.create({
          data: { id: detailId, subjectType: subject.type, subjectId: subject.id, verificationId, kind: 'aadhaar_qr', nameOnId: parsed.name, dateOfBirth: dob?.value ?? null, gender, area, pincode },
        });
      }
    });
    await this.finishAttempt(attemptId, result);

    // The QR photo, after the rows are committed, for the Team Lead's check of a job seeker —
    // unless the Team Lead has already decided on this registration.
    let photoKept = false;
    if (kept && subject.type === 'job_seeker') {
      // A check waiting for the Team Lead always keeps its photo: the decision needs it.
      const decided = teamLeadReview ? null : await this.prisma.teamLeadCheck.findFirst({ where: { subjectType: 'job_seeker', subjectId: subject.id }, select: { id: true } });
      const jpeg = decided ? null : jpeg2000ToJpeg(parsed.photo);
      if (decided) {
        // Said, so a missing photo on a passed check is not mistaken for a decoder fault.
        this.logger.log(`Aadhaar QR photo not kept for ${verificationId}: the Team Lead already checked this registration`);
      } else if (!jpeg) {
        // No personal data: only sizes, marker offsets, the codestream header and the decoder's error
        // (see jpeg2000Diagnosis). mobileField says whether the field count lined up on a newer card
        // (its 18th field is the mobile's last 4 digits, right before the photo).
        const mobileField = parsed.version ? (parsed.mobileLast4 ? 'four_digits' : 'not_four_digits') : 'none';
        this.logger.warn(`Aadhaar QR photo could not be converted for ${verificationId}: ${JSON.stringify({ qrVersion: parsed.version, mobileField, layout: parsed.layout, ...jpeg2000Diagnosis(parsed.photo) })}`);
      }
      if (jpeg && parsed.layout.photoFrom === 'markers') {
        // Kept, but found by its markers rather than by counting fields: the layout says why (no personal data).
        this.logger.log(`Aadhaar QR photo found by its markers for ${verificationId}: ${JSON.stringify({ qrVersion: parsed.version, layout: parsed.layout })}`);
      }
      if (jpeg) {
        try {
          photoKept = await this.idPhotos.attachPhoto(detailId, IdCheckPhotoService.photoPath('aadhaar_qr', subject.type, subject.id, verificationId), jpeg, 'image/jpeg', now);
        } catch (error) {
          // The check itself passed and is committed; only the photo for the Team Lead is missing.
          this.logger.warn(`Aadhaar QR photo not kept for ${verificationId}: ${(error as Error).message}`);
        }
        if (photoKept) await this.idPhotos.deletePhotos(subject.type, subject.id, 'replaced', context.staffId ?? 'system', now, verificationId);
      }
    }
    if (replacedIds.length) {
      // The replaced check's photo goes even when this scan kept none; then its QR details, audited.
      await this.idPhotos.deletePhotos(subject.type, subject.id, 'replaced', context.staffId ?? 'system', now, verificationId);
      await replacedChecksDone(this.prisma, this.audit, subject, replacedIds, AADHAAR_REPLACED_REASON, context.staffId ?? 'system');
    }

    await this.audit.log({
      actorId: context.staffId ?? 'system',
      action: 'identity.aadhaar_qr_checked',
      entityType: subject.type,
      entityCode: subject.code,
      after: {
        verificationId,
        method: 'aadhaar_qr',
        channel: context.channel,
        result,
        verifiedByUidai: true,
        maskedReference: passed ? maskedAadhaarReference(parsed.referenceLast4) : null,
        nameMatches: name.matches,
        isAdult,
        phoneLinked,
        photoKept,
      },
      changedFields: ['method', 'status', 'nameMatches', 'isAdult', 'phoneLinked'],
      reason: context.channel === 'field' ? 'Aadhaar QR scanned live in Laboura Field' : 'Aadhaar QR read on his own phone through his link',
      city: subject.city,
    });

    if (!name.matches && isAdult) {
      // A later name mismatch doesn't un-verify a person whose ID was already verified (Fable final
      // re-check, L-5): he can still pay; the Team Lead sees it as a name check that says so.
      const earlierVerified =
        subject.type === 'job_seeker'
          ? await this.prisma.identityVerification.findFirst({ where: { jobSeekerId: subject.id, status: 'verified', nameMatches: true, isAdult: true }, select: { id: true } })
          : await this.prisma.referralIdentityVerification.findFirst({ where: { referralId: subject.id, status: 'verified', nameMatches: true, isAdult: true }, select: { id: true } });
      await this.flags.raise({
        kind: 'name_check',
        subjectType: subject.type,
        subjectId: subject.id,
        raisedForStaffId: subject.registeredByStaffId,
        details: {
          identityVerificationId: verificationId,
          method: 'aadhaar_qr',
          reviewRequired: true,
          reason: name.reason,
          likelySpelling: name.likelySpelling,
          ...(earlierVerified ? { afterVerifiedId: earlierVerified.id, stillVerified: true } : {}),
        },
      });
    }
    if (passed && phoneLinked === 'not_linked') {
      await this.flags.raise({
        kind: 'aadhaar_phone_not_linked',
        subjectType: subject.type,
        subjectId: subject.id,
        raisedForStaffId: subject.registeredByStaffId,
        details: { identityVerificationId: verificationId },
      });
    }
    if (passed && dob) await this.flagDuplicatePerson(subject, verificationId, parsed.referenceLast4, dob.value, parsed.name);
    // Rev 211 (25 Nov): a passed check starts the 30 days of a job seeker who has paid; a failed one
    // (under 18 or a name that doesn't match) tells a paid job seeker what went wrong and how a refund works.
    if (subject.type === 'job_seeker' && this.flowEvents) {
      const actor = context.staffId ? { id: context.staffId, role: context.channel === 'field' ? 'field_agent' : 'staff' } : null;
      if (passed) await this.flowEvents.idPassed({ jobSeekerId: subject.id, actor, now });
      // Waiting for the Team Lead: no "did not pass, refund" message; his decision sends the next one.
      else if (result === 'under_18' || (result === 'name_mismatch' && !teamLeadReview)) {
        await this.flowEvents.idFailed({ jobSeekerId: subject.id, verificationId, result, now });
      }
    }

    return {
      verificationId,
      method: 'aadhaar_qr',
      status: passed ? 'verified' : 'failed',
      result,
      verifiedByUidai: true,
      nameMatches: name.matches,
      isAdult,
      phoneLinked,
      maskedReference: passed ? maskedAadhaarReference(parsed.referenceLast4) : null,
      person: passed && context.channel === 'link' ? { name: parsed.name, dateOfBirth: dob?.value ?? '', gender } : null,
      failureReason,
      dateOfBirthUnreadable,
      offerOtherId: result === 'name_mismatch',
    };
  }

  private failed(result: QrResult, message: string): AadhaarQrOutcome {
    return {
      verificationId: null,
      method: 'aadhaar_qr',
      status: 'failed',
      result,
      verifiedByUidai: false,
      nameMatches: null,
      isAdult: null,
      phoneLinked: null,
      maskedReference: null,
      person: null,
      failureReason: message,
      dateOfBirthUnreadable: false,
      offerOtherId: true,
    };
  }

  /**
   * Counts and records the attempt in one transaction, under a lock on this
   * person, so parallel requests can't slip past the limit. At most
   * QR_ATTEMPTS_PER_HOUR an hour and QR_ATTEMPTS_PER_DAY a day, link and field together.
   */
  private async claimAttempt(subject: Subject, context: Context, now: Date): Promise<string> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${`aadhaar-qr:${subject.type}:${subject.id}`}))`);
      const [lastHour, lastDay] = await Promise.all([
        tx.aadhaarQrAttempt.count({ where: { subjectType: subject.type, subjectId: subject.id, attemptedAt: { gt: new Date(now.getTime() - HOUR_MS) } } }),
        tx.aadhaarQrAttempt.count({ where: { subjectType: subject.type, subjectId: subject.id, attemptedAt: { gt: new Date(now.getTime() - DAY_MS) } } }),
      ]);
      if (lastHour >= QR_ATTEMPTS_PER_HOUR || lastDay >= QR_ATTEMPTS_PER_DAY) {
        throw new HttpException(
          {
            statusCode: HttpStatus.TOO_MANY_REQUESTS,
            message: lastDay >= QR_ATTEMPTS_PER_DAY
              ? 'Too many Aadhaar QR tries today. Try again tomorrow, or use another ID.'
              : 'Too many Aadhaar QR tries. Wait an hour and try again, or use another ID.',
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      const attempt = await tx.aadhaarQrAttempt.create({
        data: { subjectType: subject.type, subjectId: subject.id, channel: context.channel, outcome: 'started', staffId: context.staffId ?? null, attemptedAt: now },
      });
      return attempt.id;
    });
  }

  private async finishAttempt(id: string, outcome: QrResult, extra: { recentQr?: boolean } = {}): Promise<void> {
    await this.prisma.aadhaarQrAttempt.update({ where: { id }, data: { outcome, ...extra } });
  }

  /**
   * Repeated QR codes that fail UIDAI's signature: someone may be trying an edited card. One flag per
   * person, ever. The count, the "already flagged?" check and the flag itself all run on the
   * transaction that holds this person's advisory lock (same connection), so two requests at the same
   * moment can't both raise it. The bell goes out after the commit.
   */
  private async flagRepeatedBadSignatures(subject: Subject, context: Context, now: Date): Promise<void> {
    const flagId = await this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${`aadhaar-qr-flag:${subject.type}:${subject.id}`}))`);
        const bad = await tx.aadhaarQrAttempt.count({
          where: { subjectType: subject.type, subjectId: subject.id, outcome: 'bad_signature', attemptedAt: { gt: new Date(now.getTime() - DAY_MS) } },
        });
        if (bad < QR_BAD_SIGNATURES_BEFORE_FLAG) return null;
        const existing = await tx.reviewFlag.findFirst({ where: { kind: 'aadhaar_qr_tampered', subjectType: subject.type, subjectId: subject.id }, select: { id: true } });
        if (existing) return null;
        const flag = await this.flags.raise(
          {
            kind: 'aadhaar_qr_tampered',
            subjectType: subject.type,
            subjectId: subject.id,
            raisedForStaffId: subject.registeredByStaffId,
            details: { invalidSignatureAttempts: bad, lastChannel: context.channel, ...(context.staffId ? { fieldAgentStaffId: context.staffId } : {}) },
          },
          { tx },
        );
        return flag.id;
      },
      { timeout: 15_000 },
    );
    if (flagId) await this.flags.refreshBell(flagId);
  }

  /**
   * A card newer than our newest UIDAI certificate: not fraud — the CEO adds the new certificate. At
   * most once a day, raised on the locked transaction so parallel scans raise it once.
   */
  private async flagCertificateMissing(now: Date): Promise<void> {
    await this.systemFlagOncePerDay('aadhaar_cert_missing', now, {
      newestCertificateValidTo: this.newestCertEnd?.toISOString() ?? null,
      action: 'Download the current UIDAI offline e-KYC certificate and add it to src/modules/aadhaar-qr/certs',
    });
  }

  /**
   * Failed signatures on recent QR codes from several different people in a day: more likely UIDAI
   * started signing with a new key early than many people editing cards. One CEO alert a day.
   */
  private async flagPossibleKeyRotation(now: Date): Promise<void> {
    const since = new Date(now.getTime() - DAY_MS);
    const rows = await this.prisma.aadhaarQrAttempt.findMany({
      where: { outcome: 'bad_signature', recentQr: true, attemptedAt: { gt: since } },
      select: { subjectType: true, subjectId: true },
      take: 500,
    });
    const people = new Set(rows.map((row) => `${row.subjectType}:${row.subjectId}`)).size;
    if (people < KEY_ROTATION_PEOPLE) return;
    await this.systemFlagOncePerDay('aadhaar_key_rotation_suspected', now, {
      differentPeopleToday: people,
      newestCertificateValidTo: this.newestCertEnd?.toISOString() ?? null,
      action: "Check UIDAI's certificate page for a new Offline e-KYC certificate; if there is one, add it to src/modules/aadhaar-qr/certs",
    });
  }

  /** A flag about the system (not a person), at most once in 24 hours, check and raise under one advisory lock. */
  private async systemFlagOncePerDay(kind: 'aadhaar_cert_missing' | 'aadhaar_key_rotation_suspected', now: Date, details: Record<string, unknown>): Promise<void> {
    const flagId = await this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${`aadhaar-qr-system:${kind}`}))`);
        const recent = await tx.reviewFlag.findFirst({ where: { kind, raisedAt: { gt: new Date(now.getTime() - DAY_MS) } }, select: { id: true } });
        if (recent) return null;
        const flag = await this.flags.raise({ kind, subjectType: 'system', subjectId: 'uidai-certificates', raisedForStaffId: null, details }, { tx });
        return flag.id;
      },
      { timeout: 15_000 },
    );
    if (flagId) await this.flags.refreshBell(flagId);
  }

  /** The same Aadhaar (last 4 + date of birth + name on it) already verified for someone else: a flag for the Manager, never a block. */
  private async flagDuplicatePerson(subject: Subject, verificationId: string, last4: string, dateOfBirth: string, nameOnId: string): Promise<void> {
    const sameCard = await this.prisma.idCheckDetail.findMany({
      where: { kind: 'aadhaar_qr', dateOfBirth, nameOnId: { equals: nameOnId, mode: 'insensitive' }, NOT: { subjectType: subject.type, subjectId: subject.id } },
      select: { subjectType: true, subjectId: true, verificationId: true },
      take: 20,
    });
    const others: { subjectType: string; subjectId: string }[] = [];
    for (const other of sameCard) {
      const verified =
        other.subjectType === 'job_seeker'
          ? await this.prisma.identityVerification.findFirst({ where: { id: other.verificationId, last4, status: 'verified' }, select: { id: true } })
          : await this.prisma.referralIdentityVerification.findFirst({ where: { id: other.verificationId, last4, status: 'verified' }, select: { id: true } });
      if (verified) others.push({ subjectType: other.subjectType, subjectId: other.subjectId });
    }
    if (!others.length) return;
    await this.flags.raise({
      kind: 'aadhaar_duplicate_person',
      subjectType: subject.type,
      subjectId: subject.id,
      raisedForStaffId: subject.registeredByStaffId,
      details: { identityVerificationId: verificationId, sameAadhaarAs: others.slice(0, 5) },
      owner: { role: 'manager' },
    });
  }
}
