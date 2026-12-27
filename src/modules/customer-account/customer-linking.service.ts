import { Inject, Injectable, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CUSTOMER_BUSINESS_ROLES } from '../../common/customer-auth/customer-app.constants';
import { mobileLookupValues } from '../../common/phone/indian-mobile';
import { CANDIDATE_PHOTO_LINK_TTL_SECONDS, CANDIDATE_PHOTO_STORAGE, CandidatePhotoStorage } from '../job-seeker/photo-storage';

export interface LinkedProfile {
  profileId: string;
  kind: string;
  code: string;
  linkedVia: string;
}

/** One profile a proven number opens: enough for its owner to recognise it, before a PIN is made. */
export interface FoundProfile {
  kind: 'job_seeker' | 'business' | 'referral';
  name: string;
  /** A trade in words ("Cook"), or a kind of business as its key ("restaurant_hotel"). */
  work: string | null;
  area: string | null;
  photoUrl: string | null;
}

type Tx = Prisma.TransactionClient | PrismaService;

/** A race with another sign-in of the same person: the link already exists, skip it. */
async function createOrSkip<T>(create: () => Promise<T>): Promise<T | null> {
  try {
    return await create();
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return null;
    throw error;
  }
}

/** The contact's role on the business; "other" is not an owner. */
function businessRole(role: string | null | undefined): string {
  if (role && (CUSTOMER_BUSINESS_ROLES as readonly string[]).includes(role)) return role;
  return role === 'other' ? 'supervisor' : 'owner';
}

/**
 * Attaches an account to the records an agent already made with the same
 * mobile, once that mobile is proven: by a code (`phone_match`, proposal 3.4)
 * or, while sign-in is by PIN, by a Team Lead, Manager or the CEO who checked
 * the person on a call (`staff_confirmed`, owner's call 25 Dec 2026): the job seeker, the referral partner,
 * a business whose contact mobile it is, or a branch whose contact person it
 * is (that profile sees only the branch). Never creates a record and never a
 * second link: a record linked to another account stays with it. A job seeker's
 * or partner's link that was cut (the number was corrected) is made again.
 */
@Injectable()
export class CustomerLinkingService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() @Inject(CANDIDATE_PHOTO_STORAGE) private readonly photos?: CandidatePhotoStorage,
  ) {}

  async linkByVerifiedPhone(accountId: string, phone: string, tx: Tx = this.prisma, linkedVia: 'phone_match' | 'staff_confirmed' = 'phone_match'): Promise<LinkedProfile[]> {
    const variants = mobileLookupValues(phone);
    const linked: LinkedProfile[] = [];

    const seeker = await tx.jobSeeker.findFirst({
      where: { phone: { in: variants }, anonymisedAt: null },
      select: { id: true, code: true, customerProfiles: { select: { id: true, status: true } } },
    });
    if (seeker) {
      const p = await this.joinOne(tx, seeker.customerProfiles, { accountId, kind: 'job_seeker', jobSeekerId: seeker.id, role: 'self', linkedVia });
      if (p) linked.push({ profileId: p.id, kind: 'job_seeker', code: seeker.code, linkedVia });
    }

    const referral = await tx.referral.findFirst({
      where: { phone: { in: variants }, anonymisedAt: null },
      select: { id: true, code: true, customerProfiles: { select: { id: true, status: true } } },
    });
    if (referral) {
      const p = await this.joinOne(tx, referral.customerProfiles, { accountId, kind: 'referral', referralId: referral.id, role: 'self', linkedVia });
      if (p) linked.push({ profileId: p.id, kind: 'referral', code: referral.code, linkedVia });
    }

    // Only the business's own OTP-verified contact mobile (Business.phone) links a
    // business profile. An "additional contact" number was never verified and
    // links nothing (security review M1).
    const businesses = await tx.business.findMany({
      where: { anonymisedAt: null, phone: { in: variants } },
      select: { id: true, code: true, contactRole: true },
    });
    for (const business of businesses) {
      const existing = await tx.customerProfile.findFirst({
        where: { accountId, businessId: business.id, branchId: null },
        select: { id: true },
      });
      if (existing) continue;
      const p = await createOrSkip(() => tx.customerProfile.create({
        data: { accountId, kind: 'business', businessId: business.id, role: businessRole(business.contactRole), linkedVia },
      }));
      if (p) linked.push({ profileId: p.id, kind: 'business', code: business.code, linkedVia });
    }

    const branches = await tx.businessBranch.findMany({
      where: { contactPersonPhone: { in: variants }, business: { anonymisedAt: null } },
      select: { id: true, businessId: true, contactPersonRole: true, business: { select: { code: true } } },
    });
    for (const branch of branches) {
      // Already the whole business's contact: no narrower branch profile.
      if (businesses.some((b) => b.id === branch.businessId)) continue;
      const existing = await tx.customerProfile.findFirst({
        where: { accountId, businessId: branch.businessId, branchId: branch.id },
        select: { id: true },
      });
      if (existing) continue;
      // A branch contact is never the business owner; with no known role, supervisor.
      const role = branch.contactPersonRole === 'owner' ? 'manager'
        : (CUSTOMER_BUSINESS_ROLES as readonly string[]).includes(branch.contactPersonRole ?? '') ? branch.contactPersonRole! : 'supervisor';
      const p = await createOrSkip(() => tx.customerProfile.create({
        data: { accountId, kind: 'business', businessId: branch.businessId, branchId: branch.id, role, linkedVia },
      }));
      if (p) linked.push({ profileId: p.id, kind: 'business', code: branch.business.code, linkedVia });
    }
    return linked;
  }

  /**
   * A job seeker or partner has one profile row at most. None: it is made. Cut (revoked): the same row becomes this
   * account's. Active: it stays where it is.
   */
  private async joinOne(tx: Tx, rows: ReadonlyArray<{ id: string; status: string }>, data: Prisma.CustomerProfileUncheckedCreateInput): Promise<{ id: string } | null> {
    if (rows.length === 0) {
      // Every field named here, not the object passed on (prisma-write-check.spec.ts).
      return createOrSkip(() => tx.customerProfile.create({
        data: { accountId: data.accountId, kind: data.kind, jobSeekerId: data.jobSeekerId, referralId: data.referralId, role: data.role, linkedVia: data.linkedVia },
      }));
    }
    const [cut] = rows;
    if (cut!.status !== 'revoked') return null;
    const revived = await tx.customerProfile.updateMany({
      where: { id: cut!.id, status: 'revoked' },
      data: { accountId: data.accountId, status: 'active', revokedAt: null, linkedVia: data.linkedVia },
    });
    return revived.count === 1 ? { id: cut!.id } : null;
  }

  /**
   * The profiles this number opens once its PIN is made: the ones the account has, and the ones `linkByVerifiedPhone` will
   * join to it (the same look-ups). "Welcome back, we found your account" (owner, 26 Dec 2026). Only for a number a code has
   * JUST proven: it names a person. Writes nothing.
   */
  async foundFor(phone: string): Promise<FoundProfile[]> {
    const variants = mobileLookupValues(phone);
    const account = await this.prisma.customerAccount.findUnique({ where: { phone }, select: { id: true } });
    // Another account's profile is never shown; a job seeker's or partner's cut link is made again, so it is shown.
    const own = account ? [{ customerProfiles: { some: { accountId: account.id, status: 'active' } } }] : [];
    const notJoined = { phone: { in: variants }, customerProfiles: { none: { status: 'active' } } };

    const seekers = await this.prisma.jobSeeker.findMany({
      where: { anonymisedAt: null, OR: [notJoined, ...own] },
      select: { name: true, locality: true, photoStoragePath: true, trades: { select: { trade: true }, orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }], take: 1 } },
      take: 1,
    });
    const referrals = await this.prisma.referral.findMany({
      where: { anonymisedAt: null, OR: [notJoined, ...own] },
      select: { name: true, locality: true, photoStoragePath: true },
      take: 1,
    });
    const linkedHere = account ? { customerProfiles: { none: { accountId: account.id, branchId: null } } } : {};
    const businesses = await this.prisma.business.findMany({
      where: {
        anonymisedAt: null,
        OR: [
          { phone: { in: variants }, ...linkedHere },
          ...(account ? [{ customerProfiles: { some: { accountId: account.id, status: 'active', branchId: null } } }] : []),
        ],
      },
      select: { id: true, name: true, businessType: true, locality: true },
      orderBy: { createdAt: 'asc' },
      take: 5,
    });
    const branches = await this.prisma.businessBranch.findMany({
      where: {
        business: { anonymisedAt: null },
        businessId: { notIn: businesses.map((b) => b.id) },
        OR: [
          { contactPersonPhone: { in: variants }, ...(account ? { customerProfiles: { none: { accountId: account.id } } } : {}) },
          ...own,
        ],
      },
      select: { locality: true, business: { select: { name: true, businessType: true } } },
      orderBy: { createdAt: 'asc' },
      take: 5,
    });

    return [
      ...(await Promise.all(seekers.map(async (s) => ({ kind: 'job_seeker' as const, name: s.name, work: s.trades[0]?.trade ?? null, area: s.locality, photoUrl: await this.photoUrl(s.photoStoragePath) })))),
      ...businesses.map((b) => ({ kind: 'business' as const, name: b.name, work: b.businessType, area: b.locality, photoUrl: null })),
      ...branches.map((b) => ({ kind: 'business' as const, name: b.business.name, work: b.business.businessType, area: b.locality, photoUrl: null })),
      ...(await Promise.all(referrals.map(async (r) => ({ kind: 'referral' as const, name: r.name, work: null, area: r.locality, photoUrl: await this.photoUrl(r.photoStoragePath) })))),
    ];
  }

  /** A short-lived link to the person's own photo; without it the page shows the drawn figure. */
  private async photoUrl(path: string | null): Promise<string | null> {
    if (!path || !this.photos) return null;
    return this.photos.signedUrl(path, CANDIDATE_PHOTO_LINK_TTL_SECONDS).catch(() => null);
  }

  /**
   * PIN sign-in: did the team already register this number for this kind? The form would be refused at its end
   * ("Already registered"), so the app says it before the first question (owner's phone test, 25 Dec 2026).
   * Yes or no only: never whose number it is, a code or any detail, because a PIN does not prove the number.
   */
  async teamHasRecord(kind: 'job_seeker' | 'business' | 'referral', phone: string): Promise<boolean> {
    // The same look-up the three forms refuse on.
    const where = { phone: { in: mobileLookupValues(phone) } };
    if (kind === 'job_seeker') return (await this.prisma.jobSeeker.findFirst({ where, select: { id: true } })) !== null;
    if (kind === 'business') return (await this.prisma.business.findFirst({ where, select: { id: true } })) !== null;
    return (await this.prisma.referral.findFirst({ where, select: { id: true } })) !== null;
  }
}
