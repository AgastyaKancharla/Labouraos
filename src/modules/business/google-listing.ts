import { placeKeyOf } from './business-same-shop';

/**
 * Owner, 27 Dec 2026 (no business check): a warning for staff, never a block. A business is matched to a Google listing when a
 * Google place was picked for it ("Find the business on Google", or the app's shop step) and that place's name shares a word
 * with the business's name. Only what is already stored is read (no Google call). The place's address is not stored, so the
 * address is not compared. Households and home businesses have no listing to match: null.
 */
export type GoogleListingState = 'matched' | 'not_picked' | 'name_differs';

export interface GoogleListingSource {
  name?: string | null;
  businessType?: string | null;
  runsFromHome?: boolean | null;
  mapsPlaceKey?: string | null;
  mapsLink?: string | null;
  mapsPlaceName?: string | null;
}

const wordsOf = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter((w) => w.length >= 3);
const squashed = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

export function googleListingState(b: GoogleListingSource): GoogleListingState | null {
  if (b.runsFromHome || b.businessType === 'household') return null;
  if (!placeKeyOf({ mapsPlaceKey: b.mapsPlaceKey ?? null, mapsLink: b.mapsLink })) return 'not_picked';
  const picked = squashed(b.mapsPlaceName ?? '');
  const own = squashed(b.name ?? '');
  // A place or a business with no readable name cannot be compared.
  if (!picked || !own || picked.includes(own) || own.includes(picked)) return 'matched';
  const theirs = new Set(wordsOf(b.mapsPlaceName ?? ''));
  return wordsOf(b.name ?? '').some((w) => theirs.has(w)) ? 'matched' : 'name_differs';
}
