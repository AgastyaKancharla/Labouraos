import { Inject, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { BUSINESS_PHOTO_LINK_TTL_SECONDS, BUSINESS_PHOTO_STORAGE, BusinessPhotoStorage } from '../business/storefront-photo.storage';
import { CANDIDATE_PHOTO_LINK_TTL_SECONDS, CANDIDATE_PHOTO_STORAGE, CandidatePhotoStorage } from '../job-seeker/photo-storage';

export interface PhotoViewer {
  id: string;
  role: string;
}

/** One photo for a profile: a short-lived private link, or kept: false when the picture is gone. */
export interface ProfilePhoto {
  kept: boolean;
  url: string | null;
  expiresInSeconds: number;
}

/**
 * Real photos on the CEO, Manager and Team Lead profiles (Master Guide rev 194,
 * "Team Lead portal, decided 17 Nov"): the job seeker's live selfie on
 * C-JobSeeker, and per visit the shop's name-board photo and the agent's
 * selfie on C-Business. The same storage and short-lived signed links as the
 * Team Lead's registration and visit checks (TeamLeadChecksService.selfie and
 * visitPhotos); never a public bucket. Every request is checked against the
 * viewer's own record filter first (the CEO passes none; a Manager his tree
 * and unowned records; a Team Lead his team and unowned records in his city),
 * and every view is audited. Aadhaar QR and ID card photos are never served
 * here (they live elsewhere and are deleted after the check).
 */
/** One audit row per viewer, record and kind of photo within this window (links refresh every few minutes). */
export const PHOTO_VIEW_AUDIT_WINDOW_MS = 30 * 60 * 1000;

@Injectable()
export class RecordPhotosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(BUSINESS_PHOTO_STORAGE) private readonly businessPhotos: BusinessPhotoStorage,
    @Optional() @Inject(CANDIDATE_PHOTO_STORAGE) private readonly candidatePhotos?: CandidatePhotoStorage,
  ) {}

  /** The job seeker's live selfie (taken during registration), or kept: false. */
  async seekerSelfie(viewer: PhotoViewer, scope: Prisma.JobSeekerWhereInput | null, id: string): Promise<ProfilePhoto> {
    const where: Prisma.JobSeekerWhereInput = { AND: [{ OR: [{ id }, { code: id }] }, ...(scope ? [scope] : [])] };
    const seeker = await this.prisma.jobSeeker.findFirst({ where, select: { id: true, code: true, city: true, photoStoragePath: true } });
    if (!seeker) throw new NotFoundException(`Job seeker '${id}' not found`);
    if (!seeker.photoStoragePath || !this.candidatePhotos) return { kept: false, url: null, expiresInSeconds: 0 };
    const url = await this.candidatePhotos.signedUrl(seeker.photoStoragePath, CANDIDATE_PHOTO_LINK_TTL_SECONDS);
    await this.logView(viewer, 'record.selfie_viewed', 'job_seeker', seeker.code, seeker.city);
    return { kept: Boolean(url), url: url ?? null, expiresInSeconds: url ? CANDIDATE_PHOTO_LINK_TTL_SECONDS : 0 };
  }

  /** The referral partner's own photo (taken at registration), or kept: false (rev 198). */
  async partnerPhoto(viewer: PhotoViewer, scope: Prisma.ReferralWhereInput | null, id: string): Promise<ProfilePhoto> {
    const where: Prisma.ReferralWhereInput = { AND: [{ OR: [{ id }, { code: id }] }, ...(scope ? [scope] : [])] };
    const partner = await this.prisma.referral.findFirst({ where, select: { id: true, code: true, city: true, photoStoragePath: true } });
    if (!partner) throw new NotFoundException(`Referral partner '${id}' not found`);
    if (!partner.photoStoragePath || !this.candidatePhotos) return { kept: false, url: null, expiresInSeconds: 0 };
    const url = await this.candidatePhotos.signedUrl(partner.photoStoragePath, CANDIDATE_PHOTO_LINK_TTL_SECONDS);
    await this.logView(viewer, 'record.partner_photo_viewed', 'referral', partner.code, partner.city);
    return { kept: Boolean(url), url: url ?? null, expiresInSeconds: url ? CANDIDATE_PHOTO_LINK_TTL_SECONDS : 0 };
  }

  /** A visit to the business: its name-board photo and the agent's selfie. */
  async visitPhotos(viewer: PhotoViewer, scope: Prisma.BusinessWhereInput | null, businessId: string, visitId: string) {
    const where: Prisma.BusinessWhereInput = { AND: [{ OR: [{ id: businessId }, { code: businessId }] }, ...(scope ? [scope] : [])] };
    const business = await this.prisma.business.findFirst({ where, select: { id: true, city: true } });
    if (!business) throw new NotFoundException(`Business '${businessId}' not found`);
    const visit = await this.prisma.businessVisit.findFirst({ where: { id: visitId, businessId: business.id }, select: { id: true, boardPhotoPath: true, selfieUrl: true } });
    if (!visit) throw new NotFoundException(`Visit '${visitId}' not found`);
    const sign = async (path: string | null): Promise<ProfilePhoto> => {
      if (!path || !this.businessPhotos.signedUrl) return { kept: false, url: null, expiresInSeconds: 0 };
      const url = await this.businessPhotos.signedUrl(path, BUSINESS_PHOTO_LINK_TTL_SECONDS);
      return { kept: Boolean(url), url: url ?? null, expiresInSeconds: url ? BUSINESS_PHOTO_LINK_TTL_SECONDS : 0 };
    };
    const result = { boardPhoto: await sign(visit.boardPhotoPath), selfie: await sign(visit.selfieUrl), expiresInSeconds: BUSINESS_PHOTO_LINK_TTL_SECONDS };
    await this.logView(viewer, 'record.visit_photos_viewed', 'business_visit', visit.id, business.city);
    return result;
  }

  /**
   * CEO Field operations (18 Dec 2026): any shop visit's name-board photo and selfie by the visit
   * alone, so a visit to a shop that is not registered (no business yet) can be checked too. The
   * CEO only (no record filter); audited like every other photo view.
   */
  async fieldVisitPhotos(viewer: PhotoViewer, visitId: string) {
    const visit = await this.prisma.businessVisit.findUnique({
      where: { id: visitId },
      select: { id: true, boardPhotoPath: true, selfieUrl: true, business: { select: { city: true } }, staff: { select: { city: true } } },
    });
    if (!visit) throw new NotFoundException(`Visit '${visitId}' not found`);
    const sign = async (path: string | null): Promise<ProfilePhoto> => {
      if (!path || !this.businessPhotos.signedUrl) return { kept: false, url: null, expiresInSeconds: 0 };
      const url = await this.businessPhotos.signedUrl(path, BUSINESS_PHOTO_LINK_TTL_SECONDS);
      return { kept: Boolean(url), url: url ?? null, expiresInSeconds: url ? BUSINESS_PHOTO_LINK_TTL_SECONDS : 0 };
    };
    const result = { boardPhoto: await sign(visit.boardPhotoPath), selfie: await sign(visit.selfieUrl), expiresInSeconds: BUSINESS_PHOTO_LINK_TTL_SECONDS };
    await this.logView(viewer, 'record.visit_photos_viewed', 'business_visit', visit.id, visit.business?.city ?? visit.staff?.city ?? 'Bengaluru');
    return result;
  }

  /**
   * 25 Nov (rev 211, B1): the owner's live selfie and the shop photo (name board, or the owner
   * holding the FSSAI licence for a home business) taken before he signed — the latest of each,
   * through short-lived private links, for a business the viewer may open. Audited.
   */
  async ownerPhotos(viewer: PhotoViewer, scope: Prisma.BusinessWhereInput | null, businessId: string) {
    const where: Prisma.BusinessWhereInput = { AND: [{ OR: [{ id: businessId }, { code: businessId }] }, ...(scope ? [scope] : [])] };
    const business = await this.prisma.business.findFirst({ where, select: { id: true, code: true, city: true, runsFromHome: true, ownerCheck: { select: { idPhotoPath: true, addressPhotoPath: true } } } });
    if (!business) throw new NotFoundException(`Business '${businessId}' not found`);
    const rows = await this.prisma.businessOwnerPhoto.findMany({ where: { businessId: business.id }, orderBy: { takenAt: 'desc' } });
    const SHOP_KINDS = ['shop_board', 'fssai_with_owner', 'workspace'];
    const sign = async (kind: string) => {
      const row = rows.find((r) => (kind === 'shop' ? SHOP_KINDS.includes(r.kind) : r.kind === kind));
      if (!row) return { kept: false, url: null, expiresInSeconds: 0, takenAt: null, takenVia: null, locationStatus: null, kind };
      const url = this.businessPhotos.signedUrl && row.storagePath ? await this.businessPhotos.signedUrl(row.storagePath, BUSINESS_PHOTO_LINK_TTL_SECONDS) : null;
      return {
        kept: Boolean(url), url: url ?? null, expiresInSeconds: url ? BUSINESS_PHOTO_LINK_TTL_SECONDS : 0,
        takenAt: row.takenAt.toISOString(), takenVia: row.takenVia, locationStatus: row.locationStatus, kind: row.kind,
      };
    };
    // B9: the small business owner's ID card photo and address proof, only until the Team Lead's check.
    const signPath = async (path: string | null | undefined) => {
      if (!path || !this.businessPhotos.signedUrl) return null;
      const url = await this.businessPhotos.signedUrl(path, BUSINESS_PHOTO_LINK_TTL_SECONDS);
      return url ? { url, expiresInSeconds: BUSINESS_PHOTO_LINK_TTL_SECONDS } : null;
    };
    const result = {
      selfie: await sign('owner_selfie'),
      shop: await sign('shop'),
      idCard: await signPath(business.ownerCheck?.idPhotoPath),
      addressProof: await signPath(business.ownerCheck?.addressPhotoPath),
      expiresInSeconds: BUSINESS_PHOTO_LINK_TTL_SECONDS,
    };
    if (rows.length) await this.logView(viewer, 'record.owner_photos_viewed', 'business', business.code, business.city);
    return result;
  }

  /**
   * Audits a photo view at most once per viewer, record and kind of photo per
   * 30 minutes: the page asks for a fresh link every few minutes while open,
   * and each refresh is not a new view.
   */
  private async logView(viewer: PhotoViewer, action: string, entityType: string, entityCode: string, city: string): Promise<void> {
    const recent = await this.prisma.auditLog.findFirst({
      where: { actorId: viewer.id, action, entityType, entityCode, createdAt: { gte: new Date(Date.now() - PHOTO_VIEW_AUDIT_WINDOW_MS) } },
      select: { id: true },
    });
    if (recent) return;
    await this.audit.log({ actorId: viewer.id, action, entityType, entityCode, changedFields: [], city });
  }
}
