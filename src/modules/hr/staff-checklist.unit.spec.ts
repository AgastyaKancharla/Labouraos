import { addWorkingDays, buildChecklist, ChecklistFacts, defsFor, DueCalendar, isFinanceMarkedStep, StoredStep } from './staff-checklist';

const cal: DueCalendar = { weeklyOffDays: [0], holidays: new Set(['2026-12-25']) };
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const NOW = new Date('2026-12-20T06:00:00.000Z'); // 11:30 IST, Sunday 20 Dec

const facts = (over: Partial<ChecklistFacts> = {}): ChecklistFacts => ({
  role: 'call_agent',
  status: 'active',
  joinedOn: d('2026-12-01'),
  deactivatedAt: null,
  deviceApproved: true,
  routingSet: true,
  bankSet: true,
  hasUan: false,
  uanKycDone: false,
  locationConsentSigned: false,
  week1Certified: false,
  insurancePolicyActive: false,
  insuranceEnrolled: false,
  hasEsiNumber: false,
  finalPayPaid: false,
  offerAcceptedByCandidate: false,
  joiningFile: { required: 10, done: 10 },
  ...over,
});
const row = (key: string, status: string, extra: Partial<StoredStep> = {}): StoredStep => ({ key, status, note: null, onDate: null, doneAt: NOW, ...extra });
const step = (v: ReturnType<typeof buildChecklist>, key: string) => v.steps.find((s) => s.key === key)!;

describe('staff checklist rules', () => {
  it('asks the phone step of call agents only', () => {
    expect(defsFor('onboarding', 'call_agent').some((s) => s.key === 'phone_routing_set')).toBe(true);
    expect(defsFor('onboarding', 'field_agent').some((s) => s.key === 'phone_routing_set')).toBe(false);
    expect(defsFor('onboarding', 'ceo')).toEqual([]);
  });

  it('ticks the steps the system can see by itself', () => {
    const v = buildChecklist('onboarding', facts({ status: 'pending_invite', deviceApproved: false, bankSet: false, joiningFile: { required: 10, done: 4 } }), [], cal, NOW);
    expect(step(v, 'login_created').state).toBe('done');
    expect(step(v, 'first_sign_in').state).toBe('open');
    expect(step(v, 'device_approved').state).toBe('open');
    expect(step(v, 'bank_account_set').state).toBe('open');
    expect(step(v, 'joining_file_complete')).toMatchObject({ state: 'open', detail: '4 of 10' });
    const ok = buildChecklist('onboarding', facts(), [], cal, NOW);
    expect(step(ok, 'first_sign_in').state).toBe('done');
    expect(step(ok, 'joining_file_complete').state).toBe('done');
  });

  it('the pay step reads "Pay set (by HR or the CEO)" (owner decision: HR can set pay, not only the CEO)', () => {
    const v = buildChecklist('onboarding', facts(), [], cal, NOW);
    expect(step(v, 'salary_approved').label).toBe('Pay set (by HR or the CEO)');
    expect(step(v, 'salary_approved').kind).toBe('manual');
  });

  it('"Offer accepted" ticks itself for a person who came from a candidate who accepted, and is then never the next step', () => {
    const open = buildChecklist('onboarding', facts(), [], cal, NOW);
    expect(step(open, 'offer_accepted').state).toBe('open');
    const ticked = buildChecklist('onboarding', facts({ offerAcceptedByCandidate: true }), [], cal, NOW);
    expect(step(ticked, 'offer_accepted')).toMatchObject({ state: 'done', doneAt: null });
    expect(ticked.steps.filter((s) => s.required && s.state === 'open')[0]?.key).not.toBe('offer_accepted');
    // The other manual steps are not touched by it, and a manual tick still works for a person with no candidate.
    expect(step(ticked, 'salary_approved').state).toBe('open');
    expect(step(buildChecklist('onboarding', facts(), [row('offer_accepted', 'done')], cal, NOW), 'offer_accepted').state).toBe('done');
    expect(ticked.requiredDone).toBe(open.requiredDone + 1);
  });

  it('shows the ESI timer: due 10 days after joining and late the day after', () => {
    const open = buildChecklist('onboarding', facts({ joinedOn: d('2026-12-10') }), [], cal, NOW);
    expect(step(open, 'esi_enrolment')).toMatchObject({ state: 'open', dueOn: '2026-12-20', late: false });
    const late = buildChecklist('onboarding', facts({ joinedOn: d('2026-12-09') }), [], cal, NOW);
    expect(step(late, 'esi_enrolment')).toMatchObject({ dueOn: '2026-12-19', late: true });
    expect(late.lateCount).toBe(1);
    const done = buildChecklist('onboarding', facts({ joinedOn: d('2026-12-09'), hasEsiNumber: true }), [], cal, NOW);
    expect(step(done, 'esi_enrolment')).toMatchObject({ state: 'done', late: false, dueOn: null });
    const notNeeded = buildChecklist('onboarding', facts({ joinedOn: d('2026-12-09') }), [row('esi_enrolment', 'not_needed', { note: 'Salary above the limit' })], cal, NOW);
    expect(step(notNeeded, 'esi_enrolment')).toMatchObject({ state: 'not_needed', late: false });
  });

  it('a manual step follows its stored row, and the optional step never blocks being ready', () => {
    const rows = ['offer_accepted', 'salary_approved', 'first_day_training'].map((k) => row(k, 'done'));
    const v = buildChecklist('onboarding', facts({ hasUan: true, uanKycDone: true, week1Certified: true, hasEsiNumber: true }), rows, cal, NOW);
    expect(step(v, 'police_check').required).toBe(false);
    expect(v.complete).toBe(true);
    expect(v.openCount).toBe(0);
    const missing = buildChecklist('onboarding', facts(), rows.slice(1), cal, NOW);
    expect(step(missing, 'offer_accepted').state).toBe('open');
    expect(missing.complete).toBe(false);
  });

  it('final pay is due 2 working days after the last day, skipping Sundays and holidays', () => {
    // Thursday 24 Dec: Friday 25 is a holiday, Saturday 26 and Monday 28 are working days (Sunday off).
    expect(addWorkingDays(d('2026-12-24'), 2, cal).toISOString().slice(0, 10)).toBe('2026-12-28');
    expect(addWorkingDays(d('2026-12-18'), 2, cal).toISOString().slice(0, 10)).toBe('2026-12-21');
    const v = buildChecklist('exit', facts({ status: 'active' }), [row('resignation_recorded', 'done', { onDate: d('2026-12-17') })], cal, NOW);
    expect(v.started).toBe(true);
    expect(v.lastWorkingOn).toBe('2026-12-17');
    expect(step(v, 'final_pay_done')).toMatchObject({ dueOn: '2026-12-19', late: true });
    expect(step(v, 'exit_letters_issued')).toMatchObject({ dueOn: '2026-12-27', late: false });
    expect(step(v, 'work_handed_over').state).toBe('open');
  });

  it('the final pay step is Finance\'s: it follows the paid settlement and ignores a stored tick', () => {
    const lwd = [row('resignation_recorded', 'done', { onDate: d('2026-12-17') })];
    const ticked = [...lwd, row('final_pay_done', 'done')];
    const open = buildChecklist('exit', facts(), ticked, cal, NOW);
    expect(step(open, 'final_pay_done')).toMatchObject({ kind: 'auto', financeMarks: true, state: 'open', late: true });
    const paid = buildChecklist('exit', facts({ finalPayPaid: true }), lwd, cal, NOW);
    expect(step(paid, 'final_pay_done')).toMatchObject({ state: 'done', late: false, dueOn: null });
    expect(buildChecklist('exit', facts(), [], cal, NOW).steps.filter((s) => s.financeMarks).map((s) => s.key)).toEqual(['final_pay_done']);
    expect(isFinanceMarkedStep('exit', 'final_pay_done')).toBe(true);
    expect(isFinanceMarkedStep('exit', 'assets_returned')).toBe(false);
  });

  it('an exit has not started until a resignation is recorded or the account is closed', () => {
    expect(buildChecklist('exit', facts(), [], cal, NOW).started).toBe(false);
    const closed = buildChecklist('exit', facts({ status: 'deactivated' }), [], cal, NOW);
    expect(closed.started).toBe(true);
    expect(step(closed, 'work_handed_over').state).toBe('done');
    expect(step(closed, 'final_pay_done').dueOn).toBeNull();
  });

  it('PF needs both the UAN and the KYC yes (owner decision 11 Dec 2026)', () => {
    const uanOnly = buildChecklist('onboarding', facts({ hasUan: true }), [], cal, NOW);
    expect(step(uanOnly, 'pf_enrolment').state).toBe('open');
    const both = buildChecklist('onboarding', facts({ hasUan: true, uanKycDone: true }), [], cal, NOW);
    expect(step(both, 'pf_enrolment').state).toBe('done');
  });

  it('asks the location policy of field agents only, and ticks it from the signed acceptance', () => {
    expect(defsFor('onboarding', 'field_agent').some((s) => s.key === 'location_consent')).toBe(true);
    expect(defsFor('onboarding', 'call_agent').some((s) => s.key === 'location_consent')).toBe(false);
    expect(defsFor('onboarding', 'team_lead').some((s) => s.key === 'location_consent')).toBe(false);
    const open = buildChecklist('onboarding', facts({ role: 'field_agent' }), [], cal, NOW);
    expect(step(open, 'location_consent').state).toBe('open');
    const signed = buildChecklist('onboarding', facts({ role: 'field_agent', locationConsentSigned: true }), [], cal, NOW);
    expect(step(signed, 'location_consent').state).toBe('done');
  });

  it('counts the days left to the ESI 10-day due date', () => {
    // joined 1 Dec, due 11 Dec; NOW is 20 Dec, so 9 days late.
    const late = buildChecklist('onboarding', facts(), [], cal, NOW);
    expect(step(late, 'esi_enrolment')).toMatchObject({ dueOn: '2026-12-11', daysLeft: -9, late: true });
    const soon = buildChecklist('onboarding', facts({ joinedOn: d('2026-12-12') }), [], cal, NOW);
    expect(step(soon, 'esi_enrolment')).toMatchObject({ dueOn: '2026-12-22', daysLeft: 2, late: false });
    expect(step(soon, 'bank_account_set').daysLeft).toBeNull();
  });

  it('asks the week-1 step of call and field agents only, ticked by a passed certification', () => {
    expect(defsFor('onboarding', 'call_agent').some((s) => s.key === 'week1_certified')).toBe(true);
    expect(defsFor('onboarding', 'field_agent').some((s) => s.key === 'week1_certified')).toBe(true);
    expect(defsFor('onboarding', 'team_lead').some((s) => s.key === 'week1_certified')).toBe(false);
    const open = buildChecklist('onboarding', facts(), [], cal, NOW);
    expect(step(open, 'week1_certified').state).toBe('open');
    const done = buildChecklist('onboarding', facts({ week1Certified: true }), [], cal, NOW);
    expect(step(done, 'week1_certified').state).toBe('done');
  });

  it('asks the insurance steps only while the company has an active group policy', () => {
    const none = buildChecklist('onboarding', facts(), [], cal, NOW);
    expect(step(none, 'insurance_enrolled')).toMatchObject({ state: 'open', required: false });
    const active = buildChecklist('onboarding', facts({ insurancePolicyActive: true }), [], cal, NOW);
    expect(step(active, 'insurance_enrolled')).toMatchObject({ state: 'open', required: true });
    const enrolled = buildChecklist('onboarding', facts({ insurancePolicyActive: true, insuranceEnrolled: true }), [], cal, NOW);
    expect(step(enrolled, 'insurance_enrolled').state).toBe('done');
    const exit = buildChecklist('exit', facts({ insurancePolicyActive: true }), [], cal, NOW);
    expect(step(exit, 'insurance_ended')).toMatchObject({ state: 'open', required: true, kind: 'manual' });
    const exitNone = buildChecklist('exit', facts(), [], cal, NOW);
    expect(step(exitNone, 'insurance_ended').required).toBe(false);
  });
});
