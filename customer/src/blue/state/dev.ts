import type { CustomerApi } from '@/api/customerApi';
import type { AuthResult, BusinessForm, JobSeekerForm, ReferralForm } from '@/api/types';
import { tellMockProgress, type MockProgress } from '@/verify/mockSteps';

/**
 * Development only, with the pretend server (EXPO_PUBLIC_API_MODE=mock): `/b/J10-Home?as=js` opens a page already signed in
 * as a pretend job seeker (`js`), business (`biz`) or referral partner (`ref`), for pictures and quick looks. `js-new`, `biz-new`
 * and `ref-new` have only signed up; `js` has said yes to showing the profile (jobs show); `js-paid`, `biz` and `ref` have done everything.
 * A release build has no pretend server, and this file is not in it: BlueScreen reads it only
 * under `__DEV__`.
 */
const STEPS = {
  'js-new': [],
  js: ['consent'],
  'js-paid': ['consent', 'selfie', 'id_check', 'terms_accepted', 'paid'],
  'biz-new': [],
  biz: ['agreement_signed'],
  'ref-new': [],
  ref: ['terms', 'selfie', 'id_check', 'payout'],
} as const satisfies Record<string, readonly MockProgress[]>;
export type DevSide = keyof typeof STEPS;

const CODE = { requestId: 'dev', code: '123456' };

export async function devSignIn(api: CustomerApi, side: DevSide, signIn: (result: AuthResult) => Promise<void>): Promise<void> {
  const kind = side.split('-')[0];
  const phone = kind === 'js' ? '9800000001' : kind === 'biz' ? '9800000002' : '9800000003';
  const result = await api.verifySignInOtp({ phone, ...CODE, contactConsent: false });
  if (result.account.profiles.length === 0) {
    const area = { area: 'Jayanagar', pincode: '560041', pin: { latitude: 12.925, longitude: 77.5938 } };
    if (kind === 'js') {
      const form: JobSeekerForm = { ...area, fullName: 'Sanketh Prasad', dateOfBirth: '2002-08-14', gender: 'male', messageLanguage: 'en', bestTimeToCall: '09-21', travelKm: 5, trades: [{ trade: 'Delivery', years: 1 }], availableFrom: '2027-01-04', lookingSince: '2026-12-01', salaryMinPaise: 1_500_000, salaryMaxPaise: 2_000_000, salaryPeriod: 'monthly', shift: 'day', jobType: 'full_time', languagesSpoken: ['Kannada', 'Hindi'], heardFrom: 'laboura_app' };
      await api.registerJobSeeker(form, CODE);
    } else if (kind === 'biz') {
      const form: BusinessForm = {
        ...area, contactName: 'Prakash Rao', contactRole: 'owner', boardName: 'Fresh Basket Store', legalName: '', businessType: 'other', employeeBand: '1-5', yearsBand: null, openingTime: null, closingTime: null, shopNumber: '12', street: '4th Cross', landmark: '',
        documents: {}, noDocuments: true, staffNeeded: [{ trade: 'Delivery', count: 1, salaryMinPaise: 1_500_000, salaryMaxPaise: 2_000_000 } as BusinessForm['staffNeeded'][number]], billingEmail: '', heardFrom: 'laboura_app', visitPreferredAt: null,
      };
      await api.registerBusiness(form, CODE);
    } else {
      const form: ReferralForm = { ...area, name: 'Ravi Kumar', partnerType: 'individual', individualKind: 'shop_staff', messageLanguage: 'en', whatsappPhone: null };
      await api.registerReferralPartner(form, CODE);
    }
  }
  const account = await api.me();
  const profile = account.profiles[0];
  if (profile) STEPS[side].forEach((step) => tellMockProgress(profile.id, step));
  await signIn({ ...result, account });
}
