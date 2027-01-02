/**
 * The closed list of notification kinds (Phase 21 Task 6). Each kind says
 * what the work is; the notification clears by itself when that work is done.
 */
export const NOTIFICATION_KINDS = [
  // Leave and corrections (Team Lead → Manager → CEO, with 24/48-hour escalation).
  'leave_request',
  'correction_request',
  // The requester's own request was decided (informational).
  'request_decided',
  // Attendance, for the Team Lead.
  'break_overrun',
  'system_problem',
  'agent_idle',
  // Inbound WhatsApp unanswered: Team Lead after 15 working minutes, Manager after 2 hours (rev 202).
  'whatsapp_waiting',
  // A link sent on WhatsApp failed later; it went by SMS (for the agent who sent it).
  'whatsapp_link_failed',
  // A referral partner's lead waits for a first call: Team Lead after 15 working minutes, Manager after 2 hours.
  'referral_lead_waiting',
  // 9 Dec 2026 (owner keeps the contact): an item its owner left untouched for 2 working hours moved to another agent (Team Lead; for info).
  'whatsapp_escalated',
  'referral_lead_escalated',
  // Review flags.
  'review_flag',
  'hit_reversed',
  'hit_reversal_needs_manager',
  'in_person_onboarding_review',
  // Staff without a reporting line (CEO, Managers).
  'no_reporting_line',
  // Money (CEO and Finance only — never a Manager).
  'refund_needs_ceo',
  'refund_ready_to_pay',
  'bank_credit_unmatched',
  'payout_failed',
  // Expenses & bills (Phase 22): above Finance's limit → the CEO; within it or approved → Finance pays.
  'expense_needs_ceo',
  'expense_to_pay',
  // Close to a refund (Task 7).
  'refund_priority',
  // Growth tasks for the Team Lead (N2, N3).
  'first_interview_overdue',
  'shortage_task',
  // A Manager's "Remind the agents" on stuck work (Manager portal, Pipeline).
  'stuck_work_reminder',
  'salaries_to_release',
  'salaries_need_ceo',
  'month_not_closed',
  'payslip_ready',
  // Final settlement of a leaver (HR wave 4, 10 Dec 2026): Finance prepares it from the last working day, the CEO approves it, Finance pays it (due 2 working days after the last day).
  'settlement_to_prepare',
  'settlement_needs_ceo',
  'settlement_to_pay',
  // Requests with no table of their own (hit removal, target change, day change,
  // written warning — src/modules/requests), with the same 24/48-hour escalation.
  'staff_request',
  // A Team Lead's "Remind the agent" (T-Work).
  'agent_reminder',
  // The Monday weekly report is ready (Manager: their teams, counts only; CEO: the company).
  'weekly_report',
  // "Delete now" in the app (owner, 28 Dec 2026): an account was deleted by the person, or stopped part-way (CEO; no name).
  'app_account_deleted',
  // Finance's "Tell the account agent" on an unpaid placement fee (no amount: agents see no rupees).
  'fee_unpaid_reminder',
  // A newly registered job seeker fits an open vacancy of the field agent's business (guide: alerted when a new match registers).
  'new_match_registered',
  // An agent behind pace on a monthly target, for their Team Lead, Manager and the CEO (guide, Monthly targets; CEO added 12 Nov).
  'behind_pace',
  // Someone's password was reset (rev 174–175): for their boss and the CEO.
  'password_reset',
  // Sign-in requests waiting for a senior (rev 202, 21 Nov): a login code, a new device.
  'login_code_request',
  'device_approval_request',
  // Signed in again without a code and ended a session still in use, or from a new network (21 Nov).
  'signed_in_without_code',
  // "Resume my day" pressed a second time on one day (21 Nov).
  'day_resumed_again',
  // In Start of day more than 15 minutes after signing in (22 Nov): the Team Lead (the Manager for a Team Lead).
  'start_of_day_long',
  // 3 Dec test round: someone started work on a day of their approved leave, so that day was cancelled (for whoever approved it).
  'leave_day_cancelled',
  // Another ID approved: the ₹499 payment link went to the job seeker by itself, or why it did not (22 Nov; for the agent).
  'payment_link_after_id',
  // Rev 211 (25 Nov): another ID approved for a paid job seeker — his 30 days have started (for the agent).
  'guarantee_started',
  // A Team Lead or Manager assigned a record to this person (rev 196).
  'job_seeker_assigned',
  'referral_assigned',
  'business_assigned',
  // 21 Nov fixes: a missed call waiting for its first call back — Team Lead after 15 minutes, Manager after an hour.
  'missed_call_waiting',
  // Work queues (21 Dec 2026): nobody is working in the Calls or the Chats queue, so its work waits (Team Lead).
  'work_queue_empty',
  // 21 Nov fixes: a business asked in the app for its verification visit — the Team Lead sends a field agent.
  'signup_visit_request',
  // Laboura Field's bell (owner approved 17 Nov; 21 Nov fixes): a visit assigned or moved to the field agent,
  // an agreement signed on his business, open work handed over to him on a teammate's leave.
  'field_visit_assigned',
  'field_agreement_signed',
  'field_work_handed_over',
  // Item 19 (3 Dec 2026): the owner pressed "Details are wrong" on the vacancy confirm page (for the agent and the account agent).
  'vacancy_details_wrong',
  // Customer app v3 (owner, 6 Dec 2026): the owner edited or closed his vacancy in the app (agent and account agent; for info).
  'vacancy_owner_changed',
  // Item 34 (3 Dec 2026): WhatsApp stopped for everyone (payment, template, token, account, limit): the CEO and Finance.
  'whatsapp_problem',
  // Audit feedback to agents (9 Dec 2026): a call was audited. The agent hears about every audit (a critical fail is a To-do
  // until he presses "I have read this"); his Team Lead hears about every audit of his agents and coaches after a fail;
  // the auditor is reminded to audit one more call after the follow-up date. The text carries the score and band, never a comment.
  'quality_audit_shared',
  'quality_audit_failed',
  'quality_agent_audited',
  'quality_coaching_due',
  'quality_recheck_due',
  'quality_audit_message',
  // Monday and the 1st of the month (9 Dec 2026 plan, step 8): last week's / last month's reviews of his own calls, for info.
  // Team Lead redesign (owner, 21 Dec 2026): a Team Lead sent the end-of-day note; rings the Manager (no text in the bell).
  'team_lead_day_note',
  'quality_weekly_summary',
  'quality_monthly_summary',
  // 10 Dec 2026: a complaint to acknowledge or resolve (Team Lead, Finance, HR, CEO), and the Manager / CEO when it runs late.
  'complaint',
  // Three-way review of an audit (9 Dec 2026): the agent asked for one; the person who decides is asked to decide (To-do) and
  // the Team Lead / the audit's author are told (info); the result goes to everyone in it; a tie-break goes to the Manager
  // (the CEO when the Manager wrote the audit); a review that waits 2 or 4 working days reminds the decider and his boss.
  'quality_review_requested',
  'quality_review_opened',
  'quality_review_decided',
  'quality_review_tiebreak',
  'quality_review_waiting',
  // Owner, 29 Dec 2026: once a day after 9 AM, what the WhatsApp sales bot Inyora did yesterday (the CEO; for info, counts only).
  'inyora_yesterday',
  // Owner, 31 Dec 2026: Inyora wrote herself new lessons, or took bad ones back (the CEO; for info).
  'inyora_learned',
] as const;

export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

/**
 * Kinds that tell someone something rather than ask them to do something.
 * Reading them is the work: marking one as seen clears it.
 */
export const INFORMATIONAL_KINDS: readonly NotificationKind[] = ['request_decided', 'hit_reversed', 'stuck_work_reminder', 'agent_reminder', 'payslip_ready', 'weekly_report', 'fee_unpaid_reminder', 'new_match_registered', 'password_reset', 'signed_in_without_code', 'day_resumed_again', 'leave_day_cancelled', 'job_seeker_assigned', 'referral_assigned', 'business_assigned', 'whatsapp_link_failed', 'field_visit_assigned', 'field_agreement_signed', 'field_work_handed_over', 'payment_link_after_id', 'guarantee_started', 'vacancy_owner_changed', 'whatsapp_escalated', 'referral_lead_escalated', 'quality_audit_shared', 'quality_agent_audited', 'quality_audit_message', 'quality_review_opened', 'quality_review_decided', 'quality_weekly_summary', 'quality_monthly_summary', 'team_lead_day_note', 'app_account_deleted', 'inyora_yesterday', 'inyora_learned'];

/**
 * 1 Dec (owner): the bell's two tabs. "To do" asks someone to act (it clears by itself when the
 * work is done, or by hand with "Done" and a reason); "For your info" just tells (cleared with
 * "Got it", or by itself after INFO_EXPIRES_DAYS).
 */
export type NotificationCategory = 'todo' | 'info';
export function notificationCategory(kind: string): NotificationCategory {
  return (INFORMATIONAL_KINDS as readonly string[]).includes(kind) ? 'info' : 'todo';
}
export const INFO_EXPIRES_DAYS = 7;
/** Why a To-do was closed by hand ("Done"). */
export const DONE_REASONS = ['handled', 'not_needed', 'someone_else'] as const;
export type DoneReason = (typeof DONE_REASONS)[number];

/** The button on a To-do: what to do, in a few words (default "Open"). */
export const NOTIFICATION_ACTIONS: Partial<Record<NotificationKind, string>> = {
  leave_request: 'Decide the leave',
  correction_request: 'Decide the correction',
  break_overrun: 'See the break',
  system_problem: 'Check the problem',
  agent_idle: 'See who is idle',
  whatsapp_waiting: 'Reply on WhatsApp',
  referral_lead_waiting: 'Call the lead',
  review_flag: 'Check it',
  hit_reversal_needs_manager: 'Decide the hit',
  in_person_onboarding_review: 'Review the onboarding',
  no_reporting_line: 'Set the reporting line',
  refund_needs_ceo: 'Decide the refund',
  refund_ready_to_pay: 'Pay the refund',
  bank_credit_unmatched: 'Match the credit',
  payout_failed: 'Retry the payout',
  expense_needs_ceo: 'Decide the bill',
  expense_to_pay: 'Pay the bill',
  refund_priority: 'Call him',
  first_interview_overdue: 'Find him an interview',
  shortage_task: 'See the shortage',
  salaries_to_release: 'Prepare salaries',
  salaries_need_ceo: 'Approve salaries',
  settlement_to_prepare: 'Prepare the settlement',
  settlement_needs_ceo: 'Approve the settlement',
  settlement_to_pay: 'Pay the settlement',
  month_not_closed: 'Review the month',
  staff_request: 'Decide the request',
  behind_pace: 'See the targets',
  login_code_request: 'Give the code',
  device_approval_request: 'Approve the device',
  start_of_day_long: 'See attendance',
  missed_call_waiting: 'Call back',
  work_queue_empty: 'See the queues',
  signup_visit_request: 'Send a field agent',
  vacancy_details_wrong: 'Call the owner',
  whatsapp_problem: 'Fix WhatsApp',
  quality_audit_failed: 'Read your review',
  quality_coaching_due: 'Coach the agent',
  quality_recheck_due: 'Audit a re-check',
  complaint: 'Open the complaint',
  quality_review_requested: 'Decide the review',
  quality_review_tiebreak: 'Decide the review',
  quality_review_waiting: 'Decide the review',
};

/** Kinds that carry rupee amounts. They only ever go to the CEO or Finance. */
export const MONEY_KINDS: readonly NotificationKind[] = [
  'refund_needs_ceo',
  'refund_ready_to_pay',
  'bank_credit_unmatched',
  'payout_failed',
  'expense_needs_ceo',
  'expense_to_pay',
  'salaries_to_release',
  'salaries_need_ceo',
  'settlement_to_prepare',
  'settlement_needs_ceo',
  'settlement_to_pay',
];

/** Master Guide: the Team Lead hears about an agent idle for more than 30 minutes. */
export const IDLE_BELL_MINUTES = 30;

/** The bell shows the latest open notifications, at most this many. */
export const BELL_LATEST_LIMIT = 20;

export const STAFF_ROLES = [
  'ceo',
  'manager',
  'team_lead',
  'finance',
  'call_agent',
  'field_agent',
  'hr',
  'quality_auditor',
] as const;

/** Web app portal roots (the browser URL is the root itself, e.g. app.laboura.com/ceo). Field agents use the Laboura Field app. */
const PORTAL_ROOT: Record<string, string | null> = {
  ceo: '/ceo',
  manager: '/manager',
  team_lead: '/team-lead',
  finance: '/finance',
  hr: '/hr',
  call_agent: '/call-agent',
  field_agent: null,
  quality_auditor: '/quality',
};

type LinkTable = Partial<Record<string, string>>;

/**
 * Where the work behind each kind is done, per recipient role, as a path
 * inside that role's portal. `:id`, `:staffId`, `:kind` are filled from the
 * context; a path with a placeholder left unfilled falls back to the list.
 */
const LINKS: Record<NotificationKind, LinkTable> = {
  leave_request: {
    team_lead: 'requests?kind=leave&id=:id',
    manager: 'requests?kind=leave&id=:id',
    ceo: 'team/leave?kind=leave&id=:id',
  },
  correction_request: {
    team_lead: 'requests?kind=correction&id=:id',
    manager: 'requests?kind=correction&id=:id',
    ceo: 'team/leave?kind=correction&id=:id',
  },
  request_decided: {
    call_agent: 'attendance/history',
    team_lead: 'leave',
    manager: 'leave',
    ceo: 'team/leave',
    finance: '',
  },
  break_overrun: { team_lead: 'attendance/live', manager: 'attendance/live', ceo: 'attendance/live' },
  system_problem: { team_lead: 'attendance/live', manager: 'attendance/live', ceo: 'attendance/live' },
  agent_idle: { team_lead: 'attendance/live', manager: 'attendance/live', ceo: 'attendance/live' },
  // 5 Dec (Team Lead plan S-10): open the WhatsApp inbox, not Home.
  whatsapp_waiting: { team_lead: 'whatsapp', manager: 'whatsapp', ceo: 'whatsapp' },
  whatsapp_link_failed: { call_agent: 'whatsapp', team_lead: 'whatsapp', manager: 'whatsapp', ceo: 'whatsapp' },
  referral_lead_waiting: { call_agent: 'whatsapp?tab=leads', team_lead: 'whatsapp?tab=leads', manager: 'whatsapp?tab=leads', ceo: 'whatsapp?tab=leads' },
  whatsapp_escalated: { team_lead: 'whatsapp', manager: 'whatsapp', ceo: 'whatsapp' },
  referral_lead_escalated: { team_lead: 'whatsapp?tab=leads', manager: 'whatsapp?tab=leads', ceo: 'whatsapp?tab=leads' },
  review_flag: { team_lead: 'flags', manager: 'flags', ceo: 'flags', finance: 'money-in' },
  hit_reversed: { manager: 'flags', ceo: 'flags' },
  hit_reversal_needs_manager: { manager: 'flags', ceo: 'flags' },
  // Businesses to check (T-Checks), where the in-person onboarding is approved, not Check registrations.
  in_person_onboarding_review: { team_lead: 'checks', manager: 'checks', ceo: 'businesses/:id' },
  no_reporting_line: { ceo: 'team', manager: 'staff' },
  refund_needs_ceo: { ceo: 'refunds' },
  refund_ready_to_pay: { finance: 'refunds/:id', ceo: 'refunds' },
  bank_credit_unmatched: { finance: 'money-in/match?credit=:id', ceo: 'payments' },
  payout_failed: { finance: 'payouts', ceo: 'payments/out' },
  expense_needs_ceo: { ceo: 'expenses' },
  expense_to_pay: { finance: 'expenses?status=to_pay', ceo: 'expenses' },
  // The CEO's close-to-refund bell (owner decision 12 Nov) opens the Close to a refund list.
  refund_priority: {
    call_agent: 'people/:id',
    team_lead: 'work',
    manager: 'pipeline',
    ceo: 'job-seekers/near-refund',
    finance: 'refunds',
  },
  first_interview_overdue: { team_lead: 'work', manager: 'pipeline', ceo: 'job-seekers' },
  shortage_task: { team_lead: 'work', manager: 'pipeline', ceo: 'vacancies' },
  stuck_work_reminder: { call_agent: '', team_lead: 'work', field_agent: '' },
  salaries_to_release: { finance: 'salaries?month=:month' },
  salaries_need_ceo: { ceo: 'team/salaries?month=:month' },
  settlement_to_prepare: { finance: 'settlements' },
  settlement_needs_ceo: { ceo: 'team/settlements' },
  settlement_to_pay: { finance: 'settlements' },
  month_not_closed: { finance: 'review?month=:month', ceo: 'month-end?month=:month' },
  // Payslips: the call agent console has its own page; the other portals have the shared one.
  payslip_ready: { call_agent: 'attendance/payslip', manager: 'payslip', team_lead: 'payslip', finance: 'payslip' },
  staff_request: { team_lead: 'requests/:ref', manager: 'requests/:ref', ceo: 'team/leave' },
  agent_reminder: { call_agent: 'people/:id', team_lead: 'work' },
  weekly_report: { manager: 'reports?week=:week', ceo: 'reports?week=:week' },
  app_account_deleted: { ceo: 'privacy' },
  fee_unpaid_reminder: { call_agent: '', field_agent: '' },
  new_match_registered: { field_agent: '' },
  behind_pace: { team_lead: 'agents/:id', manager: 'agents/:id', ceo: 'targets' },
  password_reset: { team_lead: 'login-codes', manager: 'login-codes', ceo: 'login-codes' },
  login_code_request: { team_lead: 'login-codes', manager: 'login-codes', ceo: 'login-codes' },
  device_approval_request: { team_lead: 'login-codes', manager: 'login-codes', ceo: 'login-codes' },
  signed_in_without_code: { team_lead: 'login-codes', manager: 'login-codes', ceo: 'login-codes' },
  day_resumed_again: { team_lead: 'attendance', manager: 'attendance', ceo: 'team/attendance' },
  leave_day_cancelled: { team_lead: 'leave', manager: 'leave', ceo: 'team/leave' },
  start_of_day_long: { team_lead: 'attendance/live', manager: 'attendance/live', ceo: 'attendance/live' },
  payment_link_after_id: { call_agent: 'people/:id', field_agent: '', team_lead: 'job-seekers/:id', manager: 'job-seekers/:id', ceo: 'job-seekers/:id' },
  guarantee_started: { call_agent: 'people/:id', field_agent: '', team_lead: 'job-seekers/:id', manager: 'job-seekers/:id', ceo: 'job-seekers/:id' },
  // Field agents read their bell in Laboura Field (no web link); the others open the record.
  job_seeker_assigned: { call_agent: 'people/:id', team_lead: 'job-seekers/:id', manager: 'job-seekers/:id', field_agent: '' },
  referral_assigned: { call_agent: 'people/:id', team_lead: 'referrals/:id', manager: 'referrals/:id', field_agent: '' },
  business_assigned: { team_lead: 'businesses/:id', manager: 'businesses/:id', field_agent: '' },
  missed_call_waiting: { team_lead: 'missed-calls', manager: 'call-center', ceo: 'call-center' },
  work_queue_empty: { team_lead: 'agents', manager: 'queues', ceo: 'queues' },
  signup_visit_request: { team_lead: 'app-signups', manager: 'app-signups', ceo: 'app-signups' },
  field_visit_assigned: { field_agent: '' },
  field_agreement_signed: { field_agent: '' },
  field_work_handed_over: { field_agent: '' },
  vacancy_details_wrong: { call_agent: '', field_agent: '', team_lead: 'work', manager: 'pipeline', ceo: 'vacancies' },
  vacancy_owner_changed: { call_agent: '', field_agent: '', team_lead: 'work', manager: 'pipeline', ceo: 'vacancies' },
  whatsapp_problem: { ceo: '', finance: '' },
  // Audit feedback to agents: "My quality" in the call agent console; Laboura Field shows the bell text (no web link).
  quality_audit_shared: { call_agent: 'quality/:id', team_lead: 'my-quality/:id' },
  quality_audit_failed: { call_agent: 'quality/:id', team_lead: 'my-quality/:id' },
  quality_agent_audited: { team_lead: 'quality?agent=:staffId' },
  quality_coaching_due: { team_lead: 'agents/:staffId' },
  quality_weekly_summary: { call_agent: 'quality', team_lead: 'my-quality', field_agent: '' },
  team_lead_day_note: { manager: 'teams/:id' },
  quality_monthly_summary: { call_agent: 'quality', team_lead: 'my-quality', field_agent: '' },
  quality_recheck_due: { team_lead: 'quality?agent=:staffId', manager: 'quality?agent=:staffId' },
  // A message in an audit's chat: the agent opens the audit; auditors open the Quality screen (the audit's own page comes later).
  quality_audit_message: { call_agent: 'quality/:id', team_lead: 'quality?audit=:id', manager: 'quality?audit=:id', ceo: '' },
  complaint: { team_lead: 'complaints?id=:id', manager: 'complaints?id=:id', ceo: 'complaints?id=:id', finance: 'complaints?id=:id', hr: 'complaints?id=:id' },
  // Reviews: `:id` is the review for the people who work on it and the audit for the agent (his own page).
  quality_review_requested: { quality_auditor: '?review=:id', manager: 'quality?review=:id', ceo: '' },
  quality_review_opened: { team_lead: 'quality?review=:id', manager: 'quality?review=:id', quality_auditor: '?review=:id', ceo: '' },
  quality_review_decided: { call_agent: 'quality/:id', team_lead: 'quality?review=:id', manager: 'quality?review=:id', quality_auditor: '?review=:id', ceo: '' },
  quality_review_tiebreak: { manager: 'quality?review=:id', ceo: '' },
  quality_review_waiting: { quality_auditor: '?review=:id', manager: 'quality?review=:id', ceo: '' },
  inyora_yesterday: { ceo: 'inyora?tab=improve&p=custom&from=:day&to=:day' },
  inyora_learned: { ceo: 'inyora?tab=improve' },
};

/**
 * Detail pages with no list page of their own at the bare address: with the
 * record missing, the link goes to the portal's home instead
 * ("/call-agent/people" is not a page; the call agent's home is "/call-agent").
 */
const NO_LIST_PAGE = new Set(['people']);

/** The in-app path for one recipient, or null when that role has no screen for it. */
export function notificationLink(
  role: string,
  kind: NotificationKind,
  params: Record<string, string | null | undefined> = {},
): string | null {
  const root = PORTAL_ROOT[role];
  if (!root) return null;
  const template = LINKS[kind]?.[role];
  if (template === undefined) return null;
  let missing = false;
  const filled = template.replace(/:(\w+)/g, (_, name: string) => {
    const value = params[name];
    if (!value) {
      missing = true;
      return '';
    }
    return encodeURIComponent(value);
  });
  if (missing) {
    // Drop the part that needed the missing value: "refunds/:id" → "refunds",
    // "requests?kind=leave&id=:id" → "requests".
    const base = template.split(/[/?]:|\?/)[0].replace(/\/$/, '');
    return base && !NO_LIST_PAGE.has(base) ? `${root}/${base}` : root;
  }
  return filled ? `${root}/${filled}` : root;
}

/** Plain words for a review flag kind, for the bell title. */
const FLAG_TITLES: Record<string, string> = {
  duplicate_business: 'Possible duplicate business',
  visit_far_from_pin: "Visit photo far from the shop's pin",
  visit_short: 'Very short shop visit',
  visits_too_far_apart: 'Two shops too far apart for the time',
  visit_photo_reused: 'Same visit photo used twice',
  visit_gps_suspect: 'Visit GPS looks faked',
  visits_no_onboarding: 'Many visits, no onboarding',
  gps_mismatch: 'Location does not match',
  no_documents_check: 'No-documents business to check',
  in_person_onboarding_review: 'In-person onboarding to review',
  interview_result_mismatch: 'Interview results do not match',
  interview_result_overdue: 'Interview result overdue',
  interview_no_result: 'Interview has no result',
  interview_result_due: 'Interview result due',
  payment_overdue: 'Payment overdue',
  payment_mismatch: 'Payment does not match',
  business_many_rejections: 'Business rejects many candidates',
  agent_rejection_pattern: 'Agent rejection pattern',
  business_stopped_after_interviews: 'Business stopped after interviews',
  bypass_suspected: 'Possible bypass',
  payout_name_mismatch: 'Payout name does not match',
  payout_shared_account: 'Payout account shared',
  payout_matches_staff: 'Payout account matches a staff member',
  odd_hour_login: 'Login at an odd hour',
  screenshot_taken: 'Screenshot taken',
  hit_reversed: 'A hit was reversed',
  hit_reversal_needs_manager: 'Third hit removal needs your decision',
  vacancy_captured_for_account_business: 'Vacancy added to your business',
  claim_decision_overdue: 'Claim decision overdue',
  name_check: 'Name check needed',
  break_overrun: 'Break ran over',
  registration_suspect: 'Registration may be fake',
  call_flagged: 'Call flagged by the Team Lead',
  visit_flagged: 'Visit flagged by the Team Lead',
  aadhaar_phone_not_linked: 'Phone not linked to the Aadhaar',
  aadhaar_qr_tampered: 'Aadhaar QR failed the UIDAI signature check again and again',
  aadhaar_cert_missing: 'Add the new UIDAI certificate: an Aadhaar is newer than our check supports',
  aadhaar_key_rotation_suspected: 'Several new Aadhaar QR codes failed the signature today: UIDAI may have a new certificate',
  other_id_needs_manager: 'An ID card photo waits for a Manager or the CEO: no other Team Lead in the city',
  aadhaar_duplicate_person: 'The same Aadhaar is already verified for another person',
  possible_banned_person: 'Possibly the same person as a banned person',
  calls_unanswered: 'Three calls unanswered: retries stopped',
  wrong_number_paid: 'Wrong number on a paid job seeker',
  signup_call_not_attempted: 'App sign-up call not made',
  business_auto_check_failed: 'Business to check: the automatic verification did not pass',
  vacancy_tl_check: 'Vacancy to check: unusual salary or many openings',
  candidate_shop_report: 'Business paused: a candidate said the shop or job was not real',
};

export function flagTitle(kind: string): string {
  if (FLAG_TITLES[kind]) return FLAG_TITLES[kind];
  const words = kind.replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Review flag kinds about money: they go to the CEO and Finance, never to a Manager. */
export const MONEY_FLAG_KINDS = [
  'payment_overdue',
  'payment_mismatch',
  'payout_name_mismatch',
  'payout_shared_account',
  'payout_matches_staff',
];

/**
 * Flag kinds that have their own notification kind (or none): the generic
 * `review_flag` bell skips them so nobody gets the same thing twice.
 */
export const FLAG_KIND_TO_NOTIFICATION: Record<string, NotificationKind | null> = {
  break_overrun: null, // the attendance bell `break_overrun` covers it
  hit_reversed: 'hit_reversed',
  hit_reversal_needs_manager: 'hit_reversal_needs_manager',
  in_person_onboarding_review: 'in_person_onboarding_review',
};

export const FLAG_NOTIFICATION_KINDS: readonly NotificationKind[] = [
  'review_flag',
  'hit_reversed',
  'hit_reversal_needs_manager',
  'in_person_onboarding_review',
];
