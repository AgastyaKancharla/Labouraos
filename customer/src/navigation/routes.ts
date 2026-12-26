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
  /** In-app chat (21 Dec 2026): a button bot first, then our team (from Contact us). */
  chat: '/chat',
  privacy: '/privacy',
  deleteAccount: '/delete-account',
  settings: '/settings',
  /** 6 Dec 2026: see and change a profile's own details (the active profile when no id). */
  editDetails: (profileId: string) => `/edit-details?profileId=${encodeURIComponent(profileId)}`,
  /** 6 Dec 2026: change the sign-in mobile number (a code to the old number, then to the new one). */
  changePhone: '/change-phone',
  /** Agent C's inbox screen (customer/src/push/). */
  inbox: '/inbox',
  /** Inbox opened on one filter (app v3, 6 Dec 2026). */
  inboxFilter: (filter: 'all' | 'jobs' | 'payments' | 'updates') => `/inbox?filter=${filter}`,
  /** Help opened on one topic, from a "Problem with this?" button (app v3). */
  helpTopic: (topic: string) => `/help?topic=${encodeURIComponent(topic)}`,

  // ---- App v3 (6 Dec 2026): the tabs of each role (src/navigation/tabs.ts).
  /** Job seeker tab: My jobs — the whole journey (offers, interviews, hits). */
  jobs: '/jobs',
  /** Job seeker tab (and Me → Money for businesses and partners): payments, receipts, refunds. */
  payments: '/payments',
  /** 7 Dec 2026: one payment's receipt (Download PDF, Share). */
  receipt: (paymentId: string) => `/receipt?paymentId=${encodeURIComponent(paymentId)}`,
  /** Every role's last tab: the profile page (details, profiles, money, settings, help, privacy). */
  me: '/me',
  /** My call-back requests and their status (Help → My requests). */
  requests: '/requests',
  /** Business tab: Hiring — the vacancies (screens by agent A2). */
  hiring: '/hiring',
  /** Business: one vacancy's page (A2). */
  vacancyView: (vacancyId: string) => `/vacancy/view?vacancyId=${encodeURIComponent(vacancyId)}`,
  /** Business tab: My staff (A2). */
  staff: '/staff',
  /** Business owner: who uses the app for the business (A2). */
  team: '/team',
  /** Partner tab: My referrals (A2). */
  referrals: '/referrals',
  /** Partner tab: Earnings (A2). */
  earnings: '/earnings',

  // ---- Redesign (7 Dec 2026): business and referral partner screens.
  /** The owner's interview result with a choice already picked (from the candidate sheet / Home). */
  interviewResultPick: (profileId: string, interviewId: string, pick: 'selected' | 'not_selected' | 'no_show') =>
    `/interview-result?profileId=${encodeURIComponent(profileId)}&interviewId=${encodeURIComponent(interviewId)}&pick=${pick}`,
  /** Business: someone is selected — the fee to pay (all fees due when no placement is given). */
  bizSelected: (placementId?: string) => (placementId ? `/biz/selected?placementId=${encodeURIComponent(placementId)}` : '/biz/selected'),
  /** Business: payments due, receipts and invoices. */
  bizPayments: '/biz/payments',
  /** Business tab: Profile. */
  bizProfile: '/biz/profile',
  /** Business: my signed agreement "in short". */
  bizAgreement: '/biz/agreement',
} as const;
