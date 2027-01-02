/** What a page needs from the app: see ../README.md, "Data". */
export { useCustomerApi } from '@/api/ApiProvider';
export { queryKeys } from '@/api/queryClient';
export { alertTarget } from './alerts';
export { allowAlerts, alertsLater, phoneAlertsPossible } from './BluePush';
export { useSignUpDraft, type BusinessDraft, type JobSeekerDraft, type PartnerDraft, type VacancyDraft } from './drafts';
export { afterSignIn, HOME, homeOf, SIDE, useConfig, useLanguage, useMe, useProfile, useRole, useSession, useStart, type MyProfile } from './session';
