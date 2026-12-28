import { Business, Prisma } from '@prisma/client';
import { isValidOtherLicenceNumber, OTHER_LICENCE_KINDS, readOtherLicences, type OtherLicenceKind } from './other-licences';
import { isValidFssai, isValidGstin, isValidTradeLicence, isValidUdyam, normaliseRegistrationNumber } from './business-proofs';

/**
 * One proof of the business from its owner in the Laboura app (owner, 28 Dec 2026): a number, or a live photo of the paper.
 * A number is checked for its shape (a GST number also for its check digit): nobody asks the government's register yet.
 * It is never shown to a job seeker.
 */
type Column = 'gstNumber' | 'fssaiNumber' | 'shopEstablishmentNumber' | 'licenceNumber' | 'udyamNumber';
const COLUMNS: Record<string, { column: Column; valid: (value: string) => boolean }> = {
  gst: { column: 'gstNumber', valid: isValidGstin },
  fssai: { column: 'fssaiNumber', valid: isValidFssai },
  shop_licence: { column: 'shopEstablishmentNumber', valid: isValidTradeLicence },
  trade_licence: { column: 'licenceNumber', valid: isValidTradeLicence },
  udyam: { column: 'udyamNumber', valid: isValidUdyam },
};
export const APP_PROOF_KINDS: readonly string[] = [...Object.keys(COLUMNS), ...OTHER_LICENCE_KINDS];

const isOther = (kind: string): kind is OtherLicenceKind => (OTHER_LICENCE_KINDS as readonly string[]).includes(kind);

/** The number of this kind the business has, or null. */
export function proofNumberOf(business: Business, kind: string): string | null {
  const own = COLUMNS[kind];
  if (own) return business[own.column] || null;
  return readOtherLicences(business.otherLicences).find((row) => row.kind === kind)?.number ?? null;
}

export function validProofNumber(kind: string, value: string): boolean {
  return COLUMNS[kind] ? COLUMNS[kind].valid(value) : isValidOtherLicenceNumber(value);
}

/** The first proof with a well-formed number. */
export function numberProofOf(business: Business): { kind: string; last4: string } | null {
  for (const kind of APP_PROOF_KINDS) {
    const number = proofNumberOf(business, kind);
    if (number && validProofNumber(kind, number)) return { kind, last4: normaliseRegistrationNumber(number).slice(-4) };
  }
  return null;
}

/** The number as it is stored. */
export function storedProofNumber(kind: string, value: string): string {
  return COLUMNS[kind] ? normaliseRegistrationNumber(value) : value.trim().toUpperCase().replace(/\s+/g, ' ');
}

/** The business's other licences with this one added; undefined (nothing written) for a paper that has its own column. */
export function otherLicencesWith(business: Business, kind: string, number: string): Prisma.InputJsonValue | undefined {
  if (!isOther(kind)) return undefined;
  return [...readOtherLicences(business.otherLicences), { kind, number }] as unknown as Prisma.InputJsonValue;
}
