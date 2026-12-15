import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { designationForRole, firstUnfinished, journeySteps, parseStep } from '../_kit/journey';
import HrPerson from './index';

const paper = (over: Record<string, unknown>) => ({ group: 'identity', source: 'document', required: true, hasExpiry: false, hint: null, state: 'missing', status: null, note: null, expiresOn: null, checkedAt: null, ...over });

/** A person with every step finished. Tests take things away from it. */
const full = () => ({
  joiner: { id: 'j1', waitingForFirstSignIn: false },
  staff: { id: 'p1', code: 'CA-0007', name: 'Deepa Nair', role: 'call_agent', status: 'active', email: 'deepa@laboura.test', city: 'Bengaluru', isIntern: false, joinedOn: '2026-12-21', reportsToName: 'Ravi Shankar', teamLeadName: 'Ravi Shankar' },
  profile: {
    legalName: 'Deepa Nair', dateOfBirth: '1999-05-14', designation: 'Call Agent', employmentType: 'full_time', probationEndsOn: '2027-01-20', confirmedOn: null, noticeDays: 30, uan: '100123456789', uanKycDone: true, esiNumber: null, esiRegisteredOn: null, dlExpiry: null, callTrack: null,
    pan: { set: true, last4: '234F' }, address: { set: true }, emergencyContact: { set: true, phoneLast4: '3210' },
    gender: 'female', fatherSpouseName: { set: true }, personalEmail: { set: true, masked: 'd***@example.com' }, permanentAddress: { set: true, sameAsCurrent: false }, educationLevel: 'graduate', educationYear: 2019, taxRegime: 'new',
  },
  defaults: { probationEndsOn: '2027-01-20', noticeDays: 30 },
  joiningFile: {
    items: [paper({ key: 'pan_card', label: 'PAN card copy', state: 'done', status: 'received' }), paper({ key: 'offer_letter', label: 'Offer letter (accepted)', group: 'agreements', state: 'done', status: 'received' })],
    requiredCount: 2,
    requiredDone: 2,
  },
});
type Person = ReturnType<typeof full>;
const without = (fn: (p: Person) => void): Person => {
  const p = JSON.parse(JSON.stringify(full())) as Person;
  fn(p);
  return p;
};

function open(search = '', role: 'hr' | 'ceo' = 'hr') {
  signInAs(role);
  renderScreen(<HrPerson />, { portal: 'hr', path: `/hr/people/p1${search}`, route: '/hr/people/:id' });
}
const stepNav = () => screen.getByRole('navigation', { name: 'Onboarding steps' });

describe('journey rules (worked out from what is saved)', () => {
  it('a finished person has all six steps done and nothing to continue to', () => {
    const steps = journeySteps(full() as never);
    expect(steps.map((s) => s.done)).toEqual([true, true, true, true, true, true]);
    expect(firstUnfinished(steps)).toBeNull();
  });

  it('each step lists what is missing in plain words', () => {
    const p = without((x) => {
      x.profile.legalName = '';
      x.profile.gender = null as never;
      x.profile.address = { set: false };
      x.profile.uanKycDone = false;
      x.joiningFile.items = [paper({ key: 'bank_proof', label: 'Bank proof' }), paper({ key: 'nda', label: 'Confidentiality agreement', group: 'agreements', state: 'rejected' }), paper({ key: 'esi_declaration', label: 'ESI declaration', required: false })];
      x.staff.status = 'pending_invite';
    });
    const steps = journeySteps(p as never);
    expect(steps[0]?.missing).toEqual(['Full name (as on Aadhaar / PAN)', 'Gender']);
    expect(steps[1]?.missing).toEqual(['Current address']);
    // PF applies only from 20 staff: a missing UAN KYC never blocks the step.
    expect(steps[2]?.missing).toEqual([]);
    expect(steps[3]?.missing).toEqual(['Bank proof']);
    expect(steps[4]?.missing).toEqual(['Confidentiality agreement (rejected, ask again)']);
    expect(steps[5]?.missing).toEqual(['Has not signed in yet']);
    expect(firstUnfinished(steps)).toBe(1);
  });

  it('a paper that is not required, or marked not needed, never blocks a step', () => {
    const p = without((x) => {
      x.joiningFile.items = [paper({ key: 'a', label: 'A', state: 'not_needed' }), paper({ key: 'b', label: 'B', required: false })];
    });
    expect(journeySteps(p as never)[3]?.done).toBe(true);
  });

  it('reads the step from the address and ignores nonsense', () => {
    expect(parseStep('3')).toBe(3);
    expect(parseStep('other')).toBe('other');
    expect(parseStep('7')).toBeNull();
    expect(parseStep('x')).toBeNull();
    expect(parseStep(null)).toBeNull();
  });

  it('the designation is the role label with each word capitalised', () => {
    expect(['manager', 'team_lead', 'call_agent', 'field_agent', 'finance', 'hr', 'quality_auditor'].map(designationForRole)).toEqual(['Manager', 'Team Lead', 'Call Agent', 'Field Agent', 'Finance', 'HR', 'Quality Auditor']);
  });
});

describe('HR-Person journey page', () => {
  it('shows "N of 6 steps done" and opens the first unfinished step with the Continue button', async () => {
    const p = without((x) => {
      x.profile.gender = null as never;
      x.staff.status = 'pending_invite';
      x.profile.taxRegime = null as never;
    });
    mockApi({ 'GET /hr/people/p1': p });
    open('?step=6');
    expect(await screen.findByText('3 of 6 steps done')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Onboarding progress' })).toHaveAttribute('aria-valuenow', '3');
    expect(screen.getByRole('button', { name: /^Login on joining day/ })).toHaveAttribute('aria-current', 'step');
    await userEvent.click(screen.getByRole('button', { name: 'Continue where you left off' }));
    expect(await screen.findByRole('heading', { name: 'Step 1: Basic details' })).toBeInTheDocument();
    expect(screen.getByText('Still missing: Gender.')).toBeInTheDocument();
    expect(within(stepNav()).getByRole('button', { name: /^Basic details/ })).toHaveAttribute('aria-current', 'step');
  });

  it('with no step in the address it opens the first unfinished step, and with every step done it says so', async () => {
    mockApi({ 'GET /hr/people/p1': without((x) => (x.profile.educationLevel = null as never)) });
    open();
    expect(await screen.findByRole('heading', { name: 'Step 2: Personal and family' })).toBeInTheDocument();
    expect(screen.getByText('Still missing: Highest education.')).toBeInTheDocument();
  });

  it('every step done: no Continue button', async () => {
    mockApi({ 'GET /hr/people/p1': full() });
    open('?step=1');
    expect(await screen.findByText('6 of 6 steps done')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Continue where you left off' })).toBeNull();
    expect(screen.getByText('All six steps are done.')).toBeInTheDocument();
  });

  it('shows "Full name (as on Aadhaar / PAN)" and no "Legal name"', async () => {
    mockApi({ 'GET /hr/people/p1': full() });
    open('?step=1');
    expect(await screen.findByLabelText('Full name (as on Aadhaar / PAN)')).toHaveValue('Deepa Nair');
    expect(screen.queryByText(/Legal name/)).toBeNull();
    expect(screen.queryByLabelText(/Legal name/)).toBeNull();
    // The API field keeps its name.
  });

  it('step 1 holds the basic details in order, with the joining date shown', async () => {
    mockApi({ 'GET /hr/people/p1': full() });
    open('?step=1');
    await screen.findByLabelText('Designation');
    const labels = ['Full name (as on Aadhaar / PAN)', 'Designation', 'Date of birth', 'Gender (for forms only)', 'Employment type', 'Probation ends', 'Notice days'];
    const nodes = labels.map((l) => screen.getAllByLabelText(new RegExp(`^${l.replace(/[()/]/g, '\\$&')}`))[0] as HTMLElement);
    for (let i = 1; i < nodes.length; i++) expect(nodes[i - 1]!.compareDocumentPosition(nodes[i]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText('Joining date: 2026-12-21')).toBeInTheDocument();
  });

  it('designation fills itself from the role when there is none, and HR can edit it', async () => {
    const p = without((x) => {
      x.profile.designation = null as never;
      x.staff.role = 'field_agent';
    });
    const api = mockApi({ 'GET /hr/people/p1': p, 'PUT /hr/people/p1/profile': full() });
    open('?step=1');
    const box = await screen.findByLabelText('Designation');
    expect(box).toHaveValue('Field Agent');
    // Filling it automatically is not an unsaved change.
    await userEvent.click(within(stepNav()).getByRole('button', { name: /^Documents/ }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await userEvent.click(within(stepNav()).getByRole('button', { name: /^Basic details/ }));
    await userEvent.clear(await screen.findByLabelText('Designation'));
    await userEvent.type(screen.getByLabelText('Designation'), 'Area Sales Agent');
    await userEvent.click(screen.getByRole('button', { name: 'Save and continue' }));
    await waitFor(() => expect(api.calls('PUT /hr/people/p1/profile')).toHaveLength(1));
    expect(api.calls('PUT /hr/people/p1/profile')[0]?.body).toMatchObject({ designation: 'Area Sales Agent' });
  });

  it('keeps a designation that HR already saved', async () => {
    mockApi({ 'GET /hr/people/p1': without((x) => (x.profile.designation = 'Senior Caller')) });
    open('?step=1');
    expect(await screen.findByLabelText('Designation')).toHaveValue('Senior Caller');
  });

  it('"Save and continue" saves the step with the existing call and moves to the next step', async () => {
    const api = mockApi({ 'GET /hr/people/p1': full(), 'PUT /hr/people/p1/profile': full() });
    open('?step=1');
    await userEvent.type(await screen.findByLabelText('Notice days'), '5');
    await userEvent.click(screen.getByRole('button', { name: 'Save and continue' }));
    await waitFor(() => expect(api.calls('PUT /hr/people/p1/profile')).toHaveLength(1));
    const body = api.calls('PUT /hr/people/p1/profile')[0]?.body as Record<string, unknown>;
    expect(body).toMatchObject({ legalName: 'Deepa Nair', noticeDays: 305, gender: 'female', employmentType: 'full_time' });
    expect(body).not.toHaveProperty('uan');
    expect(await screen.findByRole('heading', { name: 'Step 2: Personal and family' })).toBeInTheDocument();
  });

  it('warns about unsaved changes when switching steps, and Stay here keeps them', async () => {
    mockApi({ 'GET /hr/people/p1': full() });
    open('?step=1');
    await userEvent.type(await screen.findByLabelText('Designation'), ' II');
    await userEvent.click(within(stepNav()).getByRole('button', { name: /^Documents/ }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('You have changes you have not saved')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Stay here' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByLabelText('Designation')).toHaveValue('Call Agent II');
  });

  it('Leave without saving goes to the step and throws the edit away', async () => {
    mockApi({ 'GET /hr/people/p1': full() });
    open('?step=1');
    await userEvent.type(await screen.findByLabelText('Designation'), ' II');
    await userEvent.click(within(stepNav()).getByRole('button', { name: /^Documents/ }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Leave without saving' }));
    expect(await screen.findByRole('table', { name: 'Joining file' })).toBeInTheDocument();
    await userEvent.click(within(stepNav()).getByRole('button', { name: /^Basic details/ }));
    expect(await screen.findByLabelText('Designation')).toHaveValue('Call Agent');
  });

  it('Save and go in the warning saves the step, then moves', async () => {
    const api = mockApi({ 'GET /hr/people/p1': full(), 'PUT /hr/people/p1/profile': full() });
    open('?step=1');
    await userEvent.type(await screen.findByLabelText('Designation'), ' II');
    await userEvent.click(within(stepNav()).getByRole('button', { name: /^Letters/ }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Save and go' }));
    await waitFor(() => expect(api.calls('PUT /hr/people/p1/profile')).toHaveLength(1));
    expect(api.calls('PUT /hr/people/p1/profile')[0]?.body).toMatchObject({ designation: 'Call Agent II' });
    await waitFor(() => expect(within(stepNav()).getByRole('button', { name: /^Letters/ })).toHaveAttribute('aria-current', 'step'));
  });

  it('step 3 says whether the bank account is set, and that Finance sets it', async () => {
    mockApi({
      'GET /hr/people/p1': full(),
      'GET /hr/people/p1/checklist/onboarding': { list: 'onboarding', started: true, lastWorkingOn: null, steps: [{ key: 'bank_account_set', label: 'Bank account or UPI set (Finance)', help: null, kind: 'auto', required: true, allowNotNeeded: false, needsDate: false, state: 'open', note: null, onDate: null, dueOn: null, late: false, doneAt: null, detail: null }], requiredCount: 1, requiredDone: 0, openCount: 1, lateCount: 0, complete: false },
    });
    open('?step=3');
    expect(await screen.findByText(/The salary account is not set yet. Finance sets it/)).toBeInTheDocument();
    for (const label of ['UAN (PF number)', 'UAN from an earlier job (if any)', 'ESI number', 'ESI registered on', 'Tax regime']) expect(screen.getByLabelText(new RegExp(`^${label.replace(/[()]/g, '\\$&')}`))).toBeInTheDocument();
    expect(screen.getByLabelText(/UAN KYC done/)).toBeChecked();
    for (const title of ['PF and pension nominee', 'Gratuity nominee', 'ESI family member']) expect(screen.getByRole('region', { name: title })).toBeInTheDocument();
  });

  it('step 6: waiting for the first sign-in shows New temporary password, which uses the joiner route and shows the password once', async () => {
    const waiting = without((x) => {
      x.staff.status = 'pending_invite';
      x.joiner = { id: 'j1', waitingForFirstSignIn: true };
    });
    const api = mockApi({
      'GET /hr/people/p1': waiting,
      'POST /hr/joiners/j1/new-temp-password': { staff: { id: 'p1', code: 'CA-0007', name: 'Deepa Nair', role: 'call_agent' }, tempPassword: 'K7M4-Q2PX', tempPasswordExpiresAt: '2026-12-24T00:00:00Z', payPending: false },
    });
    open('?step=6');
    expect(await screen.findByText(/Employee record: made/)).toBeInTheDocument();
    expect(screen.getByText(/Signed in: not yet/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'New temporary password' }));
    expect(await screen.findByTestId('temp-password')).toHaveTextContent('K7M4-Q2PX');
    expect(api.calls('POST /hr/joiners/j1/new-temp-password')).toHaveLength(1);
  });

  it('step 6: once the person has signed in there is no temporary password button', async () => {
    mockApi({ 'GET /hr/people/p1': full() });
    open('?step=6');
    expect(await screen.findByText(/Signed in: yes/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New temporary password' })).toBeNull();
    expect(screen.getByText('6 of 6 steps done')).toBeInTheDocument();
  });

  it('step 6: a person who did not come through New joiners is pointed to a senior', async () => {
    mockApi({ 'GET /hr/people/p1': without((x) => {
      x.staff.status = 'pending_invite';
      x.joiner = null as never;
    }) });
    open('?step=6');
    expect(await screen.findByText(/was not added through New joiners/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New temporary password' })).toBeNull();
  });

  it('opens on the step in the address and keeps the steps list beside the content', async () => {
    mockApi({ 'GET /hr/people/p1': full() });
    open('?step=4');
    expect(await screen.findByRole('table', { name: 'Joining file' })).toBeInTheDocument();
    const nav = stepNav();
    expect(within(nav).getAllByRole('listitem')).toHaveLength(7);
    expect(within(nav).getByRole('button', { name: /^Documents/ })).toHaveAttribute('aria-current', 'step');
  });
});

/** Nothing the old page had is gone: every card and control is on one of the steps or under Other. */
describe('HR-Person: every control of the old page is still reachable', () => {
  const rich = () =>
    without((x) => {
      (x as Record<string, unknown>).menstrualLeave = { declared: false, declaredAt: null };
    });

  const present: Array<[step: string, check: () => void]> = [
    ['1', () => ['At Laboura', 'Joined', 'Reports to', 'Team lead', 'Work email'].forEach((t) => expect(screen.getAllByText(t).length).toBeGreaterThan(0))],
    ['1', () => ['Full name (as on Aadhaar / PAN)', 'Designation', 'Date of birth', 'Employment type', 'Probation ends', 'Notice days', 'Call track'].forEach((l) => expect(screen.getAllByLabelText(new RegExp(`^${l.replace(/[()/]/g, '\\$&')}`)).length).toBeGreaterThan(0))],
    ['1', () => ['1 month from joining', '30 days', 'Save and continue'].forEach((n) => expect(screen.getByRole('button', { name: n })).toBeInTheDocument())],
    ['2', () => ['Address', 'Emergency contact name', 'Emergency contact number', 'PAN', "Father's or spouse's name", 'Personal email', 'Highest education', 'Year passed'].forEach((l) => expect(screen.getAllByLabelText(new RegExp(`^${l.replace(/'/g, "['’]")}`)).length).toBeGreaterThan(0))],
    ['2', () => ['Show PAN', 'Show address', 'Show emergency contact'].forEach((n) => expect(screen.getByRole('button', { name: n })).toBeInTheDocument())],
    ['2', () => ['Show Father\'s or spouse\'s name', 'Show Personal email', 'Show Permanent address'].forEach((n) => expect(screen.getByRole('button', { name: n })).toBeInTheDocument())],
    ['2', () => expect(screen.getByRole('button', { name: 'Add an earlier job' })).toBeInTheDocument()],
    ['3', () => ['UAN (PF number)', 'ESI number', 'ESI registered on', 'UAN from an earlier job', 'Tax regime'].forEach((l) => expect(screen.getAllByLabelText(new RegExp(`^${l.replace(/[()]/g, '\\$&')}`)).length).toBeGreaterThan(0))],
    ['4', () => expect(screen.getByRole('table', { name: 'Joining file' })).toBeInTheDocument()],
    ['4', () => ['Upload PAN card copy', 'Mark PAN card copy'].forEach((l) => expect(screen.getByLabelText(l)).toBeInTheDocument())],
    ['5', () => expect(screen.getByText(/Policies · /)).toBeInTheDocument()],
    ['other', () => expect(screen.getByText('Menstrual leave: not declared')).toBeInTheDocument()],
    ['other', () => expect(screen.getByRole('button', { name: 'Record on request' })).toBeInTheDocument()],
    ['other', () => ['Onboarding', 'Exit'].forEach((t) => expect(screen.getAllByText(new RegExp(`^${t}`)).length).toBeGreaterThan(0))],
  ];

  it.each(present.map((p, i) => [i, p[0], p[1]] as const))('check %i on step %s', async (_i, step, check) => {
    const p = rich();
    p.staff.joinedOn = '2026-12-21';
    (p as Person & { staff: { teamLeadName: string } }).staff.teamLeadName = 'Ravi Shankar';
    p.joiningFile.items = [paper({ key: 'pan_card', label: 'PAN card copy', state: 'done', status: 'received' })];
    mockApi({
      'GET /hr/people/p1': p,
      'GET /hr/people/p1/policy-acceptances': { staffId: 'p1', policies: [], requiredCount: 0, signedCount: 0, notApprovedYet: [] },
      'GET /hr/letter-templates': { templates: [], placeholders: [] },
      'GET /hr/people/p1/letters': { letters: [] },
    });
    open(`?step=${step}`);
    await screen.findByText('CA-0007 · Call agent · Working');
    await waitFor(() => check());
  });
});
