import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  checkEraseBlockers,
  disputeAndMoneyBlockers,
  eraseBlockedError,
  type EraseCheck,
  type EraseCheckOptions,
  type EraseSubject,
} from './erase-blockers';
import { wipeContactTraces } from './contact-traces';
import { PricingService } from '../../modules/pricing/pricing.service';
import { AuditService } from '../audit/audit.service';
import {
  CANDIDATE_PHOTO_STORAGE,
  CandidatePhotoStorage,
} from '../../modules/job-seeker/photo-storage';
import { BUSINESS_PHOTO_STORAGE, type BusinessPhotoStorage } from '../../modules/business/storefront-photo.storage';

/**
 * Security L5: true when `path` is an object under `<root>/<id>/` (no `..`,
 * no empty segments), the only place a record's own files are stored.
 */
export function ownStoragePath(path: unknown, root: string, id: string): path is string {
  if (typeof path !== 'string' || !id) return false;
  const prefix = `${root}/${id}/`;
  if (!path.startsWith(prefix) || path.length === prefix.length) return false;
  return path.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..');
}

export type AnonymisableSubjectType = 'job_seeker' | 'business' | 'referral';

export interface AnonymiseResult {
  message: string;
  id: string;
  code: string;
  anonymisedAt: Date;
}

@Injectable()
export class AnonymisationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    @Inject(CANDIDATE_PHOTO_STORAGE)
    private readonly photoStorage: CandidatePhotoStorage,
    /** Guarantee days for the delete check; the 30-day default is used when absent (hand-built specs). */
    @Optional() private readonly pricing?: PricingService,
    @Optional() @Inject(BUSINESS_PHOTO_STORAGE) private readonly businessPhotos?: BusinessPhotoStorage,
  ) {}

  /** Every picture of this business: the owner's, its papers' and the small-business check's. Only its own files (Security L5). */
  private async businessFiles(id: string, storefront: unknown): Promise<string[]> {
    const photos = await this.prisma.businessOwnerPhoto.findMany({ where: { businessId: id }, select: { storagePath: true } });
    const check = await this.prisma.businessOwnerCheck.findUnique({ where: { businessId: id }, select: { idPhotoPath: true, addressPhotoPath: true } });
    return [...photos.map((p) => p.storagePath), storefront, check?.idPhotoPath, check?.addressPhotoPath].filter((path): path is string => ownStoragePath(path, 'businesses', id));
  }

  /** Deletes the files; the paths that could not be deleted come back. */
  private async deleteBusinessFiles(id: string, paths: string[]): Promise<string[]> {
    const left: string[] = [];
    for (const path of paths) {
      try {
        if (!this.businessPhotos?.delete) throw new Error('no store');
        await this.businessPhotos.delete(path);
      } catch {
        left.push(path);
      }
    }
    return left;
  }

  async canAnonymise(
    subjectType: AnonymisableSubjectType,
    subjectId: string,
  ): Promise<{ allowed: boolean; reason?: string }> {
    try {
      await this.assertNoOpenDisputesOrMoney(subjectType, subjectId);
      return { allowed: true };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      return { allowed: false, reason: message };
    }
  }

  async anonymise(
    subjectType: AnonymisableSubjectType,
    subjectId: string,
    reason: string = 'DPDP erasure request',
    actorId?: string,
  ): Promise<AnonymiseResult> {
    const record = await this.loadRecord(subjectType, subjectId);
    const code = record.code as string;
    const id = record.id as string;
    const city = (record.city as string) ?? 'Bengaluru';

    // Idempotent: safe no-op if already anonymised
    if (record.anonymisedAt) {
      // Safe to repeat: finishes the chat and call-row wipe if an earlier erase stopped before it (contact-traces.ts).
      await wipeContactTraces(this.prisma, subjectType, id);
      return {
        message: `${subjectType} already anonymised`,
        id,
        code,
        anonymisedAt: record.anonymisedAt as Date,
      };
    }

    // Refusal checks
    await this.assertNoOpenDisputesOrMoney(subjectType, id);

    // The numbers this record has now, read before they are wiped: the chats and call rows on them go too (contact-traces.ts).
    const traceNumbers = await this.numbersOf(subjectType, record, id);

    const now = new Date();
    const changedFields: string[] = ['name', 'phone', 'anonymisedAt'];

    switch (subjectType) {
      case 'job_seeker': {
        // Security L5: only objects under this job seeker's own prefix are deleted, never
        // a path that points at someone else's file.
        for (const path of [record.photoStoragePath, record.cvStoragePath]) {
          if (!ownStoragePath(path, 'job-seekers', id)) continue;
          try {
            await this.photoStorage.delete(path);
          } catch {
            // ignore if already deleted
          }
        }

        // The photo he added in the new app and its blurred copy (app-photo.service.ts). A file that could not be deleted keeps its row.
        const appPhoto = await (this.prisma as Partial<PrismaService>).appProfilePhoto?.findUnique({ where: { jobSeekerId: id } });
        if (appPhoto) {
          const left: string[] = [];
          for (const path of [appPhoto.photoPath, appPhoto.blurredPath]) {
            if (path?.startsWith('app-photos/')) await this.photoStorage.delete(path).catch(() => left.push(path));
          }
          if (left.length === 0) await this.prisma.appProfilePhoto.deleteMany({ where: { jobSeekerId: id } });
        }
        // Applications that still waited for the fee or the ID check.
        await (this.prisma as Partial<PrismaService>).appHeldApplication?.deleteMany({ where: { jobSeekerId: id } });

        const placeholderPhone = `+91000${code.replace(/\D/g, '').padStart(7, '0')}`;

        await this.prisma.jobSeeker.update({
          where: { id },
          data: {
            name: 'Anonymised',
            phone: placeholderPhone,
            whatsappPhone: null,
            dateOfBirth: null,
            gender: null,
            photoStoragePath: null,
            photoTakenAt: null,
            cvStoragePath: null,
            latitude: null,
            longitude: null,
            lastEmployer: null,
            lastRole: null,
            lastSalaryPaise: null,
            jobNeeds: [],
            anonymisedAt: now,
          },
        });

        // Owner, 21 Dec 2026: his extra numbers go, and the number a link was once sent to.
        await this.prisma.extraContactNumber.deleteMany({ where: { subjectType: 'job_seeker', subjectId: id } });
        // 27 Dec 2026: the names shown on the payer's app and the CEO's own note go; the UTR and amount stay (money records are kept).
        if ((this.prisma as Partial<PrismaService>).paymentProof) await this.prisma.paymentProof.updateMany({ where: { subjectType: 'job_seeker', subjectId: id }, data: { payerNameShown: null, payeeNameShown: null, decisionNote: null } });
        await this.prisma.otherNumberSend.updateMany({ where: { subjectType: 'job_seeker', subjectId: id }, data: { phone: null } });

        changedFields.push(
          'extraNumbers',
          'whatsappPhone',
          'dateOfBirth',
          'gender',
          'photoStoragePath',
          'photoTakenAt',
          'cvStoragePath',
          'latitude',
          'longitude',
          'lastEmployer',
          'lastRole',
          'lastSalaryPaise',
          'jobNeeds',
        );
        break;
      }

      case 'business': {
        const placeholderPhone = `+91000${code.replace(/\D/g, '').padStart(7, '0')}`;
        // The trade name stays only where an invoice was made out to it (tax records, 8 years). Everything else that says who or
        // where goes: a home that hires help is a person's name and address.
        const invoiced = (await this.prisma.payment.count({ where: { OR: [{ businessId: id }, { placement: { businessId: id } }], paidAt: { not: null } } })) > 0;
        const files = await this.businessFiles(id, record.storefrontPhotoPath);

        await this.prisma.business.update({
          where: { id },
          data: {
            name: invoiced ? undefined : 'Anonymised',
            businessTypeOther: null,
            // The area's name stays for counting; alone it names nobody.
            pincode: null,
            latitude: null,
            longitude: null,
            licenceNumber: null,
            shopEstablishmentNumber: null,
            udyamNumber: null,
            otherLicences: Prisma.DbNull,
            gstLegalName: null,
            storefrontPhotoPath: null,
            storefrontPhotoHash: null,
            autoCheckReasons: Prisma.DbNull,
            phone: placeholderPhone,
            ownerName: null,
            additionalContactName: null,
            additionalContactPhone: null,
            familyName: null,
            contactWhatsAppPhone: null,
            billingName: null,
            billingAddress: null,
            billingEmail: null,
            address: null,
            shopNumber: null,
            street: null,
            landmark: null,
            gstNumber: null,
            pan: null,
            fssaiNumber: null,
            legalName: null,
            // 25 Nov (rev 211–212): the Maps link and the owner's photos and checks go too.
            mapsLink: null,
            mapsLatitude: null,
            mapsLongitude: null,
            mapsPlaceName: null,
            mapsPlaceKey: null,
            anonymisedAt: now,
          },
        });
        // The pictures themselves, not only their rows. A row whose file could not be deleted stays (without a place) for the daily run.
        const left = await this.deleteBusinessFiles(id, files);
        await this.prisma.businessOwnerPhoto.deleteMany({ where: { businessId: id, storagePath: { notIn: left } } });
        await this.prisma.businessOwnerPhoto.updateMany({ where: { businessId: id }, data: { latitude: null, longitude: null, accuracyMeters: null } });
        const checkLeft = await this.prisma.businessOwnerCheck.count({ where: { businessId: id, OR: [{ idPhotoPath: { in: left } }, { addressPhotoPath: { in: left } }] } });
        if (checkLeft === 0) await this.prisma.businessOwnerCheck.deleteMany({ where: { businessId: id } });
        else {
          // Its daily run (30 days) takes the file: due at once.
          const due = new Date(0);
          await this.prisma.businessOwnerCheck.updateMany({
            where: { businessId: id },
            data: { idName: null, idLast4: null, idSubmittedAt: due, addressSubmittedAt: due, businessProofValue: null, addressMatched: null, videoCallNote: null },
          });
        }
        if (typeof record.storefrontPhotoPath === 'string' && left.includes(record.storefrontPhotoPath)) {
          await this.prisma.business.update({ where: { id }, data: { storefrontPhotoPath: record.storefrontPhotoPath } });
        }
        await this.prisma.vacancy.updateMany({ where: { businessId: id }, data: { latitude: null, longitude: null, interviewContactName: null, confirmedByName: null, confirmedPhoneLast4: null } });
        await this.prisma.businessBranch.updateMany({
          where: { businessId: id },
          data: {
            contactPersonName: 'Anonymised',
            contactPersonPhone: placeholderPhone,
            contactWhatsAppPhone: null,
            address: null,
            shopNumber: null,
            street: null,
            landmark: null,
            locality: null,
            pincode: null,
            latitude: null,
            longitude: null,
          },
        });

        // Owner, 21 Dec 2026: its extra numbers go, and the number a link was once sent to.
        await this.prisma.extraContactNumber.deleteMany({ where: { subjectType: 'business', subjectId: id } });
        // 27 Dec 2026: the names shown on the payer's app and the CEO's own note go; the UTR and amount stay (money records are kept).
        if ((this.prisma as Partial<PrismaService>).paymentProof) await this.prisma.paymentProof.updateMany({ where: { subjectType: 'business', subjectId: id }, data: { payerNameShown: null, payeeNameShown: null, decisionNote: null } });
        await this.prisma.otherNumberSend.updateMany({ where: { subjectType: 'business', subjectId: id }, data: { phone: null } });

        changedFields.push(
          'extraNumbers',
          'ownerName',
          'additionalContactName',
          'additionalContactPhone',
          'familyName',
          'contactWhatsAppPhone',
          'billingName',
          'billingAddress',
          'billingEmail',
          'address',
          'gstNumber',
          'pan',
          'fssaiNumber',
          'legalName',
          'branchContact',
          ...(invoiced ? [] : ['businessName']),
          'place',
          'licenceNumbers',
          left.length ? 'photoDeleteRetry' : 'photos',
        );
        break;
      }

      case 'referral': {
        const photoPath = record.photoStoragePath as string | null;
        if (photoPath) {
          try {
            await this.photoStorage.delete(photoPath);
          } catch {
            // Ignore an already deleted profile photo.
          }
        }
        const placeholderPhone = `+91000${code.replace(/\D/g, '').padStart(7, '0')}`;

        await this.prisma.referral.update({
          where: { id },
          data: {
            name: 'Anonymised',
            phone: placeholderPhone,
            whatsappPhone: null,
            language: null,
            individualRole: null,
            businessId: null,
            partnerBusinessType: null,
            partnerBusinessName: null,
            locality: null,
            pincode: null,
            latitude: null,
            longitude: null,
            heardFrom: null,
            photoStoragePath: null,
            photoTakenAt: null,
            anonymisedAt: now,
          },
        });
        changedFields.push(
          'whatsappPhone',
          'language',
          'individualRole',
          'businessId',
          'partnerBusinessType',
          'partnerBusinessName',
          'locality',
          'pincode',
          'latitude',
          'longitude',
          'heardFrom',
          'photoStoragePath',
          'photoTakenAt',
        );
        break;
      }
    }

    // ID check details (name, date of birth, gender, area, pincode from the Aadhaar QR) and any
    // ID photo still kept (QR photo or photo of another ID card). A row goes only once its photo
    // is confirmed deleted; if the delete fails, the personal fields are wiped now and the row
    // keeps the photo path with expiry = now, so the daily retention run deletes it.
    if (subjectType === 'job_seeker' || subjectType === 'referral') {
      const details = await this.prisma.idCheckDetail.findMany({
        where: { subjectType, subjectId: id },
        select: { id: true, photoPath: true },
      });
      let photoDeleteFailed = false;
      for (const detail of details) {
        let photoGone = !detail.photoPath;
        if (detail.photoPath) {
          try {
            await this.photoStorage.delete(detail.photoPath);
            photoGone = true;
          } catch {
            photoGone = false;
          }
        }
        if (photoGone) {
          await this.prisma.idCheckDetail.delete({ where: { id: detail.id } });
        } else {
          photoDeleteFailed = true;
          await this.prisma.idCheckDetail.update({
            where: { id: detail.id },
            data: { nameOnId: null, dateOfBirth: null, gender: null, area: null, pincode: null, photoExpiresAt: now },
          });
        }
      }
      if (details.length) changedFields.push('idCheckDetails');
      if (photoDeleteFailed) changedFields.push('idPhotoDeleteRetry');

      // 7 Dec 2026: name / date of birth / gender changes asked in the app and kept for the team hold the
      // requested values: they go too (the audit rows never had them).
      // (Older test doubles of the client have no such delegate.)
      if ((this.prisma as Partial<PrismaService>).customerPendingDetailChange) {
        const removed = await this.prisma.customerPendingDetailChange.deleteMany({ where: { subjectType, subjectId: id } });
        if (removed?.count) changedFields.push('pendingDetailChanges');
      }

      // The verification rows stay (that a check happened, its result and time) without any part of the ID number.
      const idWipe = { last4: null, vendorReference: null, under18LiftReason: null };
      if (subjectType === 'job_seeker') await this.prisma.identityVerification.updateMany({ where: { jobSeekerId: id }, data: idWipe });
      else await this.prisma.referralIdentityVerification.updateMany({ where: { referralId: id }, data: idWipe });
      changedFields.push('identityVerificationLast4', 'identityVerificationReference');
    }

    // Laboura app "Interested": every pair of this person or business goes (the rows hold no name or number, but they link the two).
    // (Older test doubles of the client have no such delegate.)
    if (subjectType !== 'referral' && (this.prisma as Partial<PrismaService>).matchInterest) {
      const interests = subjectType === 'job_seeker'
        ? await this.prisma.matchInterest.deleteMany({ where: { jobSeekerId: id } })
        : await this.prisma.matchInterest.deleteMany({ where: { businessId: id } });
      if (interests?.count) changedFields.push('appInterests');
      // Paid interviews: the meetings go too. A position stays, because its payment is a money record; it names nobody.
      if ((this.prisma as Partial<PrismaService>).appMeeting) {
        const meetings = subjectType === 'job_seeker'
          ? await this.prisma.appMeeting.deleteMany({ where: { jobSeekerId: id } })
          : await this.prisma.appMeeting.deleteMany({ where: { businessId: id } });
        if (meetings?.count) changedFields.push('appMeetings');
      }
    }

    // Results typed on the vacancy work card (owner, 26 Dec 2026): a job seeker's go with him (they hold a short note).
    // (Older test doubles of the client have no such delegate.)
    if (subjectType === 'job_seeker' && (this.prisma as Partial<PrismaService>).vacancyMatchMark) {
      const marks = await this.prisma.vacancyMatchMark.deleteMany({ where: { jobSeekerId: id } });
      if (marks?.count) changedFields.push('vacancyMatchMarks');
    }

    // 26 Dec 2026: no readable number or name stays in a chat thread or a call row either.
    for (const touched of await wipeContactTraces(this.prisma, subjectType, id, traceNumbers)) changedFields.push(`copies:${touched}`);

    // Wipe payout accounts
    await this.prisma.payoutAccount.updateMany({
      where: { ownerType: subjectType, ownerId: id },
      data: {
        upiIdEncrypted: null,
        bankAccountEncrypted: null,
        verifiedName: null,
        ownerNameAtEntry: 'Anonymised',
      },
    });

    // Overnight build (21 Dec 2026): the inbox row of this record goes with it.
    await this.prisma.inboxItem.deleteMany({ where: { subjectType, subjectId: id } });

    // Write one audit entry with no personal values
    await this.auditService.log({
      action: 'dpdp.erasure_requested',
      entityType: subjectType,
      entityCode: code,
      actorId: actorId ?? 'system',
      city,
      reason,
      changedFields,
      before: {
        anonymisedAt: null,
      },
      after: {
        anonymisedAt: now,
      },
    });

    return {
      message: `${subjectType} anonymised successfully`,
      id,
      code,
      anonymisedAt: now,
    };
  }

  /** Every number the record holds now (main, WhatsApp, extra contact, branches), for wiping their copies. */
  private async numbersOf(subjectType: AnonymisableSubjectType, record: Record<string, unknown>, id: string): Promise<string[]> {
    const numbers: Array<unknown> = [record.phone, record.whatsappPhone, record.additionalContactPhone, record.contactWhatsAppPhone];
    if ((this.prisma as Partial<PrismaService>).extraContactNumber && subjectType !== 'referral') {
      const extras = await this.prisma.extraContactNumber.findMany({ where: { subjectType, subjectId: id }, select: { phone: true } });
      numbers.push(...extras.map((e) => e.phone));
    }
    if (subjectType === 'business' && (this.prisma as Partial<PrismaService>).businessBranch) {
      const branches = await this.prisma.businessBranch.findMany({ where: { businessId: id }, select: { contactPersonPhone: true, contactWhatsAppPhone: true } });
      for (const b of branches) numbers.push(b.contactPersonPhone, b.contactWhatsAppPhone);
    }
    return numbers.filter((n): n is string => typeof n === 'string' && n.length > 0);
  }

  private async loadRecord(
    subjectType: AnonymisableSubjectType,
    subjectId: string,
  ): Promise<Record<string, unknown>> {
    let record: Record<string, unknown> | null = null;
    switch (subjectType) {
      case 'job_seeker':
        record = (await this.prisma.jobSeeker.findUnique({
          where: { id: subjectId },
        })) as Record<string, unknown> | null;
        if (!record) {
          record = (await this.prisma.jobSeeker.findUnique({
            where: { code: subjectId },
          })) as Record<string, unknown> | null;
        }
        break;
      case 'business':
        record = (await this.prisma.business.findUnique({
          where: { id: subjectId },
        })) as Record<string, unknown> | null;
        if (!record) {
          record = (await this.prisma.business.findUnique({
            where: { code: subjectId },
          })) as Record<string, unknown> | null;
        }
        break;
      case 'referral':
        record = (await this.prisma.referral.findUnique({
          where: { id: subjectId },
        })) as Record<string, unknown> | null;
        if (!record) {
          record = (await this.prisma.referral.findUnique({
            where: { code: subjectId },
          })) as Record<string, unknown> | null;
        }
        break;
    }

    if (!record) {
      throw new NotFoundException(`${subjectType} '${subjectId}' not found`);
    }
    return record;
  }

  private async assertNoOpenDisputesOrMoney(
    subjectType: AnonymisableSubjectType,
    id: string,
  ): Promise<void> {
    // Open replacement claim, open bypass_suspected flag, money not yet paid: one implementation, shared with
    // the "can this profile be deleted" check (erase-blockers.ts). The first reason stops the erase.
    const [first] = await disputeAndMoneyBlockers(this.prisma, subjectType, id);
    if (first) throw new BadRequestException(first.legacy ?? first.text);
  }

  /**
   * Every reason this job seeker or business cannot be deleted now, in plain words (empty: it can).
   * The one check behind the direct erase, the approval of an "Ask to delete" request and the app's
   * delete-my-account desk (erase-blockers.ts).
   */
  async eraseBlockers(subject: EraseSubject, id: string, options: EraseCheckOptions = {}): Promise<EraseCheck> {
    const record = await this.loadRecord(subject, id);
    // Already erased: nothing to block (the erase itself is a no-op).
    if (record.anonymisedAt) return { blocked: false, reasons: [] };
    return checkEraseBlockers(this.prisma, this.pricing, subject, record.id as string, options);
  }

  /** Throws 409 ERASE_BLOCKED with every reason when the profile cannot be deleted now. */
  async assertCanErase(subject: EraseSubject, id: string, options: EraseCheckOptions = {}): Promise<void> {
    const check = await this.eraseBlockers(subject, id, options);
    if (check.blocked) throw eraseBlockedError(check.reasons);
  }
}
