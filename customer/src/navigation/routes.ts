/**
 * Every screen's address (expo-router, files under customer/app/).
 * Navigate with router.push(routes.x) — never a typed string.
 */
export const routes = {
  start: '/',
  /** The first screen: pick the app's language (1 Dec). */
  language: '/language',
  changeLanguage: '/language?change=1',
  welcome: '/welcome',
  signIn: '/sign-in',
  signInPhone: '/sign-in-phone',
  verifyPhone: '/verify-phone',
  role: '/role',
  /** After sign-in from a welcome card: the sign-up, or "Welcome back" when the number has another profile (2 Dec). */
  continueSignup: '/continue',
  profiles: '/profiles',
  registerJobSeeker: '/register/job-seeker',
  registerBusiness: '/register/business',
  registerReferral: '/register/referral',
  home: '/home',
  addVacancy: '/vacancy/new',
  /** Confirm an existing draft vacancy by OTP. */
  confirmVacancy: (vacancyId: string) => `/vacancy/new?vacancyId=${encodeURIComponent(vacancyId)}`,
  /** The business's ₹499 first hire: the choice, the payment, adding the guarantee (1–2 Dec). */
  firstHire: '/first-hire',
  /** 3 Dec 2026: where Laboura sends my refund or reward (UPI ID or bank account), for the active profile. */
  payout: '/payout',
  /** "A worker left" (contract 8.2). */
  workers: '/workers',
  /** Referral partner: send a lead (contract 7.3b). */
  referralLead: '/referral-lead',
  /** The verification steps in the app's own screens (consent, selfie, ID, ₹499; partner terms/ID/UPI; business agreement). */
  verify: (purpose: 'registration' | 'referral_registration' | 'business_agreement', profileId: string) =>
    `/verify/${purpose}?profileId=${encodeURIComponent(profileId)}`,
  /** 26 Nov: the owner gives an interview's result (did it happen, selected or not, why). */
  interviewResult: (profileId: string, interviewId: string) =>
    `/interview-result?profileId=${encodeURIComponent(profileId)}&interviewId=${encodeURIComponent(interviewId)}`,
  help: '/help',
  privacy: '/privacy',
  deleteAccount: '/delete-account',
  settings: '/settings',
  /** 6 Dec 2026: see and change a profile's own details (the active profile when no id). */
  editDetails: (profileId: string) => `/edit-details?profileId=${encodeURIComponent(profileId)}`,
  /** 6 Dec 2026: change the sign-in mobile number (a code to the old number, then to the new one). */
  changePhone: '/change-phone',
  /** Agent C's inbox screen (customer/src/push/). */
  inbox: '/inbox',
} as const;
