/**
 * Every artboard of the design "Laboura app redesign prototype" (25 Dec 2026), and the screen and
 * starting state that draws it. Made from the design's own index; screens added after it say so.
 */
export const V2_SCREENS = ['S1Welcome', 'S2Login', 'X1Alerts', 'X2Help', 'X5Chat', 'Q1Payment', 'Q2Problems', 'Q3InterviewIssues', 'Q4Appeal', 'Q6Vacancy', 'J0Details', 'J1Register', 'J9Verify', 'J9jOtherID', 'J2Home', 'J2fSalaryNudge', 'J3Jobs', 'J4Job', 'J5Requests', 'J6Interview', 'J7MyJobs', 'J8Me', 'P1Pay', 'B1Register', 'B8Setup', 'B2Home', 'B3People', 'B4Candidate', 'B5Hiring', 'B6Staff', 'B7Account', 'R1Register', 'R5Ready', 'R2Home', 'R3Refer', 'R4Payouts', 'R6Me', 'X3Delete', 'X4Privacy'] as const;

export type V2Route = (typeof V2_SCREENS)[number];

export interface Artboard {
  /** The artboard's file name in the design, without its ending. */
  name: string;
  screen: V2Route;
  params: Record<string, string>;
  title: string;
  page: string;
}

export const V2_PAGES: readonly { id: string; name: string }[] = [{id: "start", name: "1 Start"}, {id: "js", name: "2 Job seeker"}, {id: "biz", name: "3 Business"}, {id: "ref", name: "4 Referral partner"}, {id: "shared", name: "5 Alerts and help"}, {id: "states", name: "6 Problems and edge cases"}];

export const ARTBOARDS: readonly Artboard[] = [
  { name: 'S1Welcome', screen: 'S1Welcome', params: {}, title: '1 · Choose your language', page: 'start' },
  { name: 'S1b_Welcome', screen: 'S1Welcome', params: { step: 'welcome' }, title: '2 · Welcome', page: 'start' },
  { name: 'S2Login', screen: 'S2Login', params: {}, title: '3 · What are you looking for?', page: 'start' },
  { name: 'S2b_Number', screen: 'S2Login', params: { step: '1' }, title: '4 · WhatsApp mobile number (OTP step comes here later)', page: 'start' },
  { name: 'S2d_Pin', screen: 'S2Login', params: { step: '2' }, title: '5 · Create PIN + fingerprint', page: 'start' },
  { name: 'S2e_Return', screen: 'S2Login', params: { mode: 'Returning user' }, title: 'Next time · Log in with PIN or fingerprint', page: 'start' },
  { name: 'X1Alerts', screen: 'X1Alerts', params: {}, title: '1 · Notifications', page: 'shared' },
  { name: 'X2Help', screen: 'X2Help', params: {}, title: '2 · Help and talk to Laboura', page: 'shared' },
  { name: 'X5Chat', screen: 'X5Chat', params: {}, title: '3 · Chat with Laboura', page: 'shared' },
  { name: 'Q1Payment', screen: 'Q1Payment', params: {}, title: '2 · Payment: pending, failed, paid', page: 'states' },
  { name: 'Q2Problems', screen: 'Q2Problems', params: {}, title: '1 · Sign-up problems: offline, ID, selfie, under 18, duplicate, stopped', page: 'states' },
  { name: 'Q3InterviewIssues', screen: 'Q3InterviewIssues', params: {}, title: '3 · Interview day: safety, cancelled, closed', page: 'states' },
  { name: 'Q4Appeal', screen: 'Q4Appeal', params: {}, title: '4 · Appeal a warning', page: 'states' },
  { name: 'Q6Vacancy', screen: 'Q6Vacancy', params: {}, title: '5 · Edit vacancy, expiry, managers', page: 'states' },
  // Added after the design (25 Dec, gap 3 of the owner's list): a person or business the team registered on a call.
  { name: 'J0Details', screen: 'J0Details', params: {}, title: 'A0 · Registered on a call: we have your details', page: 'js' },
  { name: 'J1Register', screen: 'J1Register', params: {}, title: 'A1 · Date of birth', page: 'js' },
  { name: 'J1b_Work', screen: 'J1Register', params: { step: '1' }, title: 'A2 · What work do you do?', page: 'js' },
  { name: 'J1b2_AllWork', screen: 'J1Register', params: { step: '1', open: '1' }, title: 'A2 · same screen: list opened', page: 'js' },
  { name: 'J1b3_OtherWork', screen: 'J1Register', params: { step: '1', open: '1', q: 'pat' }, title: 'A2 · same screen: typing "pat"', page: 'js' },
  { name: 'J1c_Years', screen: 'J1Register', params: { step: '2' }, title: 'A3 · Years of experience', page: 'js' },
  { name: 'J1d_Stay', screen: 'J1Register', params: { step: '3' }, title: 'A4 · Where do you stay?', page: 'js' },
  { name: 'J1e_WorkAreas', screen: 'J1Register', params: { step: '4' }, title: 'A5 · Where can you work? (Bengaluru person)', page: 'js' },
  { name: 'J1e2_WorkAreasTumakuru', screen: 'J1Register', params: { step: '4', home: 'Tumakuru' }, title: 'A5 · same screen for a Tumakuru person', page: 'js' },
  { name: 'J1f_Salary', screen: 'J1Register', params: { step: '5' }, title: 'A6 · Salary (tap + to see the warning)', page: 'js' },
  { name: 'J1g_Shift', screen: 'J1Register', params: { step: '6' }, title: 'A7 · Shift and kind of job', page: 'js' },
  { name: 'J1h_AboutYou', screen: 'J1Register', params: { step: '7' }, title: 'A8 · Name and gender', page: 'js' },
  { name: 'J1i_Languages', screen: 'J1Register', params: { step: '8' }, title: 'A9 · Languages', page: 'js' },
  { name: 'J1j_Permission', screen: 'J1Register', params: { step: '9' }, title: 'A10 · Partner code + permission', page: 'js' },
  { name: 'J1k_YouAreIn', screen: 'J1Register', params: { step: '10' }, title: 'A11 · Your Laboura ID is created', page: 'js' },
  { name: 'J9Verify', screen: 'J9Verify', params: {}, title: 'B1 · Live selfie, with why', page: 'js' },
  { name: 'J9c_ID', screen: 'J9Verify', params: { step: '2' }, title: 'B2 · ID check, with why', page: 'js' },
  { name: 'J9j_OtherID', screen: 'J9jOtherID', params: {}, title: 'B2 · If no Aadhaar: PAN, licence, voter ID', page: 'js' },
  { name: 'J9d_Result', screen: 'J9Verify', params: { step: '3' }, title: 'B3 · Result: ID card gets VERIFIED', page: 'js' },
  { name: 'J9f_ConfirmID', screen: 'J9Verify', params: { step: '3', result: 'Confirm ID details' }, title: 'B3 · Result: ID name is different', page: 'js' },
  { name: 'J9g_TeamLead', screen: 'J9Verify', params: { step: '3', result: 'Team lead check' }, title: 'B3 · Result: team lead is checking', page: 'js' },
  { name: 'J9h_Retake', screen: 'J9Verify', params: { step: '3', result: 'Selfie not clear' }, title: 'B3 · Result: selfie not clear', page: 'js' },
  { name: 'J9e_MoreWork', screen: 'J9Verify', params: { step: '4' }, title: 'Optional, from Me · More about your work', page: 'js' },
  { name: 'J9i_Gate', screen: 'J9Verify', params: { step: '0', opened: 'Confirm interview' }, title: 'Only if he taps Interested before verifying', page: 'js' },
  { name: 'J2Home', screen: 'J2Home', params: {}, title: 'C1 · Home: not verified yet', page: 'js' },
  { name: 'J2b_HomeVerified', screen: 'J2Home', params: { state: 'Verified' }, title: 'C1 · Home: verified', page: 'js' },
  { name: 'J2c_HomeSearch', screen: 'J2Home', params: { state: 'Search active' }, title: 'C1 · Home: paid, interview on top', page: 'js' },
  { name: 'J2d_HomeJoined', screen: 'J2Home', params: { state: 'Joined' }, title: 'C1 · Home: got the job', page: 'js' },
  { name: 'J2e_HomeRefund', screen: 'J2Home', params: { state: 'Refund due' }, title: 'C1 · Home: refund', page: 'js' },
  { name: 'J2f_SalaryNudge', screen: 'J2fSalaryNudge', params: {}, title: 'C1 · Reminder: salary too high', page: 'js' },
  { name: 'J3Jobs', screen: 'J3Jobs', params: {}, title: 'C2 · Jobs tab', page: 'js' },
  { name: 'J4Job', screen: 'J4Job', params: {}, title: 'C3 · Job details, Interested, pay', page: 'js' },
  { name: 'J5Requests', screen: 'J5Requests', params: {}, title: 'C4 · Interviews tab: businesses interested in you', page: 'js' },
  { name: 'J6Interview', screen: 'J6Interview', params: {}, title: 'C5 · Interview day', page: 'js' },
  { name: 'J7MyJobs', screen: 'J7MyJobs', params: {}, title: 'C6 · My jobs and warnings', page: 'js' },
  { name: 'J8Me', screen: 'J8Me', params: {}, title: 'C7 · Me tab: change details', page: 'js' },
  { name: 'P1Pay', screen: 'P1Pay', params: {}, title: 'C8 · New: pay once to start the job search', page: 'js' },
  { name: 'B0Details', screen: 'J0Details', params: { who: 'Business' }, title: 'A0 · Registered on a call: we have your details', page: 'biz' },
  { name: 'B1Register', screen: 'B1Register', params: {}, title: 'A1 · Your name and role', page: 'biz' },
  { name: 'B1b_Business', screen: 'B1Register', params: { step: '1' }, title: 'A2 · Business name and kind', page: 'biz' },
  { name: 'B1b2_BusinessList', screen: 'B1Register', params: { step: '1', open: '1' }, title: 'A2 · same screen: list opened', page: 'biz' },
  { name: 'B1c_Where', screen: 'B1Register', params: { step: '2' }, title: 'A3 · Where is it? (exact place)', page: 'biz' },
  { name: 'B1d_Need', screen: 'B1Register', params: { step: '3' }, title: 'A4 · Who do you need? (all jobs)', page: 'biz' },
  { name: 'B1e_Permission', screen: 'B1Register', params: { step: '4' }, title: 'A5 · Permission', page: 'biz' },
  { name: 'B1f_YouAreIn', screen: 'B1Register', params: { step: '5' }, title: 'A6 · Your Business ID is created', page: 'biz' },
  { name: 'B8Setup', screen: 'B8Setup', params: {}, title: 'B1 · Complete your profile: 3 steps', page: 'biz' },
  { name: 'B8b_ShopPhoto', screen: 'B8Setup', params: { step: '1' }, title: 'B2 · Shop photo, with why', page: 'biz' },
  { name: 'B8c_Owner', screen: 'B8Setup', params: { step: '2' }, title: 'B3 · Owner ID and selfie, with why', page: 'biz' },
  { name: 'B8d_Vacancy', screen: 'B8Setup', params: { step: '3' }, title: 'B4 · Add a vacancy: everything on one page', page: 'biz' },
  { name: 'B8e_Review', screen: 'B8Setup', params: { step: '4' }, title: 'B5 · Check all vacancies, edit, add more', page: 'biz' },
  { name: 'B8f_Result', screen: 'B8Setup', params: { step: '5' }, title: 'B6 · Result: card gets VERIFIED', page: 'biz' },
  { name: 'B8h_TeamLead', screen: 'B8Setup', params: { step: '5', result: 'Team lead check' }, title: 'B6 · Result: team lead is checking', page: 'biz' },
  { name: 'B2Home', screen: 'B2Home', params: {}, title: 'C1 · Home: profile not complete', page: 'biz' },
  { name: 'B2b_HomePosted', screen: 'B2Home', params: { state: 'Just posted' }, title: 'C1 · Home: vacancy live', page: 'biz' },
  { name: 'B2c_HomeHiring', screen: 'B2Home', params: { state: 'Hiring' }, title: 'C1 · Home: hiring', page: 'biz' },
  { name: 'B2d_HomeJoined', screen: 'B2Home', params: { state: 'Staff joined' }, title: 'C1 · Home: staff joined', page: 'biz' },
  { name: 'B3People', screen: 'B3People', params: {}, title: 'C2 · People tab', page: 'biz' },
  { name: 'B4Candidate', screen: 'B4Candidate', params: {}, title: 'C3 · Person profile, Interested, pay, invoice', page: 'biz' },
  { name: 'B5Hiring', screen: 'B5Hiring', params: {}, title: 'C4 · Hiring tab', page: 'biz' },
  { name: 'B6Staff', screen: 'B6Staff', params: {}, title: 'C5 · My staff, replacement', page: 'biz' },
  { name: 'B7Account', screen: 'B7Account', params: {}, title: 'C6 · Account tab', page: 'biz' },
  { name: 'P1b_PayBusiness', screen: 'P1Pay', params: { who: 'Business' }, title: 'C7 · New: pay once for a vacancy', page: 'biz' },
  { name: 'R1Register', screen: 'R1Register', params: {}, title: 'A1 · How you earn', page: 'ref' },
  { name: 'R1b_AboutYou', screen: 'R1Register', params: { step: '1' }, title: 'A2 · About you', page: 'ref' },
  { name: 'R1c_Area', screen: 'R1Register', params: { step: '2' }, title: 'A3 · Your area', page: 'ref' },
  { name: 'R1d_Rules', screen: 'R1Register', params: { step: '3' }, title: 'A4 · Rules and permission', page: 'ref' },
  { name: 'R1e_YouAreIn', screen: 'R1Register', params: { step: '4' }, title: 'A5 · Your Partner ID is created', page: 'ref' },
  { name: 'R5Ready', screen: 'R5Ready', params: {}, title: 'B1 · Get ready to be paid, with why', page: 'ref' },
  { name: 'R5b_Selfie', screen: 'R5Ready', params: { step: '1' }, title: 'B2 · Live selfie', page: 'ref' },
  { name: 'R5c_ID', screen: 'R5Ready', params: { step: '2' }, title: 'B3 · ID check', page: 'ref' },
  { name: 'R5d_UPI', screen: 'R5Ready', params: { step: '3' }, title: 'B4 · UPI ID', page: 'ref' },
  { name: 'R5e_Done', screen: 'R5Ready', params: { step: '4' }, title: 'B5 · Card gets VERIFIED', page: 'ref' },
  { name: 'R2Home', screen: 'R2Home', params: {}, title: 'C1 · Home: card on top', page: 'ref' },
  { name: 'R3Refer', screen: 'R3Refer', params: {}, title: 'C2 · Refer someone', page: 'ref' },
  { name: 'R4Payouts', screen: 'R4Payouts', params: {}, title: 'C3 · Payouts tab', page: 'ref' },
  { name: 'R6Me', screen: 'R6Me', params: {}, title: 'C4 · Me tab', page: 'ref' },
  { name: 'X3Delete', screen: 'X3Delete', params: {}, title: '3 · Delete my account, with the refund tick', page: 'shared' },
  { name: 'X4Privacy', screen: 'X4Privacy', params: {}, title: '4 · New: privacy, terms and company details', page: 'shared' },
];
