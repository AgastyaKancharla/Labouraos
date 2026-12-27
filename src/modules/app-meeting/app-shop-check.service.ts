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
import { BusinessOwnerPhotoService, parseOwnerPhotoLocation, parseShopVariant } from '../business/business-owner-photo.service';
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

/** done: may pay; photo: the owner's step in the app is next; call: staff call him; failed: staff said no; blocked: suspended, paused, turned down. */
export type ShopCheckNeed = 'done' | 'photo' | 'call' | 'failed' | 'blocked';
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
    if (business.appCheckStatus === 'passed' || !(await businessCheckNeeded(this.switches))) return 'done';
    // Staff already met or called this owner: nobody is asked twice.
    const known = Boolean(business.verifiedByStaffId || business.fieldVerifiedAt || business.inPersonOnboardedAt) || (approved && savedByStaff(business.leadChannel));
    if (known) return 'done';
    return business.appCheckStatus === 'call' ? 'call' : 'photo';
  }

  /** What the owner's app shows. `asked`: there is a job, so the step is due. */
  async state(accountId: string, profileId: string) {
    const { business, isOwner } = await this.mine(accountId, profileId);
    return this.view(business, isOwner);
  }

  private async view(business: ShopBusiness, isOwner: boolean) {
    const need = await this.needOf(business, this.clock.now());
    const jobs = need === 'photo' ? await this.prisma.vacancy.count({ where: { businessId: business.id, status: { in: ['open', 'pending_tl_check'] } } }) : 0;
    return {
      state: need,
      asked: need === 'photo' && jobs > 0,
      canDo: isOwner,
      reason: need === 'photo' || need === 'call' ? business.appCheckReason : null,
      // Picked at the sign-up or here before: he is not asked to find it again (`samePlace` when he sends the photo).
      placeName: savedPlace(business) ? business.mapsPlaceName ?? business.name : null,
      placeSearch: this.maps.placeSearchOn(),
      home: isHouseholdBusiness(business.businessType) || business.runsFromHome,
      calls: { days: 'mon_sat', from: hour(OFFICE_OPEN_MINUTE), to: hour(OFFICE_CLOSE_MINUTE) },
    };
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
    const place = body?.samePlace === true || body?.samePlace === 'true' ? savedPlace(business) : await this.maps.shopPlace(`customer:${accountId}`, body ?? {});
    if (!place) throw new CustomerApiError(HttpStatus.BAD_REQUEST, CUSTOMER_ERROR_CODES.VALIDATION, 'Pick your shop on Google Maps, or paste the link that Share gives in Google Maps', { field: 'place' });
    const location = parseOwnerPhotoLocation(body ?? {});
    await this.photos.save(business.id, {
      slot: 'shop', shopVariant: parseShopVariant(body?.shopVariant), photo: photo ?? Buffer.alloc(0),
      captureSource: typeof body?.captureSource === 'string' ? body.captureSource : undefined,
      location, takenVia: 'laboura_app', takenByStaffId: null, auditActorId: `customer:${accountId}`,
    });
    const saved = await this.prisma.business.update({
      where: { id: business.id },
      data: { mapsLink: place.link, mapsLatitude: place.latitude, mapsLongitude: place.longitude, mapsPlaceName: place.name, mapsPlaceKey: place.key },
    });
    if (await this.heldForBan(saved, accountId, now)) return this.view(await this.fresh(business.id), true);

    const known = location.latitude != null && location.longitude != null && (location.accuracyMeters == null || location.accuracyMeters <= VAGUE_LOCATION_METERS);
    const metres = known ? Math.round(metresBetween(location.latitude!, location.longitude!, place.latitude, place.longitude)) : null;
    const sameAs = await sameShopCodes(this.prisma, saved);
    const reason: ShopCheckReason | null = metres === null ? 'no_location' : metres > SHOP_PHOTO_MAX_METERS_FROM_PIN ? 'too_far' : sameAs.length ? 'same_shop' : null;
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

  /** "My shop is not on Google Maps", "I work from home", or "call me instead". */
  async askForCall(accountId: string, profileId: string) {
    const { business } = await this.mine(accountId, profileId, true);
    const now = this.clock.now();
    await this.assertDue(business, now);
    if (!(await this.heldForBan(business, accountId, now))) {
      await this.toStaff(business, accountId, (business.appCheckReason as ShopCheckReason | null) ?? 'no_place', [], now);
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

  private async assertDue(business: ShopBusiness, now: Date): Promise<void> {
    const need = await this.needOf(business, now);
    if (need !== 'photo' && need !== 'call') {
      throw new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.NOT_ALLOWED, need === 'done' ? 'Your shop is already confirmed' : 'This cannot be done now. Talk to Laboura in Help.');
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
