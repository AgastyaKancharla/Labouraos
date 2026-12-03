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
export const OPEN_PHOTO_FIRST_MESSAGE = 'Open the photos first: compare the card with the live selfie before approving it.';
export const ALREADY_DECIDED_MESSAGE = 'Someone has just decided this ID. Reload the page.';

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

  async recordDecision(subjectType: OtherIdSubjectType, subjectId: string, verdict: 'ok' | 'fake', actor: { id: string; role: string }, now = new Date()) {
    const subject = await this.subject(subjectType, subjectId);
    if (verdict === 'ok' && (await this.stops.isStopped(subjectType, subjectId))) throw new BadRequestException(UNDER_18_STOP_MESSAGE);
    const pending =
      subjectType === 'job_seeker'
        ? await this.prisma.identityVerification.findFirst({ where: { jobSeekerId: subjectId, ...WAITING_FOR_TEAM_LEAD }, orderBy: { createdAt: 'desc' }, select: { id: true, method: true, vendor: true, last4: true, createdAt: true } })
        : await this.prisma.referralIdentityVerification.findFirst({ where: { referralId: subjectId, ...WAITING_FOR_TEAM_LEAD }, orderBy: { createdAt: 'desc' }, select: { id: true, method: true, vendor: true, last4: true, createdAt: true } });
    let otherIdDecided: 'verified' | 'failed' | null = null;
    let wipeDetailOf: string | null = null;
    if (pending) {
      const right = await this.approvals.rightFor(actor, { ...subject, subjectType: subject.type });
      if (!right.allowed) throw new ForbiddenException(right.reason);
      const aadhaarReview = pending.vendor === 'uidai_secure_qr';
      if (verdict === 'ok') {
        // A genuine Aadhaar was already checked against the ban list when it was scanned.
        if (!aadhaarReview) await this.assertNoBanMatchOnApproval(subject, pending);
        const detail = await this.prisma.idCheckDetail.findUnique({ where: { verificationId: pending.id }, select: { photoPath: true } });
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
      // 3 Dec 2026: approved, a genuine Aadhaar whose name differed counts as matching (the Team Lead
      // confirmed the name is his, as for another ID; the audit says it was his approval). Rejected,
      // it keeps only its results like any check that didn't pass.
      const data = aadhaarReview
        ? verdict === 'ok'
          ? { status: 'verified', nameMatches: true, isAdult: true, verifiedAt: now, failureReason: null }
          : { status: 'failed', verifiedAt: null, failureReason: 'Rejected by the Team Lead (name on the Aadhaar)', last4: null, vendorReference: null, qrIssuedAt: null }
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
      otherIdDecided = verdict === 'ok' ? 'verified' : 'failed';
      if (aadhaarReview && verdict === 'fake') wipeDetailOf = pending.id;
      await this.audit.log({
        actorId: actor.id,
        action: aadhaarReview
          ? verdict === 'ok' ? 'identity.aadhaar_name_approved' : 'identity.aadhaar_name_rejected'
          : verdict === 'ok' ? 'identity.other_id_approved' : 'identity.other_id_rejected',
        entityType: subjectType === 'referral' ? 'referral_identity_verification' : 'identity_verification',
        entityCode: pending.id,
        before: { status: 'pending' },
        // A rejected ID keeps only its result: its last 4 isn't written here either.
        after: { status: otherIdDecided, method: pending.method, ...(verdict === 'ok' && !aadhaarReview ? { idNumberLast4: pending.last4 } : {}), approverRole: actor.role, approvalMode: right.mode },
        changedFields: ['status'],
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
    return { otherIdDecided, photosDeleted };
  }
}
