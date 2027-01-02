/**
 * Routes with a path parameter that Team Leads or agents can reach, whose
 * scope is applied by the service (or by a guard of their own) rather than by
 * a RbacGuard permission target. Each entry says why it is safe and names the
 * spec (path from src/) that proves it, plus a line of that spec (`proof`)
 * that must still be there. route-guard-coverage.spec.ts fails for any such
 * route missing here, for any entry whose route is gone, and for any proof
 * that disappeared from its spec.
 */
export interface ServiceScopedRoute {
  reason: string;
  test: string;
  proof: string;
}

export const SERVICE_SCOPED_ROUTES: Record<string, ServiceScopedRoute> = {
  // ---------------------------------------------------------------- Matchmaker desk (28 Dec 2026)
  'DeskController.peopleOfWork': {
    reason: "Team Lead: DeskBoardService loads only the team's own vacancies and people (the Matches pool), so another team's work has no vacancy here: 404. Agents city-wide as on the Matches tab. Read-only, no phone numbers.",
    test: 'modules/matchmaking/matchmaking.e2e.spec.ts',
    proof: '// desk scope peopleOfWork: another team is 404',
  },
  'DeskController.business': {
    reason: "MatchDeskService.business looks the business up inside the viewer's desk scope (deskScope): another team's business is 404. Read-only, no phone numbers.",
    test: 'modules/matchmaking/matchmaking.e2e.spec.ts',
    proof: '// desk scope business: another team is 404',
  },
  'MatchmakingController.callQuestions': {
    reason: "MatchCallService.questions answers only for the viewer's own call (or the CEO): anyone else's is 404. No phone numbers.",
    test: 'modules/matchmaking/matchmaking.e2e.spec.ts',
    proof: '// desk scope callQuestions: another team is 404',
  },
  'MatchmakingController.arrived': {
    reason: "MatchActionsService.scoped looks the interview up inside the viewer's desk scope: another team's is 404.",
    test: 'modules/matchmaking/matchmaking.e2e.spec.ts',
    proof: '// desk scope arrived: another team is 404',
  },
  'MatchmakingController.noShow': {
    reason: "MatchActionsService.scoped looks the interview up inside the viewer's desk scope: another team's is 404. The result itself keeps the staff-result rules.",
    test: 'modules/matchmaking/matchmaking.e2e.spec.ts',
    proof: '// desk scope noShow: another team is 404',
  },
  'MatchmakingController.opinion': {
    reason: "MatchActionsService.scoped looks the interview up inside the viewer's desk scope: another team's is 404.",
    test: 'modules/matchmaking/matchmaking.e2e.spec.ts',
    proof: '// desk scope opinion: another team is 404',
  },
  'MatchmakingController.followUpMessage': {
    reason: "MatchActionsService looks the hit up only among job seekers in the viewer's desk scope: another team's is 404.",
    test: 'modules/matchmaking/matchmaking.e2e.spec.ts',
    proof: '// desk scope followUpMessage: another team is 404',
  },
  // ---------------------------------------------------------------- App chats (27 Dec 2026)
  'AppChatDeskController.one': {
    reason: "AppChatDeskService.visible: a chat nobody has taken, the viewer's own, and for a Team Lead or Manager their people's; the CEO all. Anything else is 404. No phone number is shown.",
    test: 'modules/app-chat/app-chat.spec.ts',
    proof: 'desk.one(other, id)).rejects',
  },
  'AppChatDeskController.take': {
    reason: "AppChatDeskService.visible: a chat nobody has taken, the viewer's own, and for a Team Lead or Manager their people's; the CEO all. Anything else is 404. No phone number is shown.",
    test: 'modules/app-chat/app-chat.spec.ts',
    proof: 'desk.take(other, id)).rejects',
  },
  'AppChatDeskController.reply': {
    reason: "AppChatDeskService.visible: a chat nobody has taken, the viewer's own, and for a Team Lead or Manager their people's; the CEO all. Anything else is 404. No phone number is shown.",
    test: 'modules/app-chat/app-chat.spec.ts',
    proof: "desk.reply(other, id, { text: 'x' })).rejects",
  },
  'AppChatDeskController.close': {
    reason: "AppChatDeskService.visible: a chat nobody has taken, the viewer's own, and for a Team Lead or Manager their people's; the CEO all. Anything else is 404. No phone number is shown.",
    test: 'modules/app-chat/app-chat.spec.ts',
    proof: 'desk.close(other, id, {})).rejects',
  },
  // ---------------------------------------------------------------- Ask call team to ring (22 Dec 2026)
  'CallRequestController.call': {
    reason: "CallRequestService looks the request up only inside the viewer's own list (agents: the shared pile; Team Lead: own team's chats and askers; Manager: tree + owner accounts; CEO: all): anything else is 404 before a call is placed. The call itself goes through the dial pad's rules (do not call, recorded-call notice, Available, outcome owed).",
    test: 'modules/call-request/call-request.e2e.spec.ts',
    proof: "// call request call: a request outside the viewer's list is 404",
  },
  // ---------------------------------------------------------------- Matches tab (19 Dec 2026)
  'MatchesController.seekersForVacancy': {
    reason: "MatchesService loads only the viewer's records (Team Lead: own team; Manager: tree + no owner; agents city-wide, as AGENTS.md §7) and looks the vacancy up inside them: another team's vacancy is 404. Read-only.",
    test: 'modules/matches/matches.e2e.spec.ts',
    proof: "// Matches :id routes: another team's record is 404 for a Team Lead",
  },
  'MatchesController.vacanciesForSeeker': {
    reason: "MatchesService loads only the viewer's records and looks the job seeker up inside them: another team's job seeker is 404 for a Team Lead. Read-only.",
    test: 'modules/matches/matches.e2e.spec.ts',
    proof: "// Matches job seeker route: another team's job seeker is 404 for a Team Lead",
  },
  'MatchesController.bookOptions': {
    reason: "MatchesBookingService looks the vacancy and the job seeker up inside the viewer's own scope (Team Lead: own team; Manager: tree + no owner; agents city-wide, as AGENTS.md §7): another team's record is 404. Read-only; the booking itself is POST /interviews, guarded as before.",
    test: 'modules/matches/matches-booking.e2e.spec.ts',
    proof: "// book options: another team's vacancy or job seeker is 404 for a Team Lead",
  },
  // ---------------------------------------------------------------- Vacancy work card results (26 Dec 2026)
  'VacancyMarksController.undo': {
    reason: "VacancyMarksService.undo reads the mark, then looks its vacancy and job seeker up inside the viewer's own scope (Team Lead: own team; Manager: tree) so another team's record is 404, and mayUndo allows only the agent who made it on the same India day, or a Team Lead, Manager or CEO: anyone else is 403.",
    test: 'modules/vacancy-marks/vacancy-marks.e2e.spec.ts',
    proof: '// vacancy mark undo: a Team Lead of another team is 404, another agent is 403',
  },
  // ---------------------------------------------------------------- Vacancies pages (28 Dec 2026)
  'VacancyListController.interest': {
    reason: "Only the CEO and call agents are admitted, and both work city-wide (AGENTS.md §7: call agents read all vacancies). The record is written by VacancyMarksService.record, which checks the actor's scope; Team Lead, Manager, field agent and Finance are refused.",
    test: 'modules/vacancy-list/vacancy-list.e2e.spec.ts',
    proof: '// vacancy interest route: every other role is 403',
  },
  // ---------------------------------------------------------------- Karnataka PIN codes (19 Dec 2026)
  'ScreensCallRegistrationController.pincode': {
    reason: 'The parameter is a PIN code, not a record: the answer is the India Post directory (district and centre), the same for every caller, with no personal data.',
    test: 'modules/screens-call-registration/screens-call-registration.controller.spec.ts',
    proof: '// pincode route: a PIN code is not a record',
  },
  // ---------------------------------------------------------------- Complaints (10 Dec 2026)
  'ComplaintsController.detail': {
    reason: "A complaint is read or worked only by the people it is with (ComplaintsService.visibleWhere / canAct): its Team Lead or Manager line, Finance, HR or the CEO by routing, and the agent who logged it can read it; anything else is 404 before anything changes.",
    test: 'modules/complaints/complaints.e2e.spec.ts',
    proof: "// complaints detail: another team's complaint is 404",
  },
  'ComplaintsController.acknowledge': {
    reason: "A complaint is read or worked only by the people it is with (ComplaintsService.visibleWhere / canAct): its Team Lead or Manager line, Finance, HR or the CEO by routing, and the agent who logged it can read it; anything else is 404 before anything changes.",
    test: 'modules/complaints/complaints.e2e.spec.ts',
    proof: "// complaints acknowledge: another team's complaint is 404",
  },
  'ComplaintsController.note': {
    reason: "A complaint is read or worked only by the people it is with (ComplaintsService.visibleWhere / canAct): its Team Lead or Manager line, Finance, HR or the CEO by routing, and the agent who logged it can read it; anything else is 404 before anything changes.",
    test: 'modules/complaints/complaints.e2e.spec.ts',
    proof: "// complaints note: another team's complaint is 404",
  },
  'ComplaintsController.status': {
    reason: "A complaint is read or worked only by the people it is with (ComplaintsService.visibleWhere / canAct): its Team Lead or Manager line, Finance, HR or the CEO by routing, and the agent who logged it can read it; anything else is 404 before anything changes.",
    test: 'modules/complaints/complaints.e2e.spec.ts',
    proof: "// complaints status: another team's complaint is 404",
  },
  'ComplaintsController.resolve': {
    reason: "A complaint is read or worked only by the people it is with (ComplaintsService.visibleWhere / canAct): its Team Lead or Manager line, Finance, HR or the CEO by routing, and the agent who logged it can read it; anything else is 404 before anything changes.",
    test: 'modules/complaints/complaints.e2e.spec.ts',
    proof: "// complaints resolve: another team's complaint is 404",
  },
  'ComplaintsController.close': {
    reason: "A complaint is read or worked only by the people it is with (ComplaintsService.visibleWhere / canAct): its Team Lead or Manager line, Finance, HR or the CEO by routing, and the agent who logged it can read it; anything else is 404 before anything changes.",
    test: 'modules/complaints/complaints.e2e.spec.ts',
    proof: "// complaints close: another team's complaint is 404",
  },
  'ComplaintsController.reopen': {
    reason: "A complaint is read or worked only by the people it is with (ComplaintsService.visibleWhere / canAct): its Team Lead or Manager line, Finance, HR or the CEO by routing, and the agent who logged it can read it; anything else is 404 before anything changes.",
    test: 'modules/complaints/complaints.e2e.spec.ts',
    proof: "// complaints reopen: another team's complaint is 404",
  },
  'ComplaintsController.reroute': {
    reason: "A complaint is read or worked only by the people it is with (ComplaintsService.visibleWhere / canAct): its Team Lead or Manager line, Finance, HR or the CEO by routing, and the agent who logged it can read it; anything else is 404 before anything changes.",
    test: 'modules/complaints/complaints.e2e.spec.ts',
    proof: "// complaints reroute: another team's complaint is 404",
  },
  // ---------------------------------------------------------------- "Call back later" leads (owner, 19 Dec 2026)
  'CallbackLeadController.update': {
    reason: "A call agent changes only his own open call-back lead (CallbackLeadService.ownOpen: staffId from the sign-in); another agent's lead, a closed one or an unknown id is 404.",
    test: 'modules/callback-lead/callback-lead.e2e.spec.ts',
    proof: "// callback lead update: another agent's lead is 404",
  },
  'CallbackLeadController.done': {
    reason: "A call agent closes only his own open call-back lead (CallbackLeadService.ownOpen: staffId from the sign-in); another agent's lead is 404.",
    test: 'modules/callback-lead/callback-lead.e2e.spec.ts',
    proof: "// callback lead done: another agent's lead is 404",
  },
  'CallbackLeadController.drop': {
    reason: "A call agent drops only his own open call-back lead (CallbackLeadService.ownOpen: staffId from the sign-in); another agent's lead is 404.",
    test: 'modules/callback-lead/callback-lead.e2e.spec.ts',
    proof: "// callback lead drop: another agent's lead is 404",
  },
  // ---------------------------------------------------------------- WhatsApp conversations and partner leads (rev 202, 21 Nov)
  'WhatsAppInboxController.thread': {
    reason: "A call agent reads only conversations assigned to him; a Team Lead or Manager their team's and the unassigned ones (WhatsAppInboxService.visibleWhere); anything else is 404.",
    test: 'modules/whatsapp-inbox/whatsapp-inbox.e2e.spec.ts',
    proof: "// WhatsApp thread: another agent's conversation is 404",
  },
  'WhatsAppInboxController.read': {
    reason: "Same visibility as the thread (WhatsAppInboxService.load); only the agent it is assigned to clears the unread count, anyone else gets it unchanged.",
    test: 'modules/whatsapp-inbox/whatsapp-inbox-v2.e2e.spec.ts',
    proof: "// WhatsApp v2 read: another agent's conversation is 404",
  },
  'WhatsAppLabelsController.setLabel': {
    reason: "Labels Paid / Vacancy / Future: the same visibility and write rule as a reply (WhatsAppInboxService.setLabel -> load + assertCanAct); another agent's or another team's chat is 404, an unassigned one 403 for a call agent.",
    test: 'modules/whatsapp-inbox/whatsapp-quick-replies-labels.e2e.spec.ts',
    proof: "// WhatsApp labels: another agent's conversation is 404",
  },
  'WhatsAppInboxController.typing': {
    reason: 'Same visibility and write rule as the reply, and the assigned agent only (WhatsAppInboxService.typing).',
    test: 'modules/whatsapp-inbox/whatsapp-inbox-v2.e2e.spec.ts',
    proof: "// WhatsApp v2 typing: another agent's conversation is 404",
  },
  'WhatsAppInboxController.retry': {
    reason: "Loads the failed message's conversation with the same visibility and write rule as the reply (WhatsAppInboxService.retry).",
    test: 'modules/whatsapp-inbox/whatsapp-inbox-v2.e2e.spec.ts',
    proof: "// WhatsApp v2 retry: another agent's conversation is 404",
  },
  'WhatsAppInboxController.media': {
    reason: "Opening a voice note, photo or file loads its conversation with the same visibility as the thread (WhatsAppInboxService.media -> load); another agent's or another team's is 404 before anything is downloaded.",
    test: 'modules/whatsapp-inbox/whatsapp-inbox.e2e.spec.ts',
    proof: '// WhatsApp media: another agent cannot open a voice note or photo in this conversation (404)',
  },
  'WhatsAppMediaController.send': {
    reason: "Sending a photo, voice note or file: the same visibility and write rule as the text reply (WhatsAppInboxService.writableConversation = load + assertCanAct); another agent's or another team's chat is 404 and an unassigned one an agent can see is 403 NOT_YOURS, before anything is kept or sent.",
    test: 'modules/whatsapp-inbox/whatsapp-media-send.e2e.spec.ts',
    proof: "// WhatsApp media send: another agent's or another team's conversation is refused",
  },
  'WhatsAppInboxController.reply': {
    reason: 'Same visibility as the thread, and only the agent it is assigned to (or a Team Lead / Manager over him) writes in it.',
    test: 'modules/whatsapp-inbox/whatsapp-inbox.e2e.spec.ts',
    proof: "// WhatsApp reply: another agent's conversation is 404",
  },
  'WhatsAppInboxController.search': {
    reason: "Search inside a chat (18 Dec 2026) loads the conversation with the same visibility as the thread (WhatsAppInboxService.searchMessages -> load) and searches only that chat's messages; another agent's or another team's is 404.",
    test: 'modules/whatsapp-inbox/whatsapp-reply-search.e2e.spec.ts',
    proof: "// WhatsApp search: another agent's conversation is 404",
  },
  'WhatsAppInboxController.template': {
    reason: 'Same visibility and write rule as the reply (WhatsAppInboxService.load + assertCanAct).',
    test: 'modules/whatsapp-inbox/whatsapp-inbox.e2e.spec.ts',
    proof: "// WhatsApp template: another agent's conversation is 404",
  },
  'WhatsAppInboxController.sendLink': {
    reason: 'Same visibility and write rule as the reply; the link needs the matched record.',
    test: 'modules/whatsapp-inbox/whatsapp-inbox.e2e.spec.ts',
    proof: "// WhatsApp send-link: another agent's conversation is 404",
  },
  'WhatsAppInboxController.close': {
    reason: 'Same visibility and write rule as the reply (closing with an outcome).',
    test: 'modules/whatsapp-inbox/whatsapp-inbox.e2e.spec.ts',
    proof: "// WhatsApp outcome: another agent's conversation is 404",
  },
  'WhatsAppInboxController.contacted': {
    reason: 'Same visibility and write rule as the reply ("We contacted them": the chat stops waiting).',
    test: 'modules/sales-bot/sales-bot-report.e2e.spec.ts',
    proof: "// WhatsApp contacted: another agent's conversation is 404",
  },
  'WhatsAppInboxController.link': {
    reason: 'Same visibility and write rule as the reply (linking the lead to a record).',
    test: 'modules/whatsapp-inbox/whatsapp-inbox.e2e.spec.ts',
    proof: "// WhatsApp link to a record: another agent's conversation is 404",
  },
  'WhatsAppInboxController.take': {
    reason: 'A call agent takes only an unassigned conversation, for himself; one with another agent is 404.',
    test: 'modules/whatsapp-inbox/whatsapp-inbox.e2e.spec.ts',
    proof: "// WhatsApp take: a conversation already with another agent is 404",
  },
  'WhatsAppInboxController.assign': {
    reason: "A Team Lead or Manager reassigns only conversations they can see (their team's or unassigned).",
    test: 'modules/whatsapp-inbox/whatsapp-inbox.e2e.spec.ts',
    proof: "// WhatsApp assign: another team's Team Lead cannot see it (404)",
  },
  'WhatsAppInboxController.call': {
    reason: 'Only the agent the conversation is assigned to calls it (WhatsAppInboxService.load + assertCanAct); others get 404.',
    test: 'modules/whatsapp-inbox/whatsapp-review-fixes.e2e.spec.ts',
    proof: '// Another agent cannot call it (he cannot even see it).',
  },
  'WhatsAppInboxController.registrationPrefill': {
    reason: 'Same visibility and write rule as the reply: the prefill reference is issued for that agent only.',
    test: 'modules/whatsapp-inbox/whatsapp-review-fixes.e2e.spec.ts',
    proof: "// WhatsApp registration prefill: another agent's conversation is 404",
  },
  'ReferralLeadStaffController.call': {
    reason: 'Only the agent the partner lead is assigned to calls it (WhatsAppInboxService.callLead); others get 404.',
    test: 'modules/whatsapp-inbox/whatsapp-review-fixes.e2e.spec.ts',
    proof: '// Partner lead call: only the agent who has the lead (404 for another)',
  },
  'ReferralLeadStaffController.registrationPrefill': {
    reason: 'Only the agent the partner lead is assigned to (WhatsAppInboxService.leadRegistrationPrefill); others get 404.',
    test: 'modules/whatsapp-inbox/whatsapp-review-fixes.e2e.spec.ts',
    proof: '// Partner lead registration prefill: only the agent who has the lead (404 for another)',
  },
  'ReferralLeadStaffController.take': {
    reason: 'A call agent takes only an unassigned partner lead, for himself; one with another agent is 404.',
    test: 'modules/referral/referral-lead.e2e.spec.ts',
    proof: "// Partner lead take: a lead already with another agent is 404",
  },
  'ReferralLeadStaffController.close': {
    reason: 'Only the agent the partner lead is assigned to (or a Team Lead / Manager over him) closes it; others get 404.',
    test: 'modules/referral/referral-lead.e2e.spec.ts',
    proof: "// Partner lead outcome: another agent's lead is 404",
  },
  'ReferralLeadStaffController.assign': {
    reason: "A Team Lead or Manager reassigns only partner leads they can see (their team's or unassigned).",
    test: 'modules/referral/referral-lead.e2e.spec.ts',
    proof: "// Partner lead assign: another team's Team Lead cannot see it (404)",
  },

  // ---------------------------------------------------------------- audit, notifications
  'AuditController.getAuditLogById': {
    reason: 'A Team Lead reads only rows about their own team (OwnTeam); anything else is 404.',
    test: 'common/rbac/service-scoped-routes.e2e.spec.ts',
    proof: "a Team Lead cannot open another team's audit row",
  },
  'NotificationController.done': {
    reason: "Only the recipient's own notification; anyone else's is 404.",
    test: 'modules/notification/phase-21-task-6-notifications.spec.ts',
    proof: '/notifications/${info!.id}/done`, {})).status).toBe(404)',
  },
  'NotificationController.seenOne': {
    reason: "Only the recipient's own notification; anyone else's is 404.",
    test: 'modules/notification/phase-21-task-6-notifications.spec.ts',
    proof: '/notifications/${mine!.id}/seen`)).status).toBe(404)',
  },

  // ---------------------------------------------------------------- Laboura Field fixes (21 Nov)
  'ScreensFieldController.updatePin': {
    reason: 'Only the field agent the open verification visit is assigned to moves its pin; anyone else gets 404 (FieldWorkExtrasService.updatePin).',
    test: 'modules/field-visit/field-fixes-21nov.e2e.spec.ts',
    proof: "await http().post(path).set(authOf(fa2)).send({ ...SHOP, accuracy: 8, reason: 'Pin is on the next street' }).expect(404);",
  },
  'ScreensFieldController.followUp': {
    reason: "Only the field agent the follow-up task is assigned to reads it; anyone else's is 404 (FieldWorkExtrasService.followUp).",
    test: 'modules/field-visit/field-fixes-21nov.e2e.spec.ts',
    proof: 'await http().get(`/field-work/follow-ups/${task.id}`).set(authOf(fa2)).expect(404);',
  },
  'FieldAssignmentsController.reassign': {
    reason: "A Team Lead moves a visit only between his own field agents, a Manager inside his line; field agents are refused (FieldHandoverService.assertMayMove).",
    test: 'modules/field-visit/field-fixes-21nov.e2e.spec.ts',
    proof: "await http().post(path).set(authOf(leadB)).send({ assignedStaffId: fb1.id, reason: 'Closer to the shop' }).expect(403);",
  },

  // ---------------------------------------------------------------- ID check (PR #135)
  'AadhaarQrController.view': {
    reason:
      "A Team Lead opens a person's ID check only for their own team's registrations (IdCheckAccessService) or, under rev 169, one they may check for another team of their city (OtherIdApprovalService); anything else is 404. Every view is audited.",
    test: 'modules/aadhaar-qr/aadhaar-qr.e2e.spec.ts',
    proof: "expect((await get(otherLead, `/identity/job-seekers/${s.id}/aadhaar-check`)).status).toBe(404);",
  },
  'AadhaarQrController.decideOtherId': {
    reason:
      "22 Nov: the Team Lead's \"Looks right\" / \"Fake\" from the job seeker's page. Who may decide is OtherIdApprovalService.rightFor (in decideRegistration and again in OtherIdService.recordDecision): the Team Lead of the registering agent's team, another Team Lead of the city only when that team has none, never the registrar; anyone else is 403.",
    test: 'modules/aadhaar-qr/aadhaar-qr.e2e.spec.ts',
    proof: "expect((await post(otherLead, `/identity/job-seekers/${s.id}/other-id/decision`, { verdict: 'ok' })).status).toBe(403);",
  },

  // ---------------------------------------------------------------- attendance
  'AttendanceController.approve': {
    reason: "Only the person's own Team Lead (reportsTo/teamLeadId), their Manager or the CEO; never one's own.",
    test: 'common/rbac/service-scoped-routes.e2e.spec.ts',
    proof: "another team's Team Lead cannot approve a system problem",
  },
  'AttendanceController.setShift': {
    reason: "Own shifts (21 Nov): only the person's Team Lead, a Manager over them (personIsUnder) or the CEO; never one's own.",
    test: 'modules/attendance/attendance-21nov.spec.ts',
    proof: "set('Authorization', `Bearer ${tokenFor(otherLead)}`).send({ shiftStart: '12:00', shiftEnd: '21:00' }).expect(403)",
  },
  'AttendanceController.logOutPerson': {
    reason: "Log out a person (owner, 19 Dec 2026): only their Team Lead, a Manager over them or the CEO (canManage); anyone else 404, oneself 403.",
    test: 'modules/whatsapp-inbox/whatsapp-morning-share.e2e.spec.ts',
    proof: "post(`/attendance/people/${agentA.id}/log-out`).set('Authorization', bearer(otherTl)).send({}).expect(404)",
  },
  'AttendanceController.reopen': {
    reason: "Reopen today (21 Nov): only the person's Team Lead, a Manager over them or the CEO (canManage); never one's own day.",
    test: 'modules/attendance/attendance-21nov.spec.ts',
    proof: "post(tokenFor(otherLead), `/attendance/days/${day.id}/reopen`, { reason: 'Logged out by mistake' }).expect(403)",
  },
  'AttendanceController.changeDay': {
    reason: "Only the person's Team Lead, their Manager or the CEO; never one's own day.",
    test: 'modules/attendance/phase-21-task-3-day-rules.spec.ts',
    proof: "changeDay(leadB, day.id, { dayType: 'full', reason: 'other team' })).status).toBe(403)",
  },
  'AttendanceController.timeline': {
    reason: 'Only someone above the person in the reporting line, or the CEO (canSee); call agents, field agents and Finance are refused at the route.',
    test: 'common/rbac/service-scoped-routes.e2e.spec.ts',
    proof: "another team's Team Lead cannot read a person's day timeline",
  },
  'AttendanceController.dayHistory': {
    reason: 'The person themselves or someone above them in the reporting line (canSee).',
    test: 'common/rbac/service-scoped-routes.e2e.spec.ts',
    proof: "another team's Team Lead cannot read a day's history",
  },
  'AttendanceRequestsController.approve': {
    reason: "Decided only by the person's Team Lead or Manager in their line; never one's own.",
    test: 'modules/attendance/phase-21-task-4-leave-corrections.spec.ts',
    proof: "decide(managerB, 'leave', own.body.id, 'approve')).status).toBe(403)",
  },
  'AttendanceRequestsController.reject': {
    reason: "Same decider rule as approve (AttendanceRequestsService.decide).",
    test: 'common/rbac/service-scoped-routes.e2e.spec.ts',
    proof: 'TL from another team cannot reject an attendance request (403)',
  },
  'AttendanceRequestsController.forward': {
    reason: "Only the person's own Team Lead forwards (personIsUnder).",
    test: 'common/rbac/service-scoped-routes.e2e.spec.ts',
    proof: '// POST /attendance/requests/:kind/:id/forward: TL from another team is refused (403)',
  },

  // ---------------------------------------------------------------- flags and requests
  'ReviewFlagController.resolve': {
    reason: "A Team Lead resolves only flags about their own team's people (assertCanResolve).",
    test: 'modules/review-flag/review-flag.spec.ts',
    proof: "TL2 trying to resolve TL1 flag",
  },
  'RequestsController.resolveFlag': {
    reason: 'Only the flag owner in the caller\'s team or tree resolves it (FlagEscalationService).',
    test: 'common/rbac/service-scoped-routes.e2e.spec.ts',
    proof: '// POST /requests/flags/:id/resolve: TL from another team is refused (404)',
  },
  'RequestsController.escalateFlag': {
    reason: 'Only the flag owner sends it up, one level at a time, inside their team or tree.',
    test: 'common/rbac/service-scoped-routes.e2e.spec.ts',
    proof: '// POST /requests/flags/:id/escalate: TL from another team is refused (404)',
  },
  'RequestsController.get': {
    reason: "A request outside the caller's team or tree is not found (RequestsService.one).",
    test: 'modules/requests/requests.e2e.spec.ts',
    proof: "expect((await get(leadB, `/requests/${ref}`)).status).toBe(404)",
  },
  'RequestsController.decide': {
    reason: 'Only the decider the request is waiting with, in their team or tree.',
    test: 'modules/requests/requests.e2e.spec.ts',
    proof: "expect((await post(leadA, `/requests/${ref}/decide`, { decision: 'approved' })).status).toBe(403)",
  },
  'RequestsController.forward': {
    reason: 'Only a Team Lead, for a request waiting with them in their own team.',
    test: 'common/rbac/service-scoped-routes.e2e.spec.ts',
    proof: 'TL from another team cannot forward a request on the Requests screen (refused)',
  },

  // ---------------------------------------------------------------- money and pay
  'PaymentController.resendPayment': {
    reason: 'City-wide (role table): agents work with every job seeker; Team Leads and Managers are not admitted.',
    test: 'common/rbac/service-scoped-routes.e2e.spec.ts',
    proof: '// POST /payments/:id/resend: agents (city-wide) and the CEO only; a Team Lead is refused (403)',
  },
  'PaymentController.copyResendLink': {
    reason: 'Same rule as the resend (23 Dec 2026): agents only for an account they hold (assertAccountAgentForPayment), Finance any.',
    test: 'modules/consent/copy-links-everywhere.e2e.spec.ts',
    proof: '// POST /payments/:id/resend/copy: an agent who does not hold the account is refused (403)',
  },
  'PayrollSelfController.one': {
    reason: "The parameter is a month: the caller's own payslip only.",
    test: 'modules/finance/finance-b.e2e.spec.ts',
    proof: "get(`/payroll/my-payslips/${MONTH}`).set(as('bala')).expect(404)",
  },

  // ---------------------------------------------------------------- sessions, codes, devices, staff
  'StaffSessionController.revokeSession': {
    reason: "Below Manager: only one's own sessions; Managers their tree (AuthService.revokeSession).",
    test: 'common/auth/manager-session-scope.spec.ts',
    proof: "below Manager: only their own sessions; another person’s session is 403",
  },
  'LoginCodeController.reveal': {
    reason: "A Team Lead reveals codes only for their own team's people.",
    test: 'modules/login-code/login-code.spec.ts',
    proof: '.post(`/login-codes/${other.id}/reveal`)',
  },
  'LoginCodeController.refuse': {
    reason: 'Same rule as reveal (LoginCodeService.assertCanHandle).',
    test: 'common/rbac/service-scoped-routes.e2e.spec.ts',
    proof: '// POST /login-codes/:id/refuse: TL from another team is refused (403)',
  },
  'PasswordResetApprovalController.reveal': {
    reason:
      "A reset code is revealed only by someone allowed to approve that person's reset (PasswordResetService.assertMayApprove): a Team Lead for their own agents, a Manager below Manager in their tree, a CEO for anyone else; never one's own.",
    test: 'modules/staff/password-reset.spec.ts',
    proof: "// POST /password-resets/:id/reveal: another team's Team Lead is refused (403)",
  },
  'PasswordResetApprovalController.refuse': {
    reason: 'Same rule as reveal (PasswordResetService.assertMayApprove).',
    test: 'modules/staff/password-reset.spec.ts',
    proof: "// POST /password-resets/:id/refuse: another team's Team Lead is refused (403)",
  },
  'StaffController.setCallRoutingPhone': {
    reason: 'Oneself, management, or the Team Lead of that person (StaffService.setCallRoutingPhone).',
    test: 'modules/staff/hidden-numbers.spec.ts',
    proof: 'expect(otherLeadRes.status).toBe(403)',
  },
  'StaffDeviceController.approve': {
    reason: "A Team Lead decides only their own team's devices (StaffDeviceService.assertCanDecide).",
    test: 'common/rbac/service-scoped-routes.e2e.spec.ts',
    proof: '// POST /staff/devices/:id/approve: TL from another team is refused (403)',
  },
  'StaffDeviceController.revoke': {
    reason: 'Same rule as approve.',
    test: 'common/rbac/service-scoped-routes.e2e.spec.ts',
    proof: '// POST /staff/devices/:id/revoke: TL from another team is refused (403)',
  },

  // ---------------------------------------------------------------- calls, missed calls, follow-ups
  'CallController.recording': {
    reason: "CallAccessGuard: a Team Lead hears only their team's calls; a call agent or a field agent only his own call once it is audited (CallService.canListen).",
    test: 'modules/call/call-scope.e2e.spec.ts',
    proof: 'get(`/calls/${ids.callB}/recording`, tokens.TLA)',
  },
  'CallController.getOne': {
    reason: 'CallAccessGuard: agents their own calls, Team Leads their team\'s.',
    test: 'modules/call/call-scope.e2e.spec.ts',
    proof: 'get(`/calls/${ids.callB}`, tokens.CAA)',
  },
  'CallController.outcome': {
    reason: 'CallAccessGuard, and the service records an outcome only for the person who made the call.',
    test: 'modules/call/call-scope.e2e.spec.ts',
    proof: 'post(`/calls/${ids.callB}/outcome`, tokens.TLA',
  },
  'CallController.simulateForTest': {
    reason: 'CallAccessGuard, and the service acts only on the caller\'s own call and only in call test mode (else 404).',
    test: 'modules/call/call-scope.e2e.spec.ts',
    proof: 'post(`/calls/${ids.callB}/test-mode`, tokens.CAA',
  },
  'CallController.linkSubject': {
    reason: "CallAccessGuard, and the service links only the caller's own call, only while it has no person, only to a record he registered in the last 2 hours (else 403/404).",
    test: 'modules/call/call-scope.e2e.spec.ts',
    proof: 'post(`/calls/${ids.callB}/subject`, tokens.CAA',
  },
  'CallController.updateNotes': {
    reason: 'CallAccessGuard, and the edit rule on call records.',
    test: 'modules/call/call-scope.e2e.spec.ts',
    proof: '.patch(`/calls/${ids.callB}`)',
  },
  'TelephonyController.assignCallback': {
    reason: 'TelephonyService: agents only unassigned or their own missed calls, Team Leads within their team.',
    test: 'modules/telephony/callback-team-scope.spec.ts',
    proof: 'cannot move one someone else holds',
  },
  'TelephonyController.completeCallback': {
    reason: 'TelephonyService: agents their own or unassigned, Team Leads their team\'s.',
    test: 'modules/telephony/callback-team-scope.spec.ts',
    proof: 'complete only their own or unassigned missed calls',
  },
  'ContactOutcomeController.correct': {
    reason: "ContactOutcomeService.correct: the agent changes only his own outcome on the day he recorded it; later only his Team Lead (own team), his Manager (own tree) or the CEO, with a reason; anyone else is 403.",
    test: 'modules/contact-outcome/contact-outcome.e2e.spec.ts',
    proof: "// correct: another team's Team Lead is refused",
  },
  'InterviewController.recordCallReply': {
    reason: "The reply is recorded on the caller's own answered offer call (CallService.recordOutcome: maker only).",
    test: 'common/rbac/service-scoped-routes.e2e.spec.ts',
    proof: 'another agent cannot record a reply on someone else\'s offer call (POST /interviews/:id/call-reply, 403)',
  },
  'InterviewChangeController.options': {
    reason: '4 Dec 2026: InterviewChangeService.assertMayChange — a field agent only at his own businesses (403), a Team Lead only his team\'s interviews (403), a Manager only his tree\'s (404); call agents and the CEO any.',
    test: 'modules/vacancy/interview-change.e2e.spec.ts',
    proof: "// change options: another field agent's business is refused (403)",
  },
  'InterviewChangeController.reschedule': {
    reason: 'Same scope as the options (assertMayChange), checked again on the write; agents also stop after 2 changes of one chain.',
    test: 'modules/vacancy/interview-change.e2e.spec.ts',
    proof: "// Change time: a field agent on another agent's business is refused (403)",
  },
  'InterviewChangeController.cancel': {
    reason: 'Same scope as the options (assertMayChange), checked again on the write.',
    test: 'modules/vacancy/interview-change.e2e.spec.ts',
    proof: "// Cancel: a Team Lead of another team is refused (403)",
  },
  'InterviewController.recordShopCheck': {
    reason: "25 Nov (B6): an agent records the shop answer only on his own answered call to that candidate after the interview, or from his own WhatsApp conversation with him (InterviewService.recordShopCheckByStaff); Team Leads and above may record it.",
    test: 'modules/business/business-auto-verification.e2e.spec.ts',
    proof: "// shop check: another agent's call is refused (403)",
  },
  'InterviewController.resendResultLink': {
    reason: "4 Dec 2026: a field agent only for his own account business or an interview he booked, a Team Lead only for his own team's, a Manager inside his tree (else 404), call agents and the CEO any (InterviewService.resendOwnerResultLink).",
    test: 'modules/vacancy/interview-resend-result.spec.ts',
    proof: "// resend result link: another agent's business is refused (403)",
  },
  'InterviewController.copyResultLink': {
    reason: 'Same scope as the resend (23 Dec 2026): InterviewService.copyOwnerResultLink asks assertCanResendResultLink.',
    test: 'modules/vacancy/interview-resend-result.spec.ts',
    proof: "// copy result link: another agent's business is refused (403), nothing is sent",
  },
  'CallWorkController.markChasing': {
    reason: "12 Dec 2026 (matchmaker console): MatchmakerService.markChasing lets a call agent mark only his OWN chase task (403 for another agent's); an unassigned one is claimed by the first matchmaker or no-lane agent; the supply lane is refused (403); a task that is not a chase is 404.",
    test: 'modules/screens-call-agent/matchmaker.e2e.spec.ts',
    proof: "// matchmaker mark chasing: another agent's chase is refused (403)",
  },
  'InterviewController.sendStaffResultOtp': {
    reason: "12 Dec 2026 (matchmaker console): scope is InterviewService.assertCanResendResultLink inside InterviewStaffResultService — call agents and the CEO any, a Team Lead only his team's (403), a Manager only his tree's (404); a field agent has no route.",
    test: 'modules/vacancy/interview-staff-result.spec.ts',
    proof: "// staff result otp: a Team Lead of another team is refused (403)",
  },
  'InterviewController.recordStaffResult': {
    reason: "12 Dec 2026 (matchmaker console): scope is InterviewService.assertCanResendResultLink; without the owner's code only on the agent's OWN answered call to that business after the slot ended (403 otherwise), a note is required, and a no-show also needs no field arrival mark and no 'offered yes' answer (409).",
    test: 'modules/vacancy/interview-staff-result.spec.ts',
    proof: "// staff result: another agent's call is refused (403)",
  },
  'FollowUpController.getIntroducedBusinesses': {
    reason: 'Only introductions by the caller or their team, unless the task is theirs (FollowUpService).',
    test: 'modules/follow-up/introduced-businesses-scope.spec.ts',
    proof: 'out of scope: a Team Lead with nothing in scope gets 403',
  },
  'FollowUpController.complete': {
    reason: 'Agents only follow-ups assigned to them, Team Leads their team\'s (assertMayComplete).',
    test: 'modules/follow-up/introduced-businesses-scope.spec.ts',
    proof: 'a call or field agent completes only follow-ups assigned to them',
  },
  'GrowthController.declineWinBack': {
    reason: "A Team Lead declines only their own team's job seekers; call agents work the city-wide list.",
    test: 'modules/growth/growth-proposals.spec.ts',
    proof: '/growth/win-back/${entry.id}/decline`, staff.lead2',
  },

  // ---------------------------------------------------------------- field selling (Laboura Field)
  'FieldSellingController.business': {
    reason: 'City-wide read (role table): field agents see every business on the map; owner details only for the account agent.',
    test: 'modules/field-selling/field-selling.spec.ts',
    proof: 'but GET /screens/field-selling/businesses/:id and /candidates/:id are for field agents only (403 to a Manager)',
  },
  'FieldSellingController.matches': {
    reason: 'Only a vacancy at the field agent\'s own account business, open visit or own lead (assertWorksOnBusiness); others 404.',
    test: 'modules/field-selling/field-selling.spec.ts',
    proof: '// GET /screens/field-selling/vacancies/:id/matches: another field agent is refused (404)',
  },
  'FieldSellingController.noMore': {
    reason: 'Only a vacancy at the field agent\'s own account business, open visit or own lead (assertWorksOnBusiness); others 404.',
    test: 'modules/field-selling/field-selling.spec.ts',
    proof: '// GET /screens/field-selling/vacancies/:id/no-more: another field agent is refused (404)',
  },
  'FieldSellingController.booking': {
    reason: 'Only a vacancy at the field agent\'s own account business, open visit or own lead (assertWorksOnBusiness); others 404.',
    test: 'modules/field-selling/field-selling.spec.ts',
    proof: '// GET /screens/field-selling/vacancies/:id/booking: another field agent is refused (404)',
  },
  'FieldSellingController.candidate': {
    reason: 'City-wide read (role table): job seekers are city-wide for field agents; the card shows no phone number.',
    test: 'modules/field-selling/field-selling.spec.ts',
    proof: 'await get(`/screens/field-selling/candidates/${seeker.id}?vacancyId=${vacancy.id}`, tokenFor(manager)).expect(403);',
  },
  'FieldSellingController.interview': {
    reason: "Only an interview at the field agent's own business (field-selling-screens).",
    test: 'modules/field-selling/field-selling.spec.ts',
    proof: '// GET /screens/field-selling/interviews/:id: another field agent is refused (403)',
  },
  'FieldSellingController.placement': {
    reason: "Only a placement at the field agent's own business (field-selling-screens).",
    test: 'modules/field-selling/field-selling.spec.ts',
    proof: '// GET /screens/field-selling/placements/:id: another field agent is refused (403)',
  },
  'FieldSellingController.answer': {
    reason: 'Only the agent who made the call records the answer.',
    test: 'modules/field-selling/field-selling.spec.ts',
    proof: '// POST /field-selling/calls/:id/answer: another field agent is refused (403)',
  },
  'FieldSellingController.dialpadResult': {
    reason: 'Only the agent who opened the dial pad saves how the call went.',
    test: 'modules/field-selling/field-selling.spec.ts',
    proof: '// POST /field-selling/dialpad-calls/:id/result: another field agent is refused (404)',
  },
  'FieldSellingController.missedCall': {
    reason: 'Only the agent who made the call sees what happened after it went unanswered.',
    test: 'modules/field-selling/field-selling.spec.ts',
    proof: '// GET /field-selling/calls/:id/missed: another field agent is refused (404)',
  },
  'FieldSellingController.handOver': {
    reason: "Only an interview at the field agent's own business (interviewFor).",
    test: 'modules/field-selling/field-selling.spec.ts',
    proof: '// POST /field-selling/interviews/:id/hand-over: another field agent is refused (403)',
  },
  'FieldSellingController.ownerOtp': {
    reason: "Only an interview at the field agent's own business (interviewFor).",
    test: 'modules/field-selling/field-selling.spec.ts',
    proof: '// POST /field-selling/interviews/:id/owner-otp: another field agent is refused (403)',
  },
  'FieldSellingController.decision': {
    reason: "Only an interview at the field agent's own business (interviewFor).",
    test: 'modules/field-selling/field-selling.spec.ts',
    proof: '// POST /field-selling/interviews/:id/decision: another field agent is refused (403)',
  },
  'FieldSellingController.meet': {
    reason: "Only an interview at the field agent's own business (interviewFor).",
    test: 'modules/field-selling/field-selling.spec.ts',
    proof: '// POST /field-selling/interviews/:id/meet: another field agent is refused (403)',
  },
  'FieldSellingController.arrival': {
    reason: "Only an interview at the field agent's own business (interviewFor).",
    test: 'modules/field-selling/field-selling.spec.ts',
    proof: '// POST /field-selling/interviews/:id/arrival: another field agent is refused (403)',
  },
  'FieldSellingController.like': {
    reason: "The vacancy must be at the field agent's own account business (vacancyFor).",
    test: 'modules/field-selling/field-selling.spec.ts',
    proof: "favourites/${yes.id}`).set('Authorization', `Bearer ${otherToken}`).expect(403)",
  },
  'FieldSellingController.unlike': {
    reason: "The vacancy must be at the field agent's own account business (vacancyFor).",
    test: 'modules/field-selling/field-selling.spec.ts',
    proof: '// DELETE /field-selling/vacancies/:id/favourites/:jobSeekerId: another field agent is refused (403)',
  },
  'FieldSellingController.ownerCallOutcome': {
    reason: 'Only the agent who made the call records its outcome.',
    test: 'modules/field-selling/field-selling.spec.ts',
    proof: '// POST /field-selling/owner-calls/:id/outcome: another field agent is refused (403)',
  },
  'FieldSellingController.ownerSays': {
    reason: "Only a placement at the field agent's own business (assertActsOnBusiness).",
    test: 'modules/field-selling/field-selling.spec.ts',
    proof: '// POST /field-selling/placements/:id/owner-says: another field agent is refused (403)',
  },

  // ---------------------------------------------------------------- field visits
  'FieldVisitController.get': {
    reason: 'Only the field agent who started the visit (ownVisit); others 404.',
    test: 'modules/field-visit/field-visits.spec.ts',
    proof: '// GET /field-visits/:id: another field agent is refused (404)',
  },
  'FieldVisitController.outcome': {
    reason: 'Only the field agent who started the visit (ownVisit); others 404.',
    test: 'modules/field-visit/field-visits.spec.ts',
    proof: '// POST /field-visits/:id/outcome: another field agent is refused (404)',
  },
  'FieldVisitController.proof': {
    reason: 'Only the field agent who started the visit (ownVisit); others 404.',
    test: 'modules/field-visit/field-visits.spec.ts',
    proof: '// POST /field-visits/:id/proof: another field agent is refused (404)',
  },
  'FieldVisitController.verify': {
    reason: 'Only the field agent who started the visit (ownVisit); others 404.',
    test: 'modules/field-visit/field-visits.spec.ts',
    proof: '// POST /field-visits/:id/verify: another field agent is refused (404)',
  },
  'FieldVisitController.changeResult': {
    reason: 'Only the field agent who started the visit (ownVisit); others 404. Never once onboarded (rev 188).',
    test: 'modules/field-visit/field-visit-redesign.spec.ts',
    proof: '// POST /field-visits/:id/change-result: another field agent is refused (404)',
  },
  'FieldVisitController.closeRevisit': {
    reason: 'Only the field agent whose revisit it is (his visit, or one handed over to him on a teammate\'s leave); anyone else gets 404. Nothing is deleted.',
    test: 'modules/field-visit/field-visit-simple-22nov.spec.ts',
    proof: '// POST /field-visits/:id/close-revisit: another field agent is refused (404)',
  },
  'FieldVisitController.arrived': {
    reason: 'Only the field agent attending that interview marks the candidate arrived.',
    test: 'modules/field-visit/field-visits.spec.ts',
    proof: 'const path = `/field-visits/interviews/${interview.id}/arrived`;',
  },
  'BusinessController.sendVisitOwnerOtp': {
    reason: 'Only the field agent the visit assignment is given to (BusinessVerificationService.sendOwnerOtp).',
    test: 'common/rbac/service-scoped-routes.e2e.spec.ts',
    proof: 'another field agent cannot ask for the owner OTP on a visit given to someone else (403)',
  },
  'ScreensFieldController.businessPage': {
    reason: "City-wide read (role table, rev 188): any business can be opened; another agent's is view-only (canAct false, no contact, no actions); other roles 403.",
    test: 'modules/screens-field/field-redesign.spec.ts',
    proof: '// GET /field-work/businesses/:ref/page: another agent gets the view-only page',
  },
  'ScreensFieldController.agreement': {
    reason: "Only the field agent's own business (fieldAgentCanAct); another agent's is 403 NOT_YOUR_BUSINESS.",
    test: 'modules/screens-field/field-redesign.spec.ts',
    proof: '// GET /field-work/businesses/:ref/agreement: another field agent is refused (403)',
  },
  'ScreensFieldController.resendAgreement': {
    reason: "Only the field agent's own business (fieldAgentCanAct); another agent's is 403 NOT_YOUR_BUSINESS.",
    test: 'modules/screens-field/field-redesign.spec.ts',
    proof: '// POST /field-work/businesses/:ref/agreement-link: another field agent is refused (403)',
  },
  'ScreensFieldController.copyAgreement': {
    reason: "Same rule as the resend (23 Dec 2026): only the field agent's own business (ownBusiness); another agent's is 403.",
    test: 'modules/screens-field/field-redesign.spec.ts',
    proof: '// POST /field-work/businesses/:ref/agreement-link/copy: another field agent is refused (403)',
  },
  'ScreensFieldController.jobSeekerPage': {
    reason: "Only the field agent's own job seekers (registered by him or assigned to him, peopleOwnedBy); anyone else's is 404; other roles 403.",
    test: 'modules/screens-field/field-people.spec.ts',
    proof: '// GET /field-work/job-seekers/:ref/page: another field agent gets 404',
  },
  'ScreensFieldController.business': {
    reason: 'City-wide read (role table): field agents see every business on the map (guide); full details only for their own; other roles 403.',
    test: 'common/auth/app-roles.spec.ts',
    proof: "/field-work/businesses/BZ-NONE').set('Authorization', `Bearer ${token}`).expect(403)",
  },

  // ---------------------------------------------------------------- call agent console
  'ScreensCallRegistrationController.record': {
    reason: "The service opens a record only if the caller may read it (assertCanRead, OwnTeam for Team Leads).",
    test: 'modules/screens-call-registration/screens-call-registration.service.spec.ts',
    proof: 'denies a Team Lead a record outside their team',
  },
  'CallWorkController.profile': {
    reason: 'City-wide read (role table): call agents work with every job seeker; phone numbers come masked; other roles 403.',
    test: 'common/rbac/service-scoped-routes.e2e.spec.ts',
    proof: '// GET /call-work/people/:ref: for call agents only (403 to a Team Lead)',
  },
  'CallWorkController.jobs': {
    reason: 'City-wide read (role table): matching jobs for any job seeker, for call agents only.',
    test: 'common/rbac/service-scoped-routes.e2e.spec.ts',
    proof: '// GET /call-work/people/:ref/jobs: for call agents only (403 to a Team Lead)',
  },
  'CallWorkController.registrationStatus': {
    reason: 'City-wide read (role table), as the profile: for call agents only; a matchmaker-lane agent gets 403 for a job seeker; no amount, no ID last 4, and a business the agent does not hold comes without the signer and the proofs (M2).',
    test: 'modules/screens-call-agent/registration-status.e2e.spec.ts',
    proof: '// GET /call-work/people/:ref/registration-status: for call agents only (403 to a Team Lead)',
  },
  'CallWorkController.call': {
    reason: 'Only the call agent who made the call.',
    test: 'modules/screens-call-agent/call-work.spec.ts',
    proof: "/call-work/calls/${call.id}`).set('Authorization', `Bearer ${tokenFor(idleAgent)}`).expect(403)",
  },
  'CallWorkController.followUp': {
    reason: "Only a follow-up on the call agent's own list.",
    test: 'common/rbac/service-scoped-routes.e2e.spec.ts',
    proof: "another call agent cannot open a follow-up that is not on their list",
  },
  'CallWorkController.incoming': {
    reason: 'Only a missed call that rang this call agent.',
    test: 'modules/screens-call-agent/call-work.spec.ts',
    proof: '// GET /call-work/incoming/:callbackTaskId: a call agent it did not ring is refused (403)',
  },

  // ---------------------------------------------------------------- Person page (23 Dec 2026)
  'PersonTimelineController.jobSeeker': {
    reason: "PersonTimelineService.mayOpen: a call agent opens every job seeker unless he is in the matchmaker lane (403), a Team Lead or Manager only his team's or tree's or an unowned one (404 otherwise, the profile's own section filter), the CEO everyone. Chat text only for the chat's agent and his seniors. A rupee amount only for the CEO.",
    test: 'modules/person-timeline/person-timeline.e2e.spec.ts',
    proof: '// scope: a Team Lead cannot open another team',
  },
  'PersonTimelineController.business': {
    reason: "PersonTimelineService.mayOpen: a call agent opens every business, a Team Lead or Manager only his team's or tree's or an unowned one (404 otherwise, the profile's own section filter), the CEO everyone. Chat text only for the chat's agent and his seniors. A rupee amount only for the CEO.",
    test: 'modules/person-timeline/person-timeline.e2e.spec.ts',
    proof: '// scope: a Team Lead cannot open another team business',
  },
  // ---------------------------------------------------------------- One-page business profile (28 Dec 2026)
  'ProfileBusinessController.business': {
    reason: "ProfileBusinessService asks PersonTimelineService.mayOpen: a call agent opens every business, a Team Lead or Manager only his team's or tree's or an unowned one (404 otherwise), the CEO everyone. A Manager gets no amount and no fee percentage; agents and Team Leads one link's price, never a total.",
    test: 'modules/profile-business/profile-business.e2e.spec.ts',
    proof: '// scope: a Team Lead cannot open another team business profile',
  },
  // ---------------------------------------------------------------- One-page job seeker profile (28 Dec 2026)
  'ProfileJobSeekerController.profile': {
    reason: "ProfileJobSeekerService.open applies the person timeline's own scope (PersonTimelineService.mayOpen): a Team Lead or Manager only his team's or tree's or an unowned person, a call agent every job seeker unless in the matchmaker lane, the CEO everyone. Outside it is 404 on reading and on editing. No rupee amount to a Manager, no totals to agents or Team Leads.",
    test: 'modules/profile-job-seeker/profiles-job-seeker.e2e.spec.ts',
    proof: '// scope: another team cannot open this job seeker',
  },
  'ProfileJobSeekerController.update': {
    reason: "ProfileJobSeekerService.open applies the person timeline's own scope (PersonTimelineService.mayOpen): a Team Lead or Manager only his team's or tree's or an unowned person, a call agent every job seeker unless in the matchmaker lane, the CEO everyone. Outside it is 404 on reading and on editing. No rupee amount to a Manager, no totals to agents or Team Leads.",
    test: 'modules/profile-job-seeker/profiles-job-seeker.e2e.spec.ts',
    proof: '// scope: another team cannot edit this job seeker',
  },
  // ---------------------------------------------------------------- Agent day (21 Dec 2026)
  'StaffDayController.day': {
    reason: "StaffDayService opens only a call or field agent the viewer may see (AttendanceDaysService.canSee: the CEO everyone, a Manager their tree, a Team Lead their own team); another team's agent, a Team Lead or a made-up id is 404. Counts only, no rupee amount.",
    test: 'modules/staff-day/staff-day.e2e.spec.ts',
    proof: "// agent day: another team's agent is 404 for a Team Lead",
  },

  // ---------------------------------------------------------------- Team Lead portal
  'TeamLeadController.agent': {
    reason: "Only an agent in the Team Lead's own team; others are 404.",
    test: 'modules/screens-team-lead/team-lead.e2e.spec.ts',
    proof: "get(lead, `/team-lead/agents/${outsider.id}`)).status).toBe(404)",
  },
  'TeamLeadController.addNote': {
    reason: "Only an agent in the Team Lead's own team; others are 404.",
    test: 'modules/screens-team-lead/team-lead.e2e.spec.ts',
    proof: "post(otherLead, `/team-lead/agents/${caller.id}/notes`, { text: 'x' })).status).toBe(404)",
  },
  'TeamLeadController.moveBusiness': {
    reason: "Only a business of the Team Lead's own team, to an agent of their own team.",
    test: 'modules/screens-team-lead/team-lead.e2e.spec.ts',
    proof: "post(otherLead, `/team-lead/businesses/${business.id}/move`, { toStaffId: fielder2.id })).status).toBe(403)",
  },
  'TeamLeadController.selfie': {
    reason: "Only a registration by the Team Lead's own team.",
    test: 'common/rbac/service-scoped-routes.e2e.spec.ts',
    proof: '// GET /team-lead/registrations/:id/selfie: TL from another team is refused (404)',
  },
  'TeamLeadController.checkRegistration': {
    reason: "Only a registration by the Team Lead's own team.",
    test: 'modules/screens-team-lead/team-lead.e2e.spec.ts',
    proof: "post(otherLead, `/team-lead/registrations/${seeker.id}/check`, { verdict: 'ok' })).status).toBe(404)",
  },
  'TeamLeadController.visitPhotos': {
    reason: "Only a visit by the Team Lead's own team.",
    test: 'modules/screens-team-lead/team-lead.e2e.spec.ts',
    proof: "get(otherLead, `/team-lead/visits/${visit.id}/photos`)).status).toBe(404)",
  },
  'TeamLeadRecordsController.jobSeeker': {
    reason: "Team Lead portal records (rev 194): only his team's records or unowned ones in his city (RecordSectionsService viewable filter); anything else is 404.",
    test: 'modules/screens-team-lead/team-lead-records.e2e.spec.ts',
    proof: '// TL records: job seeker profile',
  },
  'TeamLeadRecordsController.jobSeekerSelfie': {
    reason: "Team Lead portal records (rev 194): only his team's records or unowned ones in his city (RecordSectionsService viewable filter); anything else is 404.",
    test: 'modules/screens-team-lead/team-lead-records.e2e.spec.ts',
    proof: '// TL records: job seeker selfie',
  },
  'TeamLeadRecordsController.business': {
    reason: "Team Lead portal records (rev 194): only his team's records or unowned ones in his city (RecordSectionsService viewable filter); anything else is 404.",
    test: 'modules/screens-team-lead/team-lead-records.e2e.spec.ts',
    proof: '// TL records: business profile',
  },
  'TeamLeadRecordsController.visitPhotos': {
    reason: "Team Lead portal records (rev 194): only his team's records or unowned ones in his city (RecordSectionsService viewable filter); anything else is 404.",
    test: 'modules/screens-team-lead/team-lead-records.e2e.spec.ts',
    proof: '// TL records: visit photos',
  },
  'TeamLeadRecordsController.ownerPhotos': {
    reason: "25 Nov (rev 211): the owner's photos of a business in the Team Lead's view only (RecordSectionsService viewable filter); anything else is 404.",
    test: 'modules/business/business-auto-verification.e2e.spec.ts',
    proof: "// TL owner photos: another team's business is 404",
  },
  'TeamLeadRecordsController.vacancy': {
    reason: "Team Lead portal records (rev 194): only his team's records or unowned ones in his city (RecordSectionsService viewable filter); anything else is 404.",
    test: 'modules/screens-team-lead/team-lead-records.e2e.spec.ts',
    proof: '// TL records: vacancy profile',
  },
  'TeamLeadRecordsController.placement': {
    reason: "Team Lead portal records (rev 194): only his team's records or unowned ones in his city (RecordSectionsService viewable filter); anything else is 404.",
    test: 'modules/screens-team-lead/team-lead-records.e2e.spec.ts',
    proof: '// TL records: placement profile',
  },
  'TeamLeadRecordsController.partnerPhoto': {
    reason: "Team Lead portal records (rev 194): only his team's records or unowned ones in his city (RecordSectionsService viewable filter); anything else is 404.",
    test: 'modules/screens-team-lead/team-lead-records.e2e.spec.ts',
    proof: '// TL records: partner photo',
  },
  'TeamLeadRecordsController.partner': {
    reason: "Team Lead portal records (rev 194): only his team's records or unowned ones in his city (RecordSectionsService viewable filter); anything else is 404.",
    test: 'modules/screens-team-lead/team-lead-records.e2e.spec.ts',
    proof: '// TL records: partner profile',
  },
  'TeamLeadController.checkVisit': {
    reason: "Only a visit by the Team Lead's own team.",
    test: 'common/rbac/service-scoped-routes.e2e.spec.ts',
    proof: '// POST /team-lead/visits/:id/check: TL from another team is refused (404)',
  },
  'TeamLeadController.score': {
    reason: 'Closed for every call (410): the six-tick score was replaced by the audit form.',
    test: 'modules/screens-team-lead/team-lead.e2e.spec.ts',
    proof: "post(lead, `/team-lead/quality/${theirs.id}/score`",
  },
  'TeamLeadController.qualityAgentCalls': {
    reason: "Only an agent of the Team Lead's own team (TeamLeadScreensService.requireMember); another team's agent is 404.",
    test: 'modules/screens-team-lead/team-lead-quality.e2e.spec.ts',
    proof: '// quality: another team agent calls are 404',
  },
  'TeamLeadController.qualityCall': {
    reason: "Only a call by the Team Lead's own team (404 otherwise); his own call is 403.",
    test: 'modules/screens-team-lead/team-lead-quality.e2e.spec.ts',
    proof: '// quality: call detail of another team is 404, own call is 403',
  },
  'TeamLeadController.auditCall': {
    reason: "Only a call by the Team Lead's own team (404 otherwise); his own call is 403.",
    test: 'modules/screens-team-lead/team-lead-quality.e2e.spec.ts',
    proof: '// quality: audit of another team call is 404, own call is 403',
  },

  // ---------------------------------------------------------------- audit feedback to agents (9 Dec 2026)
  'MyQualityController.detail': {
    reason: "An agent reads only audits of his own calls that were shared with him (MyQualityService.ownShared: staffId = the signed-in person and sharedAt passed); another agent's audit, an unshared one and an unknown id are all 404.",
    test: 'modules/quality-feedback/my-quality.e2e.spec.ts',
    proof: "// my quality: another agent's audit is 404",
  },
  'MyQualityController.acknowledge': {
    reason: "Same own-and-shared check as the detail (MyQualityService.ownShared); another agent's audit is 404 and nothing changes.",
    test: 'modules/quality-feedback/my-quality.e2e.spec.ts',
    proof: "// my quality acknowledge: another agent's audit is 404",
  },
  'MyQualityController.message': {
    reason: "An agent posts only in the chat of an audit of his own calls that was shared with him (AuditThreadService.access, asAgent: staffId = the signed-in person and sharedAt passed); another agent's audit, an unshared one and an unknown id are 404 and nothing is written.",
    test: 'modules/quality-feedback/audit-thread.e2e.spec.ts',
    proof: "// audit chat agent door: another agent's audit is 404",
  },
  'AuditThreadController.read': {
    reason: "A Team Lead reads the chat only of audits of his own team's agents (OwnTeam) or of a call he audited; a Manager only within his tree (managerTreeIds) or a call he audited; the CEO everywhere. Another team's or tree's audit is 404; everyone else is refused by role.",
    test: 'modules/quality-feedback/audit-thread.e2e.spec.ts',
    proof: "// audit chat staff door read: another team's audit is 404",
  },
  'AuditThreadController.post': {
    reason: "Same access check as reading the chat (AuditThreadService.access); another team's or tree's audit is 404 and nothing is written.",
    test: 'modules/quality-feedback/audit-thread.e2e.spec.ts',
    proof: "// audit chat staff door post: another team's audit is 404",
  },

  'MyQualityController.review': {
    reason: "An agent asks for a review only of an audit of his own calls that was shared with him (staffId = the signed-in person and sharedAt passed), once and inside the flag window; another agent's audit and an unknown id are 404 and nothing is written.",
    test: 'modules/quality-feedback/quality-review.e2e.spec.ts',
    proof: "// review ask: another agent's audit is 404",
  },
  'QualityReviewController.detail': {
    reason: "A Team Lead sees a review only of his own team's agents, of an audit he wrote or one he decides (QualityReviewService.side); another team's review is 404.",
    test: 'modules/quality-feedback/quality-review.e2e.spec.ts',
    proof: "// review scope: another team's review is 404",
  },
  'QualityReviewController.decide': {
    reason: 'Only the stored decider decides, and only while he is active and the agent is still in his scope (checked on every request); anyone else in the review is 403, outside it 404.',
    test: 'modules/quality-feedback/quality-review.e2e.spec.ts',
    proof: "// review decide: the Team Lead who wrote the audit is 403",
  },
  'QualityReviewController.agree': {
    reason: "Only the agent's own Team Lead (OwnTeam) agrees; another Team Lead's is 404.",
    test: 'modules/quality-feedback/quality-review.e2e.spec.ts',
    proof: "// review agree: another team's Team Lead is 404",
  },
  'QualityReviewController.escalate': {
    reason: "Only the agent's own Team Lead (OwnTeam) sends a decided review to the Manager, within 2 working days of the decision; another team's Team Lead is 404.",
    test: 'modules/quality-feedback/quality-review.e2e.spec.ts',
    proof: "// review escalate: another team's Team Lead is 404",
  },

  // ---------------------------------------------------------------- app sign-ups (customer app)
  'SignupTrackerController.reassign': {
    reason: "A Team Lead moves only their own team's sign-ups (OwnTeam: assigned agent, else the record's registering agent) and only to their own call agents; a no-team sign-up is for Managers and the CEO.",
    test: 'modules/signup-tracker/signup-tracker.e2e.spec.ts',
    proof: "post(`/signup-tracker/${noTeam.id}/reassign`).set('Authorization', `Bearer ${token(lead1)}`)",
  },
  'SignupTrackerController.assignVisit': {
    reason: "A Team Lead assigns a business sign-up visit only for their own team's business (businessOwners, else the suggested field agent's team) and only to their own field agent.",
    test: 'modules/signup-tracker/signup-tracker.e2e.spec.ts',
    proof: "post(`/signup-tracker/visit-requests/${va1.id}/assign`).set('Authorization', `Bearer ${token(lead2)}`)",
  },
  // ---------------------------------------------------------------- Change of details from the Laboura app (7 Dec 2026)
  'CustomerDetailChangeController.list': {
    reason: "A Team Lead sees a person's pending detail changes only for his own team's records, a Manager only inside his tree (CustomerDetailChangeService.assertMayDecide); anything else is 404.",
    test: 'modules/customer-app/customer-detail-change.spec.ts',
    proof: "// detail changes list: another team's Team Lead gets 404",
  },
  'CustomerDetailChangeController.decide': {
    reason: "A Team Lead approves or rejects only his own team's records, a Manager only inside his tree (CustomerDetailChangeService.assertMayDecide); anything else is 404 before any write.",
    test: 'modules/customer-app/customer-detail-change.spec.ts',
    proof: "// detail changes decide: another team's Team Lead gets 404",
  },
  // ---------------------------------------------------------------- Call tab call log (16 Dec 2026)
  'CallTabController.redial': {
    reason: 'The number is looked up by the service only for the staff member who owns the row ("Call again" on a call-log row: callRecord.staffId or callbackTask.assignedToStaffId must be the caller); anyone else gets 404 and the browser never holds the number.',
    test: 'modules/whatsapp-inbox/call-tab.e2e.spec.ts',
    proof: "// call-tab redial: another person's row is 404",
  },
  'CallTabController.prefill': {
    reason: 'The number is looked up by the service only for the staff member who owns the row ("Register" on a call-log row: callRecord.staffId or callbackTask.assignedToStaffId must be the caller); anyone else gets 404 and the browser never holds the number.',
    test: 'modules/whatsapp-inbox/call-tab.e2e.spec.ts',
    proof: "// call-tab prefill: another person's row is 404",
  },
  'CallTabController.callMissed': {
    reason: 'The number is looked up by the service only for the staff member who owns the row ("Call again" on a missed call: callRecord.staffId or callbackTask.assignedToStaffId must be the caller); anyone else gets 404 and the browser never holds the number.',
    test: 'modules/whatsapp-inbox/call-tab.e2e.spec.ts',
    proof: "// call-tab callMissed: another person's row is 404",
  },
  'CallTabController.prefillMissed': {
    reason: 'The number is looked up by the service only for the staff member who owns the row ("Register" on a missed call: callRecord.staffId or callbackTask.assignedToStaffId must be the caller); anyone else gets 404 and the browser never holds the number.',
    test: 'modules/whatsapp-inbox/call-tab.e2e.spec.ts',
    proof: "// call-tab prefillMissed: another person's row is 404",
  },
};

/**
 * Staff or record ids taken from the query or the body (not the path) on
 * routes Team Leads or agents can reach, whose scope the service applies.
 * Keyed 'Controller.handler query:name' (or 'body:name'); same fields as above.
 */
export const SERVICE_SCOPED_INPUTS: Record<string, ServiceScopedRoute> = {
  'MatchmakingController.linkPreview query:vacancyId': {
    reason: "Owner, 28 Dec 2026: the manual link is for the CEO and call agents only, and both work city-wide (AGENTS.md §7). Team Lead, Manager, HR and Finance are 403. Read-only warnings, no phone numbers.",
    test: 'modules/matchmaking/matchmaking.e2e.spec.ts',
    proof: '// manual link preview: only the CEO and call agents',
  },
  'MatchmakingController.linkPreview query:jobSeekerId': {
    reason: "Owner, 28 Dec 2026: the manual link is for the CEO and call agents only, and both work city-wide (AGENTS.md §7). Team Lead, Manager, HR and Finance are 403. Read-only warnings, no phone numbers.",
    test: 'modules/matchmaking/matchmaking.e2e.spec.ts',
    proof: '// manual link preview: only the CEO and call agents',
  },
  // 22 Dec 2026: "Ask call team to ring". The chat id is opened with the same sight as opening the chat.
  'CallRequestController.ask body:conversationId': {
    reason: "CallRequestService opens the chat through WhatsAppInboxService.visibleConversation: a call agent only his own or an unassigned chat, a Team Lead his team's, a Manager his tree's, the CEO any; another agent's chat is 404 before anything is written. Nothing is sent to the person.",
    test: 'modules/call-request/call-request.e2e.spec.ts',
    proof: "// call request ask: another agent's chat is 404",
  },
  // 21 Dec 2026: the "same person" strip. The id only picks the number; the answer is cut to what the viewer may see.
  'ContactSummaryController.get query:conversationId': {
    reason: "ContactSummaryService answers 404 for a chat held by someone outside the viewer's scope (agent: own + nobody's; Team Lead: team; Manager: tree; CEO: all) and never returns a number or money.",
    test: 'modules/contact-summary/contact-summary.e2e.spec.ts',
    proof: "// Contact summary query:conversationId: another team's chat is 404",
  },
  'ContactSummaryController.get query:callbackTaskId': {
    reason: "ContactSummaryService answers 404 for a missed call held by someone outside the viewer's scope and never returns a number or money.",
    test: 'modules/contact-summary/contact-summary.e2e.spec.ts',
    proof: "// Contact summary query:callbackTaskId: another team's missed call is 404",
  },
  'ContactSummaryController.get query:callRecordId': {
    reason: "ContactSummaryService answers 404 for a call made by someone outside the viewer's scope and never returns a number or money.",
    test: 'modules/contact-summary/contact-summary.e2e.spec.ts',
    proof: "// Contact summary query:callRecordId: another agent's call is 404",
  },
  // 19 Dec 2026: start a WhatsApp chat with someone in our records.
  'WhatsAppInboxController.start body:subjectId': {
    reason: 'Call agents read every record (AGENTS.md §7); a Team Lead or Manager gets 404 for a record outside their line (WhatsAppInboxService.startChat → recordInScope). A chat already with another agent is refused for a call agent (409 NOT_YOURS).',
    test: 'modules/whatsapp-inbox/whatsapp-start-chat.e2e.spec.ts',
    proof: "// Start chat body:subjectId: another team's record is 404 for a Team Lead",
  },
  // 21 Dec 2026: "Start WhatsApp" with a picked saved extra number of the record.
  'WhatsAppInboxController.start body:extraNumberId': {
    reason: "startChat looks the extra number up only among the extra numbers of the record it already scoped (subjectType + subjectId, after the recordInScope check): a number of another record is 404 and is never messaged.",
    test: 'modules/extra-number/number-picker.e2e.spec.ts',
    proof: "// Start chat body:extraNumberId: a number of another record is 404",
  },
  // 19 Dec 2026: agent scorecards. staffId only picks among the people the viewer already sees.
  'ScorecardController.get query:staffId': {
    reason: 'ScorecardService.forViewer works out the people from the sign-in (agent: himself; Team Lead: peopleUnder) and refuses a staffId outside them (404), or another agent for an agent (403).',
    test: 'modules/target/scorecard.spec.ts',
    proof: '// Scorecard query:staffId: another team and another agent are refused',
  },
  // WhatsApp conversations and partner leads (rev 202): a Team Lead hands over only to their own team's call agents.
  'WhatsAppInboxController.assign body:staffId': {
    reason: "A Team Lead or Manager gives a conversation only to an active call agent under them (WhatsAppInboxService.reassign).",
    test: 'modules/whatsapp-inbox/whatsapp-inbox.e2e.spec.ts',
    proof: "// WhatsApp assign body:staffId: a Team Lead cannot hand it to another team's agent (403)",
  },
  // 18 Dec 2026: a reply may quote only a message of the same chat (quotedProviderId), else 400 before anything is sent.
  'WhatsAppInboxController.reply body:replyToMessageId': {
    reason: "The quoted message is looked up only inside the conversation already loaded with the thread's visibility and write rule (quotedProviderId); a message of any other chat is 400 and nothing is sent.",
    test: 'modules/whatsapp-inbox/whatsapp-reply-search.e2e.spec.ts',
    proof: '// WhatsApp reply body:replyToMessageId: a message of another chat is refused (400) and never quoted',
  },
  'ReferralLeadStaffController.assign body:staffId': {
    reason: "A Team Lead or Manager gives a partner lead only to an active call agent under them (ReferralLeadService.assign).",
    test: 'modules/referral/referral-lead.e2e.spec.ts',
    proof: "// Partner lead assign body:staffId: a Team Lead cannot hand it to another team's agent (403)",
  },
  'TradeController.listActive query:businessId': {
    reason: "Only picks which zone's legal minimum wage the trade list shows (rev 193); it reads the business's zone and nothing else, and any staff member may add a vacancy to any business by phone.",
    test: 'modules/trade/minimum-wage-zones.e2e.spec.ts',
    proof: "get('/trades').query({ businessId: mysuru.id }).set(as(callAgentToken)).expect(200)",
  },
  'TargetController.getOverview query:staffId': {
    reason: 'A Team Lead only their own team\'s agents, an agent only themselves (TargetOverviewService).',
    test: 'modules/target/target-overview.spec.ts',
    proof: 'team lead attempting to access an agent on another team throws 403 Forbidden',
  },
  'TargetController.getDashboard query:staffId': {
    reason: 'Same service and rule as the overview (TargetOverviewService.getOverview).',
    test: 'modules/target/target-overview.spec.ts',
    proof: 'agent attempting to access another staff member throws 403 Forbidden',
  },
  'TargetController.getMoneyAtRisk query:staffId': {
    reason: 'A Team Lead only their own team\'s agents, an agent only themselves (MoneyAtRiskService).',
    test: 'modules/target/money-at-risk.spec.ts',
    proof: 'refuses team lead accessing agent outside their team (403 Forbidden)',
  },
  'TargetController.findAll query:staffId': {
    reason: 'A Team Lead only their own team\'s agents, an agent only themselves (TargetService.listTargets).',
    test: 'common/rbac/service-scoped-routes.e2e.spec.ts',
    proof: '// GET /targets?staffId=: TL from another team is refused (403)',
  },
  'AttendanceController.month query:staffId': {
    reason: 'The person, their Team Lead or Manager, Finance or the CEO (AttendanceDaysService).',
    test: 'modules/attendance/phase-21-task-3-day-rules.spec.ts',
    proof: 'for (const viewer of [leadB, managerB, agentB]) {',
  },
  'AttendanceRequestsController.balance query:staffId': {
    reason: 'The person, their Team Lead or Manager, Finance or the CEO.',
    test: 'modules/attendance/phase-21-task-4-leave-corrections.spec.ts',
    proof: 'expect((await get(leadB, `/attendance/leave/balance?staffId=${mid.id}`)).status).toBe(403);',
  },
  'AttendanceReportsController.report query:staffId': {
    reason: 'Only people in the caller\'s team or tree.',
    test: 'modules/attendance/phase-21-task-5-attendance-reports.spec.ts',
    proof: 'expect((await get(leadB, `/attendance/report?staffId=${agentA3.id}&from=2027-06-08&to=2027-06-09`)).status).toBe(403);',
  },
  'MessageController.list query:subjectId': {
    reason: 'A Team Lead reads messages only about their own team\'s job seekers (MessagingService.canRead).',
    test: 'common/rbac/service-scoped-routes.e2e.spec.ts',
    proof: '// GET /messages?subjectId=: TL from another team is refused (403)',
  },
  'StaffSessionController.listSessions query:staffId': {
    reason: 'Ignored below Manager: Team Leads and agents only ever see their own sessions.',
    test: 'common/rbac/service-scoped-routes.e2e.spec.ts',
    proof: '// GET /staff/sessions?staffId=: ignored below Manager, a Team Lead sees only their own (not.toContain)',
  },
  'CallController.list query:subjectId': {
    reason: 'The list holds only calls by the caller (agents) or their own team (Team Leads).',
    test: 'common/rbac/service-scoped-routes.e2e.spec.ts',
    proof: '// GET /calls?subjectId=: another team\'s calls are left out (not.toContain)',
  },
  'InterviewController.list query:agentId': {
    reason: 'An agent only their own interviews; a Team Lead only their own team\'s agents.',
    test: 'common/rbac/service-scoped-routes.e2e.spec.ts',
    proof: '// GET /interviews?agentId=: TL from another team is refused (403)',
  },
  'InterviewController.list query:vacancyId': {
    reason: 'Only narrows the list, which holds only interviews proposed by the caller or their team.',
    test: 'common/rbac/service-scoped-routes.e2e.spec.ts',
    proof: '// GET /interviews?vacancyId=: another team\'s interviews are left out (not.toContain)',
  },
  'FieldSellingController.booking query:jobSeekerId': {
    reason: 'Job seekers are city-wide for field agents (role table); the vacancy\'s business is checked (assertWorksOnBusiness).',
    test: 'modules/field-selling/field-selling.spec.ts',
    proof: '// ?jobSeekerId on the booking route may name any job seeker (city-wide); the vacancy\'s business decides (404 below)',
  },
  'FieldSellingController.candidate query:vacancyId': {
    reason: 'City-wide read (role table): the vacancy only adds the fit to the card.',
    test: 'modules/field-selling/field-selling.spec.ts',
    proof: '// ?vacancyId on the candidate card only adds the fit to that vacancy; the card is a field-agent-only read (403 to a Manager)',
  },
  'BusinessController.assignVisit body:assignedStaffId': {
    reason: 'A Team Lead gives a visit only to a field agent of their own team (assertTeamLeadPicksOwnAgent).',
    test: 'common/rbac/own-team.spec.ts',
    proof: '// body:assignedStaffId on POST /businesses/:businessId/visit-assignments/:assignmentId/assign: another team\'s agent is refused',
  },
  'BusinessController.approveVerification body:accountAgentId': {
    reason: 'A Team Lead who names an account agent picks one from their own team (assertTeamLeadPicksOwnAgent).',
    test: 'common/rbac/own-team.spec.ts',
    proof: '// body:accountAgentId on POST /businesses/:id/verification/approve: another team\'s agent is refused',
  },
  'BusinessController.reassignAccountAgent body:accountAgentId': {
    reason: 'A Team Lead moves an account only to a field agent of their own team (assertTeamLeadPicksOwnAgent).',
    test: 'common/rbac/own-team.spec.ts',
    proof: '// body:accountAgentId on POST /businesses/:id/account-agent: another team\'s agent is refused',
  },
  'StatusHistoryController.getHistory query:subjectId': {
    reason: 'A Team Lead sees a trail only about or changed by their own team; anything else answers empty.',
    test: 'common/rbac/service-scoped-routes.e2e.spec.ts',
    proof: '// GET /status-history?subjectId=: another team\'s history answers empty (toEqual([]))',
  },
};
