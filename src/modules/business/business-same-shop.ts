import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { metresBetween, SAME_PLACE_METERS } from './business-auto-check';
import { normaliseRegistrationNumber } from './business-proofs';

type Client = PrismaService | Prisma.TransactionClient;

export interface ShopIdentity {
  id: string;
  name: string;
  mapsPlaceKey: string | null;
  mapsLatitude: number | null;
  mapsLongitude: number | null;
  fssaiNumber: string | null;
  licenceNumber: string | null;
  shopEstablishmentNumber: string | null;
}

const words = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** "place:<id>" of a business staff picked on Google: only its link holds the id. */
const PICKED = /query_place_id=([A-Za-z0-9_-]{10,300})/;
export function placeKeyOf(row: { mapsPlaceKey: string | null; mapsLink?: string | null }): string | null {
  if (row.mapsPlaceKey) return row.mapsPlaceKey;
  const id = row.mapsLink?.match(PICKED)?.[1];
  return id ? `place:${id}` : null;
}
const kindOf = (key: string | null) => key?.split(':', 1)[0] ?? null;

/**
 * Other businesses that are this very shop (Laboura app shop check, 26 Dec 2026): the same Google Maps place, or the same
 * licence of the premises. One address is not one shop: two places in a mall are two shops, whatever the metres between them.
 * Where the places cannot be compared (one has none, or one came from a link and one from the search), the same name within
 * 30 m is the same shop.
 */
export async function sameShopCodes(prisma: Client, shop: ShopIdentity): Promise<string[]> {
  const found = new Set<string>();
  const others = { id: { not: shop.id }, anonymisedAt: null };
  if (shop.mapsPlaceKey) {
    const placeId = shop.mapsPlaceKey.startsWith('place:') ? shop.mapsPlaceKey.slice('place:'.length) : null;
    const same = await prisma.business.findMany({
      where: { AND: [others, { OR: [{ mapsPlaceKey: shop.mapsPlaceKey }, ...(placeId ? [{ mapsLink: { contains: `query_place_id=${placeId}` } }] : [])] }] },
      select: { code: true, mapsPlaceKey: true, mapsLink: true },
    });
    for (const row of same) if (placeKeyOf(row) === shop.mapsPlaceKey) found.add(row.code);
  }
  if (shop.mapsLatitude !== null && shop.mapsLongitude !== null) {
    const d = 0.001; // about 110 m: a box around the pin, then the exact distance
    const near = await prisma.business.findMany({
      where: {
        AND: [others, {
          mapsLatitude: { gte: shop.mapsLatitude - d, lte: shop.mapsLatitude + d },
          mapsLongitude: { gte: shop.mapsLongitude - d, lte: shop.mapsLongitude + d },
        }],
      },
      select: { code: true, name: true, mapsPlaceKey: true, mapsLink: true, mapsLatitude: true, mapsLongitude: true },
    });
    for (const row of near) {
      const comparable = kindOf(placeKeyOf(row)) !== null && kindOf(placeKeyOf(row)) === kindOf(shop.mapsPlaceKey);
      if (comparable || words(row.name) !== words(shop.name)) continue;
      if (metresBetween(row.mapsLatitude!, row.mapsLongitude!, shop.mapsLatitude, shop.mapsLongitude) <= SAME_PLACE_METERS) found.add(row.code);
    }
  }
  for (const field of ['fssaiNumber', 'licenceNumber', 'shopEstablishmentNumber'] as const) {
    const normal = normaliseRegistrationNumber(shop[field]);
    if (!normal) continue;
    const rows = await prisma.business.findMany({ where: { AND: [others, { [field]: { not: null } }] }, select: { code: true, fssaiNumber: true, licenceNumber: true, shopEstablishmentNumber: true } });
    for (const row of rows) if (normaliseRegistrationNumber(row[field]) === normal) found.add(row.code);
  }
  return [...found].sort();
}
