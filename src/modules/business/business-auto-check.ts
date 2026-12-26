import { evaluateProofs, MIN_VALID_PROOFS, ProofInput, ProofResult } from './business-proofs';

/**
 * The automatic business verification (Master Guide rev 211, "Decided 25 Nov", B3), as a pure
 * decision over facts the service reads. A business goes live with no Team Lead only when
 * every condition holds; otherwise it waits in pending_tl_check with every failed reason
 * shown to the Team Lead (no sampling, no limit).
 *
 * Households hiring help (business type "household") never come here: they keep the
 * verification visit and the Team Lead check until the household research is decided.
 */

/** The shop photo's location must be within this many metres of the Maps pin (guide: "about 200 m"). */
export const SHOP_PHOTO_MAX_METERS_FROM_PIN = 200;
/** Two Maps pins this close are the same place (B3: "within ~30 m"). */
export const SAME_PLACE_METERS = 30;

/**
 * 21 Dec 2026 (business scenario test): a second "business" at the same address on a relative's phone got the ₹499
 * first hire again. Same address = the same 6-digit PIN code and either the same shop number and street (or the same
 * typed address), or the business's own map pins within SAME_PLACE_METERS. A match is a duplicate reason, never a
 * rejection: a Team Lead looks (a market or a mall can hold two real shops).
 */
export const SAME_ADDRESS_LABEL = 'address';
export const SAME_ADDRESS_PIN_LABEL = 'map pin at the same PIN code';
/** Address keys shorter than this (after normalising) are too vague to compare. */
const MIN_ADDRESS_KEY_LENGTH = 6;

/** The 6-digit PIN code, or null. */
export function pinCodeOf(value: string | null | undefined): string | null {
  const digits = (value ?? '').replace(/\D/g, '');
  return /^[1-9]\d{5}$/.test(digits) ? digits : null;
}

/** Lower case letters and digits only ("No. 12, 9th Cross" → "no129thcross"). */
function compact(value: string | null | undefined): string {
  return (value ?? '').toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]/gu, '');
}

/** A shop number without the words people put before it ("No. 12", "Shop no 12", "#12", "Door 12" → "12"). */
function compactShopNumber(value: string | null | undefined): string {
  return compact(value).replace(/^(shopno|shopnumber|shop|doorno|doornumber|door|flatno|flat|number|no)(?=\p{N})/u, '');
}

/** The comparable forms of a business's address line: shop number + street, and the typed address. */
export function addressKeys(b: { shopNumber?: string | null; street?: string | null; address?: string | null }): string[] {
  const keys = new Set<string>();
  const structured = `${compactShopNumber(b.shopNumber)}${compact(b.street)}`;
  if (compact(b.street).length > 0 && structured.length >= MIN_ADDRESS_KEY_LENGTH) keys.add(structured);
  const typed = compact(b.address);
  if (typed.length >= MIN_ADDRESS_KEY_LENGTH) keys.add(typed);
  return [...keys];
}

export interface AddressFacts {
  pincode: string | null;
  shopNumber?: string | null;
  street?: string | null;
  address?: string | null;
  latitude: number | null;
  longitude: number | null;
}

/**
 * A pin this close to an area's centre is not the shop's own: the business app sends the area's centre when the
 * owner did not use "Locate me", so two shops of one area would otherwise share a pin.
 */
export const AREA_CENTRE_METERS = 10;

/** True when the pin is an area's centre (the app's stand-in for "no pin"), so it says nothing about the shop. */
export function isAreaCentrePin(latitude: number | null, longitude: number | null, centres: Array<{ latitude: number | null; longitude: number | null }>): boolean {
  if (latitude === null || longitude === null) return false;
  return centres.some((c) => c.latitude !== null && c.longitude !== null && metresBetween(latitude, longitude, c.latitude, c.longitude) <= AREA_CENTRE_METERS);
}

/** Why `other` looks like the same address as `business` (empty when it does not). Pass area-centre pins as null. */
export function sameAddressReasons(business: AddressFacts, other: AddressFacts): string[] {
  const pin = pinCodeOf(business.pincode);
  if (!pin || pinCodeOf(other.pincode) !== pin) return [];
  const reasons: string[] = [];
  const mine = addressKeys(business);
  const theirs = new Set(addressKeys(other));
  if (mine.some((key) => theirs.has(key))) reasons.push(SAME_ADDRESS_LABEL);
  if (business.latitude !== null && business.longitude !== null && other.latitude !== null && other.longitude !== null
    && metresBetween(business.latitude, business.longitude, other.latitude, other.longitude) <= SAME_PLACE_METERS) {
    reasons.push(SAME_ADDRESS_PIN_LABEL);
  }
  return reasons;
}

/** Duplicates found on the address (either reason) — the ones that hold the ₹499 first hire for a Team Lead. */
export function sameAddressDuplicates(duplicates: Array<{ businessCode: string; on: string[] }>): string[] {
  return duplicates.filter((d) => d.on.some((on) => on === SAME_ADDRESS_LABEL || on === SAME_ADDRESS_PIN_LABEL)).map((d) => d.businessCode);
}

export type AutoCheckCode =
  | 'owner_phone_verified'
  | 'agreement_signed_by_otp'
  | 'owner_selfie'
  | 'shop_photo'
  | 'proofs'
  | 'shop_location'
  | 'no_duplicate'
  | 'not_blocked';

export interface AutoCheckReason {
  code: AutoCheckCode;
  ok: boolean;
  /** Plain words for the Team Lead (no phone numbers or ID numbers in it). */
  detail: string;
}

export interface AutoCheckFacts extends ProofInput {
  /**
   * Owner, 19 Dec 2026: saved by staff on a call or a shop visit. No minimum documents and no owner photos: the agent's
   * call or visit, the owner's signature on his own phone and the ₹499 are the proof. Duplicates and blocks still count.
   */
  staffSaved?: boolean;
  /** 26 Dec 2026: the Laboura app's shop check passed (live photo at the shop's Google Maps place, or staff's call). */
  appChecked?: boolean;
  phoneVerified: boolean;
  agreementSignedByOtp: boolean;
  hasOwnerSelfie: boolean;
  /** The second photo: the name board, or for a home business the owner holding the FSSAI licence. */
  hasShopPhoto: boolean;
  runsFromHome: boolean;
  /** Rev 213: onboarded in person — the field visit's board photo and selfie stand in for the owner's photos. */
  photosFromFieldVisit?: boolean;
  /** Where the shop photo was taken, when the phone gave its location. */
  shopPhotoLatitude: number | null;
  shopPhotoLongitude: number | null;
  /** The phone refused (or could not give) the location when the shop photo was taken. */
  shopPhotoLocationRefused: boolean;
  /** Which of GST / licence numbers / Maps place / phone another business already has (codes of businesses only). */
  duplicates: Array<{ businessCode: string; on: string[] }>;
  banned: boolean;
  suspended: boolean;
  paused: boolean;
}

export interface AutoCheckResult {
  passed: boolean;
  reasons: AutoCheckReason[];
  proofs: ProofResult[];
  /** Metres between the shop photo and the Maps pin, when both exist. */
  distanceMeters: number | null;
}

/** Great-circle distance in metres (the same formula as common/geo). */
export function metresBetween(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

const PROOF_NAMES: Record<string, string> = { gst: 'GST number', licence: 'FSSAI / trade licence / Udyam', maps: 'Google Maps link' };

export function decideAutoCheck(f: AutoCheckFacts): AutoCheckResult {
  const reasons: AutoCheckReason[] = [];
  const add = (code: AutoCheckCode, ok: boolean, detail: string) => reasons.push({ code, ok, detail });

  if (f.staffSaved || f.appChecked) return decideStaffSaved(f, reasons, add);
  add('owner_phone_verified', f.phoneVerified, f.phoneVerified ? "Owner's phone verified by code" : "Owner's phone is not verified by code");
  add('agreement_signed_by_otp', f.agreementSignedByOtp, f.agreementSignedByOtp ? 'Agreement signed by code' : 'Agreement not signed by code');
  add('owner_selfie', f.hasOwnerSelfie, f.photosFromFieldVisit
    ? "Field agent's selfie at the shop board with the owner's code (in-person visit)"
    : f.hasOwnerSelfie ? "Owner's live selfie taken" : "No live selfie of the owner");
  const shopWord = f.runsFromHome ? 'Live photo of the owner holding the FSSAI licence' : "Live photo of the shop's name board";
  add('shop_photo', f.hasShopPhoto, f.photosFromFieldVisit
    ? "Field agent's live photo of the shop board at the visit"
    : f.hasShopPhoto ? `${shopWord} taken` : `${shopWord} missing`);

  const proofs = evaluateProofs(f);
  const valid = proofs.filter((p) => p.valid);
  const invalid = proofs.filter((p) => p.given && !p.valid);
  const proofsOk = valid.length >= MIN_VALID_PROOFS;
  add(
    'proofs',
    proofsOk,
    [
      `${valid.length} of 3 proofs valid${valid.length ? ` (${valid.map((p) => PROOF_NAMES[p.key]).join(', ')})` : ''}; at least ${MIN_VALID_PROOFS} needed${proofsOk ? '' : ' — small business checks instead: owner\'s ID, workspace photo, one business proof, an address proof and a video call with the Team Lead'}`,
      ...invalid.map((p) => `${PROOF_NAMES[p.key]}: ${p.detail ?? 'not valid'}`),
    ].join('. '),
  );

  // The 200 m check applies when the Maps link is one of the (valid) proofs.
  const mapsProof = proofs.find((p) => p.key === 'maps');
  let distanceMeters: number | null = null;
  if (mapsProof?.valid && f.mapsLatitude !== null && f.mapsLatitude !== undefined && f.mapsLongitude !== null && f.mapsLongitude !== undefined) {
    if (f.shopPhotoLatitude !== null && f.shopPhotoLongitude !== null) {
      distanceMeters = Math.round(metresBetween(f.shopPhotoLatitude, f.shopPhotoLongitude, f.mapsLatitude, f.mapsLongitude));
      const near = distanceMeters <= SHOP_PHOTO_MAX_METERS_FROM_PIN;
      add('shop_location', near, near
        ? `Shop photo taken ${distanceMeters} m from the Maps pin`
        : `Shop photo taken ${distanceMeters} m from the Maps pin (more than ${SHOP_PHOTO_MAX_METERS_FROM_PIN} m)`);
    } else {
      add('shop_location', false, f.shopPhotoLocationRefused || f.hasShopPhoto
        ? "The phone's location was not given with the shop photo, so it could not be checked against the Maps pin"
        : 'No shop photo to check against the Maps pin');
    }
  } else {
    add('shop_location', true, 'Not needed: the Maps link is not one of the proofs');
  }

  const dupOk = f.duplicates.length === 0;
  add('no_duplicate', dupOk, dupOk
    ? 'No other business has the same GST, licence, Maps place, phone or address'
    : f.duplicates.map((d) => `Same ${d.on.join(', ')} as ${d.businessCode}`).join('; '));

  const blocked = [f.banned ? 'matches a permanent ban' : null, f.suspended ? 'suspended by the CEO' : null, f.paused ? 'paused' : null].filter(Boolean);
  add('not_blocked', blocked.length === 0, blocked.length ? `Business is ${blocked.join(', ')}` : 'Not blocked');

  return { passed: reasons.every((r) => r.ok), reasons, proofs, distanceMeters };
}

/** A business staff saved (owner, 19 Dec 2026): only a duplicate or a block stops it; the rest is not asked. */
function decideStaffSaved(f: AutoCheckFacts, reasons: AutoCheckReason[], add: (code: AutoCheckCode, ok: boolean, detail: string) => void): AutoCheckResult {
  const notNeeded = f.appChecked ? 'Not needed: the shop check in the Laboura app passed' : 'Not needed: saved by staff on a call or a shop visit';
  add('owner_phone_verified', true, notNeeded);
  add('agreement_signed_by_otp', true, "Agreement signed on the owner's link");
  add('owner_selfie', true, notNeeded);
  add('shop_photo', true, notNeeded);
  const proofs = evaluateProofs(f);
  const valid = proofs.filter((p) => p.valid);
  add('proofs', true, `${valid.length} of 3 proofs given; none needed (documents can be added later)`);
  add('shop_location', true, notNeeded);
  const dupOk = f.duplicates.length === 0;
  add('no_duplicate', dupOk, dupOk
    ? 'No other business has the same GST, licence, Maps place, phone or address'
    : f.duplicates.map((d) => `Same ${d.on.join(', ')} as ${d.businessCode}`).join('; '));
  const blocked = [f.banned ? 'matches a permanent ban' : null, f.suspended ? 'suspended by the CEO' : null, f.paused ? 'paused' : null].filter(Boolean);
  add('not_blocked', blocked.length === 0, blocked.length ? `Business is ${blocked.join(', ')}` : 'Not blocked');
  return { passed: reasons.every((r) => r.ok), reasons, proofs, distanceMeters: null };
}

/** The failed reasons, in plain words (status history and the Team Lead's queue). */
export function failedReasonText(reasons: AutoCheckReason[]): string {
  return reasons.filter((r) => !r.ok).map((r) => r.detail).join('; ');
}
