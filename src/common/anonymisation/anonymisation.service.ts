import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import {
  CANDIDATE_PHOTO_STORAGE,
  CandidatePhotoStorage,
} from '../../modules/job-seeker/photo-storage';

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
  ) {}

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
      return {
        message: `${subjectType} already anonymised`,
        id,
        code,
        anonymisedAt: record.anonymisedAt as Date,
      };
    }

    // Refusal checks
    await this.assertNoOpenDisputesOrMoney(subjectType, id);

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
            anonymisedAt: now,
          },
        });

        // Owner, 21 Dec 2026: his extra numbers go, and the number a link was once sent to.
        await this.prisma.extraContactNumber.deleteMany({ where: { subjectType: 'job_seeker', subjectId: id } });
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
        );
        break;
      }

      case 'business': {
        const placeholderPhone = `+91000${code.replace(/\D/g, '').padStart(7, '0')}`;

        await this.prisma.business.update({
          where: { id },
          data: {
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
        await this.prisma.businessOwnerPhoto.deleteMany({ where: { businessId: id } });
        await this.prisma.businessOwnerCheck.deleteMany({ where: { businessId: id } });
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
          },
        });

        // Owner, 21 Dec 2026: its extra numbers go, and the number a link was once sent to.
        await this.prisma.extraContactNumber.deleteMany({ where: { subjectType: 'business', subjectId: id } });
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

    // In-app chat (owner, 21 Dec 2026): the person's chats with Laboura (typed text, names the bot repeated)
    // go with the record; their messages are deleted with them. (Older test doubles of the client have no such delegate.)
    if ((this.prisma as Partial<PrismaService>).appChatConversation) {
      const chats = await this.prisma.appChatConversation.deleteMany({ where: { profileKind: subjectType, profileId: id } });
      if (chats?.count) changedFields.push('appChats');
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
    // 1. Open replacement claim check
    if (subjectType === 'job_seeker') {
      const openClaim = await this.prisma.replacementClaim.findFirst({
        where: {
          placement: { jobSeekerId: id },
          OR: [
            { decision: null },
            {
              decision: 'accepted',
              placement: {
                status: { in: ['dropped_out', 'active', 'confirmed'] },
              },
            },
          ],
        },
      });
      if (openClaim) {
        throw new BadRequestException(
          'Cannot anonymise: subject has an open replacement claim',
        );
      }
      const droppedOutPlacement = await this.prisma.placement.findFirst({
        where: {
          jobSeekerId: id,
          status: 'dropped_out',
        },
      });
      if (droppedOutPlacement) {
        throw new BadRequestException(
          'Cannot anonymise: subject has an open replacement claim',
        );
      }
    } else if (subjectType === 'business') {
      const openClaim = await this.prisma.replacementClaim.findFirst({
        where: {
          placement: { businessId: id },
          OR: [
            { decision: null },
            {
              decision: 'accepted',
              placement: {
                status: { in: ['dropped_out', 'active', 'confirmed'] },
              },
            },
          ],
        },
      });
      if (openClaim) {
        throw new BadRequestException(
          'Cannot anonymise: subject has an open replacement claim',
        );
      }
      const droppedOutPlacement = await this.prisma.placement.findFirst({
        where: {
          businessId: id,
          status: 'dropped_out',
        },
      });
      if (droppedOutPlacement) {
        throw new BadRequestException(
          'Cannot anonymise: subject has an open replacement claim',
        );
      }
    }

    // 2. Open bypass_suspected flag check
    const placementIds: string[] = [];
    if (subjectType === 'business') {
      const pl = await this.prisma.placement.findMany({
        where: { businessId: id },
        select: { id: true },
      });
      placementIds.push(...pl.map((p) => p.id));
    } else if (subjectType === 'job_seeker') {
      const pl = await this.prisma.placement.findMany({
        where: { jobSeekerId: id },
        select: { id: true },
      });
      placementIds.push(...pl.map((p) => p.id));
    }

    const openFlag = await this.prisma.reviewFlag.findFirst({
      where: {
        kind: 'bypass_suspected',
        status: 'open',
        OR: [
          { subjectType, subjectId: id },
          ...(placementIds.length
            ? [
                {
                  subjectType: 'placement',
                  subjectId: { in: placementIds },
                },
              ]
            : []),
        ],
      },
    });
    if (openFlag) {
      throw new BadRequestException(
        'Cannot anonymise: subject has an open bypass_suspected flag',
      );
    }

    // 3. Money owed to or by them that is not yet paid (pending or approved)
    const pendingPayment = await this.prisma.payment.findFirst({
      where: {
        OR: [
          { jobSeekerId: id },
          { businessId: id },
          { referralId: id },
        ],
        status: { in: ['pending', 'approved'] },
      },
    });
    if (pendingPayment) {
      throw new BadRequestException(
        'Cannot anonymise: subject has unpaid money pending or approved',
      );
    }
  }
}
