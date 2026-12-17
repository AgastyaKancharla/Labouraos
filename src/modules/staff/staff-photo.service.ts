import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { detectSelfieImageType, type SelfieImageType } from '../../common/image-type';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { CANDIDATE_PHOTO_LINK_TTL_SECONDS, CandidatePhotoStorage } from '../job-seeker/photo-storage';

/** The same private photo bucket as job seeker and partner selfies; never public. */
export const STAFF_PHOTO_STORAGE = 'STAFF_PHOTO_STORAGE';
export const STAFF_PHOTO_MAX_BYTES = 5 * 1024 * 1024;
/** Signed links to a staff photo last as long as a candidate photo link. */
export const STAFF_PHOTO_LINK_TTL_SECONDS = CANDIDATE_PHOTO_LINK_TTL_SECONDS;

export type StaffPhotoReason = 'missing' | 'retake';

/** Who needs a photo before going on: nobody has one yet, or the CEO asked for a new one. */
export function staffPhotoNeeded(staff: { photoStoragePath: string | null; photoRetakeRequestedAt: Date | null }): StaffPhotoReason | null {
  if (!staff.photoStoragePath) return 'missing';
  if (staff.photoRetakeRequestedAt) return 'retake';
  return null;
}

/** Refused when a photo is already on file and the CEO has not asked for a new one. */
export const STAFF_PHOTO_ON_FILE = 'A staff photo is already on file. Only the CEO can ask for a new one.';

/**
 * Only a live camera frame: marked as a live capture, at most 5 MB, and a
 * JPEG, PNG or WebP by its first bytes. Returns the checked bytes with the
 * content type read from them (never the type the browser claimed).
 */
export function assertLiveCameraPhoto(photo: { buffer: Buffer; mimetype?: string } | undefined, captureSource: unknown): { buffer: Buffer; contentType: SelfieImageType } {
  if (captureSource !== 'live_camera') throw new BadRequestException('A live camera capture is required; gallery uploads are refused');
  if (!photo?.buffer?.length) throw new BadRequestException('A live camera image is required');
  if (photo.buffer.length > STAFF_PHOTO_MAX_BYTES) throw new BadRequestException('The photo is too large');
  const contentType = detectSelfieImageType(photo.buffer);
  if (!contentType) throw new BadRequestException('The photo must be a JPEG, PNG or WebP image');
  return { buffer: photo.buffer, contentType };
}

/**
 * Staff photo (guide, "The login code screen", 14 Nov): a live camera selfie
 * taken when the person sets up their account at the first sign-in, so the
 * senior giving a login code can see who is asking. It also shows on staff
 * lists and profiles. Someone without one (older accounts) is asked at their
 * next login before going on; the CEO can ask anyone for a retake. Kept in
 * the private photo bucket and handed out only as short-lived signed links.
 */
@Injectable()
export class StaffPhotoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(STAFF_PHOTO_STORAGE) private readonly storage: CandidatePhotoStorage,
  ) {}

  private readonly logger = new Logger(StaffPhotoService.name);

  /** A new object for every photo, so a refused or losing upload never overwrites the photo on file. */
  private pathFor(staffId: string, now: Date) {
    return `staff/${staffId}/profile-photo-${now.getTime()}`;
  }

  /**
   * Saves a new photo for a staff member — only when none is on file or the
   * CEO asked for a new one (guide: the photo is taken at setup; the CEO can
   * ask for a retake). Nobody can swap someone's face in later. Clears the
   * retake request. Two saves at once: the first wins, the second is refused.
   * Audited.
   */
  async save(staffId: string, photo: { buffer: Buffer; contentType: SelfieImageType }, actorId: string, how: 'setup' | 'login', now: Date = new Date()) {
    const staff = await this.prisma.staff.findUnique({
      where: { id: staffId },
      select: { id: true, code: true, city: true, photoStoragePath: true, photoTakenAt: true, photoRetakeRequestedAt: true },
    });
    if (!staff) throw new NotFoundException('Staff member not found');
    if (!staffPhotoNeeded(staff)) throw new ForbiddenException(STAFF_PHOTO_ON_FILE);
    const path = this.pathFor(staff.id, now);
    await this.storage.put(path, photo.buffer, photo.contentType);
    // Compare-and-set on what was read: a photo saved in between makes this one lose.
    const changed = await this.prisma.staff.updateMany({
      where: { id: staff.id, photoStoragePath: staff.photoStoragePath, photoRetakeRequestedAt: staff.photoRetakeRequestedAt },
      data: { photoStoragePath: path, photoTakenAt: now, photoRetakeRequestedAt: null },
    });
    if (changed.count !== 1) {
      await this.storage.delete(path).catch(() => undefined);
      throw new ConflictException('A staff photo was saved just now. Refresh to see it.');
    }
    if (staff.photoStoragePath && staff.photoStoragePath !== path) {
      await this.storage.delete(staff.photoStoragePath).catch((e: unknown) => this.logger.warn(`Old staff photo not removed: ${String(e)}`));
    }
    await this.audit.log({
      actorId,
      action: 'staff.photo_taken',
      entityType: 'staff',
      entityCode: staff.code,
      before: { hadPhoto: Boolean(staff.photoStoragePath), photoTakenAt: staff.photoTakenAt?.toISOString() ?? null, retakeRequested: Boolean(staff.photoRetakeRequestedAt) },
      after: { hadPhoto: true, photoTakenAt: now.toISOString(), retakeRequested: false },
      changedFields: ['photoStoragePath', 'photoTakenAt', 'photoRetakeRequestedAt'],
      reason: how === 'setup' ? 'Live camera selfie taken while setting up the account at the first sign-in' : 'Live camera selfie taken at login',
      city: staff.city,
    });
    return { photoTakenAt: now, photoUrl: await this.signed(path) };
  }

  /** Does this person have to take a photo before going on (GET /staff/me/photo)? */
  async status(staffId: string) {
    const staff = await this.prisma.staff.findUnique({
      where: { id: staffId },
      select: { photoStoragePath: true, photoTakenAt: true, photoRetakeRequestedAt: true },
    });
    if (!staff) throw new NotFoundException('Staff member not found');
    const reason = staffPhotoNeeded(staff);
    return {
      required: reason !== null,
      reason,
      photoTakenAt: staff.photoTakenAt,
      photoUrl: staff.photoStoragePath ? await this.signed(staff.photoStoragePath) : null,
    };
  }

  /**
   * "Ask for a new photo": only the CEO (guide). The person retakes it at their
   * next login; the old photo stays shown until then. Audited with the reason.
   */
  async requestRetake(staffId: string, actor: { id: string; role: string }, reason: unknown, now: Date = new Date()) {
    // Owner, 18 Dec 2026: the CEO and HR ask for anyone's new photo; each person can ask to retake their own.
    if (actor.role !== 'ceo' && actor.role !== 'hr' && actor.id !== staffId) throw new ForbiddenException('Only the CEO, HR or the person can ask for a new staff photo');
    const staff = await this.prisma.staff.findUnique({
      where: { id: staffId },
      select: { id: true, code: true, name: true, city: true, status: true, photoRetakeRequestedAt: true },
    });
    if (!staff) throw new NotFoundException('Staff member not found');
    const why = typeof reason === 'string' && reason.trim() ? reason.trim().slice(0, 500) : null;
    await this.prisma.staff.update({ where: { id: staff.id }, data: { photoRetakeRequestedAt: now } });
    await this.audit.log({
      actorId: actor.id,
      action: 'staff.photo_retake_requested',
      entityType: 'staff',
      entityCode: staff.code,
      before: { retakeRequested: Boolean(staff.photoRetakeRequestedAt) },
      after: { retakeRequested: true, requestedAt: now.toISOString() },
      changedFields: ['photoRetakeRequestedAt'],
      reason: why ?? (staff.id === actor.id ? 'Asked to retake their own photo' : `${actor.role === 'hr' ? 'HR' : 'CEO'} asked for a new staff photo`),
      city: staff.city,
    });
    return { id: staff.id, photoRetakeRequestedAt: now };
  }

  /** Signed links (and whether a retake is asked) for many staff at once: lists, profiles, login code cards. */
  async photosFor(staffIds: readonly string[]): Promise<Map<string, { photoUrl: string | null; photoRetakeRequested: boolean }>> {
    const ids = [...new Set(staffIds.filter(Boolean))];
    const out = new Map<string, { photoUrl: string | null; photoRetakeRequested: boolean }>();
    if (!ids.length) return out;
    const rows = await this.prisma.staff.findMany({ where: { id: { in: ids } }, select: { id: true, photoStoragePath: true, photoRetakeRequestedAt: true } });
    await Promise.all(
      rows.map(async (r) => {
        out.set(r.id, { photoUrl: r.photoStoragePath ? await this.signed(r.photoStoragePath) : null, photoRetakeRequested: Boolean(r.photoRetakeRequestedAt) });
      }),
    );
    return out;
  }

  /** Adds `photoUrl` and `photoRetakeRequested` to each row whose staff id `idOf` gives. */
  async withPhotos<T extends object>(rows: readonly T[], idOf: (row: T) => string | null | undefined): Promise<(T & { photoUrl: string | null; photoRetakeRequested: boolean })[]> {
    const photos = await this.photosFor(rows.map(idOf).filter((id): id is string => Boolean(id)));
    return rows.map((row) => {
      const id = idOf(row);
      const p = id ? photos.get(id) : undefined;
      return { ...row, photoUrl: p?.photoUrl ?? null, photoRetakeRequested: p?.photoRetakeRequested ?? false };
    });
  }

  /** The same for rows that carry the person as `staff` ({ staff: { id, … } }): the photo goes on `staff`. */
  async withStaffPhotos<T extends { staff: { id: string } }>(rows: readonly T[]): Promise<(T & { staff: T['staff'] & { photoUrl: string | null } })[]> {
    const photos = await this.photosFor(rows.map((r) => r.staff.id));
    return rows.map((row) => ({ ...row, staff: { ...row.staff, photoUrl: photos.get(row.staff.id)?.photoUrl ?? null } }));
  }

  private async signed(path: string): Promise<string | null> {
    try {
      return await this.storage.signedUrl(path, STAFF_PHOTO_LINK_TTL_SECONDS);
    } catch {
      // The photo store being unreachable must not break a list: the screen shows initials.
      return null;
    }
  }
}
