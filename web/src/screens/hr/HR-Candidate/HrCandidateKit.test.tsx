import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import HrCandidate from './index';
import HrCandidates from '../HR-Candidates';
import { mobileDigits } from '../_kit/hiring';

const FA_KEYS = ['fa4_honesty', 'fa4_learning', 'fa4_overall'];
const kits = {
  kits: [
    {
      key: 'field_agent',
      role: 'field_agent',
      track: null,
      title: 'Field agent',
      rounds: [
        { roundNo: 1, kind: 'screen', title: 'Phone screen', interviewerRoles: ['hr'], questions: [{ key: 'fa1_x', text: 'Rides a two-wheeler?', good: 'Rides daily', poor: 'Cannot ride' }] },
        { roundNo: 4, kind: 'manager', title: 'Manager round', interviewerRoles: ['manager', 'ceo'], questions: FA_KEYS.map((k) => ({ key: k, text: `Question ${k}`, good: `Good ${k}`, poor: `Poor ${k}` })) },
      ],
    },
  ],
  noteMin: 10,
  noteMax: 300,
};
const round = (over: Record<string, unknown> = {}) => ({ roundNo: 1, kind: 'screen', title: 'Phone screen', interviewerRoles: ['hr'], status: 'not_scheduled', roundId: null, interviewerStaffId: null, scheduledAt: null, averagePercent: null, ...over });
const detail = (kitRounds: unknown[], allGo = false, stage = 'interview') => ({
  id: 'c1',
  openingId: null,
  name: 'Ravi K',
  role: 'field_agent',
  source: 'walk_in',
  stage,
  track: null,
  reasonCategory: null,
  phoneLast4: null,
  consentGiven: true,
  deleteAfter: null,
  joinedStaffId: null,
  createdAt: '2026-12-10T00:00:00Z',
  rounds: [{ id: 'r4', candidateId: 'c1', kind: 'manager', kitKey: 'field_agent', roundNo: 4, interviewerStaffId: 'p1', scheduledAt: '2026-12-11T10:00:00Z', result: null, scores: null, reasonCategory: null, note: null, decidedAt: null }],
  kit: { key: 'field_agent', title: 'Field agent', track: null, rounds: kitRounds, averagePercent: null, allGo },
});
const people = { 'GET /hr/people': { rows: [{ id: 'p1', name: 'Meera Manager' }] }, 'GET /hr/hiring/interviewers': { rows: [{ id: 'p1', code: 'MG-0001', name: 'Meera Manager', role: 'manager' }] } };

describe('HR-Candidate interview kit', () => {
  it('shows the four round cards and keeps Selected closed until every round is Go', async () => {
    signInAs('hr');
    mockApi({
      ...people,
      'GET /hr/hiring/kits': kits,
      'GET /hr/hiring/candidates/c1': detail([round(), round({ roundNo: 2, kind: 'field_roleplay', title: 'Area and map test' }), round({ roundNo: 3, kind: 'field_roleplay', title: 'Role-play: shop pitch' }), round({ roundNo: 4, kind: 'manager', title: 'Manager round', status: 'scheduled', roundId: 'r4', interviewerStaffId: 'p1' })]),
    });
    renderScreen(<HrCandidate />, { portal: 'hr', path: '/hr/candidates/c1', route: '/hr/candidates/:id' });
    expect(await screen.findByText('Interview kit: Field agent')).toBeInTheDocument();
    for (const n of [1, 2, 3, 4]) expect(screen.getByRole('listitem', { name: `Round ${n}` })).toBeInTheDocument();
    expect(within(screen.getByRole('listitem', { name: 'Round 4' })).getByText('Scheduled')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Move to Selected' })).toBeDisabled();
    expect(screen.getByText(/Selected opens when all four rounds are Go/)).toBeInTheDocument();
  });

  it('opens "Move to Selected" once all four rounds are Go', async () => {
    signInAs('hr');
    const done = [1, 2, 3, 4].map((n) => round({ roundNo: n, status: 'go', roundId: `r${n}`, averagePercent: 80 }));
    const api = mockApi({ ...people, 'GET /hr/hiring/kits': kits, 'GET /hr/hiring/candidates/c1': detail(done, true), 'PUT /hr/hiring/candidates/c1/stage': {} });
    renderScreen(<HrCandidate />, { portal: 'hr', path: '/hr/candidates/c1', route: '/hr/candidates/:id' });
    const button = await screen.findByRole('button', { name: 'Move to Selected' });
    expect(button).toBeEnabled();
    await userEvent.click(button);
    expect(api.calls('PUT /hr/hiring/candidates/c1/stage')[0]?.body).toEqual({ stage: 'selected' });
  });

  it('the scorecard shows what a 5 and a 1 look like and saves only when every question and the note are done', async () => {
    signInAs('hr');
    const api = mockApi({
      ...people,
      'GET /hr/hiring/kits': kits,
      'GET /hr/hiring/candidates/c1': detail([round({ roundNo: 4, kind: 'manager', title: 'Manager round', status: 'scheduled', roundId: 'r4', interviewerStaffId: 'p1' })]),
      'PUT /hr/hiring/rounds/r4/result': {},
    });
    renderScreen(<HrCandidate />, { portal: 'hr', path: '/hr/candidates/c1', route: '/hr/candidates/:id' });
    await userEvent.click(await screen.findByRole('button', { name: 'Score round 4' }));
    expect(await screen.findByText('Good fa4_honesty')).toBeInTheDocument();
    expect(screen.getByText('Poor fa4_honesty')).toBeInTheDocument();
    const save = screen.getByRole('button', { name: 'Save result' });
    expect(save).toBeDisabled();
    for (const k of FA_KEYS) await userEvent.click(screen.getByRole('radio', { name: `Question ${k} score ${k === 'fa4_honesty' ? 5 : 4}` }));
    expect(screen.getByText('Average: 87%')).toBeInTheDocument();
    expect(save).toBeDisabled();
    await userEvent.type(screen.getByLabelText(/Note/), 'Honest and keen to learn');
    expect(save).toBeEnabled();
    await userEvent.click(save);
    expect(api.calls('PUT /hr/hiring/rounds/r4/result')[0]?.body).toEqual({ result: 'go', scores: { fa4_honesty: 5, fa4_learning: 4, fa4_overall: 4 }, reasonCategory: null, note: 'Honest and keen to learn' });
  });

  it('No go asks for a reason category before it can be saved', async () => {
    signInAs('hr');
    mockApi({
      ...people,
      'GET /hr/hiring/kits': kits,
      'GET /hr/hiring/candidates/c1': detail([round({ roundNo: 4, kind: 'manager', title: 'Manager round', status: 'scheduled', roundId: 'r4', interviewerStaffId: 'p1' })]),
    });
    renderScreen(<HrCandidate />, { portal: 'hr', path: '/hr/candidates/c1', route: '/hr/candidates/:id' });
    await userEvent.click(await screen.findByRole('button', { name: 'Score round 4' }));
    for (const k of FA_KEYS) await userEvent.click(await screen.findByRole('radio', { name: `Question ${k} score 2` }));
    await userEvent.type(screen.getByLabelText(/Note/), 'Not ready to work alone');
    await userEvent.selectOptions(screen.getByLabelText('Result'), 'no_go');
    expect(screen.getByRole('button', { name: 'Save result' })).toBeDisabled();
    await userEvent.selectOptions(screen.getByLabelText('Reason'), 'not_suitable_attitude');
    expect(screen.getByRole('button', { name: 'Save result' })).toBeEnabled();
  });
});

const noConsent = (stage = 'interview') => ({ ...detail([], false, stage), consentGiven: false });

describe('HR-Candidate consent', () => {
  it('shows a Record consent action that stays closed until the box is ticked, then sends it', async () => {
    signInAs('hr');
    const api = mockApi({ ...people, 'GET /hr/hiring/kits': kits, 'GET /hr/hiring/candidates/c1': noConsent(), 'PUT /hr/hiring/candidates/c1/consent': {} });
    renderScreen(<HrCandidate />, { portal: 'hr', path: '/hr/candidates/c1', route: '/hr/candidates/:id' });
    expect(await screen.findByText(/Consent is not recorded yet/)).toBeInTheDocument();
    const button = screen.getByRole('button', { name: 'Record consent' });
    expect(button).toBeDisabled();
    await userEvent.click(screen.getByRole('checkbox', { name: /The candidate agreed/ }));
    expect(button).toBeEnabled();
    await userEvent.click(button);
    expect(api.calls('PUT /hr/hiring/candidates/c1/consent')[0]?.body).toEqual({ consent: true });
  });

  it('shows no action once consent is recorded, and none for someone no longer in the process', async () => {
    signInAs('hr');
    mockApi({ ...people, 'GET /hr/hiring/kits': kits, 'GET /hr/hiring/candidates/c1': detail([], false) });
    const first = renderScreen(<HrCandidate />, { portal: 'hr', path: '/hr/candidates/c1', route: '/hr/candidates/:id' });
    expect(await screen.findByText(/Consent recorded/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Record consent' })).toBeNull();
    first.unmount();
    mockApi({ ...people, 'GET /hr/hiring/kits': kits, 'GET /hr/hiring/candidates/c1': noConsent('rejected') });
    renderScreen(<HrCandidate />, { portal: 'hr', path: '/hr/candidates/c1', route: '/hr/candidates/:id' });
    expect(await screen.findByText(/no longer in the process/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Record consent' })).toBeNull();
  });
});

describe('HR-Candidates same-phone warning and consent hint', () => {
  const row = (over: Record<string, unknown> = {}) => ({ id: 'c9', openingId: null, name: 'Sita Devi', role: 'field_agent', source: 'walk_in', stage: 'applied', reasonCategory: null, phoneLast4: '2345', consentGiven: false, deleteAfter: null, joinedStaffId: null, createdAt: '2026-12-10T00:00:00Z', ...over });

  it('warns with the existing name and stage when the typed number is already on the opening, and blocks adding it again (BUG-HR-01)', async () => {
    signInAs('hr');
    const api = mockApi({
      'GET /hr/hiring/candidates': { rows: [] },
      'GET /hr/hiring/openings': { rows: [{ id: 'o1', role: 'field_agent', headcount: 2, status: 'approved' }] },
      'POST /hr/hiring/candidates/phone-check': { matches: [{ id: 'c9', name: 'Sita Devi', stage: 'screening' }] },
      'POST /hr/hiring/candidates': {},
    });
    renderScreen(<HrCandidates />, { portal: 'hr', path: '/hr/candidates' });
    await screen.findByRole('option', { name: /2 needed/ });
    await userEvent.selectOptions(screen.getByLabelText('Opening'), 'o1');
    await userEvent.type(screen.getByLabelText('Mobile number'), '98450 12345');
    const warning = await screen.findByRole('alert');
    expect(warning).toHaveTextContent('Sita Devi (Screening)');
    expect(api.calls('POST /hr/hiring/candidates/phone-check')[0]?.body).toEqual({ phone: '9845012345', openingId: 'o1' });
    await userEvent.type(screen.getByLabelText('Name', { selector: 'form input' }), 'Asha K');
    expect(screen.getByRole('button', { name: 'Add candidate' })).toBeDisabled();
    expect(api.calls('POST /hr/hiring/candidates')).toHaveLength(0);
  });

  it('clears the warning and allows adding once a different opening with no match is chosen', async () => {
    signInAs('hr');
    const api = mockApi({
      'GET /hr/hiring/candidates': { rows: [] },
      'GET /hr/hiring/openings': { rows: [
        { id: 'o1', role: 'field_agent', headcount: 2, status: 'approved' },
        { id: 'o2', role: 'call_agent', headcount: 1, status: 'approved' },
      ] },
      'POST /hr/hiring/candidates/phone-check': ({ body }: { body: { openingId?: string } }) =>
        body.openingId === 'o1' ? { matches: [{ id: 'c9', name: 'Sita Devi', stage: 'screening' }] } : { matches: [] },
      'POST /hr/hiring/candidates': {},
    });
    renderScreen(<HrCandidates />, { portal: 'hr', path: '/hr/candidates' });
    await screen.findByRole('option', { name: /2 needed/ });
    await userEvent.selectOptions(screen.getByLabelText('Opening'), 'o1');
    await userEvent.type(screen.getByLabelText('Mobile number'), '98450 12345');
    await screen.findByRole('alert');
    await userEvent.selectOptions(screen.getByLabelText('Opening'), 'o2');
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    await userEvent.type(screen.getByLabelText('Name', { selector: 'form input' }), 'Asha K');
    expect(screen.getByRole('button', { name: 'Add candidate' })).toBeEnabled();
    await userEvent.click(screen.getByRole('button', { name: 'Add candidate' }));
    expect(api.calls('POST /hr/hiring/candidates')[0]?.body).toMatchObject({ name: 'Asha K', phone: '98450 12345' });
  });

  it('shows no warning for a short number or when nobody has it, and checks nothing until the number is complete', async () => {
    signInAs('hr');
    const api = mockApi({ 'GET /hr/hiring/candidates': { rows: [] }, 'GET /hr/hiring/openings': { rows: [] }, 'POST /hr/hiring/candidates/phone-check': { matches: [] } });
    renderScreen(<HrCandidates />, { portal: 'hr', path: '/hr/candidates' });
    await userEvent.type(await screen.findByLabelText('Mobile number'), '98450');
    expect(api.calls('POST /hr/hiring/candidates/phone-check')).toHaveLength(0);
    await userEvent.type(screen.getByLabelText('Mobile number'), '12345');
    await waitFor(() => expect(api.calls('POST /hr/hiring/candidates/phone-check')).toHaveLength(1));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('reads a typed mobile the way the server does, including one that itself starts with 91', () => {
    expect(mobileDigits('+91 98450 12345')).toBe('9845012345');
    expect(mobileDigits('9178901234')).toBe('9178901234');
    expect(mobileDigits('919178901234')).toBe('9178901234');
    expect(mobileDigits('12345')).toBeNull();
  });

  it('marks a candidate without consent in the list', async () => {
    signInAs('hr');
    mockApi({ 'GET /hr/hiring/candidates': { rows: [row(), row({ id: 'c8', name: 'Ravi K', consentGiven: true })] }, 'GET /hr/hiring/openings': { rows: [] } });
    renderScreen(<HrCandidates />, { portal: 'hr', path: '/hr/candidates' });
    expect(await screen.findByText('Sita Devi')).toBeInTheDocument();
    expect(screen.getAllByText('Consent not recorded')).toHaveLength(1);
  });
});

describe('HR-Candidates track', () => {
  it('shows the Track select only for call agents and sends it', async () => {
    signInAs('hr');
    const api = mockApi({ 'GET /hr/hiring/candidates': { rows: [] }, 'GET /hr/hiring/openings': { rows: [] }, 'POST /hr/hiring/candidates': {} });
    renderScreen(<HrCandidates />, { portal: 'hr', path: '/hr/candidates' });
    expect(await screen.findByLabelText('Applying for')).toBeInTheDocument();
    expect(screen.getByLabelText('Track')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Applying for'), 'field_agent');
    expect(screen.queryByLabelText('Track')).toBeNull();
    await userEvent.selectOptions(screen.getByLabelText('Applying for'), 'call_agent');
    await userEvent.selectOptions(screen.getByLabelText('Track'), 'business');
    await userEvent.type(screen.getByLabelText('Name', { selector: 'form input' }), 'Asha K');
    await userEvent.click(screen.getByRole('button', { name: 'Add candidate' }));
    expect(api.calls('POST /hr/hiring/candidates')[0]?.body).toMatchObject({ role: 'call_agent', track: 'business' });
  });
});
