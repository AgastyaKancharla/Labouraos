import { render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { AppProviders, AppRoutes, MovedScreen, createQueryClient } from '../../../App';
import { portalByKey } from '../../../portals';
import { teamLeadSidebar } from '../../../portals/sidebars';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import TeamLeadApprovals from '../T-Approvals';
import TeamLeadRecords from '../T-Records';
import TeamLeadTeam from '../T-Team';

/**
 * Team Lead redesign (owner, 21 Dec 2026): 9 menu items, a phone bottom bar, and every old address still opens
 * (it redirects to its new home on the right tab, query string kept, so bookmarks and bell links do not break).
 */
const portal = portalByKey('team-lead');

function Where() {
  const location = useLocation();
  return <div data-testid="where">{`${location.pathname}${location.search}`}</div>;
}

/** Where an old address ends up (only the redirect itself, not the page it opens). */
function landing(from: string): string {
  const screenDef = portal.screens.find((s) => `${portal.root}/${s.path}` === from.split('?')[0]);
  if (!screenDef?.redirectTo) throw new Error(`${from} is not a moved page`);
  const view = render(
    <MemoryRouter initialEntries={[from]}>
      <Probe screenId={screenDef.id} from={from} />
    </MemoryRouter>,
  );
  const text = view.getByTestId('where').textContent ?? '';
  view.unmount();
  return text;
}

function Probe({ screenId, from }: { screenId: string; from: string }) {
  const location = useLocation();
  const screenDef = portal.screens.find((s) => s.id === screenId)!;
  // Still on the old address: render the redirect; afterwards show where we are.
  return `${location.pathname}${location.search}` === from ? <MovedScreen portal={portal} screen={screenDef} /> : <Where />;
}

describe('Team Lead menu', () => {
  it('has 10 items, in the order a Team Lead works', () => {
    const items = teamLeadSidebar.sections.flatMap((s) => s.items).map((i) => i.screen);
    expect(items).toEqual(['T-Home', 'T-Approvals', 'T-Team', 'T-Quality', 'T-Field', 'CA18-WhatsApp', 'CA21-AppChat', 'CA19-Call', 'T-Records', 'T-Reports']);
    // His own pages moved out of the menu, but are still one tap away.
    expect(teamLeadSidebar.personal?.map((i) => i.screen)).toEqual(['CA-MyQuality', 'CA-Playbook', 'CA14b-AttendanceActive', 'CA14g-Payslip']);
    // The phone bottom bar: Today, Approvals, Team, WhatsApp (More opens the menu).
    expect(teamLeadSidebar.bottomBar?.map((i) => i.screen)).toEqual(['T-Home', 'T-Approvals', 'T-Team', 'CA18-WhatsApp']);
  });

  it('shows the menu, the own-page links and the phone bottom bar with its counts', async () => {
    mockApi({
      'GET /requests/waiting': [{}, {}],
      'GET /team-lead/registrations': { summary: { toCheck: 1 } },
      'GET /team-lead/visits': { summary: { toCheck: 0, toCheckAllDays: 1 } },
      'GET /login-codes/pending': [{}],
      'GET /password-resets/pending': [],
      'GET /review-flags': [],
      'GET /team-lead/quality': { summary: { auditsLeft: 0 } },
      'GET /whatsapp/unread': { conversations: 3 },
    });
    signInAs('team_lead');
    renderScreen(<div>page</div>, { portal: 'team-lead', path: '/team-lead/approvals' });
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getAllByRole('link').map((a) => a.textContent?.replace(/\d+.*$/, '').trim())).toEqual(['Today', 'Approvals', 'Team', 'Coaching', 'Field', 'WhatsApp', 'App chats', 'Call', 'Records', 'Day report']);
    const approvals = within(nav).getByRole('link', { name: /Approvals/ });
    expect(approvals).toHaveClass('active');
    // Requests 2 + ID checks 1 + visit proof 1 + login codes 1 + flags 0.
    expect(await within(approvals).findByText('5')).toBeInTheDocument();
    const own = screen.getByRole('navigation', { name: 'My own pages' });
    expect(within(own).getByRole('link', { name: 'My attendance' })).toHaveAttribute('href', '/team-lead/my-attendance');
    expect(within(own).getByRole('link', { name: 'Playbook' })).toHaveAttribute('href', '/team-lead/playbook');
    const bar = screen.getByRole('navigation', { name: 'Quick menu' });
    expect(within(bar).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/team-lead', '/team-lead/approvals', '/team-lead/team', '/team-lead/whatsapp']);
    expect(await within(within(bar).getByRole('link', { name: /Approvals/ })).findByText('5')).toBeInTheDocument();
    expect(await within(within(bar).getByRole('link', { name: /WhatsApp/ })).findByText('3')).toBeInTheDocument();
    expect(within(bar).getByRole('button', { name: 'More' })).toHaveAttribute('aria-controls', 'lb-sidebar');
  });

  it('App sign-in help is a card on Records, and its page keeps Records lit (25 Dec 2026)', () => {
    mockApi({});
    signInAs('team_lead');
    const records = renderScreen(<TeamLeadRecords />, { portal: 'team-lead', path: '/team-lead/records' });
    expect(screen.getByRole('link', { name: 'Open app sign-in help' })).toHaveAttribute('href', '/team-lead/app-sign-in-help');
    records.unmount();
    renderScreen(<div>page</div>, { portal: 'team-lead', path: '/team-lead/app-sign-in-help' });
    expect(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: /Records/ })).toHaveClass('active');
  });

  it('other portals get no bottom bar', () => {
    mockApi({});
    signInAs('manager');
    renderScreen(<div>page</div>, { portal: 'manager', path: '/manager' });
    expect(screen.queryByRole('navigation', { name: 'Quick menu' })).toBeNull();
  });
});

describe('old Team Lead addresses still open', () => {
  const moved: Array<[string, string]> = [
    ['/team-lead/targets', '/team-lead/team?tab=scorecard'],
    ['/team-lead/agents', '/team-lead/team?tab=scorecard'],
    ['/team-lead/attendance', '/team-lead/team?tab=attendance'],
    ['/team-lead/attendance?date=2026-12-18', '/team-lead/team?date=2026-12-18&tab=attendance'],
    ['/team-lead/leave', '/team-lead/team?tab=attendance'],
    ['/team-lead/attendance/live', '/team-lead'],
    ['/team-lead/requests', '/team-lead/approvals?tab=requests'],
    // A bell link keeps its query string, so the request it names still opens.
    ['/team-lead/requests?kind=leave&id=l1', '/team-lead/approvals?kind=leave&id=l1&tab=requests'],
    ['/team-lead/requests/decided', '/team-lead/approvals?tab=decided'],
    ['/team-lead/verify', '/team-lead/approvals?tab=id-checks'],
    ['/team-lead/checks', '/team-lead/approvals?tab=business-checks'],
    ['/team-lead/visits', '/team-lead/approvals?tab=visit-proof'],
    ['/team-lead/login-codes', '/team-lead/approvals?tab=login'],
    ['/team-lead/flags', '/team-lead/approvals?tab=flags'],
    ['/team-lead/complaints', '/team-lead/approvals?tab=flags'],
    ['/team-lead/work', '/team-lead/team?tab=work'],
    ['/team-lead/leads-today', '/team-lead/reports?tab=leads'],
  ];
  it.each(moved)('%s opens %s', (from, to) => {
    expect(landing(from)).toBe(to);
  });

  it('every screen of the old menu is still a real address (a page or a redirect to one)', () => {
    const old = ['T-Home', 'T-Targets', 'T-Reports', 'T-Requests', 'T-Leave', 'T-Agents', 'T-Attendance', 'T-Quality', 'CA-MyQuality', 'T-Verify', 'T-Checks', 'T-Visits', 'JobSeekers', 'C-Businesses', 'C-Referrals', 'CA-Vacancies', 'CA-Matches', 'C-Interviews', 'C-Placements', 'T-Work', 'T-AppSignups', 'T-MissedCalls', 'CA19-Call', 'CA18-WhatsApp', 'T-LoginCodes', 'T-Flags', 'T-Complaints', 'CA-Playbook', 'CO-LeadsToday'];
    for (const id of old) {
      const def = portal.screens.find((s) => s.id === id);
      expect(def, id).toBeTruthy();
      if (def?.redirectTo) expect(portal.screens.some((s) => s.id === def.redirectTo!.screen && !s.redirectTo), `${id} → ${def.redirectTo.screen}`).toBe(true);
    }
    // Pages that take an id are not moved: /team-lead/requests/:id, /agents/:id, the record profiles.
    for (const id of ['T-Req-Sneha', 'T-Agent', 'C-JobSeeker', 'C-Business']) expect(portal.screens.find((s) => s.id === id)?.redirectTo).toBeUndefined();
  });

  it('a signed-in Team Lead opening an old bell link lands on the Approvals page, Requests tab', async () => {
    signInAs('team_lead');
    mockApi({ 'GET /requests/open': [], 'GET /requests/decided': [], 'GET /requests/waiting': [], 'GET /team-lead/team': { lead: {}, teamName: 'Team South', manager: null, members: [] } });
    const qc = createQueryClient();
    qc.setDefaultOptions({ queries: { retry: false } });
    render(
      <AppProviders queryClient={qc}>
        <MemoryRouter initialEntries={['/team-lead/requests']}>
          <AppRoutes />
        </MemoryRouter>
      </AppProviders>,
    );
    expect(await screen.findByRole('heading', { name: 'Approvals', level: 1 })).toBeInTheDocument();
    expect(await screen.findByRole('tab', { name: /^Requests/ })).toHaveAttribute('aria-selected', 'true');
  });
});

describe('Approvals and Team host the old screens as tabs', () => {
  const quiet = {
    'GET /requests/open': [],
    'GET /requests/decided': [],
    'GET /requests/waiting': [{}, {}, {}],
    'GET /team-lead/team': { lead: {}, teamName: 'Team South', manager: null, members: [] },
    'GET /team-lead/registrations': { summary: { toCheck: 2, possibleDuplicates: 0, checkedThisMonth: 0, fakesThisMonth: 0 }, rows: [] },
    'GET /team-lead/visits': { date: '2026-12-22', summary: { visits: 0, toCheck: 0, toCheckAllDays: 4, signedUp: 0 }, rows: [], closedRevisits: [], toCheckDays: [] },
    'GET /login-codes/pending': [{}],
    'GET /password-resets/pending': [],
    'GET /review-flags': [],
    'GET /team-lead/business-checks': { businesses: [], vacancies: [] },
    'GET /notifications/bell': { openCount: 0, unseenCount: 0, latest: [], doneToday: [] },
  };

  it('Approvals: a tab each with its count, one page title, and Business checks only when it has rows', async () => {
    mockApi(quiet);
    signInAs('team_lead');
    renderScreen(<TeamLeadApprovals />, { portal: 'team-lead', path: '/team-lead/approvals' });
    expect(screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent)).toEqual(['Approvals']);
    const tabs = screen.getByRole('tablist', { name: 'Approvals' });
    expect(await within(tabs).findByRole('tab', { name: 'Requests3' })).toHaveAttribute('aria-selected', 'true');
    expect(await within(tabs).findByRole('tab', { name: 'ID checks2' })).toBeInTheDocument();
    expect(await within(tabs).findByRole('tab', { name: 'Visit proof4' })).toBeInTheDocument();
    expect(await within(tabs).findByRole('tab', { name: 'Login and devices1' })).toBeInTheDocument();
    expect(within(tabs).getByRole('tab', { name: /Flags and complaints/ })).toBeInTheDocument();
    expect(within(tabs).getByRole('tab', { name: 'Decided' })).toBeInTheDocument();
    expect(within(tabs).queryByRole('tab', { name: /Business checks/ })).toBeNull();
    // The hosted Requests screen brings no second set of tabs.
    expect(screen.queryByRole('navigation', { name: 'Requests' })).toBeNull();
  });

  it('Approvals opens on the tab named in the address', async () => {
    mockApi(quiet);
    signInAs('team_lead');
    renderScreen(<TeamLeadApprovals />, { portal: 'team-lead', path: '/team-lead/approvals?tab=business-checks' });
    expect(await screen.findByRole('tab', { name: /Business checks/ })).toHaveAttribute('aria-selected', 'true');
  });

  it('Team: Scorecard first, and the Field tab has no month-target form (field agents are measure only)', async () => {
    mockApi({
      ...quiet,
      'GET /scorecards': { month: '2026-12', calendarWeek: { startYmd: '2026-12-21', endYmd: '2026-12-26' }, measureOnly: false, scope: 'team', agents: [], totals: [] },
    });
    signInAs('team_lead');
    renderScreen(<TeamLeadTeam />, { portal: 'team-lead', path: '/team-lead/team?tab=field' });
    const tabs = screen.getByRole('tablist', { name: 'Team' });
    expect(within(tabs).getAllByRole('tab').map((t) => t.textContent)).toEqual(['Scorecard', 'People', 'Open work', 'Field', 'Attendance']);
    expect(within(tabs).getByRole('tab', { name: 'Field' })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByText('Field agents are measure only')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Save targets|Set targets/i })).toBeNull();
    expect(screen.queryByRole('spinbutton')).toBeNull();
  });
});
