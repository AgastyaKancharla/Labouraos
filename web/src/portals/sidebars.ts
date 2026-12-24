import type { SidebarConfig } from './types';

/* Sidebars copied from the approved designs: CEO = Main.dc.html, Manager = MG-Home,
   Team Lead = T-Home, Finance = FN-Home. Order, sections, icons and badge colours match. */

export const ceoSidebar: SidebarConfig = {
  subtitle: "subtitle.ceo",
  sections: [
    {
      label: 'navSection.overview',
      items: [
        { screen: 'Main', label: 'nav.commandCenter', icon: 'commandCenter' },
        // 18 Dec 2026 (owner: "which agent is doing what … I was not able to find where"): the live board, by name.
        { screen: 'C-Att-Live', label: 'nav.whoIsDoingWhat', icon: 'attendance' },
        // Agent day (owner, 21 Dec 2026): pick an agent and a date, see everything he did.
        { screen: 'Agent-Day', label: 'nav.agentDay', icon: 'jobSeekers' },
        { screen: 'C-Reports', label: 'nav.reports', icon: 'reports' },
      ],
    },
    {
      label: 'navSection.pipeline',
      items: [
        { screen: 'JobSeekers', label: 'nav.jobSeekers', icon: 'jobSeekers' },
        { screen: 'C-Referrals', label: 'nav.referrals', icon: 'referrals' },
        { screen: 'C-Businesses', label: 'nav.businesses', icon: 'businesses' },
        { screen: 'C-AppSignups', label: 'nav.appSignups', icon: 'pipeline' },
        // Owner, 20 Dec 2026: one "Vacancies" item; the page has two tabs, Open now and All vacancies.
        { screen: 'CA-Vacancies', label: 'nav.vacancies', icon: 'vacancies', alsoActiveFor: ['C-Vacancies'] },
        { screen: 'CA-Matches', label: 'screen.CA-Matches', icon: 'pipeline' },
        { screen: 'C-Interviews', label: 'nav.interviews', icon: 'interviews', badge: { tone: 'cyan', source: 'interviews-today' } },
        { screen: 'C-Placements', label: 'nav.placements', icon: 'placements' },
      ],
    },
    {
      label: 'navSection.money',
      items: [
        { screen: 'C-Payments', label: 'nav.payments', icon: 'payments' },
        { screen: 'C-Refunds', label: 'nav.refundApprovals', icon: 'refundApprovals', badge: { tone: 'tomato', source: 'refunds-due' } },
        { screen: 'C-Expenses', label: 'nav.expenses', icon: 'expenses' },
        { screen: 'C-Team-Settlements', label: 'nav.settlements', icon: 'salaries' },
        { screen: 'FN-Review', label: 'nav.monthEndReview', icon: 'monthEndReview' },
        { screen: 'C-Pricing', label: 'nav.pricingAndPolicy', icon: 'pricingAndPolicy' },
      ],
    },
    {
      label: 'navSection.operations',
      items: [
        { screen: 'C-CallCenter', label: 'nav.callCenter', icon: 'callCenter', badge: { tone: 'gold', source: 'callbacks-waiting' } },
        { screen: 'CA18-WhatsApp', label: 'screen.CA18-WhatsApp', icon: 'chat', badge: { tone: 'tomato', source: 'whatsapp-waiting' } },
        { screen: 'CA21-AppChat', label: 'screen.CA21-AppChat', icon: 'chat', badge: { tone: 'tomato', source: 'app-chat-unread' } },
        { screen: 'CA19-Call', label: 'nav.call', icon: 'callCenter' },
        { screen: 'C-FieldOps', label: 'nav.fieldOps', icon: 'fieldOps' },
        { screen: 'C-Team-Attendance', label: 'nav.attendance', icon: 'attendance' },
        { screen: 'C-Team-Targets', label: 'nav.targets', icon: 'targets' },
        // 22 Dec 2026 (owner): this week's 5 call picks per agent to listen to and score.
        { screen: 'C-Quality', label: 'nav.ceoQuality', icon: 'listenToCalls' },
      ],
    },
    {
      label: 'navSection.admin',
      items: [
        { screen: 'C-Team', label: 'nav.teamAndAccess', icon: 'teamAndAccess' },
        { screen: 'C-HrOpenings', label: 'nav.cHrOpenings', icon: 'vacancies' },
        { screen: 'C-HrJoiners', label: 'nav.cHrJoiners', icon: 'teamAndAccess' },
        { screen: 'C-HrInsurance', label: 'nav.cHrInsurance', icon: 'teamAndAccess' },
        { screen: 'C-LoginCodes', label: 'nav.loginCodes', icon: 'loginCodes', badge: { tone: 'gold', source: 'login-codes' } },
        { screen: 'C-Queues', label: 'nav.queues', icon: 'callCenter' },
        { screen: 'C-CallAgents', label: 'nav.callingAgents', icon: 'callCenter' },
        { screen: 'C-Audit-Flags', label: 'nav.flags', icon: 'flags', badge: { tone: 'tomato', source: 'review-flags' } },
        { screen: 'C-Complaints', label: 'nav.complaints', icon: 'flags' },
        { screen: 'CA-Playbook', label: 'nav.playbook', icon: 'workList' },
        { screen: 'CO-LeadsToday', label: 'screen.CO-LeadsToday', icon: 'targets' },
        { screen: 'IN-FloodBoard', label: 'screen.IN-FloodBoard', icon: 'callCenter' },
        { screen: 'C-QuickReplies', label: 'nav.quickReplies', icon: 'chat' },
        { screen: 'C-Privacy', label: 'nav.consentAndPrivacy', icon: 'consentAndPrivacy' },
        { screen: 'C-HrLetters', label: 'nav.hrLetters', icon: 'reports' },
        { screen: 'C-System', label: 'nav.systemHealth', icon: 'systemHealth' },
        // Test site only: hidden unless GET /ceo/test-messages/status says test mode is on.
        { screen: 'C-TestMessages', label: 'nav.testMessages', icon: 'chat', testOnly: true },
        { screen: 'C-Audit', label: 'nav.auditLog', icon: 'auditLog' },
      ],
    },
  ],
};

/** 9 Dec 2026: the Quality Auditor's sidebar: his queue, his board and his own audits. Nothing else is open to him. */
export const qualitySidebar: SidebarConfig = {
  subtitle: 'subtitle.qualityAuditor',
  sections: [
    {
      label: 'navSection.quality',
      items: [
        { screen: 'Q-Home', label: 'screen.Q-Home', icon: 'listenToCalls', badge: { tone: 'gold', source: 'calls-to-review' } },
        { screen: 'Q-Queue', label: 'nav.auditQueue', icon: 'workList' },
        { screen: 'Q-History', label: 'nav.myAudits', icon: 'reports' },
      ],
    },
  ],
};

export const managerSidebar: SidebarConfig = {
  subtitle: "subtitle.manager",
  sections: [
    {
      label: 'navSection.overview',
      items: [
        { screen: 'MG-Home', label: 'nav.commandCenter', icon: 'commandCenter' },
        { screen: 'MG-Plan', label: 'nav.planVsActual', icon: 'planVsActual' },
        { screen: 'MG-Reports', label: 'nav.reports', icon: 'reports' },
      ],
    },
    {
      label: 'navSection.requests',
      items: [
        { screen: 'MG-Requests', label: 'nav.requests', icon: 'requests', badge: { tone: 'tomato', source: 'requests-open' } },
        { screen: 'MG-Leave', label: 'nav.leave', icon: 'leave' },
      ],
    },
    {
      label: 'navSection.people',
      items: [
        { screen: 'MG-Teams', label: 'nav.teams', icon: 'teamAndAccess' },
        { screen: 'MG-Agents', label: 'nav.agents', icon: 'jobSeekers' },
        { screen: 'C-Queues', label: 'nav.queues', icon: 'callCenter' },
        { screen: 'Agent-Day', label: 'nav.agentDay', icon: 'attendance' },
        { screen: 'MG-Attendance', label: 'nav.attendance', icon: 'attendance' },
        { screen: 'MG-Targets', label: 'nav.targets', icon: 'targets' },
      ],
    },
    {
      // The CEO's pipeline lists and profiles, for the Manager's own tree with no money (testing fixes, 16 Nov).
      label: 'navSection.pipeline',
      items: [
        { screen: 'JobSeekers', label: 'nav.jobSeekers', icon: 'jobSeekers' },
        { screen: 'C-Referrals', label: 'nav.referrals', icon: 'referrals' },
        { screen: 'C-Businesses', label: 'nav.businesses', icon: 'businesses' },
        { screen: 'CA-Vacancies', label: 'nav.vacancies', icon: 'vacancies', alsoActiveFor: ['C-Vacancies'] },
        { screen: 'CA-Matches', label: 'screen.CA-Matches', icon: 'pipeline' },
        { screen: 'C-Interviews', label: 'nav.interviews', icon: 'interviews' },
        { screen: 'C-Placements', label: 'nav.placements', icon: 'placements' },
      ],
    },
    {
      label: 'navSection.work',
      items: [
        { screen: 'MG-Pipeline', label: 'nav.pipeline', icon: 'pipeline' },
        { screen: 'MG-AppSignups', label: 'nav.appSignups', icon: 'pipeline' },
        { screen: 'MG-CallCenter', label: 'nav.callCenter', icon: 'callCenter', badge: { tone: 'gold', source: 'callbacks-waiting' } },
        { screen: 'CA19-Call', label: 'nav.call', icon: 'callCenter' },
        { screen: 'CA18-WhatsApp', label: 'screen.CA18-WhatsApp', icon: 'chat', badge: { tone: 'tomato', source: 'whatsapp-waiting' } },
        { screen: 'CA21-AppChat', label: 'screen.CA21-AppChat', icon: 'chat', badge: { tone: 'tomato', source: 'app-chat-unread' } },
        { screen: 'MG-FieldOps', label: 'nav.fieldOps', icon: 'fieldOps' },
      ],
    },
    {
      label: 'navSection.admin',
      items: [
        { screen: 'MG-Flags', label: 'nav.flags', icon: 'flags', badge: { tone: 'tomato', source: 'review-flags' } },
        { screen: 'MG-Complaints', label: 'nav.complaints', icon: 'flags' },
        { screen: 'CA-Playbook', label: 'nav.playbook', icon: 'workList' },
        { screen: 'CO-LeadsToday', label: 'screen.CO-LeadsToday', icon: 'targets' },
        { screen: 'IN-FloodBoard', label: 'screen.IN-FloodBoard', icon: 'callCenter' },
        { screen: 'C-QuickReplies', label: 'nav.quickReplies', icon: 'chat' },
        { screen: 'MG-Quality', label: 'nav.listenToCalls', icon: 'listenToCalls', badge: { tone: 'gold', source: 'calls-to-review' } },
        { screen: 'T-Checks', label: 'nav.businessChecks', icon: 'businesses' },
        { screen: 'MG-LoginCodes', label: 'nav.loginCodes', icon: 'loginCodes', badge: { tone: 'gold', source: 'login-codes' } },
        { screen: 'MG-Staff', label: 'nav.staffAndAccess', icon: 'teamAndAccess' },
      ],
    },
  ],
};

/**
 * Team Lead redesign (owner, 21 Dec 2026): 9 items instead of 27. What a Team Lead does all day comes first:
 * Today (act now, the floor, the week), Approvals (everything waiting for a decision), Team (scorecards, attendance).
 * On a phone the bottom bar carries Today, Approvals, Team and WhatsApp; "More" opens this menu.
 */
export const teamLeadSidebar: SidebarConfig = {
  subtitle: "subtitle.teamLead",
  sections: [
    {
      label: 'navSection.myDay',
      items: [
        { screen: 'T-Home', label: 'nav.today', icon: 'commandCenter' },
        { screen: 'T-Approvals', label: 'nav.approvals', icon: 'requests', badge: { tone: 'tomato', source: 'tl-approvals', hint: 'waiting for you' }, alsoActiveFor: ['T-Req-Sneha'] },
        { screen: 'T-Team', label: 'nav.team', icon: 'teamAndAccess', alsoActiveFor: ['T-Agent', 'Staff-Timeline', 'C-ScorecardTargets'] },
        { screen: 'T-Quality', label: 'nav.coaching', icon: 'listenToCalls', badge: { tone: 'gold', source: 'calls-to-review', hint: 'call audits left this week' } },
        { screen: 'T-Field', label: 'nav.field', icon: 'fieldOps' },
      ],
    },
    {
      label: 'navSection.talk',
      items: [
        { screen: 'CA18-WhatsApp', label: 'screen.CA18-WhatsApp', icon: 'chat', badge: { tone: 'tomato', source: 'whatsapp-waiting' } },
        { screen: 'CA21-AppChat', label: 'screen.CA21-AppChat', icon: 'chat', badge: { tone: 'tomato', source: 'app-chat-unread' } },
        { screen: 'CA19-Call', label: 'nav.call', icon: 'callCenter' },
      ],
    },
    {
      label: 'navSection.records',
      items: [
        // One item for the team's record lists (job seekers, businesses, referrals, vacancies, matches, interviews, placements, app sign-ups).
        {
          screen: 'T-Records',
          label: 'nav.records',
          icon: 'pipeline',
          alsoActiveFor: ['JobSeekers', 'C-JobSeeker', 'C-Businesses', 'C-Business', 'C-Referrals', 'C-Partner', 'C-Vacancies', 'C-Vacancy', 'CA-Vacancies', 'CA-Matches', 'C-Interviews', 'C-Placements', 'C-Placement', 'T-AppSignups', 'T-MissedCalls'],
        },
        { screen: 'T-Reports', label: 'nav.dayReport', icon: 'reports' },
      ],
    },
  ],
  personal: [
    { screen: 'CA-MyQuality', label: 'screen.CA-MyQuality' },
    { screen: 'CA-Playbook', label: 'nav.playbook' },
    { screen: 'CA14b-AttendanceActive', label: 'nav.myAttendance' },
    { screen: 'CA14g-Payslip', label: 'nav.myPayslip' },
  ],
  bottomBar: [
    { screen: 'T-Home', label: 'nav.today', icon: 'commandCenter' },
    { screen: 'T-Approvals', label: 'nav.approvals', icon: 'requests', badge: 'tl-approvals' },
    { screen: 'T-Team', label: 'nav.team', icon: 'teamAndAccess' },
    { screen: 'CA18-WhatsApp', label: 'nav.whatsappShort', icon: 'chat', badge: 'whatsapp-waiting' },
  ],
};

/**
 * The call agent console (Master Guide rev 206, decided 22 Nov): the links that
 * were in its top bar — Home, My follow-ups, WhatsApp, My targets, Attendance —
 * in a left sidebar like the Team Lead, Manager and CEO portals.
 */
export const callAgentSidebar: SidebarConfig = {
  subtitle: 'subtitle.callAgent',
  sections: [
    {
      label: 'navSection.work',
      items: [
        { screen: 'CA03-Home', label: 'screen.CA03-Home', icon: 'commandCenter' },
        // Call agent console lists (rev 210, 23 Nov): the people he registered or is given.
        { screen: 'CA-MyJobSeekers', label: 'screen.CA-MyJobSeekers', icon: 'jobSeekers' },
        { screen: 'CA-MyBusinesses', label: 'screen.CA-MyBusinesses', icon: 'businesses' },
        { screen: 'CA-MyPartners', label: 'screen.CA-MyPartners', icon: 'referrals' },
        // 18 Dec 2026 (owner): every open vacancy with a place left, so an agent can close a job seeker in one call.
        { screen: 'CA-Vacancies', label: 'screen.CA-Vacancies', icon: 'vacancies' },
        // 19 Dec 2026 (owner): who fits which vacancy, with what is still needed on each side.
        { screen: 'CA-Matches', label: 'screen.CA-Matches', icon: 'pipeline' },
        // 12 Dec 2026: the matchmaker's lists. Shown only on the matchmaker lane (the server refuses the supply lane, 403).
        { screen: 'CA20-Matchmaker', label: 'screen.CA20-Matchmaker', icon: 'interviews', onlyForLane: 'matchmaker' },
        { screen: 'CA10-FollowUps', label: 'screen.CA10-FollowUps', icon: 'workList' },
        // 22 Dec 2026 (owner): people a chat handler asked the call team to ring.
        { screen: 'CA-CallRequests', label: 'screen.CA-CallRequests', icon: 'callCenter' },
        { screen: 'CA-Complaints', label: 'nav.complaints', icon: 'flags' },
        { screen: 'CA-Playbook', label: 'nav.playbook', icon: 'workList' },
        { screen: 'CA19-Call', label: 'nav.call', icon: 'callCenter' },
        { screen: 'CA18-WhatsApp', label: 'screen.CA18-WhatsApp', icon: 'chat', badge: { tone: 'tomato', source: 'whatsapp-waiting' } },
        { screen: 'CA21-AppChat', label: 'screen.CA21-AppChat', icon: 'chat', badge: { tone: 'tomato', source: 'app-chat-unread' } },
        { screen: 'CA11-Targets', label: 'screen.CA11-Targets', icon: 'targets' },
        // 9 Dec 2026: the reviews of his own calls; the badge counts new reviews and unread messages.
        { screen: 'CA-MyQuality', label: 'screen.CA-MyQuality', icon: 'listenToCalls', badge: { tone: 'gold', source: 'my-quality-new', hint: 'New reviews and unread messages' } },
        { screen: 'CA14b-AttendanceActive', label: 'screen.CA14b-AttendanceActive', icon: 'attendance' },
      ],
    },
  ],
};

export const hrSidebar: SidebarConfig = {
  subtitle: 'subtitle.hr',
  // 12 Dec 2026 (HR plan P0-C): 7 groups, same 16 screens, no route changes.
  sections: [
    {
      label: 'navSection.hrToday',
      items: [{ screen: 'HR-Home', label: 'nav.hrToday', icon: 'commandCenter' }],
    },
    {
      label: 'navSection.hrPeople',
      items: [
        { screen: 'HR-People', label: 'nav.hrPeople', icon: 'teamAndAccess' },
        { screen: 'HR-Joiners', label: 'nav.hrJoiners', icon: 'teamAndAccess' },
        { screen: 'HR-Onboarding', label: 'nav.hrOnboarding', icon: 'workList' },
        { screen: 'HR-Exits', label: 'nav.hrExits', icon: 'leave' },
      ],
    },
    {
      label: 'navSection.hrHiring',
      items: [
        { screen: 'HR-Openings', label: 'nav.hrOpenings', icon: 'vacancies' },
        { screen: 'HR-Candidates', label: 'nav.hrCandidates', icon: 'jobSeekers' },
      ],
    },
    {
      label: 'navSection.hrGrowth',
      items: [
        { screen: 'HR-Training', label: 'nav.hrTraining', icon: 'teamAndAccess' },
        { screen: 'HR-Probation', label: 'nav.hrProbation', icon: 'attendance' },
        { screen: 'HR-Reviews', label: 'nav.hrReviews', icon: 'targets' },
      ],
    },
    {
      label: 'navSection.hrPaperwork',
      items: [
        { screen: 'HR-Letters', label: 'nav.hrLetters', icon: 'reports' },
        { screen: 'HR-Policies', label: 'nav.hrPolicies', icon: 'consentAndPrivacy' },
      ],
    },
    {
      label: 'navSection.hrCases',
      items: [
        { screen: 'HR-Complaints', label: 'nav.complaints', icon: 'flags' },
        { screen: 'HR-Grievances', label: 'nav.hrGrievances', icon: 'requests' },
        { screen: 'HR-Discipline', label: 'nav.hrDiscipline', icon: 'flags' },
      ],
    },
    {
      label: 'navSection.hrNumbers',
      items: [{ screen: 'HR-Reports', label: 'nav.hrReports', icon: 'reports' }],
    },
  ],
};

export const financeSidebar: SidebarConfig = {
  subtitle: "subtitle.finance",
  sections: [
    {
      label: 'navSection.overview',
      items: [
        { screen: 'FN-Home', label: 'nav.moneyToday', icon: 'moneyToday' },
        { screen: 'FN-Reports', label: 'nav.reports', icon: 'reports' },
      ],
    },
    {
      label: 'navSection.moneyIn',
      items: [
        { screen: 'FN-MoneyIn', label: 'nav.moneyIn', icon: 'moneyIn', badge: { tone: 'gold', source: 'bank-credits-unmatched' } },
        { screen: 'FN-Invoices', label: 'nav.invoices', icon: 'invoices', badge: { tone: 'tomato', source: 'invoices-unpaid' } },
      ],
    },
    {
      label: 'navSection.moneyOut',
      items: [
        { screen: 'FN-Refunds', label: 'nav.refunds', icon: 'refunds', badge: { tone: 'tomato', source: 'finance-refunds-open', hint: 'refunds owed or approved and waiting to be paid' } },
        { screen: 'FN-Payouts', label: 'nav.payouts', icon: 'payouts', badge: { tone: 'gold', source: 'payouts-due' } },
        { screen: 'FN-Expenses', label: 'nav.expensesAndBills', icon: 'expenses', badge: { tone: 'gold', source: 'expenses-to-approve' } },
        { screen: 'FN-Salaries', label: 'nav.salaries', icon: 'salaries' },
        { screen: 'FN-Settlements', label: 'nav.settlements', icon: 'salaries' },
      ],
    },
    {
      label: 'navSection.control',
      items: [
        { screen: 'FN-Bank', label: 'nav.bank', icon: 'bank', badge: { tone: 'gold', source: 'bank-credits-unmatched' } },
        { screen: 'FN-Tax', label: 'nav.tax', icon: 'tax' },
        { screen: 'FN-Complaints', label: 'nav.complaints', icon: 'flags' },
        { screen: 'FN-Limits', label: 'nav.approvalLimits', icon: 'approvalLimits' },
        { screen: 'FN-Review', label: 'nav.monthEndReview', icon: 'monthEndReview' },
      ],
    },
  ],
};

