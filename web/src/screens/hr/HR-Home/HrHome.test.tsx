import { describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import { apiError, mockApi, renderScreen, signInAs } from '../../../test/utils';
import { ROLE_HOME } from '../../../auth/roles';
import { portalByKey } from '../../../portals';
import { ROW_SCREEN, ROW_TEXT, type HrToday, type TodayPerson, type TodayRow, type TodayRowKey } from '../_kit/today';
import HrHome from './index';

const overview = {
  headcount: { active: 12, notSignedInYet: 2, deactivated: 3 },
  byRole: { call_agent: 7, field_agent: 4, hr: 1 },
  joinedLast30Days: 5,
  due: { missingDocuments: null, esiTimers: null, probationEnding: null, confirmedPayWaiting: null, exitsInProgress: null },
};

const person = (over: Partial<TodayPerson> = {}): TodayPerson => ({ id: 'p1', code: 'CA-0007', name: 'Deepa Nair', role: 'call_agent', dueOn: '2026-12-18', daysLeft: 6, ...over });
const row = (key: TodayRowKey, over: Partial<TodayRow> = {}): TodayRow => ({ key, tone: 'due', count: 1, detail: null, people: [], ...over });

const today = (over: Partial<HrToday> = {}): HrToday => ({
  asOf: '2026-12-12',
  rows: [],
  people: { working: 9, joiningSoon: 3, notSignedInYet: 2, onProbation: 4, leftThisMonth: 1 },
  byRole: [
    { role: 'call_agent', working: 6, notSignedInYet: 1 },
    { role: 'field_agent', working: 3, notSignedInYet: 1 },
    { role: 'quality_auditor', working: 1, notSignedInYet: 0 },
  ],
  attendance: { signedIn: 5, onLeave: 1, notIn: 2, off: 1 },
  hiring: { openings: 2, openSeats: 4, byStage: { applied: 6, screening: 4, interview: 2, selected: 1, offer_sent: 1, offer_accepted: 0, joined: 0, rejected: 3 } },
  month: { month: '2026-12', joined: 5, left: 1, attritionPercent: 4.5, absenteeismPercent: null },
  ...over,
});

const renderHome = () => {
  signInAs('hr');
  return renderScreen(<HrHome />, { portal: 'hr', path: '/hr' });
};

describe('HR-Home: Today page', () => {
  it('shows a loading state while GET /hr/today is on its way', async () => {
    mockApi({ 'GET /hr/today': () => new Promise(() => undefined) });
    renderHome();
    expect(await screen.findByText('Working now')).toBeInTheDocument();
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(screen.queryByText('Needs you today')).toBeNull();
  });

  it('lists the inbox rows in the order given, with names, dates, links and one button each', async () => {
    const rows: TodayRow[] = [
      row('esi_due', { tone: 'late', count: 2, people: [person({ id: 'p1', name: 'Deepa Nair', dueOn: '2026-12-09', daysLeft: -3 }), person({ id: 'p2', name: 'Kiran Kumar', code: 'FA-0007', dueOn: '2026-12-14', daysLeft: 2 })] }),
      row('joining_soon', { count: 1, people: [person({ id: 'p3', name: 'Asha Rao', dueOn: '2026-12-15', daysLeft: 3 })] }),
      row('policies_unsigned', { tone: 'info', count: 4 }),
    ];
    mockApi({ 'GET /hr/today': today({ rows }) });
    renderHome();
    const list = await screen.findByRole('list', { name: 'Needs you today' });
    const items = within(list).getAllByRole('listitem', { hidden: false }).filter((li) => li.hasAttribute('data-row'));
    expect(items.map((li) => li.getAttribute('data-row'))).toEqual(['esi_due', 'joining_soon', 'policies_unsigned']);
    expect(within(items[0]).getByText('ESI registration late or due in 3 days: 2')).toBeInTheDocument();
    expect(within(items[0]).getByText('Late')).toBeInTheDocument();
    expect(within(items[0]).getByRole('link', { name: 'Deepa Nair' })).toHaveAttribute('href', '/hr/people/p1');
    expect(items[0]).toHaveTextContent('Deepa Nair · 3 days late');
    expect(items[0]).toHaveTextContent('Kiran Kumar · due 14 Dec');
    expect(within(items[0]).getByRole('link', { name: 'Open people' })).toHaveAttribute('href', '/hr/people');
    expect(items[1]).toHaveTextContent('Asha Rao · joins 15 Dec');
    expect(within(items[1]).getByRole('link', { name: 'Open new joiners' })).toHaveAttribute('href', '/hr/joiners');
    expect(within(items[2]).getByText('Policies still to sign: 4 people')).toBeInTheDocument();
    expect(within(items[2]).getByRole('link', { name: 'Open policies' })).toHaveAttribute('href', '/hr/policies');
    // Names only for rows that have them.
    expect(within(items[2]).queryByRole('list', { name: 'Names' })).toBeNull();
  });

  it('opens the right screen from each action row, and gives HR no button on CEO-only and Team Lead rows', async () => {
    const keys = Object.keys(ROW_SCREEN) as TodayRowKey[];
    const paths: Record<string, string> = {
      'HR-Joiners': '/hr/joiners',
      'HR-People': '/hr/people',
      'HR-Training': '/hr/training',
      'HR-Probation': '/hr/probation',
      'HR-Policies': '/hr/policies',
      'HR-Letters': '/hr/letters',
      'HR-Exits': '/hr/exits',
      'HR-Discipline': '/hr/discipline',
      'HR-Grievances': '/hr/grievances',
      'HR-Complaints': '/hr/complaints',
    };
    mockApi({ 'GET /hr/today': today({ rows: keys.map((k) => row(k, { count: 2, detail: k === 'insurance_renewal' ? 12 : 1 })) }) });
    renderHome();
    await screen.findByRole('list', { name: 'Needs you today' });
    for (const key of keys) {
      const li = document.querySelector(`[data-row="${key}"]`) as HTMLElement;
      expect(li, key).not.toBeNull();
      const screenId = ROW_SCREEN[key];
      const links = within(li).queryAllByRole('link');
      if (screenId === null) expect(links, key).toHaveLength(0);
      else {
        expect(links, key).toHaveLength(1);
        expect(links[0].getAttribute('href')?.split('?')[0], key).toBe(paths[screenId]);
      }
    }
    expect(within(document.querySelector('[data-row="not_signed_in"]') as HTMLElement).getByRole('link')).toHaveAttribute('href', '/hr/people?status=pending_invite');
    expect(screen.getByText('Confirmed pay waiting for the CEO: 2')).toBeInTheDocument();
    expect(screen.getByText('Leave requests waiting more than 48 hours: 2')).toBeInTheDocument();
    expect(screen.getByText('Grievances open: 2 (1 past due)')).toBeInTheDocument();
    expect(screen.getByText('Insurance renews in 12 days')).toBeInTheDocument();
  });

  it('says plainly how many letters and policies wait for the CEO wording', () => {
    expect(ROW_TEXT.wording_drafts(3, 11)).toBe('3 letters and 11 policies cannot be used until the CEO approves the wording (after the lawyer).');
    expect(ROW_TEXT.wording_drafts(1, 1)).toBe('1 letter and 1 policy cannot be used until the CEO approves the wording (after the lawyer).');
  });

  it('stops at five names and says how many more', async () => {
    const six = Array.from({ length: 6 }, (_, i) => person({ id: `q${i}`, name: `Person ${i}`, dueOn: null, daysLeft: null }));
    mockApi({ 'GET /hr/today': today({ rows: [row('papers_missing', { count: 9, people: six })] }) });
    renderHome();
    expect(await screen.findByText('and 4 more')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Person 5' })).toBeNull();
  });

  it('hides rows with a zero count', async () => {
    mockApi({ 'GET /hr/today': today({ rows: [row('esi_due', { count: 0 }), row('complaints_open', { count: 2 })] }) });
    renderHome();
    expect(await screen.findByText('Staff complaints for HR: 2')).toBeInTheDocument();
    expect(document.querySelector('[data-row="esi_due"]')).toBeNull();
  });

  it('shows the green empty card with two buttons when nothing is waiting', async () => {
    mockApi({ 'GET /hr/today': today({ rows: [] }) });
    renderHome();
    expect(await screen.findByText('Nothing is waiting for you.')).toBeInTheDocument();
    expect(screen.getByText('Next: add a joiner or check the papers.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add a joiner' })).toHaveAttribute('href', '/hr/joiners');
    const card = screen.getByText('Nothing is waiting for you.').closest('.hr-today-empty') as HTMLElement;
    expect(within(card).getByRole('link', { name: 'People' })).toHaveAttribute('href', '/hr/people');
    expect(screen.queryByRole('list', { name: 'Needs you today' })).toBeNull();
  });

  it('shows the people tiles as links into People, the role table and the month', async () => {
    mockApi({ 'GET /hr/today': today() });
    renderHome();
    const working = await screen.findByRole('link', { name: /Working now/ });
    expect(working).toHaveAttribute('href', '/hr/people?status=active');
    expect(working).toHaveTextContent('9');
    expect(screen.getByRole('link', { name: /Joining soon/ })).toHaveAttribute('href', '/hr/people?filter=joining_soon');
    expect(screen.getByRole('link', { name: /Not signed in yet/ })).toHaveAttribute('href', '/hr/people?status=pending_invite');
    expect(screen.getByRole('link', { name: /On probation/ })).toHaveAttribute('href', '/hr/people?filter=probation');
    expect(screen.getByRole('link', { name: /Left this month/ })).toHaveAttribute('href', '/hr/people?status=deactivated&filter=left_this_month');
    const roles = screen.getByRole('table', { name: 'Headcount by role' });
    expect(within(roles).getByRole('row', { name: /Call agent 6 1/ })).toBeInTheDocument();
    expect(within(roles).getByRole('row', { name: /Quality auditor 1 0/ })).toBeInTheDocument();
    expect(within(roles).queryByText('quality_auditor')).toBeNull();
    expect(screen.getByText('4.5%')).toBeInTheDocument();
    expect(screen.getByText('Absenteeism').closest('div')).toHaveTextContent('—');
    expect(screen.getByRole('link', { name: 'Open HR numbers' })).toHaveAttribute('href', '/hr/reports');
  });

  it("shows today's attendance as counts, and hides it before the first sign-in", async () => {
    mockApi({ 'GET /hr/today': today() });
    const first = renderHome();
    expect(await screen.findByText("Today's attendance")).toBeInTheDocument();
    expect(screen.getByText('Signed in')).toBeInTheDocument();
    expect(screen.getByText('Day off')).toBeInTheDocument();
    first.unmount();
    mockApi({ 'GET /hr/today': today({ attendance: null }) });
    renderHome();
    await screen.findByText('Hiring');
    expect(screen.queryByText("Today's attendance")).toBeNull();
    expect(screen.queryByText('Signed in')).toBeNull();
  });

  it('draws the hiring funnel in stage order with open seats, and links to candidates', async () => {
    mockApi({ 'GET /hr/today': today() });
    renderHome();
    expect(await screen.findByText('Open seats: 4 in 2 openings')).toBeInTheDocument();
    const group = screen.getByRole('group', { name: 'Hiring stages' });
    const labels = Array.from(group.querySelectorAll('.hbar-row > span')).map((n) => n.textContent);
    expect(labels).toEqual(['Applied', 'Screening', 'Interview', 'Selected', 'Offer sent', 'Offer accepted', 'Joined']);
    expect(screen.getByRole('link', { name: 'Open candidates' })).toHaveAttribute('href', '/hr/candidates');
  });

  it('says so when there are no candidates yet', async () => {
    mockApi({ 'GET /hr/today': today({ hiring: { openings: 0, openSeats: 0, byStage: {} } }) });
    renderHome();
    expect(await screen.findByText('No candidates yet. Add an opening, then add candidates.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add an opening' })).toHaveAttribute('href', '/hr/openings');
    expect(screen.queryByRole('group', { name: 'Hiring stages' })).toBeNull();
  });

  it('hides the role table when there are no roles', async () => {
    mockApi({ 'GET /hr/today': today({ byRole: [] }) });
    renderHome();
    await screen.findByText('Hiring');
    expect(screen.queryByText('Headcount by role')).toBeNull();
  });

  it('shows no rupee sign and no phone number anywhere', async () => {
    const rows = (Object.keys(ROW_SCREEN) as TodayRowKey[]).map((k) => row(k, { people: [person()] }));
    mockApi({ 'GET /hr/today': today({ rows }) });
    renderHome();
    await screen.findByRole('list', { name: 'Needs you today' });
    expect(document.body.textContent).not.toMatch(/₹|paise|\+91|phone/i);
    expect(screen.queryByText(/₹/)).toBeNull();
  });
});

describe('HR-Home: fallback to the old page', () => {
  it('shows the old tiles from /hr/overview when /hr/today is not there yet (404)', async () => {
    const api = mockApi({ 'GET /hr/today': apiError(404, 'Cannot GET /hr/today'), 'GET /hr/overview': overview });
    renderHome();
    expect(await screen.findByText('Working now')).toBeInTheDocument();
    expect(await screen.findByText('12')).toBeInTheDocument();
    expect(screen.getByText('Call agents: 7')).toBeInTheDocument();
    expect(screen.queryByText(/₹/)).toBeNull();
    // Figures that do not exist yet are hidden, not shown as zero.
    expect(screen.queryByText('Needs HR today')).toBeNull();
    expect(screen.queryByText('Needs you today')).toBeNull();
    expect(api.calls('GET /hr/overview')).toHaveLength(1);
  });

  it('falls back on a server error too', async () => {
    mockApi({ 'GET /hr/today': apiError(500, 'Internal server error'), 'GET /hr/overview': overview });
    renderHome();
    expect(await screen.findByText('Call agents: 7')).toBeInTheDocument();
  });

  it('falls back when the answer is not the agreed shape', async () => {
    mockApi({ 'GET /hr/today': { hello: 'world' }, 'GET /hr/overview': overview });
    renderHome();
    expect(await screen.findByText('Call agents: 7')).toBeInTheDocument();
  });

  const partial = (over: Record<string, unknown>) => ({ ...today(), ...over });
  const MALFORMED: [string, unknown][] = [
    ['a row without people', partial({ rows: [{ key: 'papers_missing', count: 1 }] })],
    ['a row with people null', partial({ rows: [{ key: 'papers_missing', tone: 'due', count: 1, detail: null, people: null }] })],
    ['a row with a text count', partial({ rows: [{ key: 'papers_missing', tone: 'due', count: '1', detail: null, people: [] }] })],
    ['a row with an unknown tone', partial({ rows: [{ key: 'papers_missing', tone: 'red', count: 1, detail: null, people: [] }] })],
    ['a row that is null', partial({ rows: [null] })],
    ['a person without a name', partial({ rows: [row('esi_due', { people: [{ id: 'p1', code: 'X', role: 'call_agent', dueOn: null, daysLeft: null } as unknown as TodayPerson] })] })],
    ['rows that are not a list', partial({ rows: {} })],
    ['people counts missing', partial({ people: { working: 1 } })],
    ['people null', partial({ people: null })],
    ['byRole missing', partial({ byRole: undefined })],
    ['byRole with a bad entry', partial({ byRole: [{ role: 'hr' }] })],
    ['attendance with a bad count', partial({ attendance: { signedIn: 'x', onLeave: 0, notIn: 0, off: 0 } })],
    ['hiring null', partial({ hiring: null })],
    ['hiring byStage with text', partial({ hiring: { openings: 1, openSeats: 1, byStage: { applied: 'many' } } })],
    ['month null', partial({ month: null })],
    ['month without counts', partial({ month: { month: '2026-12' } })],
    ['no asOf', partial({ asOf: undefined })],
    ['null', null],
    ['a list', []],
  ];
  it.each(MALFORMED)('falls back to the old page for %s', async (_name, payload) => {
    mockApi({ 'GET /hr/today': payload, 'GET /hr/overview': overview });
    renderHome();
    expect(await screen.findByText('Call agents: 7')).toBeInTheDocument();
    expect(screen.queryByText('Needs you today')).toBeNull();
  });

  it('skips a row key it does not know instead of failing', async () => {
    mockApi({ 'GET /hr/today': partial({ rows: [{ key: 'toString', tone: 'info', count: 2, detail: null, people: [] }, row('complaints_open', { count: 2 })] }) });
    renderHome();
    expect(await screen.findByText('Staff complaints for HR: 2')).toBeInTheDocument();
  });

  it('accepts a missing detail and a missing attendance block', async () => {
    const r = { key: 'grievances_open', tone: 'due', count: 3, people: [] };
    mockApi({ 'GET /hr/today': partial({ rows: [r], attendance: undefined }) });
    renderHome();
    expect(await screen.findByText('Grievances open: 3')).toBeInTheDocument();
    expect(screen.queryByText("Today's attendance")).toBeNull();
  });

  it('does not ask /hr/overview while the new page works', async () => {
    const api = mockApi({ 'GET /hr/today': today(), 'GET /hr/overview': overview });
    renderHome();
    await screen.findByText('Hiring');
    expect(api.calls('GET /hr/overview')).toHaveLength(0);
  });

  it('shows the error card with Try again when both answers fail', async () => {
    mockApi({ 'GET /hr/today': apiError(404, 'no'), 'GET /hr/overview': apiError(500, 'Internal server error') });
    renderHome();
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('lists the due items once the server reports them', async () => {
    mockApi({ 'GET /hr/today': apiError(404, 'no'), 'GET /hr/overview': { ...overview, due: { ...overview.due, missingDocuments: 3 } } });
    renderHome();
    expect(await screen.findByText('Joining documents missing: 3')).toBeInTheDocument();
  });

  it('shows the insurance renewal days and who is not enrolled, as counts only', async () => {
    mockApi({ 'GET /hr/today': apiError(404, 'no'), 'GET /hr/overview': { ...overview, due: { ...overview.due, insuranceRenewalDays: 12, insuranceNotEnrolled: 3 } } });
    renderHome();
    expect(await screen.findByText('Insurance renews in 12 days')).toBeInTheDocument();
    expect(screen.getByText('Not enrolled: 3')).toBeInTheDocument();
    expect(screen.queryByText(/₹/)).toBeNull();
  });
});

describe('HR portal', () => {
  it('is its own portal that only the hr role opens', () => {
    const portal = portalByKey('hr');
    expect(portal.root).toBe('/hr');
    expect(portal.roles).toEqual(['hr']);
    expect(ROLE_HOME.hr).toBe('/hr');
  });
});
