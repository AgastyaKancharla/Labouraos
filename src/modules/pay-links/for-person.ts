import { phoneLast4 } from '../../common/phone/indian-mobile';

/** Owner, 28 Dec 2026: every link page says whose link it is. A first name (a business: the shop name) and the last 4 digits only. */
export interface ForPerson {
  firstName: string;
  phoneLast4: string;
}

export function forJobSeeker(seeker: { name: string; phone: string } | null | undefined): ForPerson | null {
  return seeker ? { firstName: seeker.name.trim().split(/\s+/)[0] ?? seeker.name, phoneLast4: phoneLast4(seeker.phone) } : null;
}

export function forBusiness(business: { name: string; phone: string } | null | undefined): ForPerson | null {
  return business ? { firstName: business.name.trim(), phoneLast4: phoneLast4(business.phone) } : null;
}
