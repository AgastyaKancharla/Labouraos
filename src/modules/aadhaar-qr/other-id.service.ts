import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { partnerIdCheckConsentId } from '../consent/partner-id-consent';
import { assertTermsCurrent } from '../legal/legal-status';
import { assertNoOpenBanReview, openBanReview, otherIdBanMatch, otherIdFingerprint, raisePossibleBanReview, UNDER_REVIEW_MESSAGE } from '../conduct/permanent-ban.check';
import { Prisma } from '@prisma/client';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { assertNoRawAadhaar } from '../job-seeker/job-seeker.validator';
import { ReviewFlagService } from '../review-flag/review-flag.service';
import { ID_PHOTO_EXPIRED_REASON, IdCheckPhotoService } from './id-check-photo.service';
import { CARD_PHOTO_MESSAGES, checkCardPhoto } from './id-card-image';
import { AADHAAR_ONLY_BY_QR, isOtherIdMethod, OTHER_ID_METHODS, OtherIdMethod } from './id-methods';
import { OtherIdApprovalService, OtherIdSubjectType } from './other-id-approval.service';
import { OtherIdDecisionHooks, OtherIdFollowUp } from './other-id-decision-hooks';
import { JobSeekerFlowEvents } from '../job-seeker/job-seeker-flow-events';
import { UNDER_18_STOP_MESSAGE, Under18StopService } from './under18-stop.service';
import { replacedChecksDone, WAITING_FOR_TEAM_LEAD } from './team-lead-review';
import { comparisonOf } from './aadhaar-review';
import type { Comparison } from './partly-verified';

/** What a typed number must look like (spaces ignored, capitals). */
export const OTHER_ID_PATTERNS: Record<OtherIdMethod, RegExp> = {
  pan: /^[A-Z]{5}\d{4}[A-Z]$/,
  driving_licence: /^[A-Z0-9-]{8,20}$/,
  voter_id: /^[A-Z]{3}\d{7}$/,
};

/** The "camera opened" token lives this long and works once. */
export const CAPTURE_NONCE_TTL_SECONDS = 120;
export const CAPTURE_NONCE_MESSAGE = 'The camera was open too long, or this photo was already sent. Take the photo of the card again.';
export const ID_REPLACED_REASON = 'Replaced by a newer photo of the card';
export const PHOTO_NOT_SAVED_REASON = 'The photo of the card could not be saved';
export const PHOTO_GONE_MESSAGE = 'The photo of the card is no longer kept (it expired or was deleted), so it cannot be approved. The check is closed and the person is asked for a new photo.';
export const NO_AADHAAR_PHOTO_MESSAGE = 'The photo in this Aadhaar QR could not be read, so there is nothing to compare. Nothing is closed: correct his name if it was typed wrongly and ask him to scan again, or ask him for another ID.';
export const OPEN_PHOTO_FIRST_MESSAGE = 'Open the photos first: compare the card with the live selfie before approving it.';
export const ALREADY_DECIDED_MESSAGE = 'Someone has just decided this ID. Reload the page.';
/** Aadhaar partly verified (design of 4 Dec 2026, §5). */
export const SAME_PERSON_REQUIRED_MESSAGE = 'Tick "Same person in both photos" to approve. If you can\'t tell, ask for another ID.';
export const SPOKE_TO_HIM_NAME_MESSAGE = 'The names are very different: call him first, then tick "I spoke to him" and write the reason.';
export const SPOKE_TO_HIM_DOB_MESSAGE = 'The date of birth differs: call him first, then tick "I spoke to him" and write the reason.';
export const DECISION_REASON_REQUIRED_MESSAGE = 'Write the reason (for example "uses her husband\'s surname").';
export const REJECT_KIND_REQUIRED_MESSAGE = 'Choose "Mistake / not sure" or "Someone else\'s ID on purpose".';
export const AADHAAR_NOT_SAME_MISTAKE_REASON = 'Not the same person (Team Lead: a mistake or not sure)';
export const AADHAAR_NOT_SAME_ON_PURPOSE_REASON = "Someone else's ID on purpose (Team Lead)";

export type AadhaarRejectKind = 'mistake' | 'on_purpose';

/** What T-Verify sends with a decision on a partly verified Aadhaar (unknown values: checked here). */
export interface AadhaarDecisionInput {
  samePerson?: unknown;
  spokeToHim?: unknown;
  reason?: unknown;
  rejectKind?: unknown;
}

interface AadhaarApproval {
  comparison: Comparison;
  spokeToHim: boolean;
  reason: string | null;
  before: { name: string; dateOfBirth: Date | null };
  aadhaarName: string;
  /** Set only when the registered date of birth becomes the Aadhaar's. */
  aadhaarDateOfBirth: Date | null;
  nameChanges: boolean;
}

export function parseRejectKind(value: unknown): AadhaarRejectKind {
  if (value === 'mistake' || value === 'on_purpose') return value;
  throw new BadRequestException(REJECT_KIND_REQUIRED_MESSAGE);
}

export interface OtherIdInput {
  idType: unknown;
  idNumber: unknown;
  captureSource: unknown;
  /** The one-time token the page got when the camera opened (POST …/other-id/capture-nonce). */
  captureNonce: unknown;
  photo: { buffer: Buffer } | undefined;
}

export interface OtherIdOutcome {
  verificationId: string;
  method: OtherIdMethod;
  /** Always pending: a Team Lead (or, where there is none, a Manager or the CEO) decides by eye. */
  status: 'pending';
  idNumberLast4: string;
}

interface Context {
  channel: 'link' | 'field';
  staffId?: string | null;
  now?: Date;
}

interface SubjectRow {
  type: OtherIdSubjectType;
  id: string;
  code: string;
  /** The profile name (for the permanent-ban ID fingerprint, D11). */
  name?: string;
  city: string;
  registeredByStaffId: string | null;
}

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

/**
 * Another government ID (guide, rev 154 / rev 169): PAN, driving licence or
 * voter ID, always offered. No outside company, ₹0: the person takes a live
 * camera photo of the card (no gallery, no file upload) and types its number;
 * a Team Lead sees the card next to the live selfie in T-Verify and approves
 * ("Looks right") or rejects ("Fake · flag it"). Who that is follows rev 169
 * (OtherIdApprovalService): never the person who registered them. Until then
 * the check is pending and registration doesn't go past the ID step.
 *
 * The live-camera rule is raised by a one-time capture token and by refusing
 * pictures that carry camera / editing metadata or a size the capture canvas
 * can't make (id-card-image.ts); the stored photo is re-encoded without any
 * metadata. None of that proves a photo is live: the Team Lead's eye is the
 * real control.
 *
 * Kept: the ID type and the last 4 digits of the number (never the full
 * number), the time, the consent record, and the card photo — private, until
 * the decision, 30 days at most (then the check closes as failed and a new
 * photo is asked for).
 */
@Injectable()
export class OtherIdService {
  private readonly logger = new Logger(OtherIdService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly idPhotos: IdCheckPhotoService,
    private readonly stops: Under18StopService,
    private readonly approvals: OtherIdApprovalService,
    @Optional() private readonly flags?: ReviewFlagService,
    @Optional() private readonly decisionHooks?: OtherIdDecisionHooks,
    @Optional() private readonly flowEvents?: JobSeekerFlowEvents,
  ) {}

  /**
   * After a decision has been saved (called by the deciders once their check is recorded): an
   * approved other ID runs the follow-up registered for its subject type (rev 211: a job seeker who
   * has paid gets his 30 days started and "your 30 days have started"; the 22 Nov automatic payment
   * link is gone). Never undoes or fails the decision.
   */
  async afterDecision(
    subjectType: OtherIdSubjectType,
    subjectId: string,
    otherIdDecided: 'verified' | 'failed' | null,
    actor: { id: string; role: string },
    now = new Date(),
  ): Promise<OtherIdFollowUp> {
    // Rev 211: a rejected other ID of a job seeker who has paid tells him what went wrong and how a refund works.
    if (otherIdDecided === 'failed' && subjectType === 'job_seeker' && this.flowEvents) {
      const rejected = await this.prisma.identityVerification.findFirst({
        where: { jobSeekerId: subjectId, vendor: { in: ['team_lead_check', 'uidai_secure_qr'] }, status: 'failed' },
        orderBy: { updatedAt: 'desc' },
        select: { id: true, vendor: true },
      });
      // A rejected Aadhaar (its name differed) says so; a rejected card says the photo could not be accepted.
      if (rejected) await this.flowEvents.idFailed({ jobSeekerId: subjectId, verificationId: rejected.id, result: rejected.vendor === 'uidai_secure_qr' ? 'name_mismatch' : 'rejected', now });
    }
    if (otherIdDecided !== 'verified' || !this.decisionHooks) return { status: 'none', reason: null };
    return this.decisionHooks.approved({ subjectType, subjectId, actor, now });
  }

  /** A one-time token for the camera that just opened (2 minutes, one upload, this person — and this field agent in Laboura Field). */
  async issueCaptureNonce(subjectType: OtherIdSubjectType, subjectId: string, context: { staffId?: string | null; now?: Date } = {}) {
    const now = context.now ?? new Date();
    const subject = await this.subject(subjectType, subjectId);
    await this.stops.assertNotStopped(subject.type, subject.id);
    const captureNonce = randomBytes(24).toString('base64url');
    await this.prisma.idCaptureNonce.deleteMany({ where: { expiresAt: { lt: now } } });
    await this.prisma.idCaptureNonce.create({
      data: { subjectType, subjectId, staffId: context.staffId ?? null, nonceHash: sha256(captureNonce), expiresAt: new Date(now.getTime() + CAPTURE_NONCE_TTL_SECONDS * 1000) },
    });
    return { captureNonce, expiresInSeconds: CAPTURE_NONCE_TTL_SECONDS };
  }

  async submitForJobSeeker(jobSeekerId: string, input: OtherIdInput, context: Context): Promise<OtherIdOutcome> {
    const seeker = await this.prisma.jobSeeker.findUnique({
      where: { id: jobSeekerId },
      select: { id: true, code: true, name: true, city: true, photoStoragePath: true, anonymisedAt: true, registeredByStaffId: true },
    });
    if (!seeker || seeker.anonymisedAt) throw new NotFoundException('Job seeker not found');
    // Review H3: no ID check while he must accept the updated terms (RECONSENT_REQUIRED).
    await assertTermsCurrent(this.prisma, 'job_seeker', seeker.id);
    const consent = await this.prisma.consent.findFirst({
      where: { subjectType: 'job_seeker', subjectId: seeker.id, purpose: 'aadhaar_verification', granted: true, grantedAt: { not: null }, withdrawnAt: null },
      orderBy: { grantedAt: 'desc' },
      select: { id: true },
    });
    if (!consent) throw new BadRequestException('Consent for aadhaar_verification is required before the ID check');
    if (!seeker.photoStoragePath) throw new BadRequestException('Take the selfie first');
    return this.submit({ type: 'job_seeker', id: seeker.id, code: seeker.code, name: seeker.name, city: seeker.city, registeredByStaffId: seeker.registeredByStaffId }, consent.id, input, context);
  }

  async submitForReferral(referralId: string, input: OtherIdInput, context: { channel: 'link'; now?: Date }): Promise<OtherIdOutcome> {
    const referral = await this.prisma.referral.findUnique({
      where: { id: referralId },
      select: { id: true, code: true, name: true, city: true, photoStoragePath: true, anonymisedAt: true, registeredByStaffId: true },
    });
    if (!referral || referral.anonymisedAt) throw new NotFoundException('Referral partner not found');
    // Review H3 / M6: a partner on the older short terms accepts v1.0 first (RECONSENT_REQUIRED).
    await assertTermsCurrent(this.prisma, 'referral', referral.id);
    // S2 (rev 176): the partner's separate ID-check consent.
    const consentId = await partnerIdCheckConsentId(this.prisma, referral.id);
    if (!consentId) throw new BadRequestException('The ID-check consent is required before ID verification');
    const consent = { id: consentId };
    if (!referral.photoStoragePath) throw new BadRequestException('Complete the live-camera selfie before the ID check');
    return this.submit({ type: 'referral', id: referral.id, code: referral.code, name: referral.name, city: referral.city, registeredByStaffId: referral.registeredByStaffId }, consent.id, input, context);
  }

  private async subject(subjectType: OtherIdSubjectType, subjectId: string): Promise<SubjectRow> {
    const select = { id: true, code: true, city: true, registeredByStaffId: true, anonymisedAt: true } as const;
    const row =
      subjectType === 'job_seeker'
        ? await this.prisma.jobSeeker.findUnique({ where: { id: subjectId }, select })
        : await this.prisma.referral.findUnique({ where: { id: subjectId }, select });
    if (!row || row.anonymisedAt) throw new NotFoundException('Not found');
    return { type: subjectType, id: row.id, code: row.code, city: row.city, registeredByStaffId: row.registeredByStaffId };
  }

  private async consumeNonce(subject: SubjectRow, staffId: string | null, nonce: unknown, now: Date): Promise<boolean> {
    if (typeof nonce !== 'string' || nonce.length < 16 || nonce.length > 100) return false;
    const used = await this.prisma.idCaptureNonce.updateMany({
      where: { nonceHash: sha256(nonce), subjectType: subject.type, subjectId: subject.id, staffId, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });
    return used.count === 1;
  }

  private async submit(subject: SubjectRow, consentId: string, input: OtherIdInput, context: Context): Promise<OtherIdOutcome> {
    assertNoRawAadhaar({ idNumber: input.idNumber });
    if (input.idType === 'aadhaar_qr' || input.idType === 'aadhaar') throw new BadRequestException(AADHAAR_ONLY_BY_QR);
    if (!isOtherIdMethod(input.idType)) throw new BadRequestException(`Choose the ID: ${OTHER_ID_METHODS.join(', ')}`);
    const method = input.idType;
    const number = typeof input.idNumber === 'string' ? input.idNumber.toUpperCase().replace(/\s+/g, '') : '';
    if (!OTHER_ID_PATTERNS[method].test(number)) throw new BadRequestException('Type the number exactly as it is on the card');
    if (input.captureSource !== 'live_camera') throw new BadRequestException('Take the photo of the card with the live camera; gallery or file uploads are refused');
    if (!input.photo?.buffer.length) throw new BadRequestException('A live camera photo of the card is required');
    await this.stops.assertNotStopped(subject.type, subject.id);
    // H2 (rev 181): the same PAN, driving licence or voter ID (type + last 4 + name) as a permanently banned
    // person is never a ban by itself: a Manager or the CEO checks it, and the ID check waits ("under review").
    await assertNoOpenBanReview(this.prisma, subject.type, subject.id);
    if (subject.name) {
      const last4OfCard = number.replace(/[^A-Z0-9]/g, '').slice(-4);
      const match = await otherIdBanMatch(this.prisma, subject, otherIdFingerprint(method, last4OfCard, subject.name));
      if (match) {
        await raisePossibleBanReview(this.prisma, this.flags, {
          subjectType: subject.type,
          subjectId: subject.id,
          details: { banId: match.id, bannedCode: match.subjectCode, subjectCode: subject.code, idType: method, matchedOn: 'other_id' },
        });
        throw new ConflictException({ statusCode: 409, code: 'UNDER_REVIEW', message: UNDER_REVIEW_MESSAGE });
      }
    }
    const now = context.now ?? new Date();
    if (!(await this.consumeNonce(subject, context.channel === 'field' ? (context.staffId ?? null) : null, input.captureNonce, now))) {
      throw new BadRequestException(CAPTURE_NONCE_MESSAGE);
    }
    const photo = checkCardPhoto(input.photo.buffer);
    if (!photo.ok) throw new BadRequestException(CARD_PHOTO_MESSAGES[photo.reason]);

    const verificationId = randomUUID();
    const detailId = randomUUID();
    const last4 = number.replace(/[^A-Z0-9]/g, '').slice(-4);
    const row = { id: verificationId, method, vendor: 'team_lead_check', vendorReference: null, status: 'pending', last4, consentId, nameMatches: null, isAdult: null, verifiedAt: null, failureReason: null };
    // One submission at a time per person; a newer photo closes any older pending one.
    let replacedIds: string[] = [];
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${`other-id:${subject.type}:${subject.id}`}))`);
      // A failed check keeps only its result (owner rule): no last 4, no QR reference or time stamp
      // (a genuine Aadhaar whose name differed may be the one waiting, Codex on #254).
      const replaced = { status: 'failed', failureReason: ID_REPLACED_REASON, last4: null, vendorReference: null, qrIssuedAt: null };
      if (subject.type === 'job_seeker') {
        replacedIds = (await tx.identityVerification.findMany({ where: { jobSeekerId: subject.id, ...WAITING_FOR_TEAM_LEAD }, select: { id: true } })).map((r) => r.id);
        await tx.identityVerification.updateMany({ where: { id: { in: replacedIds } }, data: replaced });
        await tx.identityVerification.create({ data: { ...row, jobSeekerId: subject.id } });
      } else {
        replacedIds = (await tx.referralIdentityVerification.findMany({ where: { referralId: subject.id, ...WAITING_FOR_TEAM_LEAD }, select: { id: true } })).map((r) => r.id);
        await tx.referralIdentityVerification.updateMany({ where: { id: { in: replacedIds } }, data: replaced });
        await tx.referralIdentityVerification.create({ data: { ...row, referralId: subject.id } });
      }
      await tx.idCheckDetail.create({ data: { id: detailId, subjectType: subject.type, subjectId: subject.id, verificationId, kind: 'id_card_photo' } });
    });
    let stored = false;
    try {
      stored = await this.idPhotos.attachPhoto(detailId, IdCheckPhotoService.photoPath('id_card_photo', subject.type, subject.id, verificationId), photo.jpeg, 'image/jpeg', now);
    } catch (error) {
      this.logger.error(`ID card photo for ${verificationId} could not be recorded: ${(error as Error).message}`);
    }
    if (!stored) {
      // No card photo, nothing to check: the row must not sit "pending" (and hold up terms and
      // payment) with nothing behind it. It is closed as failed; he simply tries again.
      await this.closeAsFailed(subject.type, verificationId, PHOTO_NOT_SAVED_REASON);
      await this.prisma.idCheckDetail.deleteMany({ where: { id: detailId, photoPath: null } });
      throw new BadRequestException('The photo could not be saved. Try again.');
    }
    await this.idPhotos.deletePhotos(subject.type, subject.id, 'replaced', context.staffId ?? 'system', now, verificationId);
    await replacedChecksDone(this.prisma, this.audit, subject, replacedIds, ID_REPLACED_REASON, context.staffId ?? 'system');
    await this.audit.log({
      actorId: context.staffId ?? 'system',
      action: 'identity.other_id_submitted',
      entityType: subject.type,
      entityCode: subject.code,
      after: { verificationId, method, status: 'pending', idNumberLast4: last4, channel: context.channel },
      changedFields: ['method', 'status'],
      reason: context.channel === 'field' ? 'ID card photographed live in Laboura Field' : 'ID card photographed live through the registration link',
      city: subject.city,
    });
    // Where no other Team Lead of the city can check it, a Manager or the CEO is told (rev 169).
    const route = await this.approvals.routeFor({ ...subject, subjectType: subject.type });
    if (route.mode === 'manager_or_ceo' && this.flags) {
      await this.flags.raise({
        kind: 'other_id_needs_manager',
        subjectType: subject.type,
        subjectId: subject.id,
        raisedForStaffId: subject.registeredByStaffId,
        details: { identityVerificationId: verificationId, method, city: subject.city, [subject.type === 'referral' ? 'referralCode' : 'jobSeekerCode']: subject.code },
        owner: { role: 'manager' },
      });
    }
    return { verificationId, method, status: 'pending', idNumberLast4: last4 };
  }

  private async closeAsFailed(subjectType: OtherIdSubjectType, verificationId: string, reason: string): Promise<void> {
    const data = { status: 'failed', failureReason: reason, last4: null };
    const where = { id: verificationId, status: 'pending' };
    if (subjectType === 'job_seeker') await this.prisma.identityVerification.updateMany({ where, data });
    else await this.prisma.referralIdentityVerification.updateMany({ where, data });
  }

  /**
   * The decision in T-Verify (or, where no other Team Lead can, by a Manager /
   * the CEO): "Looks right" approves a pending other ID (verified, name and 18+
   * confirmed by eye), "Fake · flag it" rejects it. Then every ID photo of the
   * person is deleted (audited).
   *
   * Refused, with nothing changed or deleted:
   *   - while an under-18 stop stands, any approval;
   *   - a decider who may not decide this ID (rev 169: never the person who
   *     registered them; own team's Team Lead / another Team Lead of the city /
   *     a Manager or the CEO);
   *   - an approval when the card photo is gone, or when this decider has not
   *     opened the photo (audit row identity.id_check_viewed with the photo link);
   *   - a decision someone else made a moment earlier (409).
   */
  /**
   * H2 (Fable final check): an ID sent before the ban was made is checked against it when it is approved.
   * A match (type + last 4 + name) raises the review item, and the approval waits for that decision.
   */
  private async assertNoBanMatchOnApproval(subject: SubjectRow, pending: { method: string; last4: string | null }) {
    const waiting = 'This ID may belong to a permanently banned person: a Manager or the CEO decides that first (Flags)';
    if (await openBanReview(this.prisma, subject.type, subject.id)) throw new ConflictException({ statusCode: 409, code: 'UNDER_REVIEW', message: waiting });
    if (!pending.last4 || !isOtherIdMethod(pending.method)) return;
    const named =
      subject.type === 'job_seeker'
        ? await this.prisma.jobSeeker.findUnique({ where: { id: subject.id }, select: { name: true } })
        : await this.prisma.referral.findUnique({ where: { id: subject.id }, select: { name: true } });
    if (!named?.name) return;
    const match = await otherIdBanMatch(this.prisma, subject, otherIdFingerprint(pending.method, pending.last4, named.name));
    if (!match) return;
    await raisePossibleBanReview(this.prisma, this.flags, {
      subjectType: subject.type,
      subjectId: subject.id,
      details: { banId: match.id, bannedCode: match.subjectCode, subjectCode: subject.code, idType: pending.method, matchedOn: 'other_id', matchedAt: 'approval' },
    });
    throw new ConflictException({ statusCode: 409, code: 'UNDER_REVIEW', message: waiting });
  }

  /**
   * The decision in T-Verify (or, where no other Team Lead can, by a Manager /
   * the CEO): "Looks right" approves a pending other ID (verified, name and 18+
   * confirmed by eye), "Fake · flag it" rejects it. Then every ID photo of the
   * person is deleted (audited).
   *
   * A genuine Aadhaar whose name differs ("partly verified", design of 4 Dec 2026, §5):
   *   - approving needs the tick "Same person in both photos" (samePerson); a very different name
   *     (class B) or a different date of birth (class C) also needs "I spoke to him" (spokeToHim)
   *     and a reason. The registered name — and the date of birth when the Aadhaar's full date
   *     differs — become the Aadhaar's in the same transaction, audited before and after;
   *   - rejecting ("Not the same person") is 'not_same' with rejectKind 'mistake' (the normal
   *     ID-not-verified path) or 'on_purpose' (the existing "fake" path; 'fake' means the same).
   * Refused with 400, nothing changed, when a tick or the reason is missing.
   */
  async recordDecision(
    subjectType: OtherIdSubjectType,
    subjectId: string,
    verdict: 'ok' | 'fake' | 'not_same',
    actor: { id: string; role: string },
    now = new Date(),
    input: AadhaarDecisionInput = {},
  ) {
    const subject = await this.subject(subjectType, subjectId);
    if (verdict === 'ok' && (await this.stops.isStopped(subjectType, subjectId))) throw new BadRequestException(UNDER_18_STOP_MESSAGE);
    const pending =
      subjectType === 'job_seeker'
        ? await this.prisma.identityVerification.findFirst({ where: { jobSeekerId: subjectId, ...WAITING_FOR_TEAM_LEAD }, orderBy: { createdAt: 'desc' }, select: { id: true, method: true, vendor: true, last4: true, createdAt: true } })
        : await this.prisma.referralIdentityVerification.findFirst({ where: { referralId: subjectId, ...WAITING_FOR_TEAM_LEAD }, orderBy: { createdAt: 'desc' }, select: { id: true, method: true, vendor: true, last4: true, createdAt: true } });
    if (verdict === 'not_same' && pending?.vendor !== 'uidai_secure_qr') throw new BadRequestException('"Not the same person" is for an Aadhaar whose name differs: use "Fake · flag it"');
    let otherIdDecided: 'verified' | 'failed' | null = null;
    let wipeDetailOf: string | null = null;
    let rejectKind: AadhaarRejectKind | null = null;
    let aadhaarApproval: AadhaarApproval | null = null;
    if (pending) {
      const right = await this.approvals.rightFor(actor, { ...subject, subjectType: subject.type });
      if (!right.allowed) throw new ForbiddenException(right.reason);
      const aadhaarReview = pending.vendor === 'uidai_secure_qr';
      if (aadhaarReview && verdict !== 'ok') rejectKind = verdict === 'fake' ? 'on_purpose' : parseRejectKind(input.rejectKind);
      if (aadhaarReview && verdict === 'ok') aadhaarApproval = await this.checkAadhaarApproval(subject, pending.id, input);
      if (verdict === 'ok') {
        // A genuine Aadhaar was already checked against the ban list when it was scanned.
        if (!aadhaarReview) await this.assertNoBanMatchOnApproval(subject, pending);
        const detail = await this.prisma.idCheckDetail.findUnique({ where: { verificationId: pending.id }, select: { photoPath: true } });
        // 26 Dec 2026: a QR whose photo could not be read never had a card photo. Approving closed the check as "photo expired".
        if (!detail?.photoPath && aadhaarReview) throw new ConflictException(NO_AADHAAR_PHOTO_MESSAGE);
        if (!detail?.photoPath) {
          // Nothing left to compare: the check closes (the person is asked for a new photo) instead of
          // staying pending, unapprovable, until the 30 days run out.
          await this.closeAsFailed(subjectType, pending.id, ID_PHOTO_EXPIRED_REASON);
          await this.audit.log({
            actorId: actor.id,
            action: 'identity.other_id_expired',
            entityType: subjectType === 'referral' ? 'referral_identity_verification' : 'identity_verification',
            entityCode: pending.id,
            before: { status: 'pending' },
            after: { status: 'failed', reason: 'photo_gone' },
            changedFields: ['status'],
          });
          throw new ConflictException(PHOTO_GONE_MESSAGE);
        }
        if (!(await this.idPhotos.hasViewedPhoto(actor.id, subjectType, subject.code, pending.id, pending.createdAt))) throw new BadRequestException(OPEN_PHOTO_FIRST_MESSAGE);
      }
      if (aadhaarApproval) {
        // 4 Dec 2026 (§5): verified, and the registered name (and date of birth) become the Aadhaar's,
        // in one transaction: only a row still pending changes, so two decisions can't both win.
        await this.approveAadhaarReview(subject, pending.id, aadhaarApproval, actor, now);
      } else {
        // A rejected Aadhaar keeps only its results like any check that didn't pass.
        const data = aadhaarReview
          ? { status: 'failed', verifiedAt: null, failureReason: rejectKind === 'mistake' ? AADHAAR_NOT_SAME_MISTAKE_REASON : AADHAAR_NOT_SAME_ON_PURPOSE_REASON, last4: null, vendorReference: null, qrIssuedAt: null }
          : verdict === 'ok'
            ? { status: 'verified', nameMatches: true, isAdult: true, verifiedAt: now, failureReason: null }
            : { status: 'failed', nameMatches: null, isAdult: null, verifiedAt: null, failureReason: 'Rejected by the Team Lead', last4: null };
        // Only a row still pending changes: two decisions at once can't both win.
        const where = { id: pending.id, status: 'pending' };
        const changed =
          subjectType === 'job_seeker'
            ? await this.prisma.identityVerification.updateMany({ where, data })
            : await this.prisma.referralIdentityVerification.updateMany({ where, data });
        if (changed.count !== 1) throw new ConflictException(ALREADY_DECIDED_MESSAGE);
      }
      otherIdDecided = verdict === 'ok' ? 'verified' : 'failed';
      if (aadhaarReview && verdict !== 'ok') wipeDetailOf = pending.id;
      await this.audit.log({
        actorId: actor.id,
        action: aadhaarReview
          ? verdict === 'ok' ? 'identity.aadhaar_name_approved' : 'identity.aadhaar_name_rejected'
          : verdict === 'ok' ? 'identity.other_id_approved' : 'identity.other_id_rejected',
        entityType: subjectType === 'referral' ? 'referral_identity_verification' : 'identity_verification',
        entityCode: pending.id,
        before: { status: 'pending' },
        // A rejected ID keeps only its result: its last 4 isn't written here either.
        after: {
          status: otherIdDecided,
          method: pending.method,
          ...(verdict === 'ok' && !aadhaarReview ? { idNumberLast4: pending.last4 } : {}),
          ...(aadhaarApproval ? { samePerson: true, spokeToHim: aadhaarApproval.spokeToHim, nameKind: aadhaarApproval.comparison.name.kind, decisionClass: aadhaarApproval.comparison.decisionClass } : {}),
          ...(rejectKind ? { notSamePerson: true, rejectKind } : {}),
          approverRole: actor.role,
          approvalMode: right.mode,
        },
        changedFields: ['status'],
        ...(aadhaarApproval?.reason ? { reason: aadhaarApproval.reason } : typeof input.reason === 'string' && input.reason.trim() ? { reason: input.reason.trim().slice(0, 500) } : {}),
      });
      // The "waiting for a Manager" flag is done with; it comes off the bells too.
      const waitingFlags = await this.prisma.reviewFlag.findMany({ where: { kind: 'other_id_needs_manager', subjectType, subjectId, status: 'open' }, select: { id: true } });
      for (const flag of waitingFlags) {
        await this.prisma.reviewFlag.updateMany({ where: { id: flag.id, status: 'open' }, data: { status: 'resolved', resolvedAt: now, resolvedByStaffId: actor.id } });
        await this.flags?.refreshBell(flag.id);
      }
    }
    const photosDeleted = await this.idPhotos.deletePhotos(subjectType, subjectId, verdict === 'ok' ? 'team_lead_approved' : 'team_lead_rejected', actor.id, now);
    // A rejected Aadhaar keeps only its results: the name, date of birth and area read from the QR go (after its photo).
    if (wipeDetailOf) await this.prisma.idCheckDetail.deleteMany({ where: { verificationId: wipeDetailOf } });
    return { otherIdDecided, photosDeleted, ...(rejectKind ? { rejectKind } : {}), ...(aadhaarApproval ? { nameChanged: aadhaarApproval.nameChanges, dateOfBirthChanged: aadhaarApproval.comparison.dateOfBirthChanges } : {}) };
  }

  /** §5: the ticks and the reason an approval of a partly verified Aadhaar needs (400 without them). */
  private async checkAadhaarApproval(subject: SubjectRow, verificationId: string, input: AadhaarDecisionInput): Promise<AadhaarApproval> {
    if (input.samePerson !== true) throw new BadRequestException(SAME_PERSON_REQUIRED_MESSAGE);
    const seeker = await this.prisma.jobSeeker.findUnique({
      where: { id: subject.id },
      select: { name: true, dateOfBirth: true, gender: true, locality: true, pincode: true, phone: true },
    });
    const detail = await this.prisma.idCheckDetail.findUnique({
      where: { verificationId },
      select: { nameOnId: true, dateOfBirth: true, gender: true, area: true, pincode: true },
    });
    if (!seeker || !detail?.nameOnId) throw new ConflictException('The details read from this Aadhaar are no longer kept: ask him to scan it again');
    const comparison = comparisonOf(
      { verificationId, createdAt: new Date(0), phoneLinked: null, anotherIdRequestedAt: null, aadhaar: { name: detail.nameOnId, dateOfBirth: detail.dateOfBirth, gender: detail.gender, area: detail.area, pincode: detail.pincode } },
      seeker,
    );
    const reason = typeof input.reason === 'string' ? input.reason.trim().slice(0, 500) : '';
    if (comparison.needsCall) {
      if (input.spokeToHim !== true) throw new BadRequestException(comparison.decisionClass === 'C' ? SPOKE_TO_HIM_DOB_MESSAGE : SPOKE_TO_HIM_NAME_MESSAGE);
      if (reason.length < 3) throw new BadRequestException(DECISION_REASON_REQUIRED_MESSAGE);
    }
    return {
      comparison,
      spokeToHim: input.spokeToHim === true,
      reason: reason || null,
      before: { name: seeker.name, dateOfBirth: seeker.dateOfBirth },
      aadhaarName: detail.nameOnId,
      aadhaarDateOfBirth: comparison.dateOfBirthChanges && detail.dateOfBirth ? new Date(`${detail.dateOfBirth}T00:00:00.000Z`) : null,
      nameChanges: seeker.name !== detail.nameOnId,
    };
  }

  private async approveAadhaarReview(subject: SubjectRow, verificationId: string, approval: AadhaarApproval, actor: { id: string; role: string }, now: Date): Promise<void> {
    const changes = approval.nameChanges || Boolean(approval.aadhaarDateOfBirth);
    // The audit row is written inside the same transaction as the correction (Codex on #267), so the
    // check, the corrected details and their audit commit or roll back together. Its code and device
    // are taken before the transaction (AuditService.prepare, Security L2).
    const prepared = changes ? await this.audit.prepare() : undefined;
    // Like every job seeker edit (EditPolicyService.logEdit): the audit service writes personal values
    // as "[changed]", so only which fields changed, who, when and why are kept.
    const changedFields = [...(approval.nameChanges ? ['name'] : []), ...(approval.aadhaarDateOfBirth ? ['dateOfBirth'] : [])];
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.identityVerification.updateMany({
        where: { id: verificationId, status: 'pending' },
        data: { status: 'verified', nameMatches: true, isAdult: true, verifiedAt: now, failureReason: null },
      });
      if (changed.count !== 1) throw new ConflictException(ALREADY_DECIDED_MESSAGE);
      if (!changes) return;
      await tx.jobSeeker.update({
        where: { id: subject.id },
        data: { name: approval.aadhaarName, dateOfBirth: approval.aadhaarDateOfBirth ?? undefined },
      });
      await this.audit.log(
        {
          actorId: actor.id,
          action: 'job_seeker.details_from_aadhaar',
          entityType: 'job_seeker',
          entityCode: subject.code,
          before: { ...(approval.nameChanges ? { name: approval.before.name } : {}), ...(approval.aadhaarDateOfBirth ? { dateOfBirth: approval.before.dateOfBirth?.toISOString().slice(0, 10) ?? null } : {}) },
          after: { ...(approval.nameChanges ? { name: approval.aadhaarName } : {}), ...(approval.aadhaarDateOfBirth ? { dateOfBirth: approval.aadhaarDateOfBirth.toISOString().slice(0, 10) } : {}), source: 'aadhaar_signed_by_uidai' },
          changedFields,
          reason: approval.reason ?? 'Aadhaar approved by the Team Lead: the registered details follow the Aadhaar',
          city: subject.city,
        },
        tx,
        prepared,
      );
    });
  }

  /**
   * §5 E: "Ask for another ID" — the QR photo is too small or unclear. The Aadhaar keeps waiting; he is
   * sent his registration link again (the existing consent_link message, where Another ID is always
   * offered) and the agent who holds him gets a bell. Asking twice sends nothing new.
   */
  async askForAnotherId(subjectType: OtherIdSubjectType, subjectId: string, actor: { id: string; role: string }, now = new Date(), note?: unknown) {
    const subject = await this.subject(subjectType, subjectId);
    if (subjectType !== 'job_seeker') throw new BadRequestException('Only a job seeker’s Aadhaar waits for this decision');
    const pending = await this.prisma.identityVerification.findFirst({
      where: { jobSeekerId: subjectId, ...WAITING_FOR_TEAM_LEAD },
      orderBy: { createdAt: 'desc' },
      select: { id: true, vendor: true, anotherIdRequestedAt: true },
    });
    if (!pending || pending.vendor !== 'uidai_secure_qr') throw new BadRequestException('Nothing to ask: no Aadhaar is waiting for a name decision');
    const right = await this.approvals.rightFor(actor, { ...subject, subjectType: subject.type });
    if (!right.allowed) throw new ForbiddenException(right.reason);
    if (pending.anotherIdRequestedAt) return { asked: false, alreadyAskedAt: pending.anotherIdRequestedAt.toISOString(), followUp: { status: 'none' as const, reason: 'already_asked' } };
    const changed = await this.prisma.identityVerification.updateMany({
      where: { id: pending.id, status: 'pending', anotherIdRequestedAt: null },
      data: { anotherIdRequestedAt: now, anotherIdRequestedByStaffId: actor.id },
    });
    if (changed.count !== 1) throw new ConflictException(ALREADY_DECIDED_MESSAGE);
    await this.audit.log({
      actorId: actor.id,
      action: 'identity.another_id_requested',
      entityType: 'identity_verification',
      entityCode: pending.id,
      before: { status: 'pending' },
      after: { status: 'pending', anotherIdRequested: true, approverRole: actor.role, approvalMode: right.mode },
      changedFields: ['anotherIdRequestedAt'],
      ...(typeof note === 'string' && note.trim() ? { reason: note.trim().slice(0, 500) } : {}),
    });
    const followUp = this.decisionHooks ? await this.decisionHooks.anotherIdRequested({ subjectType, subjectId, actor, now }) : { status: 'none' as const, reason: null };
    return { asked: true, alreadyAskedAt: null, followUp };
  }
}
