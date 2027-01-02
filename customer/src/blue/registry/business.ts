import type { Registry } from './types';

const home = () => import('../screens/business/B10Home');
const post = () => import('../screens/business/B11PostJob');
const jobs = () => import('../screens/business/B14Jobs');
const one = () => import('../screens/business/B15OneJob');
const people = () => import('../screens/business/B17Applicants');
const times = () => import('../screens/business/B23InterviewTime');
const pay = () => import('../screens/business/B21Pay');
const call = () => import('../screens/business/B25Interview');
const result = () => import('../screens/business/B26Result');
const staff = () => import('../screens/business/B30MyStaff');
const profile = () => import('../screens/business/B34Profile');
const money = () => import('../screens/business/B36Payments');
const paper = () => import('../screens/business/B38Agreement');
const alerts = () => import('../screens/business/B40Notifications');

/** B10–B41. B12b is with B03d in the start screens. */
export const BUSINESS_SCREENS: Registry = {
  'B10-Home': home,
  'B10b-HomeSetPin': home,
  'B10c-HomeNew': home,
  'B10d-HomeJobLive': home,
  'B10e-HomeResult': home,
  'B10f-HomeHired': home,
  'B11-PostJob': post,
  'B12-PostJobPay': post,
  'B13-JobPosted': () => import('../screens/business/B13JobPosted'),
  'B14-Jobs': jobs,
  'B14b-FirstVacancy': jobs,
  'B14c-NothingPosted': jobs,
  'B14d-Closed': jobs,
  'B15-OneJob': one,
  'B16-CloseJob': one,
  'B17-Applicants': people,
  'B17b-PeopleWhoSuit': people,
  'B18-ApplicantsEmpty': people,
  'B19-Person': () => import('../screens/business/B19Person'),
  'B20-ChoosePlan': () => import('../screens/business/B20ChoosePlan'),
  'B20b-BeforeYouPay': () => import('../screens/business/B20bBeforeYouPay'),
  'B21-Pay': pay,
  'B21b-ScanToPay': pay,
  'B21c-PayChecking': pay,
  'B22-PaymentDone': () => import('../screens/business/B22PaymentDone'),
  'B23-InterviewTime': times,
  'B23b-AskedNewTime': times,
  'B24-Interviews': () => import('../screens/business/B24Interviews'),
  'B25-Interview': call,
  'B25b-Call': call,
  'B26-Result': result,
  'B27-FirstDay': result,
  'B28-Hired': result,
  'B29-NotSelected': result,
  'B30-MyStaff': staff,
  'B31-Worker': staff,
  'B32-WorkerLeft': staff,
  'B33-ReplacementStatus': staff,
  'B34-Profile': profile,
  'B35-Details': profile,
  'B36-Payments': money,
  'B37-Invoice': money,
  'B38-Agreement': paper,
  'B39-Team': paper,
  'B40-Notifications': alerts,
  'B41-MyPermissions': alerts,
};
