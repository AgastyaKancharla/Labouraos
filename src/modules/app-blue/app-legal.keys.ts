/** The app's own legal texts (switch app_blue_terms). Other documents than the three in legal/, with their own versions. */
export const APP_LEGAL_KEYS = ['app_data_notice', 'app_job_seeker_terms', 'app_business_agreement'] as const;
export type AppLegalKey = (typeof APP_LEGAL_KEYS)[number];

/** DRAFT until a lawyer approves it. A new version asks everyone who agreed to an older one again, in the app only. */
export const APP_LEGAL_VERSION = '2.0';

/** Consent.noticeVersion of a permission given in the new app. Never the version of the staff links (consent.constants.ts). */
export const APP_NOTICE_VERSION = 'app-2.0';
/** Every notice of the app's own permissions: these say a photo is shown only blurred before the business pays. */
export const isAppNotice = (version: string | null | undefined): boolean => Boolean(version?.startsWith('app-2'));
