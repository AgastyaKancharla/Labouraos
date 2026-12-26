import type { ScreenDef } from './types';

/*
 * Every screen of every portal, one entry per approved design file
 * (cc-canvas/project/<id>.dc.html). Paths are relative to the portal root.
 * `variants` are further designs of the same screen in another state —
 * the screen agent builds them into the same route.
 */

export const ceoScreens: readonly ScreenDef[] = [
  // 23 Dec 2026 (owner): one page per person and per business with a timeline; every list opens it.
  { id: 'PP-Person', path: 'person/:id', title: 'screen.PP-Person' },
  { id: 'PP-Business', path: 'business-page/:id', title: 'screen.PP-Business' },
  { id: 'PP-Phone', path: 'caller', title: 'screen.PP-Phone' },
  { id: 'Main', path: '', title: 'screen.Main' },
  { id: 'C-Reports', path: 'reports', title: 'screen.C-Reports' },
  { id: 'C-Complaints', path: 'complaints', title: 'screen.C-Complaints' },
  { id: 'CA-Playbook', path: 'playbook', title: 'screen.CA-Playbook' },
  // 21 Dec 2026 (owner): what came of every chat and call (Leads today).
  { id: 'CO-LeadsToday', path: 'leads-today', title: 'screen.CO-LeadsToday' },
  { id: 'IN-FloodBoard', path: 'flood-board', title: 'screen.IN-FloodBoard' },

  { id: 'JobSeekers', path: 'job-seekers', title: 'screen.JobSeekers' },
  { id: 'C-NearRefund', path: 'job-seekers/near-refund', title: 'screen.C-NearRefund' },
  { id: 'C-JobSeeker', path: 'job-seekers/:id', title: 'screen.C-JobSeeker' },
  { id: 'C-Referrals', path: 'referrals', title: 'screen.C-Referrals' },
  { id: 'C-Partner', path: 'referrals/:id', title: 'screen.C-Partner' },
  { id: 'C-Businesses', path: 'businesses', title: 'screen.C-Businesses' },
  // Customer app (proposal 4.4): every app sign-up, funnels by stage, kind and area.
  { id: 'C-AppSignups', path: 'app-signups', title: 'screen.C-AppSignups' },
  // Owner's call, 25 Dec 2026: after a check on a call, join a call record to the app or let a person set a new PIN.
  { id: 'App-SignInHelp', path: 'app-sign-in-help', title: 'screen.App-SignInHelp' },
  { id: 'C-Biz-Pending', path: 'businesses/waiting', title: 'screen.C-Biz-Pending' },
  // 25 Nov (rev 211–212): the Team Lead's check queue, also open to the CEO.
  { id: 'T-Checks', path: 'businesses/checks', title: 'screen.T-Checks' },
  { id: 'C-Business', path: 'businesses/:id', title: 'screen.C-Business' },
  { id: 'C-Vacancies', path: 'vacancies', title: 'screen.C-Vacancies' },
  { id: 'C-Vacancy', path: 'vacancies/:id', title: 'screen.C-Vacancy' },
  // 18 Dec 2026 (owner): the call agents' Vacancies list (open, places left, newest first), scoped by the server.
  { id: 'CA-Vacancies', path: 'vacancies/open', title: 'screen.CA-Vacancies' },
  // 19 Dec 2026 (owner): who fits which vacancy, every saved job seeker and vacancy, one tab with two views.
  { id: 'CA-Matches', path: 'matches', title: 'screen.CA-Matches' },
  { id: 'C-Interviews', path: 'interviews', title: 'screen.C-Interviews' },
  { id: 'C-Introductions', path: 'introductions', title: 'screen.C-Introductions' },
  { id: 'C-Placements', path: 'placements', title: 'screen.C-Placements' },
  { id: 'C-Claims', path: 'placements/claims', title: 'screen.C-Claims' },
  { id: 'C-Checkins', path: 'placements/check-ins', title: 'screen.C-Checkins' },
  { id: 'C-Placement', path: 'placements/:id', title: 'screen.C-Placement' },
  { id: 'C-Payments', path: 'payments', title: 'screen.C-Payments' },
  { id: 'C-Payments-Out', path: 'payments/out', title: 'screen.C-Payments-Out' },
  { id: 'C-Payments-GST', path: 'payments/gst', title: 'screen.C-Payments-GST' },
  { id: 'C-Refunds', path: 'refunds', title: 'screen.C-Refunds' },
  { id: 'C-Expenses', path: 'expenses', title: 'screen.C-Expenses' },
  { id: 'FN-Review', path: 'month-end', title: 'screen.FN-Review' },
  { id: 'C-Pricing', path: 'pricing', title: 'screen.C-Pricing' },
  { id: 'C-Pricing-Trades', path: 'pricing/trades', title: 'screen.C-Pricing-Trades' },
  { id: 'C-Pricing-Areas', path: 'pricing/areas', title: 'screen.C-Pricing-Areas' },
  { id: 'C-Pricing-MinWage', path: 'pricing/minimum-wage', title: 'screen.C-Pricing-MinWage' },
  { id: 'C-Pricing-Data', path: 'pricing/data', title: 'screen.C-Pricing-Data' },
  { id: 'C-CallCenter', path: 'call-center', title: 'screen.C-CallCenter' },
  // WhatsApp inbox for seniors (owner decision 1 Dec): the call agent's CA18 screen, every chat (CEO) or the own tree plus unassigned.
  { id: 'CA18-WhatsApp', path: 'whatsapp', title: 'screen.CA18-WhatsApp' },
  // App chats (owner, 21 Dec 2026; docs/plans/app-chat-2026-12-21.md): chats customers start in the Laboura app, after the bot.
  { id: 'CA21-AppChat', path: 'app-chats', title: 'screen.CA21-AppChat' },
  // 21 Dec 2026 (owner): the Call tab (dial pad and call log) for the CEO too.
  { id: 'CA19-Call', path: 'call', title: 'screen.CA19-Call' },
  { id: 'C-FieldOps', path: 'field-ops', title: 'screen.C-FieldOps' },
  { id: 'C-Team-Attendance', path: 'attendance', title: 'screen.C-Team-Attendance' },
  { id: 'C-Att-Live', path: 'attendance/live', title: 'screen.C-Att-Live' },
  { id: 'C-Att-Person', path: 'attendance/:staffId', title: 'screen.C-Att-Person' },
  // Day timeline of one person (owner decision 29 Nov): every status with its times.
  { id: 'Staff-Timeline', path: 'attendance/:staffId/timeline', title: 'screen.Staff-Timeline' },
  // Agent day (owner, 21 Dec 2026): one agent, one date, the whole footprint. Shared by the CEO, Manager and Team Lead.
  { id: 'Agent-Day', path: 'agent-day', title: 'screen.Agent-Day' },
  { id: 'Agent-Day-One', path: 'agent-day/:staffId', title: 'screen.Agent-Day-One' },
  { id: 'C-Team-Targets', path: 'targets', title: 'screen.C-Team-Targets' },
  // 21 Dec 2026 (owner): the CEO views and edits the call agent scorecard targets.
  { id: 'C-ScorecardTargets', path: 'targets/scorecard', title: 'screen.C-ScorecardTargets' },
  { id: 'C-Leaderboard', path: 'leaderboard', title: 'screen.C-Leaderboard' },
  { id: 'C-Team', path: 'team', title: 'screen.C-Team' },
  { id: 'C-Teams', path: 'team/teams', title: 'screen.C-Teams' },
  { id: 'C-HrOpenings', path: 'team/hiring', title: 'screen.C-HrOpenings' },
  { id: 'C-HrJoiners', path: 'team/joiners', title: 'screen.C-HrJoiners' },
  { id: 'C-HrInsurance', path: 'team/insurance', title: 'screen.C-HrInsurance' },
  { id: 'C-Team-Devices', path: 'team/devices', title: 'screen.C-Team-Devices' },
  { id: 'C-Team-Leave', path: 'team/leave', title: 'screen.C-Team-Leave' },
  { id: 'C-Team-Salaries', path: 'team/salaries', title: 'screen.C-Team-Salaries' },
  // HR wave 4: approve a leaver's full and final settlement.
  { id: 'C-Team-Settlements', path: 'team/settlements', title: 'screen.C-Team-Settlements' },
  { id: 'C-LoginCodes', path: 'login-codes', title: 'screen.C-LoginCodes' },
  // 10 Dec 2026: the CEO adds, replaces and removes TeleCMI calling agents (no secret edit, no restart).
  { id: 'C-CallAgents', path: 'call-agents', title: 'screen.C-CallAgents' },
  // 21 Dec 2026 (owner): who takes chats, calls or outbound work. Also in the Manager's menu (own team only).
  { id: 'C-Queues', path: 'queues', title: 'screen.C-Queues' },
  // 22 Dec 2026 (owner): this week's 5 call picks per agent for the CEO to score.
  { id: 'C-Quality', path: 'quality', title: 'screen.C-Quality' },
  { id: 'C-Audit-Flags', path: 'flags', title: 'screen.C-Audit-Flags' },
  { id: 'C-Privacy', path: 'privacy', title: 'screen.C-Privacy' },
  { id: 'C-HrLetters', path: 'hr-letters', title: 'screen.C-HrLetters' },
  // 18 Dec 2026: WhatsApp quick replies (saved answers above the composer); the CEO and the Manager manage them.
  { id: 'C-QuickReplies', path: 'quick-replies', title: 'screen.C-QuickReplies' },
  { id: 'C-System', path: 'system', title: 'screen.C-System' },
  // 4 Dec 2026: messages the pretend WhatsApp / SMS sender sent (test site only; the API is 404 elsewhere).
  { id: 'C-TestMessages', path: 'test-messages', title: 'screen.C-TestMessages' },
  { id: 'C-Audit', path: 'audit', title: 'screen.C-Audit' },
  { id: 'C-Notifications', path: 'notifications', title: 'screen.C-Notifications' },
  { id: 'CA16-Search', path: 'search', title: 'screen.CA16-Search' },
  // JobSeekers "+ Register job seeker": the one job seeker form (built once in the call agent console).
  { id: 'CA08-Register', path: 'register/job-seeker', title: 'screen.CA08-Register', variants: ["CA08v-Verified", "CA08w-SalaryWarning", "CA08x-Duplicate"] },
  { id: 'CA08c-InProgress', path: 'register/job-seeker/:id', title: 'screen.CA08c-InProgress', variants: ["CA08b-Registered", "CA08f-Active"] },
  { id: 'CA08d-SignedConsent', path: 'register/job-seeker/:id/consent', title: 'screen.CA08d-SignedConsent' },
  { id: 'CA08e-OtherPayer', path: 'register/job-seeker/:id/other-payer', title: 'screen.CA08e-OtherPayer' },
  { id: 'CA09-AddVacancy', path: 'vacancies/new', title: 'screen.CA09-AddVacancy' },
  { id: 'CA13-BusinessLead', path: 'register/business', title: 'screen.CA13-BusinessLead' },
  { id: 'CA13b-BusinessSaved', path: 'register/business/saved', title: 'screen.CA13b-BusinessSaved' },
  { id: 'CA15-RegisterReferral', path: 'register/referral', title: 'screen.CA15-RegisterReferral' },
  { id: 'CA15b-ReferralSaved', path: 'register/referral/saved', title: 'screen.CA15b-ReferralSaved' },
];

export const managerScreens: readonly ScreenDef[] = [
  // 23 Dec 2026 (owner): one page per person and per business with a timeline; every list opens it.
  { id: 'PP-Person', path: 'person/:id', title: 'screen.PP-Person' },
  { id: 'PP-Business', path: 'business-page/:id', title: 'screen.PP-Business' },
  { id: 'PP-Phone', path: 'caller', title: 'screen.PP-Phone' },
  { id: 'MG-Home', path: '', title: 'screen.MG-Home' },
  { id: 'MG-Plan', path: 'plan', title: 'screen.MG-Plan' },
  { id: 'MG-Reports', path: 'reports', title: 'screen.MG-Reports' },
  { id: 'MG-Requests', path: 'requests', title: 'screen.MG-Requests' },
  { id: 'MG-Decided', path: 'requests/decided', title: 'screen.MG-Decided' },
  { id: 'MG-Req-Ravi', path: 'requests/:id', title: 'screen.MG-Req-Ravi', variants: ["MG-Req-Sneha", "MG-Req-Vikram"] },
  { id: 'MG-Leave', path: 'leave', title: 'screen.MG-Leave' },
  { id: 'MG-Teams', path: 'teams', title: 'screen.MG-Teams' },
  { id: 'MG-TL', path: 'teams/:id', title: 'screen.MG-TL' },
  { id: 'MG-Agents', path: 'agents', title: 'screen.MG-Agents' },
  { id: 'C-Queues', path: 'queues', title: 'screen.C-Queues' },
  { id: 'MG-Agent', path: 'agents/:id', title: 'screen.MG-Agent' },
  { id: 'MG-Attendance', path: 'attendance', title: 'screen.MG-Attendance' },
  { id: 'MG-Attendance-Live', path: 'attendance/live', title: 'screen.MG-Attendance-Live' },
  // MG-Attendance "One person's report": the CEO's one-person report (C-Att-Person), scoped to the Manager's teams by the API.
  { id: 'C-Att-Person', path: 'attendance/person/:staffId', title: 'screen.C-Att-Person' },
  { id: 'Staff-Timeline', path: 'attendance/person/:staffId/timeline', title: 'screen.Staff-Timeline' },
  // Agent day (owner, 21 Dec 2026): one agent, one date, the whole footprint. Shared by the CEO, Manager and Team Lead.
  { id: 'Agent-Day', path: 'agent-day', title: 'screen.Agent-Day' },
  { id: 'Agent-Day-One', path: 'agent-day/:staffId', title: 'screen.Agent-Day-One' },
  { id: 'MG-Targets', path: 'targets', title: 'screen.MG-Targets' },
  // 21 Dec 2026 (owner): the call agent scorecard targets, read-only (the CEO's page; only the CEO changes them).
  { id: 'C-ScorecardTargets', path: 'targets/scorecard', title: 'screen.C-ScorecardTargets' },
  { id: 'MG-Pipeline', path: 'pipeline', title: 'screen.MG-Pipeline' },
  // The CEO's pipeline lists and profiles, reused (src/screens/ceo, useRecordsPortal): the API keeps
  // them to the Manager's own reporting tree, masks phone numbers and leaves out every rupee.
  { id: 'JobSeekers', path: 'job-seekers', title: 'screen.JobSeekers' },
  { id: 'C-JobSeeker', path: 'job-seekers/:id', title: 'screen.C-JobSeeker' },
  { id: 'C-Referrals', path: 'referrals', title: 'screen.C-Referrals' },
  { id: 'C-Partner', path: 'referrals/:id', title: 'screen.C-Partner' },
  { id: 'C-Businesses', path: 'businesses', title: 'screen.C-Businesses' },
  { id: 'C-Business', path: 'businesses/:id', title: 'screen.C-Business' },
  { id: 'C-Vacancies', path: 'vacancies', title: 'screen.C-Vacancies' },
  { id: 'C-Vacancy', path: 'vacancies/:id', title: 'screen.C-Vacancy' },
  // Owner, 20 Dec 2026: the Manager gets the "Open now" tab too (GET /call-work/vacancies already keeps it to his tree).
  { id: 'CA-Vacancies', path: 'vacancies/open', title: 'screen.CA-Vacancies' },
  { id: 'CA-Matches', path: 'matches', title: 'screen.CA-Matches' },
  // 21 Dec 2026 (owner): the CEO, Manager and Team Lead register for an agent ("Who will handle this?").
  { id: 'CA08-Register', path: 'register/job-seeker', title: 'screen.CA08-Register', variants: ["CA08v-Verified", "CA08w-SalaryWarning", "CA08x-Duplicate"] },
  { id: 'CA08c-InProgress', path: 'register/job-seeker/:id', title: 'screen.CA08c-InProgress', variants: ["CA08b-Registered", "CA08f-Active"] },
  { id: 'CA08d-SignedConsent', path: 'register/job-seeker/:id/consent', title: 'screen.CA08d-SignedConsent' },
  { id: 'CA08e-OtherPayer', path: 'register/job-seeker/:id/other-payer', title: 'screen.CA08e-OtherPayer' },
  { id: 'CA09-AddVacancy', path: 'vacancies/new', title: 'screen.CA09-AddVacancy' },
  { id: 'CA13-BusinessLead', path: 'register/business', title: 'screen.CA13-BusinessLead' },
  { id: 'CA13b-BusinessSaved', path: 'register/business/saved', title: 'screen.CA13b-BusinessSaved' },
  { id: 'CA15-RegisterReferral', path: 'register/referral', title: 'screen.CA15-RegisterReferral' },
  { id: 'CA15b-ReferralSaved', path: 'register/referral/saved', title: 'screen.CA15b-ReferralSaved' },
  { id: 'C-Interviews', path: 'interviews', title: 'screen.C-Interviews' },
  { id: 'C-Placements', path: 'placements', title: 'screen.C-Placements' },
  { id: 'C-Placement', path: 'placements/:id', title: 'screen.C-Placement' },
  // Customer app (proposal 4.4): app sign-ups as counts (no names, no money).
  { id: 'MG-AppSignups', path: 'app-signups', title: 'screen.MG-AppSignups' },
  // Owner's call, 25 Dec 2026: after a check on a call, join a call record to the app or let a person set a new PIN.
  { id: 'App-SignInHelp', path: 'app-sign-in-help', title: 'screen.App-SignInHelp' },
  { id: 'MG-CallCenter', path: 'call-center', title: 'screen.MG-CallCenter' },
  // 5 Dec (Manager plan M6): the Team Lead's missed-call list, for the Manager's tree, with "Give to".
  { id: 'T-MissedCalls', path: 'call-center/missed-calls', title: 'screen.T-MissedCalls' },
  // WhatsApp inbox for seniors (owner decision 1 Dec): the call agent's CA18 screen, every chat (CEO) or the own tree plus unassigned.
  { id: 'CA18-WhatsApp', path: 'whatsapp', title: 'screen.CA18-WhatsApp' },
  // App chats (owner, 21 Dec 2026; docs/plans/app-chat-2026-12-21.md): chats customers start in the Laboura app, after the bot.
  { id: 'CA21-AppChat', path: 'app-chats', title: 'screen.CA21-AppChat' },
  { id: 'CA19-Call', path: 'call', title: 'screen.CA19-Call' },
  { id: 'MG-FieldOps', path: 'field-ops', title: 'screen.MG-FieldOps' },
  { id: 'MG-Flags', path: 'flags', title: 'screen.MG-Flags' },
  { id: 'MG-Complaints', path: 'complaints', title: 'screen.MG-Complaints' },
  { id: 'CA-Playbook', path: 'playbook', title: 'screen.CA-Playbook' },
  // 21 Dec 2026 (owner): what came of every chat and call (Leads today).
  { id: 'CO-LeadsToday', path: 'leads-today', title: 'screen.CO-LeadsToday' },
  { id: 'IN-FloodBoard', path: 'flood-board', title: 'screen.IN-FloodBoard' },
  // 18 Dec 2026: WhatsApp quick replies, the CEO's screen (built once in screens/ceo/C-QuickReplies).
  { id: 'C-QuickReplies', path: 'quick-replies', title: 'screen.C-QuickReplies' },

  // 9 Dec 2026: the Manager's spot checks of any call in his tree (the Team Lead's T-Quality console on /manager/quality).
  { id: 'MG-Quality', path: 'quality', title: 'screen.MG-Quality' },
  { id: 'T-Checks', path: 'checks', title: 'screen.T-Checks' },
  { id: 'MG-LoginCodes', path: 'login-codes', title: 'screen.MG-LoginCodes' },
  { id: 'MG-Staff', path: 'staff', title: 'screen.MG-Staff' },
  { id: 'MG-Notifications', path: 'notifications', title: 'screen.MG-Notifications' },
  { id: 'CA16-Search', path: 'search', title: 'screen.CA16-Search' },
  // The person's own payslip (CA14g-Payslip, shared): the payslip-ready bell opens it.
  { id: 'CA14g-Payslip', path: 'payslip', title: 'screen.CA14g-Payslip' },
  // Their own attendance (owner decision 12 Nov): the CA14 screens, opened from the header status menu.
  { id: 'CA14b-AttendanceActive', path: 'my-attendance', title: 'screen.CA14b-AttendanceActive', variants: ["CA14-Attendance", "CA14c-OnBreak", "CA14d-DayEnded", "CA14i-Idle"] },
  { id: 'CA14e-MyAttendance', path: 'my-attendance/month', title: 'screen.CA14e-MyAttendance' },
  { id: 'CA14f-RequestLeave', path: 'my-attendance/leave', title: 'screen.CA14f-RequestLeave' },
  { id: 'CA14h-Correction', path: 'my-attendance/correction', title: 'screen.CA14h-Correction' },
];

/** 9 Dec 2026: the Quality Auditor's console. No attendance, no pipeline, no money; recorded calls of one Manager's teams only. */
export const qualityScreens: readonly ScreenDef[] = [
  { id: 'Q-Home', path: '', title: 'screen.Q-Home' },
  { id: 'Q-Queue', path: 'queue', title: 'screen.Q-Queue' },
  { id: 'Q-History', path: 'history', title: 'screen.Q-History' },
];

export const teamLeadScreens: readonly ScreenDef[] = [
  // 23 Dec 2026 (owner): one page per person and per business with a timeline; every list opens it.
  { id: 'PP-Person', path: 'person/:id', title: 'screen.PP-Person' },
  { id: 'PP-Business', path: 'business-page/:id', title: 'screen.PP-Business' },
  { id: 'PP-Phone', path: 'caller', title: 'screen.PP-Phone' },
  // Team Lead redesign (owner, 21 Dec 2026): 9 menu items. Today, Approvals, Team, Coaching (T-Quality), Field,
  // WhatsApp, Call, Records and Day report (T-Reports). Every older address below still opens: it redirects to its
  // new home (`redirectTo`), query string kept, so bookmarks and bell links do not break.
  { id: 'T-Home', path: '', title: 'screen.T-Home' },
  { id: 'T-Approvals', path: 'approvals', title: 'screen.T-Approvals' },
  { id: 'T-Team', path: 'team', title: 'screen.T-Team' },
  { id: 'T-Field', path: 'field', title: 'screen.T-Field' },
  { id: 'T-Records', path: 'records', title: 'screen.T-Records' },
  { id: 'T-Targets', path: 'targets', title: 'screen.T-Targets', redirectTo: { screen: 'T-Team', tab: 'scorecard' } },
  // 21 Dec 2026 (owner): the call agent scorecard targets, read-only (the CEO's page; only the CEO changes them).
  { id: 'C-ScorecardTargets', path: 'targets/scorecard', title: 'screen.C-ScorecardTargets' },
  { id: 'T-Reports', path: 'reports', title: 'screen.T-Reports' },
  { id: 'T-Requests', path: 'requests', title: 'screen.T-Requests', redirectTo: { screen: 'T-Approvals', tab: 'requests' } },
  { id: 'T-Decided', path: 'requests/decided', title: 'screen.T-Decided', redirectTo: { screen: 'T-Approvals', tab: 'decided' } },
  { id: 'T-Req-Sneha', path: 'requests/:id', title: 'screen.T-Req-Sneha' },
  { id: 'T-Leave', path: 'leave', title: 'screen.T-Leave', redirectTo: { screen: 'T-Team', tab: 'attendance' } },
  { id: 'T-Agents', path: 'agents', title: 'screen.T-Agents', redirectTo: { screen: 'T-Team', tab: 'scorecard' } },
  { id: 'T-Agent', path: 'agents/:id', title: 'screen.T-Agent' },
  { id: 'Staff-Timeline', path: 'agents/:staffId/timeline', title: 'screen.Staff-Timeline' },
  // Agent day (owner, 21 Dec 2026): one agent, one date, the whole footprint. Shared by the CEO, Manager and Team Lead.
  { id: 'Agent-Day', path: 'agent-day', title: 'screen.Agent-Day' },
  { id: 'Agent-Day-One', path: 'agent-day/:staffId', title: 'screen.Agent-Day-One' },
  { id: 'T-Attendance', path: 'attendance', title: 'screen.T-Attendance', redirectTo: { screen: 'T-Team', tab: 'attendance' } },
  { id: 'T-Attendance-Live', path: 'attendance/live', title: 'screen.T-Attendance-Live', redirectTo: { screen: 'T-Home' } },
  { id: 'T-Quality', path: 'quality', title: 'screen.T-Quality' },
  // Audit feedback (9 Dec 2026): the Team Lead's OWN audited calls (by the Quality Auditor or his Manager), the agent's screens reused.
  { id: 'CA-MyQuality', path: 'my-quality', title: 'screen.CA-MyQuality' },
  { id: 'CA-QualityReview', path: 'my-quality/:id', title: 'screen.CA-QualityReview' },
  { id: 'T-Verify', path: 'verify', title: 'screen.T-Verify', redirectTo: { screen: 'T-Approvals', tab: 'id-checks' } },
  // 25 Nov (rev 211–212): businesses and vacancies the automatic check sent to the Team Lead.
  { id: 'T-Checks', path: 'checks', title: 'screen.T-Checks', redirectTo: { screen: 'T-Approvals', tab: 'business-checks' } },
  { id: 'T-Visits', path: 'visits', title: 'screen.T-Visits', redirectTo: { screen: 'T-Approvals', tab: 'visit-proof' } },
  { id: 'T-Work', path: 'work', title: 'screen.T-Work', redirectTo: { screen: 'T-Team', tab: 'work' } },
  // Customer app (proposal 4.4): the team's app sign-ups, move one to another agent.
  { id: 'T-AppSignups', path: 'app-signups', title: 'screen.T-AppSignups' },
  // Owner's call, 25 Dec 2026: after a check on a call, join a call record to the app or let a person set a new PIN.
  { id: 'App-SignInHelp', path: 'app-sign-in-help', title: 'screen.App-SignInHelp' },
  // 21 Nov fixes: the team's missed calls (and nobody's), with how long each has waited, give to an agent.
  { id: 'T-MissedCalls', path: 'missed-calls', title: 'screen.T-MissedCalls' },
  // WhatsApp inbox for seniors (owner decision 1 Dec): the call agent's CA18 screen, every chat (CEO) or the own tree plus unassigned.
  { id: 'CA18-WhatsApp', path: 'whatsapp', title: 'screen.CA18-WhatsApp' },
  // App chats (owner, 21 Dec 2026; docs/plans/app-chat-2026-12-21.md): chats customers start in the Laboura app, after the bot.
  { id: 'CA21-AppChat', path: 'app-chats', title: 'screen.CA21-AppChat' },
  { id: 'CA19-Call', path: 'call', title: 'screen.CA19-Call' },
  // The CEO's pipeline lists and profiles, reused (src/screens/ceo, useRecordsPortal; rev 194): the API keeps
  // them to "My team" or "Not assigned" (unowned in his city), masks phone numbers and leaves out every rupee.
  // 21 Dec 2026 (owner): the CEO, Manager and Team Lead register for an agent ("Who will handle this?").
  { id: 'CA08-Register', path: 'register/job-seeker', title: 'screen.CA08-Register', variants: ["CA08v-Verified", "CA08w-SalaryWarning", "CA08x-Duplicate"] },
  { id: 'CA08c-InProgress', path: 'register/job-seeker/:id', title: 'screen.CA08c-InProgress', variants: ["CA08b-Registered", "CA08f-Active"] },
  { id: 'CA08d-SignedConsent', path: 'register/job-seeker/:id/consent', title: 'screen.CA08d-SignedConsent' },
  { id: 'CA08e-OtherPayer', path: 'register/job-seeker/:id/other-payer', title: 'screen.CA08e-OtherPayer' },
  { id: 'CA09-AddVacancy', path: 'vacancies/new', title: 'screen.CA09-AddVacancy' },
  { id: 'CA13-BusinessLead', path: 'register/business', title: 'screen.CA13-BusinessLead' },
  { id: 'CA13b-BusinessSaved', path: 'register/business/saved', title: 'screen.CA13b-BusinessSaved' },
  { id: 'CA15-RegisterReferral', path: 'register/referral', title: 'screen.CA15-RegisterReferral' },
  { id: 'CA15b-ReferralSaved', path: 'register/referral/saved', title: 'screen.CA15b-ReferralSaved' },
  { id: 'JobSeekers', path: 'job-seekers', title: 'screen.JobSeekers' },
  { id: 'C-JobSeeker', path: 'job-seekers/:id', title: 'screen.C-JobSeeker' },
  { id: 'C-Referrals', path: 'referrals', title: 'screen.C-Referrals' },
  { id: 'C-Partner', path: 'referrals/:id', title: 'screen.C-Partner' },
  { id: 'C-Businesses', path: 'businesses', title: 'screen.C-Businesses' },
  { id: 'C-Business', path: 'businesses/:id', title: 'screen.C-Business' },
  { id: 'C-Vacancies', path: 'vacancies', title: 'screen.C-Vacancies' },
  { id: 'C-Vacancy', path: 'vacancies/:id', title: 'screen.C-Vacancy' },
  // 18 Dec 2026 (owner): the call agents' Vacancies list (open, places left, newest first), scoped by the server.
  { id: 'CA-Vacancies', path: 'vacancies/open', title: 'screen.CA-Vacancies' },
  // 19 Dec 2026 (owner): who fits which vacancy, every saved job seeker and vacancy, one tab with two views.
  { id: 'CA-Matches', path: 'matches', title: 'screen.CA-Matches' },
  { id: 'C-Interviews', path: 'interviews', title: 'screen.C-Interviews' },
  { id: 'C-Placements', path: 'placements', title: 'screen.C-Placements' },
  { id: 'C-Placement', path: 'placements/:id', title: 'screen.C-Placement' },
  { id: 'T-LoginCodes', path: 'login-codes', title: 'screen.T-LoginCodes', redirectTo: { screen: 'T-Approvals', tab: 'login' } },
  { id: 'T-Flags', path: 'flags', title: 'screen.T-Flags', redirectTo: { screen: 'T-Approvals', tab: 'flags' } },
  { id: 'T-Complaints', path: 'complaints', title: 'screen.T-Complaints', redirectTo: { screen: 'T-Approvals', tab: 'flags' } },
  { id: 'CA-Playbook', path: 'playbook', title: 'screen.CA-Playbook' },
  // 21 Dec 2026 (owner): what came of every chat and call (Leads today).
  { id: 'CO-LeadsToday', path: 'leads-today', title: 'screen.CO-LeadsToday', redirectTo: { screen: 'T-Reports', tab: 'leads' } },
  { id: 'IN-FloodBoard', path: 'flood-board', title: 'screen.IN-FloodBoard' },

  { id: 'T-Notifications', path: 'notifications', title: 'screen.T-Notifications' },
  { id: 'CA16-Search', path: 'search', title: 'screen.CA16-Search' },
  // The person's own payslip (CA14g-Payslip, shared): the payslip-ready bell opens it.
  { id: 'CA14g-Payslip', path: 'payslip', title: 'screen.CA14g-Payslip' },
  // Their own attendance (owner decision 12 Nov): the CA14 screens, opened from the header status menu.
  { id: 'CA14b-AttendanceActive', path: 'my-attendance', title: 'screen.CA14b-AttendanceActive', variants: ["CA14-Attendance", "CA14c-OnBreak", "CA14d-DayEnded", "CA14i-Idle"] },
  { id: 'CA14e-MyAttendance', path: 'my-attendance/month', title: 'screen.CA14e-MyAttendance' },
  { id: 'CA14f-RequestLeave', path: 'my-attendance/leave', title: 'screen.CA14f-RequestLeave' },
  { id: 'CA14h-Correction', path: 'my-attendance/correction', title: 'screen.CA14h-Correction' },
];

/** The HR console (HR wave 1c). Staff records only: nothing about customers or money lives here. */
export const hrScreens: readonly ScreenDef[] = [
  { id: 'HR-Home', path: '', title: 'screen.HR-Home' },
  { id: 'HR-People', path: 'people', title: 'screen.HR-People' },
  { id: 'HR-Training', path: 'training', title: 'screen.HR-Training' },
  { id: 'HR-Certification', path: 'training/week1/:id', title: 'screen.HR-Certification' },
  { id: 'HR-Onboarding', path: 'onboarding', title: 'screen.HR-Onboarding' },
  { id: 'HR-Complaints', path: 'complaints', title: 'screen.HR-Complaints' },
  { id: 'HR-Exits', path: 'exits', title: 'screen.HR-Exits' },
  { id: 'HR-Person', path: 'people/:id', title: 'screen.HR-Person' },
  { id: 'HR-Letters', path: 'letters', title: 'screen.HR-Letters' },
  { id: 'HR-Policies', path: 'policies', title: 'screen.HR-Policies' },
  { id: 'HR-Probation', path: 'probation', title: 'screen.HR-Probation' },
  { id: 'HR-Reviews', path: 'reviews', title: 'screen.HR-Reviews' },
  { id: 'HR-Performance', path: 'performance/:id', title: 'screen.HR-Performance' },
  { id: 'HR-Reports', path: 'reports', title: 'screen.HR-Reports' },
  { id: 'HR-Discipline', path: 'discipline', title: 'screen.HR-Discipline' },
  { id: 'HR-Grievances', path: 'grievances', title: 'screen.HR-Grievances' },
  { id: 'HR-Openings', path: 'openings', title: 'screen.HR-Openings' },
  { id: 'HR-Candidates', path: 'candidates', title: 'screen.HR-Candidates' },
  { id: 'HR-Candidate', path: 'candidates/:id', title: 'screen.HR-Candidate' },
  { id: 'HR-Joiners', path: 'joiners', title: 'screen.HR-Joiners' },
];

export const financeScreens: readonly ScreenDef[] = [
  { id: 'FN-Home', path: '', title: 'screen.FN-Home' },
  { id: 'FN-Reports', path: 'reports', title: 'screen.FN-Reports' },
  { id: 'FN-MoneyIn', path: 'money-in', title: 'screen.FN-MoneyIn' },
  { id: 'FN-Match', path: 'money-in/match', title: 'screen.FN-Match' },
  { id: 'FN-Invoices', path: 'invoices', title: 'screen.FN-Invoices' },
  { id: 'FN-CreditNotes', path: 'invoices/credit-notes', title: 'screen.FN-CreditNotes' },
  { id: 'FN-Complaints', path: 'complaints', title: 'screen.FN-Complaints' },
  { id: 'FN-Refunds', path: 'refunds', title: 'screen.FN-Refunds' },
  { id: 'FN-Refund', path: 'refunds/:id', title: 'screen.FN-Refund' },
  { id: 'FN-Payouts', path: 'payouts', title: 'screen.FN-Payouts' },
  { id: 'FN-Expenses', path: 'expenses', title: 'screen.FN-Expenses' },
  { id: 'FN-Salaries', path: 'salaries', title: 'screen.FN-Salaries' },
  { id: 'FN-Settlements', path: 'settlements', title: 'screen.FN-Settlements' },
  { id: 'FN-Bank', path: 'bank', title: 'screen.FN-Bank' },
  { id: 'FN-Tax', path: 'tax', title: 'screen.FN-Tax' },
  { id: 'FN-Limits', path: 'limits', title: 'screen.FN-Limits' },
  { id: 'FN-Review', path: 'review', title: 'screen.FN-Review' },
  { id: 'FN-Notifications', path: 'notifications', title: 'screen.FN-Notifications' },
  { id: 'CA16-Search', path: 'search', title: 'screen.CA16-Search' },
  // The person's own payslip (CA14g-Payslip, shared): the payslip-ready bell opens it.
  { id: 'CA14g-Payslip', path: 'payslip', title: 'screen.CA14g-Payslip' },
  // Their own attendance (owner decision 12 Nov): the CA14 screens, opened from the header status menu.
  { id: 'CA14b-AttendanceActive', path: 'my-attendance', title: 'screen.CA14b-AttendanceActive', variants: ["CA14-Attendance", "CA14c-OnBreak", "CA14d-DayEnded", "CA14i-Idle"] },
  { id: 'CA14e-MyAttendance', path: 'my-attendance/month', title: 'screen.CA14e-MyAttendance' },
  { id: 'CA14f-RequestLeave', path: 'my-attendance/leave', title: 'screen.CA14f-RequestLeave' },
  { id: 'CA14h-Correction', path: 'my-attendance/correction', title: 'screen.CA14h-Correction' },
];

export const callAgentScreens: readonly ScreenDef[] = [
  // 23 Dec 2026 (owner): one page per person and per business with a timeline; every list opens it.
  { id: 'PP-Person', path: 'person/:id', title: 'screen.PP-Person' },
  { id: 'PP-Business', path: 'business-page/:id', title: 'screen.PP-Business' },
  { id: 'PP-Phone', path: 'caller', title: 'screen.PP-Phone' },
  { id: 'CA03-Home', path: '', title: 'screen.CA03-Home', variants: ["CallAgentConsole"] },
  { id: 'CA10-FollowUps', path: 'follow-ups', title: 'screen.CA10-FollowUps' },
  // 22 Dec 2026 (owner): people a chat handler asked the call team to ring ("Ask call team to ring").
  { id: 'CA-CallRequests', path: 'call-requests', title: 'screen.CA-CallRequests' },
  { id: 'CA-Complaints', path: 'complaints', title: 'screen.CA-Complaints' },
  { id: 'CA-Playbook', path: 'playbook', title: 'screen.CA-Playbook' },
  // 21 Dec 2026 (owner): what came of every chat and call (Leads today).
  { id: 'CO-LeadsToday', path: 'leads-today', title: 'screen.CO-LeadsToday' },
  { id: 'CA10b-FollowUpAnswer', path: 'follow-ups/:id', title: 'screen.CA10b-FollowUpAnswer' },
  { id: 'CA11-Targets', path: 'targets', title: 'screen.CA11-Targets' },
  { id: 'CA14b-AttendanceActive', path: 'attendance', title: 'screen.CA14b-AttendanceActive', variants: ["CA14-Attendance", "CA14c-OnBreak", "CA14d-DayEnded", "CA14i-Idle"] },
  { id: 'CA14e-MyAttendance', path: 'attendance/history', title: 'screen.CA14e-MyAttendance' },
  { id: 'CA14f-RequestLeave', path: 'attendance/leave', title: 'screen.CA14f-RequestLeave' },
  { id: 'CA14g-Payslip', path: 'attendance/payslip', title: 'screen.CA14g-Payslip' },
  { id: 'CA14h-Correction', path: 'attendance/correction', title: 'screen.CA14h-Correction' },
  { id: 'CA16-Search', path: 'search', title: 'screen.CA16-Search' },
  { id: 'CA04-Profile', path: 'people/:id', title: 'screen.CA04-Profile', variants: ["CA04b-FollowUpProfile"] },
  { id: 'CA05-OnCall', path: 'calls/:id', title: 'screen.CA05-OnCall' },
  { id: 'CA05n-NoAnswer', path: 'calls/:id/no-answer', title: 'screen.CA05n-NoAnswer' },
  { id: 'CA17-IncomingCall', path: 'incoming', title: 'screen.CA17-IncomingCall' },
  { id: 'CA17b-UnknownCaller', path: 'incoming/unknown', title: 'screen.CA17b-UnknownCaller' },
  { id: 'CA06-BookInterview', path: 'interviews/book', title: 'screen.CA06-BookInterview' },
  { id: 'CA06b-OfferSent', path: 'interviews/sent', title: 'screen.CA06b-OfferSent' },
  { id: 'CA08-Register', path: 'register/job-seeker', title: 'screen.CA08-Register', variants: ["CA08v-Verified", "CA08w-SalaryWarning", "CA08x-Duplicate"] },
  { id: 'CA08c-InProgress', path: 'register/job-seeker/:id', title: 'screen.CA08c-InProgress', variants: ["CA08b-Registered", "CA08f-Active"] },
  { id: 'CA08d-SignedConsent', path: 'register/job-seeker/:id/consent', title: 'screen.CA08d-SignedConsent' },
  { id: 'CA08e-OtherPayer', path: 'register/job-seeker/:id/other-payer', title: 'screen.CA08e-OtherPayer' },
  { id: 'CA09-AddVacancy', path: 'vacancies/new', title: 'screen.CA09-AddVacancy' },
  // No design file: the Vacancies tab (owner, 18 Dec 2026): open vacancies with a place left, newest first.
  { id: 'CA-Vacancies', path: 'vacancies', title: 'screen.CA-Vacancies' },
  { id: 'CA-Matches', path: 'matches', title: 'screen.CA-Matches' },
  { id: 'CA12-Withdraw', path: 'consent/withdraw', title: 'screen.CA12-Withdraw' },
  { id: 'CA13-BusinessLead', path: 'register/business', title: 'screen.CA13-BusinessLead' },
  { id: 'CA13b-BusinessSaved', path: 'register/business/saved', title: 'screen.CA13b-BusinessSaved' },
  { id: 'CA15-RegisterReferral', path: 'register/referral', title: 'screen.CA15-RegisterReferral' },
  { id: 'CA15b-ReferralSaved', path: 'register/referral/saved', title: 'screen.CA15b-ReferralSaved' },
  // No design file: the WhatsApp tab (Master Guide rev 202, 21 Nov).
  { id: 'CA18-WhatsApp', path: 'whatsapp', title: 'screen.CA18-WhatsApp' },
  // App chats (owner, 21 Dec 2026; docs/plans/app-chat-2026-12-21.md): chats customers start in the Laboura app, after the bot.
  { id: 'CA21-AppChat', path: 'app-chats', title: 'screen.CA21-AppChat' },
  { id: 'CA19-Call', path: 'call', title: 'screen.CA19-Call' },
  // No design file: the console lists (Master Guide rev 210, "Call agent console lists, decided 23 Nov").
  // Tapping a row opens CA04-Profile (people/:id), which serves job seekers, businesses and partners.
  { id: 'CA-MyJobSeekers', path: 'my/job-seekers', title: 'screen.CA-MyJobSeekers' },
  { id: 'CA-MyBusinesses', path: 'my/businesses', title: 'screen.CA-MyBusinesses' },
  { id: 'CA-MyPartners', path: 'my/referral-partners', title: 'screen.CA-MyPartners' },
  // No design file: the matchmaker console (owner decision 12 Dec 2026): interviews today, results waiting, fees unpaid.
  { id: 'CA20-Matchmaker', path: 'matchmaker', title: 'screen.CA20-Matchmaker' },
  // No design file: "My quality", the reviews of the agent's own calls (audit feedback to agents, 9 Dec 2026).
  { id: 'CA-MyQuality', path: 'quality', title: 'screen.CA-MyQuality' },
  { id: 'CA-QualityReview', path: 'quality/:id', title: 'screen.CA-QualityReview' },
];

export const publicScreens: readonly ScreenDef[] = [
  { id: 'P00-Open', path: 'register/:token', title: 'screen.P00-Open', variants: ["P02r-Resume"] },
  { id: 'P01-Consent', path: 'register/:token/consent', title: 'screen.P01-Consent' },
  { id: 'P01c-Selfie', path: 'register/:token/selfie', title: 'screen.P01c-Selfie' },
  { id: 'P01d-IDCheck', path: 'register/:token/id-check', title: 'screen.P01d-IDCheck' },
  { id: 'P02-Payment', path: 'register/:token/payment', title: 'screen.P02-Payment' },
  { id: 'P02b-Paid', path: 'register/:token/paid', title: 'screen.P02b-Paid' },
  // No design file: "We've updated our terms" (legal documents v1.1, rev 176).
  { id: 'P-Reconsent', path: 'register/:token/updated-terms', title: 'screen.P-Reconsent' },
  { id: 'P02s-OtherPayer', path: 'pay/:token', title: 'screen.P02s-OtherPayer' },
  { id: 'P03-OfferReply', path: 'offer/:token', title: 'screen.P03-OfferReply', variants: ["P03b-OfferYes"] },
  { id: 'P04-Agreement', path: 'agreement/:token', title: 'screen.P04-Agreement', variants: ["P04b-Signed"] },
  { id: 'P05-InterviewResult', path: 'interview-result/:token', title: 'screen.P05-InterviewResult' },
  { id: 'P05b-PayFee', path: 'fee/:token', title: 'screen.P05b-PayFee' },
  { id: 'P06-DidTheyOffer', path: 'did-they-offer/:token', title: 'screen.P06-DidTheyOffer' },
  // No design file: the owner confirms a vacancy from the SMS link (rev 192 fix S3; built like P04).
  // Keep in step with PUBLIC_PAGE_PATHS.vacancyConfirm in src/common/public-pages.ts.
  { id: 'P07-VacancyConfirm', path: 'vacancy-confirm/:token', title: 'screen.P07-VacancyConfirm' },
  // No design file: the payout-details link (UPI or bank) for refunds and rewards (3 Dec 2026).
  // Keep in step with PUBLIC_PAGE_PATHS.payoutDetails in src/common/public-pages.ts.
  { id: 'P08-Payout', path: 'payout/:token', title: 'screen.P08-Payout' },
  // No design file: the referral partner terms, linked from the partner's registration link.
  { id: 'P-ReferralTerms', path: 'referral-terms', title: 'screen.P-ReferralTerms' },
  // No design file: the referral partner's one link that resumes (mirrors P00 → P02b).
  // Keep in step with PUBLIC_PAGE_PATHS.referralRegistration in src/common/public-pages.ts.
  { id: 'P-PartnerOpen', path: 'partner/:token', title: 'screen.P-PartnerOpen' },
  { id: 'P-PartnerTerms', path: 'partner/:token/terms', title: 'screen.P-PartnerTerms' },
  { id: 'P-PartnerSelfie', path: 'partner/:token/selfie', title: 'screen.P-PartnerSelfie' },
  { id: 'P-PartnerIDCheck', path: 'partner/:token/id-check', title: 'screen.P-PartnerIDCheck' },
  { id: 'P-PartnerUPI', path: 'partner/:token/upi', title: 'screen.P-PartnerUPI' },
  { id: 'P-PartnerDone', path: 'partner/:token/done', title: 'screen.P-PartnerDone' },
  { id: 'P-PartnerReconsent', path: 'partner/:token/updated-terms', title: 'screen.P-PartnerReconsent' },
  // No design file: a referral partner's personal share link (rev 202). Keep in step with shareLinkPath() in src/modules/referral/referral-share-link.ts.
  { id: 'P-ReferralLink', path: 'ref/:slug', title: 'screen.P-ReferralLink' },
];

