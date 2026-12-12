import { describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import HrCandidate from './index';
import HrCandidates from '../HR-Candidates';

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
