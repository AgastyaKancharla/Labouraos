/**
 * A placement fee, a replacement's salary-upgrade difference (D3, rev 176), or a ₹499 first hire
 * adding the guarantee (1 Dec 2026): a fee on its placement, from which a business may deduct TDS.
 */
export const FEE_PAYMENT_TYPES = ['placement_fee', 'replacement_upgrade', 'guarantee_upgrade'] as const;

export const isFeePaymentType = (type: string): boolean => (FEE_PAYMENT_TYPES as readonly string[]).includes(type);
