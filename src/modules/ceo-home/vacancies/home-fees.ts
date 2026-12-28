import { PricingPolicy } from '@prisma/client';
import { FIRST_PAYMENT_PAISE } from '../../consent/first-payment';

/** The amounts the Home's words are written with, in paise. The web writes "₹99"/"₹499" from these; nothing is typed into a sentence. */
export interface HomeFees {
  firstPaymentPaise: number;
  fullPaise: number;
  balancePaise: number;
  firstHirePaise: number;
  /** The share of the salary a business pays at selection. */
  placementPercent: number;
}

/** `firstPaymentPaise` is read from the policy once the policy carries it; until then it is the one constant the payment link uses. */
export function homeFees(policy: Pick<PricingPolicy, 'activationFeePaise' | 'firstHireFeePaise' | 'placementFeePercent'> & { firstPaymentPaise?: number | null }): HomeFees {
  const firstPaymentPaise = policy.firstPaymentPaise ?? FIRST_PAYMENT_PAISE;
  return {
    firstPaymentPaise,
    fullPaise: policy.activationFeePaise,
    balancePaise: policy.activationFeePaise - firstPaymentPaise,
    firstHirePaise: policy.firstHireFeePaise,
    placementPercent: policy.placementFeePercent,
  };
}
