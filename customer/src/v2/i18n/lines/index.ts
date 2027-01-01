import { ALERT_LINES } from './alerts';
import { BIZ_JOURNEY_LINES } from './bizJourney';
import { BUSINESS_LINES } from './business';
import { COMMON_LINES } from './common';
import { CONTACT_LINES } from './contact';
import { DESIGN_BUSINESS_LINES } from './designBusiness';
import { DESIGN_FORMS_LINES } from './designForms';
import { DESIGN_PARTNER_LINES } from './designPartner';
import { DESIGN_SEEKER_LINES } from './designSeeker';
import { DESIGN_VISITS_LINES } from './designVisits';
import { INTERVIEW_LINES } from './interviews';
import { JOB_SEEKER_LINES } from './jobSeeker';
import { LEGAL_LINES } from './legal';
import { OWNER_TEST_LINES } from './ownerTest';
import { PARTNER_LINES } from './partner';
import { PAY_LINES } from './pay';
import { REVIEW_LINES } from './review';
import { START_LINES } from './start';
import { WORK_LINES } from './works';
import type { Line } from './line';

/** Every sentence of the remade screens in English, Hindi and Kannada, in one list. */
export const LINES: readonly Line[] = [
  ...REVIEW_LINES,
  ...START_LINES,
  ...JOB_SEEKER_LINES,
  ...BUSINESS_LINES,
  ...PARTNER_LINES,
  ...PAY_LINES,
  ...COMMON_LINES,
  ...INTERVIEW_LINES,
  ...WORK_LINES,
  ...ALERT_LINES,
  ...LEGAL_LINES,
  ...DESIGN_SEEKER_LINES,
  ...DESIGN_VISITS_LINES,
  ...DESIGN_BUSINESS_LINES,
  ...DESIGN_PARTNER_LINES,
  ...DESIGN_FORMS_LINES,
  ...OWNER_TEST_LINES,
  ...CONTACT_LINES,
  ...BIZ_JOURNEY_LINES,
];

export { REVIEW_LINES };
export type { Line };
