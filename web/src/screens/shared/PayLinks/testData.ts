import type { BusinessPayLinksData } from './BusinessPayLinks';
import type { JobSeekerPayLinksData } from './JobSeekerPayLinks';
import type { PayLinkButtonData, PayLinkNumber } from './PayLinkRow';

/** The server's pay-links answers, for tests. */
export const off: PayLinkButtonData = { show: false, canSend: false, reason: null, toNumbers: [] };
const main: PayLinkNumber[] = [{ key: 'main', label: 'Main number', last4: '1234' }];
const on = (amountPaise?: number, toNumbers = main): PayLinkButtonData => ({ show: true, canSend: true, reason: null, ...(amountPaise ? { amountPaise } : {}), toNumbers });

export const jobSeekerLinks = (over: Partial<JobSeekerPayLinksData> = {}, numbers = main): JobSeekerPayLinksData => ({
  consent: on(undefined, numbers),
  first: on(9900, numbers),
  full: on(49900, numbers),
  balance: off,
  otherPayer: off,
  ...over,
});

export const businessLinks = (over: Partial<BusinessPayLinksData> = {}): BusinessPayLinksData => {
  const numbers = [...main, { key: 'x1', label: 'Ravi', last4: '9876' }];
  return {
    agreement: on(undefined, numbers),
    firstHire: on(49900, numbers),
    atSelection: [{ placementId: 'p1', code: 'PL-1', kind: 'balance', amountPaise: 400000 }],
    guaranteeUpgrade: { ...on(200000, numbers), placementId: 'p2', code: 'PL-2' },
    ...over,
  };
};
