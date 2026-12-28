import { PricingPolicy } from '@prisma/client';

/** The amounts the Home's words are written with, in paise. The web writes "₹99"/"₹499" from these; nothing is typed into a sentence. */
export interface HomeFees {
  firstPaymentPaise: number;
  fullPaise: number;
  balancePaise: number;
  firstHirePaise: number;
  /** The share of the salary a business pays at selection. */
  placementPercent: number;
}

/** Every amount is the current PricingPolicy's. */
export function homeFees(policy: Pick<PricingPolicy, 'activationFeePaise' | 'firstPaymentPaise' | 'firstHireFeePaise' | 'placementFeePercent'>): HomeFees {
  const { firstPaymentPaise } = policy;
  return {
    firstPaymentPaise,
    fullPaise: policy.activationFeePaise,
    balancePaise: policy.activationFeePaise - firstPaymentPaise,
    firstHirePaise: policy.firstHireFeePaise,
    placementPercent: policy.placementFeePercent,
  };
}
