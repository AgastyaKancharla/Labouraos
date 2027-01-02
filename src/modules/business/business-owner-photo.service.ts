import { findFieldVisitProof } from './business-field-proof';
import { BadRequestException, HttpException, HttpStatus, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { detectSelfieImageType } from '../../common/image-type';
import { BusinessClock } from './business-clock';
import { BUSINESS_PHOTO_LINK_TTL_SECONDS, BUSINESS_PHOTO_STORAGE, BusinessPhotoStorage } from './storefront-photo.storage';
import { allowedShopKinds, ShopPhotoKind, verificationPathOf } from './business-paths';

/**
 * The owner's live photos before he signs the agreement (Master Guide rev 211, B1):
 * a selfie, and the shop's name board — for a home business (Business.runsFromHome) the
 * owner holding his FSSAI licence with his face visible. Camera only (the page and the
 * app send captureSource=live_camera; anything else is refused). The phone's location
 * is recorded with the shop photo; a refused location still takes the photo (the
 * automatic check's location test then fails and the Team Lead looks).
 *
 * Stored like the other business verification photos: the private business-photos
 * bucket, served only through 5-minute signed links to the CEO, Managers and Team Leads
 * who may open the business. Kept like the business profile (23 months after the last
 * activity, then removed by anonymisation), the same rule the guide uses for visit photos.
 */
// workspace (rev 212, B9): the place a small business works from (home office, home kitchen, small room).
export const OWNER_PHOTO_KINDS = ['owner_selfie', 'shop_board', 'fssai_with_owner', 'workspace'] as const;
export type OwnerPhotoKind = (typeof OWNER_PHOTO_KINDS)[number];
/** What the page or app sends: the selfie, or "the shop photo" (board or FSSAI, decided by the business). */
export type OwnerPhotoSlot = 'selfie' | 'shop' | 'proof';
/** A photo of a licence or certificate from the Laboura app is kept as "proof_<kind>" (app-business-proof.ts). */
export const PROOF_PHOTO = 'proof_';
/** Photos one business may send from the app in 24 hours (each is up to 5 MB of storage). */
const APP_PHOTOS_PER_DAY = 20;

export interface OwnerPhotoLocation {
  latitude?: number | null;
  longitude?: number | null;
  accuracyMeters?: number | null;
  /** refused or unavailable when the phone gave no location. */
  status?: string | null;
}

export interface OwnerPhotoInput {
  slot: OwnerPhotoSlot;
  /** For the shop photo: which picture it is (board, fssai or workspace); the first allowed one when absent. */
  shopVariant?: string | null;
  /** For slot "proof": which paper it is. */
  proofKind?: string;
  photo: Buffer;
  captureSource: string | undefined;
  location?: OwnerPhotoLocation;
  takenVia: 'agreement_link' | 'field_app' | 'laboura_app';
  takenByStaffId?: string | null;
  /** Who the audit row names: the staff member, or the link's sender. */
  auditActorId: string;
}

/** Which kind the shop photo is by default for this business (the first allowed). */
export function shopPhotoKind(runsFromHome: boolean): OwnerPhotoKind {
  return runsFromHome ? 'fssai_with_owner' : 'shop_board';
}

const VARIANT_KIND: Record<string, ShopPhotoKind> = { board: 'shop_board', fssai: 'fssai_with_owner', workspace: 'workspace' };

export interface OwnerPhotoState {
  selfie: boolean;
  shop: boolean;
  /** The default kind of the second photo for this business. */
  shopKind: ShopPhotoKind;
  /** Every kind that counts as the second photo here (B1 / B9). */
  shopKinds: ShopPhotoKind[];
  /** Fewer than 2 proofs: the small-business checks apply (B9). */
  smallBusiness: boolean;
  /** Onboarded in person by a field agent: the visit's board photo and selfie count (rev 213). */
  fromFieldVisit: boolean;
}

/** Parses a coordinate the page sent as text or a number. */
function coordinate(value: unknown, limit: number): number | null {
  const n = typeof value === 'string' && value.trim() ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= limit ? n : null;
}

export function parseOwnerPhotoLocation(body: Record<string, unknown>): OwnerPhotoLocation {
  const latitude = coordinate(body.latitude, 90);
  const longitude = coordinate(body.longitude, 180);
  const accuracy = coordinate(body.accuracyMeters, 100000);
  const status = typeof body.locationStatus === 'string' ? body.locationStatus : null;
  if (latitude === null || longitude === null || (latitude === 0 && longitude === 0)) {
    return { latitude: null, longitude: null, accuracyMeters: null, status: status === 'unavailable' ? 'unavailable' : 'refused' };
  }
  return { latitude, longitude, accuracyMeters: accuracy !== null && accuracy >= 0 ? accuracy : null, status: 'recorded' };
}

export function parseOwnerPhotoSlot(value: unknown): 'selfie' | 'shop' {
  if (value === 'selfie' || value === 'shop') return value;
  throw new BadRequestException('kind must be selfie or shop');
}

/** The business fields the photo rules read (the path depends on the proofs). */
const PROOF_SELECT = {
  runsFromHome: true, businessType: true, gstNumber: true, fssaiNumber: true, licenceNumber: true, shopEstablishmentNumber: true,
  udyamNumber: true, mapsLink: true, mapsLatitude: true, mapsLongitude: true,
} as const;

/** A picture of a paper (GST, FSSAI, shop licence) sent as the proof of a business is kept this long; that it was given stays. */
export const PROOF_PHOTO_MAX_DAYS = 30;

/** Daily run: proof pictures older than 30 days, and every picture of an erased business whose file could not be deleted that day. */
export async function deleteExpiredProofPhotos(prisma: PrismaService, storage: BusinessPhotoStorage | undefined, now: Date, dryRun = false): Promise<number> {
  const cutoff = new Date(now.getTime() - PROOF_PHOTO_MAX_DAYS * 24 * 3600 * 1000);
  const rows = await prisma.businessOwnerPhoto.findMany({
    where: { storagePath: { not: '' }, OR: [{ kind: { startsWith: PROOF_PHOTO }, takenAt: { lt: cutoff } }, { business: { anonymisedAt: { not: null } } }] },
    select: { id: true, storagePath: true, business: { select: { anonymisedAt: true } } },
    take: 500,
  });
  const shops = await prisma.business.findMany({ where: { anonymisedAt: { not: null }, storefrontPhotoPath: { not: null } }, select: { id: true, storefrontPhotoPath: true }, take: 500 });
  if (dryRun) return rows.length + shops.length;
  if (!storage?.delete) return 0;
  let deleted = 0;
  for (const row of rows) {
    try {
      await storage.delete(row.storagePath);
    } catch {
      continue; // tried again tomorrow
    }
    if (row.business.anonymisedAt) await prisma.businessOwnerPhoto.delete({ where: { id: row.id } });
    else await prisma.businessOwnerPhoto.update({ where: { id: row.id }, data: { storagePath: '' } });
    deleted += 1;
  }
  for (const shop of shops) {
    try {
      await storage.delete(shop.storefrontPhotoPath!);
    } catch {
      continue;
    }
    await prisma.business.update({ where: { id: shop.id }, data: { storefrontPhotoPath: null } });
    deleted += 1;
  }
  return deleted;
}

export function parseShopVariant(value: unknown): string | null {
  return value === 'board' || value === 'fssai' || value === 'workspace' ? value : null;
}

@Injectable()
export class BusinessOwnerPhotoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: BusinessClock,
    @Inject(BUSINESS_PHOTO_STORAGE) private readonly storage: BusinessPhotoStorage,
  ) {}

  /** Which of the two photos the business has (the latest of each kind counts). */
  async state(businessId: string): Promise<OwnerPhotoState> {
    const business = await this.prisma.business.findUnique({ where: { id: businessId }, select: PROOF_SELECT });
    if (!business) throw new NotFoundException('Business not found');
    const shopKinds = allowedShopKinds(business);
    const rows = await this.prisma.businessOwnerPhoto.findMany({
      where: { businessId, kind: { in: ['owner_selfie', ...shopKinds] } },
      select: { kind: true },
    });
    // Rev 213: a field agent's in-person visit (board photo with GPS + his selfie at the board +
    // the owner's OTP) is the proof; the owner takes no extra photos then.
    const visit = await findFieldVisitProof(this.prisma, businessId);
    return {
      selfie: Boolean(visit) || rows.some((r) => r.kind === 'owner_selfie'),
      shop: Boolean(visit) || rows.some((r) => (shopKinds as string[]).includes(r.kind)),
      fromFieldVisit: Boolean(visit),
      shopKind: shopKinds[0],
      shopKinds,
      smallBusiness: verificationPathOf(business) === 'small_business',
    };
  }

  async save(businessId: string, input: OwnerPhotoInput) {
    if (input.captureSource !== 'live_camera') throw new BadRequestException('A live camera photo is required; gallery uploads are refused');
    if (!input.photo?.length) throw new BadRequestException('A live camera photo is required');
    const contentType = detectSelfieImageType(input.photo);
    if (!contentType) throw new BadRequestException('The photo must be a JPEG, PNG or WebP image');
    const business = await this.prisma.business.findUnique({ where: { id: businessId }, select: { ...PROOF_SELECT, id: true, code: true, city: true, anonymisedAt: true } });
    if (!business || business.anonymisedAt) throw new NotFoundException('Business not found');
    let kind: string = 'owner_selfie';
    if (input.slot === 'proof') {
      if (!input.proofKind) throw new BadRequestException('Which paper is it?');
      kind = `${PROOF_PHOTO}${input.proofKind}`;
    }
    if (input.slot === 'shop') {
      const allowed = allowedShopKinds(business);
      const wanted = input.shopVariant ? VARIANT_KIND[input.shopVariant] : allowed[0];
      if (!wanted || !allowed.includes(wanted)) throw new BadRequestException(`This business's second photo is ${allowed.map((k) => k.replace(/_/g, ' ')).join(' or ')}`);
      kind = wanted;
    }
    const photoHash = createHash('sha256').update(input.photo).digest('hex');
    // The same picture sent for another business (or reused from a visit) is refused.
    const reused = await this.prisma.businessOwnerPhoto.findFirst({ where: { photoHash, businessId: { not: businessId } }, select: { id: true } });
    const reusedVisit = reused ? null : await this.prisma.businessVisit.findFirst({ where: { OR: [{ selfieHash: photoHash }, { boardPhotoHash: photoHash }] }, select: { id: true } });
    if (reused || reusedVisit) throw new BadRequestException('This photo was already used: take a new live photo');
    if (input.takenVia === 'laboura_app') {
      const today = await this.prisma.businessOwnerPhoto.count({ where: { businessId, takenVia: 'laboura_app', createdAt: { gte: new Date(this.clock.now().getTime() - 24 * 60 * 60 * 1000) } } });
      if (today >= APP_PHOTOS_PER_DAY) throw new HttpException('Too many photos today. Try again tomorrow, or talk to Laboura in Help.', HttpStatus.TOO_MANY_REQUESTS);
    }
    const extension = contentType === 'image/png' ? 'png' : contentType === 'image/webp' ? 'webp' : 'jpg';
    const storagePath = `businesses/${business.id}/owner/${kind}/${photoHash}.${extension}`;
    await this.storage.put(storagePath, input.photo, contentType);
    const location = input.slot !== 'shop' ? null : (input.location ?? { status: 'refused' });
    const takenAt = this.clock.now();
    const row = await this.prisma.businessOwnerPhoto.create({
      data: {
        businessId: business.id,
        kind,
        storagePath,
        photoHash,
        latitude: location?.latitude ?? null,
        longitude: location?.longitude ?? null,
        accuracyMeters: location?.accuracyMeters ?? null,
        locationStatus: location ? (location.status ?? 'refused') : null,
        takenVia: input.takenVia,
        takenByStaffId: input.takenByStaffId ?? null,
        takenAt,
      },
    });
    await this.audit.log({
      actorId: input.auditActorId,
      action: 'business.owner_photo_taken',
      entityType: 'business',
      entityCode: business.code,
      after: { kind, takenVia: input.takenVia, locationStatus: row.locationStatus, photoId: row.id },
      changedFields: ['ownerPhoto'],
      reason: input.slot === 'proof' ? 'Owner took a photo of a licence or certificate in the Laboura app' : input.takenVia === 'laboura_app' ? 'Owner took a live photo at the shop in the Laboura app' : input.takenVia === 'agreement_link' ? 'Owner took a live photo on the agreement link before signing' : 'Field agent took the owner photo in Laboura Field before the owner signed',
      city: business.city,
    });
    return { id: row.id, kind, takenAt, locationStatus: row.locationStatus };
  }

  /** The latest selfie and shop photo as short-lived private links (the caller checks who may see them). */
  async signedPhotos(businessId: string) {
    const business = await this.prisma.business.findUnique({ where: { id: businessId }, select: PROOF_SELECT });
    if (!business) throw new NotFoundException('Business not found');
    const shopKinds: string[] = allowedShopKinds(business);
    const rows = await this.prisma.businessOwnerPhoto.findMany({ where: { businessId }, orderBy: { takenAt: 'desc' } });
    const latest = (kind: OwnerPhotoKind | 'shop') => rows.find((r) => (kind === 'shop' ? shopKinds.includes(r.kind) : r.kind === kind)) ?? null;
    const sign = async (row: (typeof rows)[number] | null) => {
      if (!row) return null;
      const url = this.storage.signedUrl && row.storagePath ? await this.storage.signedUrl(row.storagePath, BUSINESS_PHOTO_LINK_TTL_SECONDS) : null;
      return {
        kind: row.kind,
        kept: Boolean(url),
        url: url ?? null,
        takenAt: row.takenAt.toISOString(),
        takenVia: row.takenVia,
        locationStatus: row.locationStatus,
        hasLocation: row.latitude !== null && row.longitude !== null,
      };
    };
    return {
      selfie: await sign(latest('owner_selfie')),
      shop: await sign(latest('shop')),
      /** The newest photo of a licence or certificate, `kind` "proof_<paper>". */
      proof: await sign(rows.find((r) => r.kind.startsWith(PROOF_PHOTO)) ?? null),
      expiresInSeconds: BUSINESS_PHOTO_LINK_TTL_SECONDS,
    };
  }
}
