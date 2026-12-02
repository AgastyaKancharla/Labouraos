import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CustomerScopeService } from '../../common/customer-auth/customer-scope.service';

/** What a new profile may start from (owner, 2 Dec 2026): the person's own details on another profile. */
export interface ReusableDetails {
  kind: 'job_seeker' | 'business' | 'referral_partner';
  /** The person's own name (a business's owner name only when this person is its owner). */
  name: string | null;
  area: string | null;
  pincode: string | null;
  latitude: number | null;
  longitude: number | null;
  /** A business profile's board name (a partner who is a business may start from it). */
  businessName: string | null;
}

/**
 * "Welcome back: shall we use the same details?" (owner, 2 Dec 2026). Someone who already has a
 * job seeker, business or partner profile on this number and adds another kind gets the form
 * filled from what we already hold: name, area, pin code and the map pin. Only one of the caller's
 * own profiles (CustomerScopeService); the new profile's own consent or agreement is still asked.
 * Never a document number, a phone number or money.
 */
@Injectable()
export class CustomerReuseService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: CustomerScopeService,
  ) {}

  async details(accountId: string, profileId: string): Promise<ReusableDetails> {
    const profile = await this.scope.profile(accountId, profileId);
    const empty: ReusableDetails = { kind: profile.kind as ReusableDetails['kind'], name: null, area: null, pincode: null, latitude: null, longitude: null, businessName: null };
    if (profile.jobSeekerId) {
      const row = await this.prisma.jobSeeker.findUnique({ where: { id: profile.jobSeekerId }, select: { name: true, locality: true, pincode: true, latitude: true, longitude: true } });
      return row ? { ...empty, name: row.name, area: row.locality, pincode: row.pincode, latitude: row.latitude, longitude: row.longitude } : empty;
    }
    if (profile.referralId) {
      const row = await this.prisma.referral.findUnique({ where: { id: profile.referralId }, select: { name: true, locality: true, pincode: true, latitude: true, longitude: true } });
      return row ? { ...empty, name: row.name, area: row.locality, pincode: row.pincode, latitude: row.latitude, longitude: row.longitude } : empty;
    }
    if (profile.businessId) {
      const row = await this.prisma.business.findUnique({ where: { id: profile.businessId }, select: { name: true, ownerName: true, locality: true, pincode: true, latitude: true, longitude: true } });
      if (!row) return empty;
      return {
        ...empty,
        name: profile.role === 'owner' ? row.ownerName : null,
        area: row.locality,
        pincode: row.pincode,
        latitude: row.latitude,
        longitude: row.longitude,
        businessName: row.name,
      };
    }
    return empty;
  }
}
