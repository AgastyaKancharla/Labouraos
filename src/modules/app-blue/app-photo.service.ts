import { randomBytes } from 'node:crypto';
import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { AuditService } from '../../common/audit/audit.service';
import { CustomerAuthClock } from '../../common/customer-auth/customer-auth.clock';
import { CUSTOMER_ERROR_CODES } from '../../common/customer-auth/customer-auth.errors';
import { CustomerScopeService } from '../../common/customer-auth/customer-scope.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { APP_BLURRED_PHOTOS_SWITCH } from '../../common/runtime-switch/runtime-switch.keys';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { CANDIDATE_PHOTO_LINK_TTL_SECONDS, CANDIDATE_PHOTO_STORAGE, type CandidatePhotoStorage } from '../job-seeker/photo-storage';
import { appSwitchOn, fail, featureOff, invalid } from './app-blue.switches';
import { isAppNotice } from './app-legal.keys';
import { blurPhoto, jpegSize, MAX_PIXELS, withoutPhotoDetails } from './blurred-photo';

/** Everything of this service lies under this folder of the private photo bucket, under random names. */
export const APP_PHOTO_FOLDER = 'app-photos/';
/** Blurred copies of older photos made in one run of the two-minute job. */
const PER_RUN = 10;
const newPath = () => `${APP_PHOTO_FOLDER}${randomBytes(18).toString('base64url')}.jpg`;

/**
 * Photos of job seekers in the new app (docs/customer-app-api.md §30.3; switch app_blurred_photos, off by default). A business gets
 * `photoBlurredUrl` only: a copy with nothing left to sharpen, under a name that says nothing. The clear picture leaves this service
 * only through `clearUrl`, which its callers use once the business paid for that person. Both need "show my profile" to be on.
 *
 * Whose picture: the one he added in the app. Someone who agreed on a staff link ("businesses may see my … photo") and added none:
 * his selfie. Someone who agreed in the app and added none: none, because the app says a photo is shown only "if you add one" and
 * that the selfie is for the ID check.
 */
@Injectable()
export class AppPhotoService {
  private readonly logger = new Logger(AppPhotoService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: CustomerScopeService,
    private readonly switches: RuntimeSwitchService,
    private readonly audit: AuditService,
    private readonly clock: CustomerAuthClock,
    @Inject(CANDIDATE_PHOTO_STORAGE) private readonly storage: CandidatePhotoStorage,
  ) {}

  on(): Promise<boolean> {
    return appSwitchOn(this.switches, APP_BLURRED_PHOTOS_SWITCH);
  }

  private async mine(accountId: string, profileId: string): Promise<string> {
    if (!(await this.on())) throw featureOff();
    return (await this.scope.profile(accountId, profileId, 'job_seeker')).jobSeekerId!;
  }

  /** His own photo, and what a business sees of it. */
  async state(accountId: string, profileId: string) {
    return this.view(await this.mine(accountId, profileId));
  }

  private async view(jobSeekerId: string) {
    const row = await this.prisma.appProfilePhoto.findUnique({ where: { jobSeekerId } });
    return { hasPhoto: Boolean(row?.photoPath), photoUrl: await this.sign(row?.photoPath), photoBlurredUrl: row?.photoPath && row.blurredFromPath === row.photoPath ? await this.sign(row.blurredPath) : null };
  }

  async add(accountId: string, profileId: string, photo: Buffer | undefined) {
    const jobSeekerId = await this.mine(accountId, profileId);
    const size = photo ? jpegSize(photo) : null;
    if (!photo || !size) throw invalid('Send a JPEG photo', 'photo');
    if (size.width * size.height > MAX_PIXELS) throw invalid('This photo is too large. Send a smaller copy.', 'photo');
    const allowed = await this.prisma.consent.findFirst({ where: { subjectType: 'job_seeker', subjectId: jobSeekerId, purpose: 'job_matching', granted: true, withdrawnAt: null }, select: { id: true } });
    if (!allowed) throw fail(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.PERMISSION_FIRST, 'Allow Laboura to use your details first', { missing: ['account'] });
    // Nothing is stored that could not be blurred: then there would be a clear photo and no safe copy.
    const blurred = blurPhoto(photo);
    if (!blurred) throw invalid('This photo could not be read. Try another one.', 'photo');
    const [photoPath, blurredPath] = [newPath(), newPath()];
    await this.storage.put(photoPath, withoutPhotoDetails(photo), 'image/jpeg');
    await this.storage.put(blurredPath, blurred, 'image/jpeg');
    const now = this.clock.now();
    const old = await this.prisma.appProfilePhoto.findUnique({ where: { jobSeekerId } });
    const data = { photoPath, photoAddedAt: now, blurredPath, blurredFromPath: photoPath, blurredFromAt: now, failedFromAt: null };
    await this.prisma.appProfilePhoto.upsert({ where: { jobSeekerId }, create: { jobSeekerId, ...data }, update: data });
    await this.forget(old);
    await this.log(accountId, jobSeekerId, 'customer.app_photo_added', true);
    return this.view(jobSeekerId);
  }

  async remove(accountId: string, profileId: string) {
    const jobSeekerId = await this.mine(accountId, profileId);
    await this.removeFor(jobSeekerId);
    await this.log(accountId, jobSeekerId, 'customer.app_photo_removed', false);
    return this.view(jobSeekerId);
  }

  /** His files and their row. The row stays, and this can run again, when a file could not be deleted. */
  async removeFor(jobSeekerId: string): Promise<void> {
    const row = await this.prisma.appProfilePhoto.findUnique({ where: { jobSeekerId } });
    if (!row) return;
    for (const path of [row.photoPath, row.blurredPath]) if (path) await this.storage.delete(path);
    await this.prisma.appProfilePhoto.deleteMany({ where: { jobSeekerId } });
  }

  private async forget(old: { photoPath: string | null; blurredPath: string | null } | null): Promise<void> {
    for (const path of [old?.photoPath, old?.blurredPath]) {
      if (path) await this.storage.delete(path).catch((error: Error) => this.logger.warn(`An old app photo could not be deleted: ${error.message}`));
    }
  }

  // ─── For the lists a business sees ────────────────────────────────────

  /** Short links to the blurred copies of these people. Only who has one and allows it is in the map. */
  async blurredUrls(jobSeekerIds: string[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    if (jobSeekerIds.length === 0 || !(await this.on())) return out;
    const sources = await this.sources(jobSeekerIds);
    const rows = await this.prisma.appProfilePhoto.findMany({ where: { jobSeekerId: { in: [...sources.keys()] } } });
    await Promise.all(rows.map(async (row) => {
      const source = sources.get(row.jobSeekerId)!;
      if (!row.blurredPath || row.blurredFromPath !== source.path || row.blurredFromAt?.getTime() !== source.at.getTime()) return;
      const url = await this.sign(row.blurredPath);
      if (url) out.set(row.jobSeekerId, url);
    }));
    return out;
  }

  /** The clear photo. ONLY for a business that paid for this person: the caller checks that. */
  async clearUrl(jobSeekerId: string): Promise<string | null> {
    if (!(await this.on())) return null;
    const source = (await this.sources([jobSeekerId])).get(jobSeekerId);
    return source ? this.sign(source.path) : null;
  }

  /** May the full name go out once the business paid? In the app's words yes; a staff link says "not before an interview is fixed". */
  async nameOpensOnPayment(jobSeekerId: string): Promise<boolean> {
    return isAppNotice((await this.sharing([jobSeekerId])).get(jobSeekerId));
  }

  /** The notice each person's live "show my profile" was given under. No entry: not allowed (any more). */
  private async sharing(jobSeekerIds: string[]): Promise<Map<string, string>> {
    const rows = await this.prisma.consent.findMany({
      where: { subjectType: 'job_seeker', subjectId: { in: jobSeekerIds }, purpose: 'profile_sharing', granted: true, grantedAt: { not: null }, withdrawnAt: null },
      orderBy: { grantedAt: 'asc' },
      select: { subjectId: true, noticeVersion: true },
    });
    return new Map(rows.map((row) => [row.subjectId, row.noticeVersion]));
  }

  private async sources(jobSeekerIds: string[]): Promise<Map<string, { path: string; at: Date }>> {
    const [sharing, seekers] = await Promise.all([
      this.sharing(jobSeekerIds),
      this.prisma.jobSeeker.findMany({
        where: { id: { in: jobSeekerIds }, anonymisedAt: null },
        select: { id: true, photoStoragePath: true, photoTakenAt: true, appProfilePhoto: { select: { photoPath: true, photoAddedAt: true } } },
      }),
    ]);
    const out = new Map<string, { path: string; at: Date }>();
    for (const seeker of seekers) {
      const notice = sharing.get(seeker.id);
      if (!notice) continue;
      const own = seeker.appProfilePhoto;
      if (own?.photoPath && own.photoAddedAt) out.set(seeker.id, { path: own.photoPath, at: own.photoAddedAt });
      else if (!isAppNotice(notice) && seeker.photoStoragePath && seeker.photoTakenAt) out.set(seeker.id, { path: seeker.photoStoragePath, at: seeker.photoTakenAt });
    }
    return out;
  }

  /** Makes the blurred copies that are missing, a few at a time, in the two-minute job: reading a photo is heavy work. */
  async makeMissing(): Promise<number> {
    if (!(await this.on()) || !this.storage.get) return 0;
    const people = await this.prisma.jobSeeker.findMany({
      where: { photoStoragePath: { not: null }, photoTakenAt: { not: null }, anonymisedAt: null, status: { in: ['consented', 'pending_activation', 'paid_waiting_id', 'active'] } },
      orderBy: { photoTakenAt: 'desc' },
      take: 2000,
      select: { id: true, photoTakenAt: true, appProfilePhoto: { select: { photoPath: true, blurredFromAt: true, failedFromAt: true } } },
    });
    const due = people.filter((p) => !p.appProfilePhoto?.photoPath
      && p.appProfilePhoto?.blurredFromAt?.getTime() !== p.photoTakenAt!.getTime() && p.appProfilePhoto?.failedFromAt?.getTime() !== p.photoTakenAt!.getTime());
    const sources = await this.sources(due.slice(0, 500).map((p) => p.id));
    let made = 0;
    for (const [jobSeekerId, source] of [...sources].slice(0, PER_RUN)) {
      const photo = await this.storage.get(source.path).catch(() => undefined);
      // The storage did not answer: tried again in the next run.
      if (photo === undefined) continue;
      const blurred = photo ? blurPhoto(photo) : null;
      // Let other requests through between two photos.
      await new Promise((resolve) => setImmediate(resolve));
      if (!blurred) {
        await this.prisma.appProfilePhoto.upsert({ where: { jobSeekerId }, create: { jobSeekerId, failedFromAt: source.at }, update: { failedFromAt: source.at } });
        continue;
      }
      const blurredPath = newPath();
      await this.storage.put(blurredPath, blurred, 'image/jpeg');
      const old = await this.prisma.appProfilePhoto.findUnique({ where: { jobSeekerId } });
      const data = { blurredPath, blurredFromPath: source.path, blurredFromAt: source.at, failedFromAt: null };
      await this.prisma.appProfilePhoto.upsert({ where: { jobSeekerId }, create: { jobSeekerId, ...data }, update: data });
      await this.forget(old ? { photoPath: null, blurredPath: old.blurredPath } : null);
      made += 1;
    }
    return made;
  }

  private async sign(path: string | null | undefined): Promise<string | null> {
    return path ? this.storage.signedUrl(path, CANDIDATE_PHOTO_LINK_TTL_SECONDS).catch(() => null) : null;
  }

  private async log(accountId: string, jobSeekerId: string, action: string, hasPhoto: boolean): Promise<void> {
    const seeker = await this.prisma.jobSeeker.findUnique({ where: { id: jobSeekerId }, select: { code: true, city: true } });
    await this.audit.log({ actorId: `customer:${accountId}`, action, entityType: 'job_seeker', entityCode: seeker?.code ?? jobSeekerId, city: seeker?.city, after: { hasPhoto }, changedFields: ['appPhoto'] });
  }
}
