import { HttpStatus, Injectable } from '@nestjs/common';
import { Business } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { IdService } from '../../common/id/id.service';
import { OFFICE_CLOSE_MINUTE, OFFICE_OPEN_MINUTE } from '../../common/office-hours';
import { recordStatusChange } from '../../common/status-history/status-history.helper';
import { CustomerAuthClock } from '../../common/customer-auth/customer-auth.clock';
import { CustomerScopeService } from '../../common/customer-auth/customer-scope.service';
import { CUSTOMER_ERROR_CODES, CustomerApiError } from '../../common/customer-auth/customer-auth.errors';
import { appInterviewsOn, businessCheckNeeded } from '../../common/customer-auth/app-interviews';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { businessCandidateAccess, SIGNED_AGREEMENT } from '../business/business-candidate-access';
import { metresBetween, SHOP_PHOTO_MAX_METERS_FROM_PIN } from '../business/business-auto-check';
import { AUTO_CHECK_FLAG } from '../business/business-auto-check.service';
import { APP_PROOF_KINDS, numberProofOf, otherLicencesWith, proofNumberOf, storedProofNumber, validProofNumber } from '../business/app-business-proof';
import { normaliseRegistrationNumber } from '../business/business-proofs';
import { PROOF_PHOTO, BusinessOwnerPhotoService, parseOwnerPhotoLocation, parseShopVariant } from '../business/business-owner-photo.service';
import { isHouseholdBusiness } from '../business/business-paths';
import { placeKeyOf, sameShopCodes } from '../business/business-same-shop';
import { BusinessVerificationService } from '../business/business-verification.service';
import { savedByStaff } from '../business/quick-onboarding';
import { findBan } from '../conduct/permanent-ban.check';
import { CustomerNotificationService } from '../customer-notification/customer-notification.service';
import { MapsLinkService, OWNER_PLACES_LIMITS, type ShopPlace } from '../maps-link/maps-link.service';
import { ReviewFlagService } from '../review-flag/review-flag.service';
import { agentForBusiness } from '../vacancy/interview-change';
import { NOT_CHECKED_YET_STATUSES } from '../vacancy/matching.service';
import { openShopCheckTask, SHOP_CHECK_TASK_KIND, type ShopCheckReason } from '../vacancy/shop-check-task';

/** After this many tries that did not pass, staff call without being asked. */
export const SHOP_CHECK_TRIES = 3;
/** A place the phone only knows to within more than this says nothing about the 200 m. */
const VAGUE_LOCATION_METERS = 200;
const DAY_MS = 24 * 60 * 60 * 1000;

/** proof: the shop is passed and one proof of the business is still asked; done: may pay; photo: the owner's step in the app is next; call: staff call him; failed: staff said no; blocked: suspended, paused, turned down. */
export type ShopCheckNeed = 'done' | 'photo' | 'proof' | 'call' | 'failed' | 'blocked';
type Body = Record<string, unknown> | null | undefined;

const hour = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;

/** A business with whether its owner signed (businessCandidateAccess). */
type ShopBusiness = Business & { agreements: Array<{ id: string }> };

/** The shop on Google Maps this business already picked, if any. */
function savedPlace(business: Business): ShopPlace | null {
  const key = placeKeyOf(business);
  if (!key || business.mapsLatitude === null || business.mapsLongitude === null || !business.mapsLink) return null;
  return { key, latitude: business.mapsLatitude, longitude: business.mapsLongitude, name: business.mapsPlaceName, link: business.mapsLink };
}

/**
 * The shop check of a business in the Laboura app (docs/customer-app-api.md §27; the owner's decision of 26 Dec 2026). At its
 * first job the owner takes a live photo at the shop and picks the shop on Google Maps. The app passes it by itself when the
 * photo was taken near that place, no other business has the same shop and the business is not blocked: nobody looks. Only
 * what does not pass goes to staff, as one call. Nobody waits to enter, post, look or match; the business waits only before
 * it pays for its first interview. A GST or Udyam number never passes a business here: nothing checks those numbers yet.
 */
@Injectable()
export class AppShopCheckService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly ids: IdService,
    private readonly clock: CustomerAuthClock,
    private readonly scope: CustomerScopeService,
    private readonly switches: RuntimeSwitchService,
    private readonly photos: BusinessOwnerPhotoService,
    private readonly maps: MapsLinkService,
    private readonly verification: BusinessVerificationService,
    private readonly flags: ReviewFlagService,
    private readonly notifications: CustomerNotificationService,
  ) {}

  /** Where a business stands before its first payment. */
  async needOf(business: ShopBusiness, now: Date): Promise<ShopCheckNeed> {
    if (business.appCheckStatus === 'failed') return 'failed';
    // A store reviewer has no shop to photograph, and never meets a real person.
    if (business.storeReview) return 'done';
    const free = { ...business, firstHireRequired: false };
    const approved = businessCandidateAccess(free, now).allowed;
    const onlyNotChecked = NOT_CHECKED_YET_STATUSES.includes(business.verificationStatus ?? 'lead')
      && businessCandidateAccess({ ...free, verificationStatus: 'verified' }, now).allowed;
    if (!approved && !onlyNotChecked) return 'blocked';
    if (!(await businessCheckNeeded(this.switches))) return 'done';
    // Passed by a staff call: nothing more is asked.
    if (business.appCheckStatus === 'passed' && business.appCheckedByStaffId) return 'done';
    // Staff already met or called this owner: nobody is asked twice.
    const known = Boolean(business.verifiedByStaffId || business.fieldVerifiedAt || business.inPersonOnboardedAt) || (approved && savedByStaff(business.leadChannel));
    if (known) return 'done';
    // Owner, 28 Dec 2026: "we need at least one proof of the business".
    if (business.appCheckStatus === 'passed') return isHouseholdBusiness(business.businessType) || (await this.proofOf(business)) ? 'done' : 'proof';
    return business.appCheckStatus === 'call' ? 'call' : 'photo';
  }

  /**
   * What the owner's app shows next. With the business check on it is `needOf`. With it off (27 Dec 2026) nothing holds the business
   * back, but the owner is still asked for his shop photo (his ID card) and one proof of the business (28 Dec 2026): a step is
   * `done` only when he gave it, and no staff member is asked to look.
   */
  private async stepOf(business: ShopBusiness, now: Date): Promise<{ step: ShopCheckNeed; holds: boolean }> {
    const need = await this.needOf(business, now);
    const holds = await businessCheckNeeded(this.switches);
    if (holds || need === 'failed' || business.storeReview) return { step: need, holds };
    if (need !== 'done') {
      // Only the signature is missing: that is its own step in the app, so these are still open to him.
      const access = businessCandidateAccess({ ...business, firstHireRequired: false }, now);
      if (access.allowed || !access.unsigned) return { step: need, holds };
    }
    const known = Boolean(business.appCheckedByStaffId || business.verifiedByStaffId || business.fieldVerifiedAt || business.inPersonOnboardedAt) || savedByStaff(business.leadChannel);
    if (known) return { step: 'done', holds };
    const photo = (await this.photos.signedPhotos(business.id)).shop !== null;
    const proof = isHouseholdBusiness(business.businessType) || (await this.proofOf(business)) !== null;
    if (photo && proof) return { step: 'done', holds };
    // He asked for a call himself.
    if (business.appCheckStatus === 'call' && (business.appCheckReason === 'no_proof' || business.appCheckReason === 'no_place')) return { step: 'call', holds };
    return { step: photo ? 'proof' : 'photo', holds };
  }

  /** The shop photo for a job seeker whose interview there is fixed (§30.8): only of a shop that passed the check. The sign shows the name, so never earlier. */
  async photoForVisitor(businessId: string): Promise<string | null> {
    const business = await this.prisma.business.findUnique({ where: { id: businessId }, select: { appCheckStatus: true } });
    if (business?.appCheckStatus !== 'passed') return null;
    return (await this.photos.signedPhotos(businessId).catch(() => null))?.shop?.url ?? null;
  }

  /** The proof the owner gave: a number of the right shape, else a photo of the paper. */
  private async proofOf(business: Business): Promise<{ kind: string; last4: string | null } | null> {
    const number = numberProofOf(business);
    if (number) return number;
    const photo = await this.prisma.businessOwnerPhoto.findFirst({ where: { businessId: business.id, kind: { startsWith: PROOF_PHOTO } }, orderBy: { takenAt: 'desc' }, select: { kind: true } });
    return photo ? { kind: photo.kind.slice(PROOF_PHOTO.length), last4: null } : null;
  }

  /** What the owner's app shows. `asked`: there is a job, so the step is due. */
  async state(accountId: string, profileId: string) {
    const { business, isOwner } = await this.mine(accountId, profileId);
    return this.view(business, isOwner);
  }

  private async view(business: ShopBusiness, isOwner: boolean) {
    const { step: need, holds } = await this.stepOf(business, this.clock.now());
    const jobs = need === 'photo' ? await this.prisma.vacancy.count({ where: { businessId: business.id, status: { in: ['open', 'pending_tl_check'] } } }) : 0;
    // The owner's own picture, for his ID card in the app. No job seeker's answer has it.
    const shopPhoto = isOwner ? (await this.photos.signedPhotos(business.id).catch(() => null))?.shop ?? null : null;
    return {
      state: need,
      hasPhoto: shopPhoto !== null,
      photoUrl: shopPhoto?.url ?? null,
      proof: await this.proofOf(business),
      proofKinds: isHouseholdBusiness(business.businessType) ? [] : APP_PROOF_KINDS,
      asked: holds && need === 'photo' && jobs > 0,
      // False: a step for trust, and nothing waits for it.
      holds,
      canDo: isOwner,
      reason: need === 'photo' || need === 'call' ? business.appCheckReason : null,
      // "Too far" says how far: a wrong shop picked on Google Maps is seen at once (28 Dec 2026).
      photoKm: business.appCheckReason === 'too_far' && (need === 'photo' || need === 'call') ? await this.photoKm(business) : null,
      // Picked at the sign-up or here before: he is not asked to find it again (`samePlace` when he sends the photo).
      placeName: savedPlace(business) ? business.mapsPlaceName ?? business.name : null,
      placeSearch: this.maps.placeSearchOn(),
      home: isHouseholdBusiness(business.businessType) || business.runsFromHome,
      calls: { days: 'mon_sat', from: hour(OFFICE_OPEN_MINUTE), to: hour(OFFICE_CLOSE_MINUTE) },
    };
  }

  /** How far the last photo was taken from the picked shop, in whole kilometres (at least 1). */
  private async photoKm(business: Business): Promise<number | null> {
    const last = await this.prisma.businessOwnerPhoto.findFirst({ where: { businessId: business.id, takenVia: 'laboura_app' }, orderBy: { createdAt: 'desc' }, select: { latitude: true, longitude: true } });
    if (last?.latitude == null || last.longitude == null || business.mapsLatitude === null || business.mapsLongitude === null) return null;
    return Math.max(1, Math.round(metresBetween(last.latitude, last.longitude, business.mapsLatitude, business.mapsLongitude) / 1000));
  }

  /** The owner types his shop's name and picks it. */
  async places(accountId: string, profileId: string, body: Body) {
    await this.mine(accountId, profileId, true);
    return this.maps.placesAutocomplete(`customer:${accountId}`, body?.text, body?.sessionToken, 'business', OWNER_PLACES_LIMITS);
  }

  /** The live photo at the shop, with the phone's location, and the shop's place on Google Maps. */
  async submit(accountId: string, profileId: string, photo: Buffer | undefined, body: Body) {
    const { business } = await this.mine(accountId, profileId, true);
    const now = this.clock.now();
    await this.assertDue(business, now);
    // The place first: a photo is not kept when the place cannot be read.
    const noPlace = body?.noPlace === true || body?.noPlace === 'true';
    const place = noPlace ? null : body?.samePlace === true || body?.samePlace === 'true' ? savedPlace(business) : await this.maps.shopPlace(`customer:${accountId}`, body ?? {});
    if (!place && !noPlace) throw new CustomerApiError(HttpStatus.BAD_REQUEST, CUSTOMER_ERROR_CODES.VALIDATION, 'Pick your shop on Google Maps, or paste the link that Share gives in Google Maps', { field: 'place' });
    const location = parseOwnerPhotoLocation(body ?? {});
    await this.photos.save(business.id, {
      slot: 'shop', shopVariant: parseShopVariant(body?.shopVariant), photo: photo ?? Buffer.alloc(0),
      captureSource: typeof body?.captureSource === 'string' ? body.captureSource : undefined,
      location, takenVia: 'laboura_app', takenByStaffId: null, auditActorId: `customer:${accountId}`,
    });
    const { holds } = await this.stepOf(business, now);
    // Nobody checks a business (27 Dec 2026): the photo is kept for his ID card. What does not fit is a note, never a task.
    if (!place && !holds) {
      await this.heldForBan(business, accountId, now);
      return this.view(await this.fresh(business.id), true);
    }
    // Not on Google Maps: the photo is kept (his ID card, and the staff who call him), and a person decides.
    if (!place) {
      if (!(await this.heldForBan(business, accountId, now))) await this.toStaff(business, accountId, 'no_place', [], now);
      return this.view(await this.fresh(business.id), true);
    }
    const saved = await this.prisma.business.update({
      where: { id: business.id },
      data: { mapsLink: place.link, mapsLatitude: place.latitude, mapsLongitude: place.longitude, mapsPlaceName: place.name, mapsPlaceKey: place.key },
    });
    if (await this.heldForBan(saved, accountId, now)) return this.view(await this.fresh(business.id), true);

    const known = location.latitude != null && location.longitude != null && (location.accuracyMeters == null || location.accuracyMeters <= VAGUE_LOCATION_METERS);
    const metres = known ? Math.round(metresBetween(location.latitude!, location.longitude!, place.latitude, place.longitude)) : null;
    const sameAs = await sameShopCodes(this.prisma, saved);
    const reason: ShopCheckReason | null = metres === null ? 'no_location' : metres > SHOP_PHOTO_MAX_METERS_FROM_PIN ? 'too_far' : sameAs.length ? 'same_shop' : null;
    if (!holds) {
      await this.prisma.business.update({ where: { id: business.id }, data: { appCheckReason: reason } });
      await this.log(accountId, business, 'business.app_shop_photo_kept', { reason, distanceMeters: metres, sameAs }, 'The owner gave a live shop photo; the business check is off, so nobody is asked to look');
      return this.view(await this.fresh(business.id), true);
    }
    if (reason === null) {
      await this.pass(saved, accountId, metres!, now);
      return this.view(await this.fresh(business.id), true);
    }
    // A photo that was too far or had no location can be taken again. The same shop twice is not something a new photo settles.
    const tries = await this.prisma.businessOwnerPhoto.count({ where: { businessId: business.id, takenVia: 'laboura_app' } });
    if (reason === 'same_shop' || tries >= SHOP_CHECK_TRIES) {
      await this.toStaff(saved, accountId, reason, sameAs, now);
    } else {
      await this.prisma.business.update({ where: { id: business.id }, data: { appCheckReason: reason } });
    }
    return this.view(await this.fresh(business.id), true);
  }

  /** One proof of the business: `kind` with its `number`, or a live photo of the paper. */
  async giveProof(accountId: string, profileId: string, photo: Buffer | undefined, body: Body) {
    const { business } = await this.mine(accountId, profileId, true);
    const { step: need, holds } = await this.stepOf(business, this.clock.now());
    if (need === 'blocked' || need === 'failed') throw new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.NOT_ALLOWED, 'This cannot be done now. Talk to Laboura in Help.');
    const kind = typeof body?.kind === 'string' ? body.kind : '';
    if (!APP_PROOF_KINDS.includes(kind)) throw new CustomerApiError(HttpStatus.BAD_REQUEST, CUSTOMER_ERROR_CODES.VALIDATION, 'Pick which paper it is', { field: 'kind' });
    const number = typeof body?.number === 'string' ? body.number.trim() : '';
    let saved = business;
    if (number) {
      if (!validProofNumber(kind, number)) throw new CustomerApiError(HttpStatus.BAD_REQUEST, CUSTOMER_ERROR_CODES.VALIDATION, 'This number is not right. Check it and type it again', { field: 'number' });
      const before = proofNumberOf(business, kind);
      if (before && normaliseRegistrationNumber(before) !== normaliseRegistrationNumber(number)) {
        throw new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.NOT_ALLOWED, 'We already have another number of this kind. Talk to Laboura in Help to change it.');
      }
      if (!before) {
        const stored = storedProofNumber(kind, number);
        saved = await this.prisma.business.update({
          where: { id: business.id },
          include: SIGNED_AGREEMENT,
          data: {
            documentsStatus: 'documented',
            gstNumber: kind === 'gst' ? stored : undefined,
            fssaiNumber: kind === 'fssai' ? stored : undefined,
            shopEstablishmentNumber: kind === 'shop_licence' ? stored : undefined,
            licenceNumber: kind === 'trade_licence' ? stored : undefined,
            udyamNumber: kind === 'udyam' ? stored : undefined,
            otherLicences: otherLicencesWith(business, kind, stored),
          },
        });
        // Which paper, never the number.
        await this.log(accountId, business, 'business.app_proof_given', { proof: kind, by: 'number' }, 'The owner gave the number of a licence or certificate in the app');
      }
    } else {
      await this.photos.save(business.id, {
        slot: 'proof', proofKind: kind, photo: photo ?? Buffer.alloc(0), captureSource: typeof body?.captureSource === 'string' ? body.captureSource : undefined,
        takenVia: 'laboura_app', takenByStaffId: null, auditActorId: `customer:${accountId}`,
      });
    }
    // Another business already has this licence: a person looks, as with the same shop.
    if (holds && saved.appCheckStatus === 'passed' && !saved.appCheckedByStaffId) {
      const sameAs = await sameShopCodes(this.prisma, saved);
      if (sameAs.length) await this.toStaff(saved, accountId, 'same_shop', sameAs, this.clock.now());
    }
    return this.view(await this.fresh(business.id), true);
  }

  /** "My shop is not on Google Maps", "I work from home", or "call me instead". */
  async askForCall(accountId: string, profileId: string) {
    const { business } = await this.mine(accountId, profileId, true);
    const now = this.clock.now();
    await this.assertDue(business, now, true);
    if (!(await this.heldForBan(business, accountId, now))) {
      await this.toStaff(business, accountId, (await this.stepOf(business, now)).step === 'proof' ? 'no_proof' : (business.appCheckReason as ShopCheckReason | null) ?? 'no_place', [], now);
    }
    return this.view(await this.fresh(business.id), true);
  }

  /** Tells the owner, and the job seekers he matched with, what staff decided (from the timed job; each person once). */
  async tellResults(): Promise<void> {
    const decided = await this.prisma.business.findMany({
      where: { appCheckedByStaffId: { not: null }, appCheckedAt: { gte: new Date(this.clock.now().getTime() - DAY_MS) } },
      select: { id: true, appCheckStatus: true, appCheckedAt: true, verificationStatus: true, agreements: { take: 1, select: { id: true } } },
      take: 200,
    });
    for (const b of decided) {
      const key = `${b.id}:${b.appCheckedAt!.toISOString()}`;
      const failed = b.appCheckStatus === 'failed';
      await this.notifications.notifySafely({ businessId: b.id, branchId: null }, failed ? 'shop_check_not_ok' : 'shop_check_ok', {}, { dedupeKey: `shop-check:${key}` });
      if (!failed) {
        // Staff said yes on the call and the agreement was signed at the sign-up: the automatic check runs now.
        if (NOT_CHECKED_YET_STATUSES.includes(b.verificationStatus ?? 'lead') && b.agreements.length > 0) await this.verification.advanceToPendingTlCheckIfReady(b.id).catch(() => null);
        continue;
      }
      const pairs = await this.prisma.matchInterest.findMany({
        where: { businessId: b.id, seekerSaidAt: { not: null }, businessSaidAt: { not: null }, status: { not: 'closed' } }, select: { id: true, jobSeekerId: true }, take: 500,
      });
      for (const pair of pairs) await this.notifications.notifySafely({ jobSeekerId: pair.jobSeekerId }, 'match_gone', {}, { dedupeKey: `match-gone:${pair.id}:${key}` });
    }
  }

  // ─── Helpers ──────────────────────────────────────────────────────────

  private async pass(business: Business, accountId: string, metres: number, now: Date): Promise<void> {
    await this.prisma.business.update({ where: { id: business.id }, data: { appCheckStatus: 'passed', appCheckReason: null, appCheckedAt: now, appCheckedByStaffId: null } });
    await this.prisma.followUpTask.updateMany({
      where: { kind: SHOP_CHECK_TASK_KIND, subjectType: 'business', subjectId: business.id, status: 'pending' },
      data: { status: 'done', completedAt: now, answer: 'shop_ok', notes: 'The shop check passed in the app before the call.' },
    });
    await this.log(accountId, business, 'business.app_shop_check_passed', { appCheckStatus: 'passed', distanceMeters: metres }, 'The live shop photo was taken at the Google Maps place the owner picked, and no other business has it');
    // Already signed: the automatic check now verifies it too, and no visit is asked for.
    if (await this.prisma.businessAgreement.findFirst({ where: { businessId: business.id }, select: { id: true } })) {
      await this.verification.advanceToPendingTlCheckIfReady(business.id);
    }
  }

  private async toStaff(business: Business, accountId: string, reason: ShopCheckReason, sameAs: string[], now: Date): Promise<void> {
    await this.prisma.business.update({ where: { id: business.id }, data: { appCheckStatus: 'call', appCheckReason: reason, appCheckedAt: now, appCheckedByStaffId: null } });
    await openShopCheckTask(this.prisma, this.ids, { businessId: business.id, assignedStaffId: agentForBusiness(business, null), reason, sameAs, now });
    await this.log(accountId, business, 'business.app_shop_check_to_staff', { appCheckStatus: 'call', reason, sameAs }, 'The app could not pass the shop by itself: staff call the owner');
  }

  /** A match with a permanent ban is never passed by the app or by a call: a person decides, as for every business (18 Dec 2026). */
  private async heldForBan(business: Business, accountId: string, now: Date): Promise<boolean> {
    if (!(await findBan(this.prisma, { phone: business.phone }))) return false;
    const from = business.verificationStatus ?? 'lead';
    await this.prisma.$transaction(async (tx) => {
      const moved = await tx.business.updateMany({ where: { id: business.id, verificationStatus: { in: [...NOT_CHECKED_YET_STATUSES] } }, data: { verificationStatus: 'pending_tl_check' } });
      if (moved.count === 1) {
        await recordStatusChange(tx, {
          subjectType: 'business', subjectId: business.id, fromStatus: from, toStatus: 'pending_tl_check', changedByStaffId: null,
          reason: 'The business matches a permanent ban: a person decides', changedAt: now,
        });
      }
    });
    // Recorded on the business too, so a possible ban match stays blocked when the business check is off (heldForPermanentBan).
    await this.prisma.business.update({
      where: { id: business.id },
      data: { autoCheckStatus: 'failed', autoCheckedAt: now, autoCheckReasons: [{ code: 'not_blocked', ok: false, detail: 'The business matches a permanent ban' }] },
    });
    await this.flags.raise({
      kind: AUTO_CHECK_FLAG, subjectType: 'business', subjectId: business.id, raisedForStaffId: agentForBusiness(business, null),
      details: { businessCode: business.code, failed: [{ code: 'not_blocked', detail: 'The business matches a permanent ban' }] },
    });
    await this.log(accountId, business, 'business.app_shop_check_held', { verificationStatus: 'pending_tl_check' }, 'The business matches a permanent ban: a person decides');
    return true;
  }

  private async assertDue(business: ShopBusiness, now: Date, forCall = false): Promise<void> {
    const { step: need } = await this.stepOf(business, now);
    if (need !== 'photo' && need !== 'call' && !(forCall && need === 'proof')) {
      throw new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.NOT_ALLOWED, need === 'done' || need === 'proof' ? 'Your shop is already confirmed' : 'This cannot be done now. Talk to Laboura in Help.');
    }
  }

  private async mine(accountId: string, profileId: string, toChange = false): Promise<{ business: ShopBusiness; isOwner: boolean }> {
    if (!(await appInterviewsOn(this.switches))) throw new CustomerApiError(HttpStatus.NOT_FOUND, CUSTOMER_ERROR_CODES.FEATURE_OFF, 'This is not available yet');
    const profile = await this.scope.profile(accountId, profileId);
    if (profile.kind !== 'business' || !profile.businessId) throw new CustomerApiError(HttpStatus.NOT_FOUND, CUSTOMER_ERROR_CODES.PROFILE_NOT_FOUND, 'Profile not found');
    if (toChange) this.scope.assertBusinessOwner(profile);
    return { business: await this.fresh(profile.businessId), isOwner: profile.role === 'owner' && !profile.branchId };
  }

  private fresh(id: string): Promise<ShopBusiness> {
    return this.prisma.business.findUniqueOrThrow({ where: { id }, include: SIGNED_AGREEMENT });
  }

  private async log(accountId: string, business: Business, action: string, after: Record<string, unknown>, reason: string): Promise<void> {
    await this.audit.log({
      actorId: `customer:${accountId}`, action, entityType: 'business', entityCode: business.code, city: business.city,
      before: { appCheckStatus: business.appCheckStatus }, after, changedFields: Object.keys(after), reason,
    });
  }
}
