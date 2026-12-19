import { PrismaClient } from '@prisma/client';
import { KARNATAKA_DISTRICTS, KARNATAKA_PINCODES } from './karnataka-pincodes';

/**
 * Owner, 19 Dec 2026: "expand that set pin from Bangalore to whole Karnataka … remove the set pin completely". The agent
 * forms no longer ask for a map pin: a record's map position comes from its area (the area's centre) or, failing that,
 * from its PIN code (the middle of the PIN code's post offices, India Post directory, every Karnataka PIN code:
 * `karnataka-pincodes.ts`). Matching still measures travel distance from these points, at area / PIN code accuracy.
 */
export interface PincodePlace {
  pincode: string;
  latitude: number;
  longitude: number;
  /** "Mysuru", "Bengaluru Urban". */
  district: string;
  state: 'Karnataka';
}

/** The place of a Karnataka PIN code, or null (not six digits, outside Karnataka, or unknown). */
export function pincodePlace(pincode: string | null | undefined): PincodePlace | null {
  const pin = (pincode ?? '').trim();
  if (!/^\d{6}$/.test(pin)) return null;
  const row = KARNATAKA_PINCODES[pin];
  if (!row) return null;
  return { pincode: pin, latitude: row[0], longitude: row[1], district: KARNATAKA_DISTRICTS[row[2]] ?? '', state: 'Karnataka' };
}

/** The city a record in this PIN code is in: Bengaluru for the Bengaluru districts, else the district ("Mysuru"); null when unknown. */
export function cityOfPincode(pincode: string | null | undefined): string | null {
  const place = pincodePlace(pincode);
  if (!place) return null;
  return place.district.startsWith('Bengaluru') ? 'Bengaluru' : place.district;
}

/** Anything that reads the area list (the Prisma client or a transaction). */
export type AreaCentreReader = Pick<PrismaClient, 'area'>;

function usable(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n) && !(n === 0);
}

/**
 * The map position to save with a record: the one sent (when both numbers are real), else the centre of its area from
 * the list, else the centre of its PIN code, else null. (0, 0) is never a position: it was a form's "no pin yet".
 */
export async function placeCoordinates(
  prisma: AreaCentreReader,
  input: { locality?: string | null; pincode?: string | null; latitude?: number | null; longitude?: number | null },
): Promise<{ latitude: number; longitude: number; source: 'sent' | 'area' | 'pincode' } | null> {
  if (usable(input.latitude) && usable(input.longitude) && Math.abs(input.latitude) <= 90 && Math.abs(input.longitude) <= 180) {
    return { latitude: input.latitude, longitude: input.longitude, source: 'sent' };
  }
  const nameKey = (input.locality ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (nameKey) {
    const area = await prisma.area.findFirst({
      where: { nameKey, active: true, mergedIntoId: null, latitude: { not: null }, longitude: { not: null } },
      select: { latitude: true, longitude: true },
    });
    if (area && usable(area.latitude) && usable(area.longitude)) return { latitude: area.latitude, longitude: area.longitude, source: 'area' };
  }
  const pin = pincodePlace(input.pincode);
  return pin ? { latitude: pin.latitude, longitude: pin.longitude, source: 'pincode' } : null;
}
