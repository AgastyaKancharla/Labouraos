import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../test/utils';
import ScorecardTargets from '../screens/ceo/C-ScorecardTargets';
import { FullScorecard, MyScorecard, MyWeekCard, TeamScorecards, type AgentScorecard, type ScorecardMetric } from './Scorecards';

const cell = (key: string, n: number, label: string, unit: ScorecardMetric['unit'], value: number | null, min: number | null, max: number | null, rag: ScorecardMetric['rag'], standing: ScorecardMetric['standing'] = 'behind'): ScorecardMetric => ({
  key, n, label, unit, better: 'higher', value, per: 'week', gate: false,
  target: min === null ? null : { min, max: max ?? min, storedMin: min, storedMax: max ?? min, leadCap: null, workingDays: null },
  standing: min === null ? 'measure_only' : standing, rag: min === null ? null : rag,
});

const metrics: ScorecardMetric[] = [
  cell('jobSeekersOnboarded', 1, 'Job seekers onboarded', 'count', 12, 20, 25, 'red'),
  cell('chatsIn5', 7, 'Chats answered in 5 minutes', 'percent', 67, 70, 70, 'amber'),
  cell('quality', 10, 'Quality score', 'score', 80, 70, 70, 'green', 'on_target'),
  cell('points', 11, 'Points', 'count', 33, 80, 80, 'red'),
];

const agent = (extra: Partial<AgentScorecard> = {}): AgentScorecard => ({
  staffId: 'ca-1', code: 'CA-00001', name: 'Asha', kind: 'call_agent', teamLeadId: 'tl', rank: { position: 2, of: 2, metric: 'points' }, metrics,
  period: 'probation_w1', periodLabel: 'Week 1 · 2026-12-21 to 2026-12-26', fromYmd: '2026-12-21', toYmd: '2026-12-26',
  probation: { day: 3, of: 24, joinedOn: '2026-12-21', endsOn: '2027-01-16' }, pointsDetail: { value: 33, target: 80, onboardingCapped: false }, ...extra,
});

const week = (index: number, value: number | null, rag: ScorecardMetric['rag']) => ({
  period: `probation_w${index}`, index, label: `Week ${index}`, startYmd: `2026-12-${20 + index}`, endYmd: `2026-12-${25 + index}`, finished: index < 2, current: index === 2, points: index * 10, pointsTarget: 80, coaching: index === 1,
  metrics: [{ key: 'chatsIn5', value, target: { min: 70, max: 70 }, standing: 'on_target' as const, rag }, { key: 'jobSeekersOnboarded', value: 5, target: null, standing: 'measure_only' as const, rag: null }, { key: 'quality', value: null, target: null, standing: 'no_data' as const, rag: null }],
});

describe('Call agent scorecard screens', () => {
  it('the call agent sees his full card: 10 metrics against target, weekly columns, today, pass status and the team ranking by points', async () => {
    mockApi({
      'GET /scorecards': {
        month: '2026-12', calendarWeek: { startYmd: '2026-12-21', endYmd: '2026-12-26' }, measureOnly: false, scope: 'self',
        agents: [agent({
          weeks: [week(1, 67, 'amber'), week(2, 90, 'green'), week(3, null, null), week(4, null, null)],
          today: { date: '2026-12-23', jobSeekersOnboarded: 7, jobSeekerPayments: 1, businessPayments: 0, interviewsHeld: 2, perDayTarget: { min: 20, max: 25 } },
          pass: { status: 'in_progress', gates: [{ key: 'chatsIn5', label: 'Chats answered in 5 minutes', value: 75, needed: 80, cleared: false }], gatesCleared: false, points: { value: 33, needed: 307.5, target: 410, percentOfTarget: 8, cleared: false }, coachingWeeks: [1], others: [] },
        })],
        ranking: [{ position: 1, name: 'Bhanu', value: 90, me: false }, { position: 2, name: 'Asha', value: 33, me: true }],
        rankingLabel: 'Points',
      },
    });
    signInAs('call_agent');
    renderScreen(<MyScorecard />, { portal: 'call-agent', path: '/call-agent/targets' });
    expect(await screen.findByText('My scorecard · Call agent')).toBeInTheDocument();
    expect(screen.getByText(/Day 3 of 24 of probation/)).toBeInTheDocument();
    expect(screen.getByTestId('today')).toHaveTextContent('7 job seekers onboarded (target 20-25 a day)');
    // RAG colours: red, amber, green pills carry the data-rag marker.
    const rows = document.querySelectorAll('[data-rag]');
    const colours = [...rows].map((r) => r.getAttribute('data-rag'));
    expect(colours).toEqual(expect.arrayContaining(['red', 'amber', 'green']));
    // weekly columns and the pass box
    const table = screen.getByRole('table', { name: 'Probation weeks' });
    for (const w of ['Week 1', 'Week 2', 'Week 3', 'Week 4']) expect(within(table).getByText(w, { exact: false })).toBeInTheDocument();
    expect(within(table).getByText('target 80 · coaching')).toBeInTheDocument();
    expect(screen.getByTestId('pass-status')).toHaveTextContent('In progress');
    expect(screen.getByText('Team ranking · Points')).toBeInTheDocument();
    expect(screen.getByText('1. Bhanu')).toBeInTheDocument();
    expect(screen.getByText('(you)')).toBeInTheDocument();
    // never rupees on an agent screen
    expect(document.body.textContent).not.toMatch(/₹/);
  });

  it('"My week" on the Home shows this period against target and the day of probation; measure-only metrics show no target', async () => {
    mockApi({
      'GET /scorecards': { month: '2026-12', calendarWeek: { startYmd: '2026-12-21', endYmd: '2026-12-26' }, measureOnly: false, scope: 'self', agents: [agent({ metrics: [...metrics, cell('recordsComplete', 9, 'Records complete', 'percent', 40, null, null, null)] })] },
    });
    signInAs('call_agent');
    renderScreen(<MyWeekCard />, { portal: 'call-agent', path: '/call-agent' });
    expect(await screen.findByText(/Day 3 of 24 of probation/)).toBeInTheDocument();
    expect(screen.getByText('1. Job seekers onboarded')).toBeInTheDocument();
    expect(screen.getByText(/target 20-25/)).toBeInTheDocument();
    expect(screen.getByText('40%')).toBeInTheDocument(); // measure only: plain number
  });

  it('a Team Lead sees agents x metrics for the week with red/amber/green and opens one full card', async () => {
    const answer = {
      month: '2026-12', calendarWeek: { startYmd: '2026-12-21', endYmd: '2026-12-26' }, measureOnly: false, scope: 'team',
      agents: [agent()],
      totals: [{ kind: 'call_agent', agents: 1, metrics: [cell('jobSeekersOnboarded', 1, 'Job seekers onboarded', 'count', 12, null, null, null)] }],
    };
    mockApi({ 'GET /scorecards': ({ url }: { url: URL }) => (url.searchParams.get('staffId') ? { ...answer, agents: [agent({ weeks: [week(1, 67, 'amber')] })] } : answer) });
    signInAs('team_lead');
    renderScreen(<TeamScorecards />, { portal: 'team-lead', path: '/team-lead/targets' });
    expect(await screen.findByText(/Agent scorecards · Call agents · week of 2026-12-21/)).toBeInTheDocument();
    expect(screen.getByText('Team (1): Job seekers onboarded 12')).toBeInTheDocument();
    expect(document.querySelectorAll('[data-rag="red"]').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Open scorecard of Asha' }));
    expect(await screen.findByRole('table', { name: 'Probation weeks' })).toBeInTheDocument();
  });

  it('a field agent card is a plain list with no target', () => {
    const field: AgentScorecard = { staffId: 'f', code: 'FA-1', name: 'Dev', kind: 'field', teamLeadId: null, rank: { position: 1, of: 1, metric: 'placementsClosed' }, metrics: [{ key: 'placementsClosed', label: 'Placements closed', unit: 'count', better: 'higher', value: 3 }] };
    signInAs('team_lead');
    renderScreen(<FullScorecard card={field} />, { portal: 'team-lead', path: '/team-lead/targets' });
    expect(screen.getByText('Placements closed')).toBeInTheDocument();
    expect(document.querySelectorAll('[data-rag]').length).toBe(0);
  });
});

describe('C-ScorecardTargets', () => {
  it('the CEO sees the target table and saves a change with a reason', async () => {
    const api = mockApi({
      'GET /scorecard-targets': {
        periods: ['probation_w1', 'probation_pass', 'month'],
        metrics: [{ key: 'chatsIn5', n: 7, label: 'Chats answered in 5 minutes', unit: 'percent', per: 'period', leadCapped: false }, { key: 'jobSeekersOnboarded', n: 1, label: 'Job seekers onboarded', unit: 'count', per: 'day', leadCapped: true }],
        rows: [
          { period: 'probation_w1', metric: 'chatsIn5', min: 70, max: 70, leadPercent: null, updatedAt: '2026-12-21T00:00:00Z' },
          { period: 'probation_w1', metric: 'jobSeekersOnboarded', min: 20, max: 25, leadPercent: 40, updatedAt: '2026-12-21T00:00:00Z' },
        ],
      },
      'PUT /scorecard-targets': { ok: true },
    });
    signInAs('ceo');
    renderScreen(<ScorecardTargets />, { portal: 'ceo', path: '/ceo/targets/scorecard' });
    expect(await screen.findByRole('table', { name: 'Scorecard targets' })).toBeInTheDocument();
    expect(screen.getByText('20-25 a day · or 40% of leads')).toBeInTheDocument();
    expect(screen.getAllByText('—').length).toBeGreaterThan(0); // month: measure only
    fireEvent.click(screen.getByRole('button', { name: 'Edit Chats answered in 5 minutes Week 1' }));
    fireEvent.change(await screen.findByLabelText('Lowest figure'), { target: { value: '72' } });
    fireEvent.change(screen.getByLabelText('Highest figure (same number for a single target)'), { target: { value: '72' } });
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Owner change' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save target' }));
    await screen.findByRole('table', { name: 'Scorecard targets' });
    const call = api.calls('PUT /scorecard-targets')[0];
    expect(call.body).toMatchObject({ role: 'call_agent', period: 'probation_w1', metric: 'chatsIn5', min: 72, max: 72, reason: 'Owner change' });
  });
});
