/**
 * ID checks that wait for a Team Lead's decision.
 *
 * - Another ID (PAN, driving licence, voter ID): a live photo of the card (vendor team_lead_check).
 * - 3 Dec 2026 (Agastya): a genuine Aadhaar (UIDAI's signature passed, 18 or older) whose name does
 *   not match the registered name (initials, spelling, surname order). The Team Lead compares the
 *   QR photo with the live selfie and the names, then approves or rejects (vendor uidai_secure_qr).
 */
export const TEAM_LEAD_REVIEW_VENDORS = ['team_lead_check', 'uidai_secure_qr'] as const;

/** Prisma where for an ID check waiting for the Team Lead. */
export const WAITING_FOR_TEAM_LEAD = { status: 'pending', vendor: { in: [...TEAM_LEAD_REVIEW_VENDORS] } };

export function isWaitingForTeamLead(row: { status: string; vendor: string | null } | null | undefined): boolean {
  return Boolean(row && row.status === 'pending' && (TEAM_LEAD_REVIEW_VENDORS as readonly string[]).includes(row.vendor ?? ''));
}

/** A genuine Aadhaar whose name differs, waiting for the Team Lead (not a card photo). */
export function isAadhaarNameReview(row: { status: string; vendor: string | null } | null | undefined): boolean {
  return Boolean(row && row.status === 'pending' && row.vendor === 'uidai_secure_qr');
}
