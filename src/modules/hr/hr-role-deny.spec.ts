import 'reflect-metadata';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { AppModule } from '../../app.module';
import { ALL_STAFF_ROLES, HR_ROLE, RBAC_MATRIX, Resource } from '../../common/rbac/rbac.types';
import { collectControllers, walkRoutes } from '../../test-support/route-walk';

/**
 * Default-deny for the `hr` role (HR wave 1c, plan 4.3 and section 7). HR sees staff records only, so the
 * list of routes that admit it is written out here and is exactly what it is allowed to call: its own
 * session, who-am-I, live updates, its bell, and its own /hr routes. A new route that quietly admits HR
 * (a copied role list, a new `ALL_STAFF_ROLES`, a permission HR holds) fails this test until someone
 * adds it here on purpose.
 */
const ADMITTED = [
  // Its own session and who-am-I.
  'POST /auth/refresh',
  'POST /auth/logout',
  // Live updates for the signed-in person.
  'GET /live/events',
  // Runtime switches (21 Dec 2026): every signed-in person reads the on/off flags that apply to him (three booleans: no money, no personal data). HR cannot read the list or change a switch.
  'GET /runtime-switches/mine',
  // Complaints (10 Dec 2026): HR logs a complaint and works the staff complaints routed to it; the service scopes every row.
  'GET /complaints/',
  'GET /complaints/summary',
  'GET /complaints/:id',
  'POST /complaints/',
  'POST /complaints/:id/acknowledge',
  'POST /complaints/:id/note',
  'POST /complaints/:id/status',
  'POST /complaints/:id/resolve',
  'POST /complaints/:id/close',
  'POST /complaints/:id/reopen',
  'POST /complaints/:id/reroute',
  // The HR console.
  'GET /hr/overview',
  // HR Today (12 Dec 2026): the action-first landing page, names and dates, never money.
  'GET /hr/today',
  'GET /hr/checklists',
  'GET /hr/people/',
  'GET /hr/people/:id',
  // Week-1 certification (11 Dec 2026): HR starts, tests and passes new agents.
  'GET /hr/certifications/',
  'POST /hr/certifications/',
  'GET /hr/certifications/:id',
  'POST /hr/certifications/:id/decide',
  // Group accident insurance (11 Dec 2026): HR enrols people and records the nominee; only the CEO keeps the company policy.
  'GET /hr/insurance/policies',
  'GET /hr/people/:id/insurance',
  'PUT /hr/people/:id/insurance',
  'POST /hr/people/:id/insurance/end',
  'POST /hr/people/:id/insurance/reveal',
  'PUT /hr/people/:id/profile',
  'PUT /hr/people/:id/documents/:kind',
  // Menstrual leave (11 Dec 2026): HR clears a wrong declaration or records one on request.
  'PUT /hr/people/:id/menstrual-leave',
  'POST /hr/people/:id/documents/:kind/file',
  'GET /hr/people/:id/documents/:kind/file',
  'DELETE /hr/people/:id/documents/:kind/file',
  'POST /hr/people/:id/reveal',
  // Letters and policy sign-off (HR wave 3). Not here, on purpose: the CEO-only routes (new wording, approving wording
  // or a policy, and POST /hr/people/:id/money-letters, the letters that carry pay).
  'GET /hr/letter-templates',
  'GET /hr/policies',
  'GET /hr/policies/pending-count',
  'GET /hr/letters/:id/file',
  'POST /hr/letters/:id/acknowledge',
  'GET /hr/people/:id/letters',
  'POST /hr/people/:id/letters',
  'POST /hr/people/:id/letters/preview',
  'GET /hr/people/:id/policy-acceptances',
  'POST /hr/people/:id/policy-acceptances',
  'POST /hr/people/:id/policy-acceptances/scan',
  'GET /hr/people/:id/policy-acceptances/:acceptanceId/scan',
  'GET /hr/training/summary',
  'GET /hr/training/courses',
  'POST /hr/training/courses',
  'PUT /hr/training/courses/:id',
  'POST /hr/training/assign',
  'GET /hr/training/records',
  'PUT /hr/training/records/:id/complete',
  'GET /hr/performance/probation',
  'GET /hr/performance/scorecards',
  'GET /hr/performance/people/:id/scorecard',
  'GET /hr/performance/people/:id/reviews',
  'POST /hr/performance/people/:id/reviews',
  'POST /hr/performance/reviews/:id/share',
  'GET /hr/performance/people/:id/pips',
  'POST /hr/performance/people/:id/pips',
  'POST /hr/performance/pips/:id/check-ins',
  'PUT /hr/performance/pips/:id/close',
  // HR-Reports: counts and percentages, and their CSV downloads (plan PR 27).
  'GET /hr/reports/summary',
  'GET /hr/reports/headcount',
  'GET /hr/reports/movement',
  'GET /hr/reports/absenteeism',
  'GET /hr/reports/leave',
  'GET /hr/reports/documents',
  'GET /hr/reports/tenure',
  'GET /hr/reports/csv/:report',
  // HR cases (plan PR 25-26): discipline and grievances are HR's and the CEO's; the service hides what is about HR itself.
  'GET /hr/discipline/',
  'POST /hr/discipline/',
  'GET /hr/discipline/:id',
  'POST /hr/discipline/:id/reply',
  'POST /hr/discipline/:id/hearing',
  'POST /hr/discipline/:id/decision',
  'POST /hr/discipline/:id/appeal',
  'POST /hr/discipline/:id/appeal-decision',
  'POST /hr/discipline/:id/close',
  'GET /hr/grievances/',
  'POST /hr/grievances/',
  'GET /hr/grievances/:id',
  'POST /hr/grievances/:id/start',
  'POST /hr/grievances/:id/close',
  // The POSH case log admits the role at the route (an HR person can sit on the Internal Committee) but
  // PoshCommitteeGuard then refuses every HR person the CEO has not flagged `poshCommittee` (see below and
  // src/modules/hr-cases/hr-cases.e2e.spec.ts, which proves a non-committee HR person gets 403 on each).
  'GET /posh/cases/',
  'POST /posh/cases/',
  'GET /posh/cases/:id',
  'GET /runtime-switches/mine',
  'POST /posh/cases/:id/inquiry',
  'POST /posh/cases/:id/conclude',
  'GET /hr/hiring/openings',
  'POST /hr/hiring/openings',
  'POST /hr/hiring/openings/:id/close',
  'GET /hr/hiring/candidates',
  'POST /hr/hiring/candidates',
  'POST /hr/hiring/candidates/phone-check',
  'GET /hr/hiring/kits',
  'GET /hr/hiring/interviewers',
  'GET /hr/hiring/candidates/:id',
  'PUT /hr/hiring/candidates/:id/track',
  'PUT /hr/hiring/candidates/:id/consent',
  'PUT /hr/hiring/candidates/:id/stage',
  'POST /hr/hiring/candidates/:id/rounds',
  'PUT /hr/hiring/rounds/:id/result',
  'GET /hr/people/:id/checklist/:list',
  'PUT /hr/people/:id/checklist/:list/:key',
  // HR onboards end to end (12 Dec 2026): HR saves a joiner, sets the pay (also the CEO), makes the login; only reject is the CEO's.
  'GET /hr/joiners/',
  'GET /hr/joiners/bosses',
  'POST /hr/joiners/',
  'POST /hr/joiners/:id/approve',
  'POST /hr/joiners/:id/cancel',
  'POST /hr/joiners/:id/create-login',
  // Owner, 15 Dec 2026: a new joiner's new temporary password, only before the first sign-in (StaffService.issueNewJoinerTempPassword).
  'POST /hr/joiners/:id/new-temp-password',
  // Exits (HR wave 4): dates, interview, rehire mark and the settlement's status only; the amounts are on /finance (refused).
  'POST /hr/exits/',
  'GET /hr/exits/',
  'GET /hr/exits/:id',
  'PUT /hr/exits/:id',
  'POST /hr/exits/:id/close',
];

describe('the hr role is denied everywhere it was not given', () => {
  const routes = collectControllers(AppModule).flatMap(walkRoutes);

  it('knows the application routes', () => {
    expect(routes.length).toBeGreaterThan(200);
  });

  it('is not one of the operational roles (so every ALL_STAFF_ROLES route refuses it)', () => {
    expect(ALL_STAFF_ROLES).not.toContain(HR_ROLE);
  });

  it('holds no customer, money or staff resource in the permission matrix', () => {
    for (const resource of Object.keys(RBAC_MATRIX.hr) as Resource[]) {
      expect(RBAC_MATRIX.hr[resource].read).toEqual({ allowed: false, scope: 'none' });
      expect(RBAC_MATRIX.hr[resource].write).toEqual({ allowed: false, scope: 'none' });
    }
  });

  it('is admitted by exactly the routes listed above, and every route of its own controllers', () => {
    const admitted = routes
      .filter((r) => !r.isPublic)
      .filter((r) => {
        if (r.roles.length) return r.roles.includes(HR_ROLE);
        // A permission with no role list is allowed by the matrix row, which is all "none" for hr.
        return r.permission ? Boolean(RBAC_MATRIX.hr[r.permission.resource as Resource]?.[r.permission.action ?? 'read']?.allowed) : false;
      })
      .map((r) => r.label);
    const own = admitted.filter((l) => l.includes('/notifications') || l.includes('/staff/'));
    const rest = admitted.filter((l) => !own.includes(l));
    expect([...rest].sort()).toEqual([...ADMITTED].sort());
    // The bell and the person's own sessions are the only other routes (each answers the caller's own rows only).
    expect(own.sort()).toEqual([
      'GET /notifications/',
      'GET /notifications/bell',
      'GET /staff/sessions',
      'POST /notifications/:id/done',
      'POST /notifications/:id/seen',
      'POST /notifications/seen',
      // Owner, 18 Dec 2026: HR changes a person's basic details (name, email, mobile, photo) and its own name and email.
      'POST /staff/:id/photo/retake',
      'POST /staff/sessions/:id/revoke',
      'PUT /staff/:id/call-routing-phone',
      'PUT /staff/:id/details',
      'PUT /staff/me/details',
    ].sort());
  });

  it('puts PoshCommitteeGuard on every route of the POSH log that admits HR, so a non-committee HR person is refused', () => {
    const posh = routes.filter((r) => r.label.startsWith('GET /posh/') || r.label.startsWith('POST /posh/') || r.label.startsWith('PUT /posh/'));
    expect(posh.length).toBeGreaterThanOrEqual(7);
    const guardsOf = (controller: string): unknown[] => {
      const cls = collectControllers(AppModule).find((c) => c.name === controller);
      return (Reflect.getMetadata(GUARDS_METADATA, cls as object) as unknown[]) ?? [];
    };
    for (const route of posh.filter((r) => r.roles.includes(HR_ROLE))) {
      expect([route.label, guardsOf(route.controller).map((g) => (g as { name: string }).name)]).toEqual([route.label, ['JwtAuthGuard', 'RbacGuard', 'PoshCommitteeGuard']]);
    }
    // Flagging members is the CEO's alone: HR is not admitted there at all.
    const committee = posh.filter((r) => r.controller === 'PoshCommitteeController');
    expect(committee.length).toBe(2);
    for (const route of committee) expect(route.roles).toEqual(['ceo']);
  });

  it('keeps HR off the routes the plan names (customers, money, pricing, logins, audit, statutory settings)', () => {
    const forbidden = [
      /^\w+ \/job-seekers/, /^\w+ \/businesses/, /^\w+ \/vacancies/, /^\w+ \/placements/, /^\w+ \/payments/,
      /^\w+ \/finance/, /^\w+ \/manager/, /^\w+ \/audit-logs/, /^\w+ \/payroll/, /^\w+ \/login-codes/,
      /^\w+ \/pricing/, /^\w+ \/search/, /^\w+ \/otp/, /^\w+ \/calls/, /^\w+ \/whatsapp/, /^\w+ \/refunds/,
    ];
    const leaks = routes
      .filter((r) => !r.isPublic && r.roles.includes(HR_ROLE))
      .filter((r) => forbidden.some((re) => re.test(r.label)))
      .map((r) => r.label);
    expect(leaks).toEqual([]);
  });
});
