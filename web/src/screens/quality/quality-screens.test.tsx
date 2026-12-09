import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { PORTALS, portalByKey } from '../../portals';
import { AUTHENTICATOR_ROLES, ROLE_HOME, ROLE_LABEL, isStaffRole } from '../../auth/roles';
import { mockApi, renderScreen, signInAs } from '../../test/utils';
import QualityHome from './Q-Home';
import QualityQueue from './Q-Queue';
import QualityHistory from './Q-History';

const NOW = new Date('2026-12-09T06:30:00Z'); // 12:00 IST, Wed 9 Dec 2026
const form = {
  version: 2,
  passMark: 80,
  targets: { quality_auditor: { perPerson: 3, period: 'week' } },
  groups: [{ key: 'A', label: 'Opening', points: 10 }],
  questions: [{ key: 'A1', group: 'A', points: 10, partlyAllowed: true, label: 'Question A1', help: '' }],
  criticalItems: [{ key: 'X2', label: 'Promise beyond the terms', help: '' }],
  coachingActions: ['none', 'one_to_one'],
};
const lead = { id: 'tl1', code: 'TL-1', name: 'Ravi Shankar', role: 'team_lead' };
const agent = { id: 'ca1', code: 'CA-1', name: 'Sneha K', role: 'call_agent' };
const bits = { calls: 5, in: 1, out: 4, notAnswered: 1, unanswered: 1, answered: 4, dead: 1, short: 1, medium: 1, long: 1, avgTalkSec: 90, audited: 0, auditsDone: 1, auditsTarget: 3, auditsLeft: 2, score: null, criticalFails: 0, openFlags: 0, dialpad: null };
const common = { 'GET /notifications/bell': { openCount: 0, unseenCount: 0, latest: [], doneToday: [], asOf: NOW.toISOString() } };
const callRow = (over: Record<string, unknown> = {}) => ({ id: 'c1', code: 'CR-1', agent, at: NOW.toISOString(), direction: 'outbound', with: 'JS-00251 · Shivakumar', phoneLast4: '6789', durationSec: 120, outcome: 'interested', hasRecording: true, audits: [], auditedByMe: false, ...over });
const detail = {
  form,
  call: { id: 'c1', code: 'CR-1', agent, at: NOW.toISOString(), direction: 'outbound', purpose: null, callType: 'job_seeker', with: 'JS-00251 · Shivakumar', phoneLast4: '6789', durationSec: 120, outcome: 'interested', agentNote: null, hasRecording: true, noticePlayedByPhone: true, agentMustSayNotice: false },
  canAudit: true,
  cannotAuditReason: null,
  audits: [],
  audit: null,
};

describe('the Quality Auditor portal (9 Dec 2026)', () => {
  it('is a portal at /quality for the quality_auditor role only, with his own sidebar and no attendance or pipeline', () => {
    const portal = portalByKey('quality');
    expect(portal.root).toBe('/quality');
    expect(portal.roles).toEqual(['quality_auditor']);
    expect(PORTALS.filter((p) => p.roles.includes('quality_auditor')).map((p) => p.key)).toEqual(['quality']);
    expect(portal.screens.map((s) => s.id)).toEqual(['Q-Home', 'Q-Queue', 'Q-History']);
    expect(portal.sidebar?.sections.flatMap((s) => s.items.map((i) => i.screen))).toEqual(['Q-Home', 'Q-Queue', 'Q-History']);
    expect(isStaffRole('quality_auditor')).toBe(true);
    expect(ROLE_HOME.quality_auditor).toBe('/quality');
    expect(ROLE_LABEL.quality_auditor).toBe('Quality Auditor');
    // he signs in with an authenticator, like a Team Lead
    expect(AUTHENTICATOR_ROLES).toContain('quality_auditor');
  });
});

describe('Q-Home: the auditor board', () => {
  it('reads /quality/board (never the Team Lead or Manager route), has no back link, and opens a person\'s calls from /quality/agents', async () => {
    const api = mockApi({
      ...common,
      'GET /quality/board': {
        form,
        range: { from: '2026-12-07', to: '2026-12-09' },
        summary: { auditsLeft: 4, auditsTarget: 6, auditsDone: 2, auditsByMe: 2, perAgentTarget: 3, targetPeriod: 'week', agents: 2, calls: 10, in: 2, out: 8, audited: 2, teamScore: 88, criticalFails: 0 },
        agents: [{ staff: lead, teamLead: null, ...bits }, { staff: agent, teamLead: 'Ravi Shankar', ...bits }],
        criticalFailList: [],
      },
      'GET /quality/agents/ca1/calls': { staff: agent, total: 1, page: 1, pageSize: 50, dialpad: null, rows: [{ ...callRow(), hasRecording: true, noRecordingReason: null, audits: [{ id: 'a1', score: 90, criticalFail: false, by: 'Meera Joshi', byRole: 'quality_auditor', auditType: 'quality_auditor', auditLabel: 'Quality auditor', at: NOW.toISOString(), byMe: true }], auditedByMe: true }] },
    });
    signInAs('quality_auditor');
    renderScreen(<QualityHome />, { portal: 'quality', path: '/quality', now: NOW });
    expect(await screen.findByText('Ravi Shankar (Team Lead)')).toBeInTheDocument();
    expect(screen.getByText('2 of 6')).toBeInTheDocument();
    expect(screen.getByText(/3 per person each week/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /My team|Command center/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: 'Open calls' })[1]);
    await waitFor(() => expect(api.calls('GET /quality/agents/ca1/calls')).toHaveLength(1));
    expect(await screen.findByText(/Audited · Quality auditor/i)).toBeInTheDocument();
    expect(api.calls('GET /team-lead/quality')).toHaveLength(0);
    expect(api.calls('GET /manager/quality')).toHaveLength(0);
  });
});

describe('Q-Queue: calls not yet audited by me', () => {
  it('asks for not_by_me this month, badges calls another person audited, plays only on press, and saves on /quality', async () => {
    const api = mockApi({
      ...common,
      'GET /quality/queue': {
        total: 2,
        page: 1,
        pageSize: 50,
        rows: [callRow(), callRow({ id: 'c2', code: 'CR-2', audits: [{ id: 'a2', score: 72, criticalFail: false, by: 'Priya Sharma', byRole: 'manager', auditType: 'manager', auditLabel: 'Manager audit', at: NOW.toISOString(), byMe: false }] })],
      },
      'GET /quality/calls/c1': detail,
      'GET /calls/c1/recording': { url: 'https://example.invalid/rec.mp3', expiresInSeconds: 300 },
      'POST /quality/calls/c1/audit': { score: 100, criticalFail: false },
    });
    signInAs('quality_auditor');
    renderScreen(<QualityQueue />, { portal: 'quality', path: '/quality/queue', now: NOW });
    expect((await screen.findAllByText('Sneha K')).length).toBe(2);
    const first = api.calls('GET /quality/queue')[0];
    expect(first.query.get('audited')).toBe('not_by_me');
    expect(first.query.get('from')).toBe('2026-12-01');
    expect(first.query.get('to')).toBe('2026-12-09');
    // The Recording filter is not offered (the queue is recorded calls only), and there is no "All" for the audit choice.
    expect(screen.queryByRole('combobox', { name: 'Recording' })).not.toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Audit' })).toHaveValue('not_by_me');
    const table = within(screen.getByRole('table'));
    // call c2 is badged with Priya's audit (kind, date and score); her name is in the badge's title
    expect(table.getByText(/Audited · Manager audit/)).toBeInTheDocument();
    expect(table.getByTitle(/Audited by Priya Sharma \(Manager audit\)/)).toBeInTheDocument();
    // Pick another audit choice and the query follows.
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Audit' }), 'by_me');
    await waitFor(() => expect(api.calls('GET /quality/queue').some((c) => c.query.get('audited') === 'by_me')).toBe(true));
    // Open c1: nothing is fetched for the recording until play is pressed.
    await userEvent.click(screen.getAllByRole('button', { name: 'Listen and audit' })[0]);
    expect(await screen.findByText(/Audit this call · Sneha K/)).toBeInTheDocument();
    expect(api.calls('GET /calls/c1/recording')).toHaveLength(0);
    await userEvent.click(screen.getByRole('button', { name: /Play the recording/ }));
    await waitFor(() => expect(api.calls('GET /calls/c1/recording')).toHaveLength(1));
    await userEvent.click(screen.getByRole('radio', { name: 'A1 Yes' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save audit' }));
    await waitFor(() => expect(api.calls('POST /quality/calls/c1/audit')).toHaveLength(1));
    expect((api.calls('POST /quality/calls/c1/audit')[0].body as { answers: Record<string, string> }).answers).toEqual({ A1: 'yes' });
    expect(api.calls('POST /team-lead/quality/calls/c1/audit')).toHaveLength(0);
  }, 40_000);

  it('shows another person\'s audit read-only above his own form (several people may audit one call)', async () => {
    mockApi({
      ...common,
      'GET /quality/queue': { total: 1, page: 1, pageSize: 50, rows: [callRow({ audits: [{ id: 'a2', score: 72, criticalFail: false, by: 'Priya Sharma', byRole: 'manager', auditType: 'manager', auditLabel: 'Manager audit', at: NOW.toISOString(), byMe: false }] })] },
      'GET /quality/calls/c1': {
        ...detail,
        audits: [{ id: 'a2', auditLabel: 'Manager audit', formVersion: 2, score: 72, answers: { A1: 'partly' }, criticalFails: [], criticalNotes: null, note: null, strengths: null, coachingAction: 'none', followUpOn: null, flagged: false, auditedBy: { id: 'm1', name: 'Priya Sharma', role: 'manager' }, byMe: false, createdAt: NOW.toISOString(), reviewOpen: false, oldChecks: null }],
      },
    });
    signInAs('quality_auditor');
    renderScreen(<QualityQueue />, { portal: 'quality', path: '/quality/queue', now: NOW });
    await userEvent.click(await screen.findByRole('button', { name: /Audited/ }));
    expect(await screen.findByText(/Manager audit by Priya Sharma/)).toBeInTheDocument();
    expect(screen.getByText(/read only; only they can change it/)).toBeInTheDocument();
    // His own audit is still allowed: the form and the Save button are there.
    expect(screen.getByRole('button', { name: 'Save audit' })).toBeInTheDocument();
  });
});

describe('Q-History: my audits', () => {
  it('lists his own audits for the month, marks a changed one, and loads another month', async () => {
    const api = mockApi({
      ...common,
      'GET /quality/history': {
        month: '2026-12',
        page: 1,
        pageSize: 50,
        total: 2,
        summary: { audits: 2, avgScore: 61, criticalFails: 1 },
        rows: [
          { auditId: 'a1', callId: 'c1', callCode: 'CR-1', direction: 'outbound', durationSec: 120, agent, at: NOW.toISOString(), score: 92, criticalFail: false, changed: true },
          { auditId: 'a2', callId: 'c2', callCode: 'CR-2', direction: 'outbound', durationSec: 80, agent: lead, at: NOW.toISOString(), score: 0, criticalFail: true, changed: false },
        ],
      },
    });
    signInAs('quality_auditor');
    renderScreen(<QualityHistory />, { portal: 'quality', path: '/quality/history', now: NOW });
    expect(await screen.findByText('92 / 100')).toBeInTheDocument();
    expect(screen.getByText('Critical fail')).toBeInTheDocument();
    expect(screen.getByText('Ravi Shankar (Team Lead)')).toBeInTheDocument();
    expect(screen.getByText('Changed')).toBeInTheDocument();
    expect(api.calls('GET /quality/history')[0].query.get('month')).toBe('2026-12');
    fireEvent.change(screen.getByLabelText('Month'), { target: { value: '2026-11' } });
    await waitFor(() => expect(api.calls('GET /quality/history').some((c) => c.query.get('month') === '2026-11')).toBe(true));
  });
});
