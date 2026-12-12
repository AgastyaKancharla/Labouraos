/**
 * The pay range a hiring request is approved with (HR wave 4). The numbers are the server's own check in
 * `HrHiringService.approveOpening` (whole paise above 0, at most ₹10,00,000, the lowest first); the server stays
 * the real guard. The screen shows rupees; the wire carries integer paise.
 */
export const MAX_OPENING_PAY_PAISE = 100_000_000;

export interface PayRangeErrors {
  min?: string;
  max?: string;
}

/** Plain-English errors for the two boxes; an empty object means the range can be sent. */
export function validatePayRange(minPaise: number | null, maxPaise: number | null): PayRangeErrors {
  const errors: PayRangeErrors = {};
  const check = (paise: number | null, name: string): string | undefined => {
    if (paise === null) return `Enter the ${name} monthly pay`;
    if (paise <= 0) return `The ${name} monthly pay must be more than ₹0`;
    if (paise > MAX_OPENING_PAY_PAISE) return `The ${name} monthly pay cannot be more than ₹10,00,000`;
    return undefined;
  };
  const min = check(minPaise, 'lowest');
  const max = check(maxPaise, 'highest');
  if (min) errors.min = min;
  if (max) errors.max = max;
  if (!min && !max && minPaise !== null && maxPaise !== null && minPaise > maxPaise) errors.min = 'The lowest pay cannot be more than the highest';
  return errors;
}
