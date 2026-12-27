import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { AppProviders, AppRoutes, createQueryClient } from '../App';
import { landingPath } from '../auth/RequireRole';
import { en } from '../i18n/en';
import { PORTALS, portalByKey, screenPath } from '../portals';
import { mockApi, signInAs } from '../test/utils';
import { findScreenModulePath } from './registry';

function renderAt(path: string) {
  const qc = createQueryClient();
  qc.setDefaultOptions({ queries: { retry: false } });
  return render(
    <AppProviders queryClient={qc}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </AppProviders>,
  );
}

describe('portal registry', () => {
  it('every screen has a translated title, a unique path and nav items point at real screens', () => {
    for (const portal of PORTALS) {
      const paths = portal.screens.map((s) => s.path);
      expect(new Set(paths).size, portal.key).toBe(paths.length);
      for (const s of portal.screens) expect(en[s.title], s.id).toBeTruthy();
      for (const item of portal.sidebar?.sections.flatMap((x) => x.items) ?? []) {
        expect(portal.screens.some((s) => s.id === item.screen), `${portal.key} nav → ${item.screen}`).toBe(true);
      }
      for (const item of portal.topNav ?? []) expect(portal.screens.some((s) => s.id === item.screen)).toBe(true);
    }
  });

  it('builds screen paths with parameters', () => {
    const ceo = portalByKey('ceo');
    expect(screenPath(ceo, 'Main')).toBe('/ceo');
    expect(screenPath(ceo, 'C-Business', { id: 'BZ 1' })).toBe('/ceo/businesses/BZ%201');
    expect(() => screenPath(ceo, 'C-Business')).toThrow(/needs the "id"/);
    expect(() => screenPath(ceo, 'MG-Home')).toThrow();
  });

  it('finds a screen in its own portal folder first, then in any portal', () => {
    const files = ['./finance/FN-Review/index.tsx', './ceo/Main/index.tsx'];
    expect(findScreenModulePath('ceo', 'Main', files)).toBe('./ceo/Main/index.tsx');
    expect(findScreenModulePath('ceo', 'FN-Review', files)).toBe('./finance/FN-Review/index.tsx');
    expect(findScreenModulePath('ceo', 'C-Reports', files)).toBeNull();
  });

  it('sends a sign-in to the page asked for, or the role landing page', () => {
    expect(landingPath('ceo', '/ceo/refunds')).toBe('/ceo/refunds');
    expect(landingPath('ceo', '/finance/bank')).toBe('/ceo');
    expect(landingPath('call_agent', undefined)).toBe('/call-agent/attendance');
  });
});

describe('routes and guards', () => {
  it('sends a signed-out visitor to sign in', async () => {
    mockApi({});
    renderAt('/ceo/refunds');
    expect(await screen.findByRole('heading', { name: 'Staff sign in' })).toBeInTheDocument();
  });

  it('keeps each role on its own portal', async () => {
    signInAs('manager');
    mockApi({ 'GET /login-codes/pending': [], 'GET /review-flags': [], 'GET /manager/overview': { status: 500, body: { message: 'x' } } });
    renderAt('/ceo/refunds');
    // The Manager lands on their own Command Center (MG-Home, now built), never the CEO's page.
    expect(await screen.findByRole('heading', { level: 1, name: /^Good (morning|afternoon|evening)/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Plan vs Actual/ })).toHaveAttribute('href', '/manager/plan');
    // …and is told why, once (owner rule, 14 Nov: refuse other roles cleanly).
    expect(await screen.findByText("That page is for the CEO. You're in the Manager portal.")).toBeInTheDocument();
    expect(screen.getAllByText(/That page is for the CEO/)).toHaveLength(1);
  });

  it('says nothing about another portal when a role opens its own pages', async () => {
    signInAs('manager');
    mockApi({ 'GET /login-codes/pending': [], 'GET /review-flags': [], 'GET /manager/overview': { status: 500, body: { message: 'x' } } });
    renderAt('/manager');
    expect(await screen.findByRole('heading', { level: 1, name: /^Good (morning|afternoon|evening)/ })).toBeInTheDocument();
    expect(screen.queryByText(/That page is for/)).toBeNull();
  });

  it('shows the CEO sidebar from Main.dc.html with live badge counts', async () => {
    signInAs('ceo');
    mockApi({
      'GET /login-codes/pending': [{ id: 1 }, { id: 2 }],
      'GET /review-flags': [{ id: 1 }],
      'GET /refunds/due': [],
      'GET /ceo/access': { summary: { waiting: 2, codesToday: 0, locked: 0, invitesPending: 0 }, locked: [], invites: [], codes: [] },
    });
    renderAt('/ceo/login-codes');
    const nav = await screen.findByRole('navigation', { name: 'Main' });
    for (const label of ['Home', 'Job Seekers', 'Money', 'Prices and rules', 'Staff and access', 'Quality']) {
      expect(within(nav).getByRole('link', { name: new RegExp(label.replace(/[&]/g, '.')) })).toBeInTheDocument();
    }
    // Login codes is a tab of Staff and access: that item is lit and carries the login-codes badge.
    const staff = within(nav).getByRole('link', { name: /Staff and access/ });
    expect(staff).toHaveClass('active');
    expect(await within(staff).findByText('2')).toHaveClass('nbadge');
    expect(await within(within(nav).getByRole('link', { name: /Quality/ })).findByText('1')).toBeInTheDocument();
    // Money has no badge when no refund is due.
    expect(within(within(nav).getByRole('link', { name: /Money/ })).queryByText(/\d/)).toBeNull();
    // The Login codes screen is built now (lazy-loaded), so wait for its heading.
    expect(await screen.findByRole('heading', { name: 'Login codes', level: 1 })).toBeInTheDocument();
  });

  it('renders every portal home for its role', async () => {
    const cases = [
      // The Team Lead home (T-Home) greets the Team Lead by name.
      ['team_lead', '/team-lead', /^Good (morning|afternoon|evening), Ravi$/],
      // Money today (FN-Home) greets the Finance person by name.
      ['finance', '/finance', /^Good (morning|afternoon|evening), Nisha$/],
      ['call_agent', '/call-agent', 'Home'],
    ] as const;
    for (const [role, path, title] of cases) {
      signInAs(role);
      mockApi({ 'GET /login-codes/pending': [], 'GET /review-flags': [], 'GET /refunds/due': [] });
      const { unmount } = renderAt(path);
      expect(await screen.findByRole('heading', { name: title, level: 1 })).toBeInTheDocument();
      unmount();
    }
  });

  it('call agent console has its navigation in a left sidebar (22 Nov) and logs out from its foot', async () => {
    signInAs('call_agent');
    mockApi({ 'POST /auth/logout': { success: true } });
    renderAt('/call-agent/follow-ups');
    const nav = await screen.findByRole('navigation', { name: 'Main' });
    expect(nav.closest('aside')).toHaveClass('lb-shell__side');
    expect(within(nav).getByRole('link', { name: 'My follow-ups' })).toHaveClass('nav-item', 'active');
    // The header has no navigation links any more: only the console's name, the date and the status menu.
    expect(document.querySelector('.lb-console__hdr nav')).toBeNull();
    // Phone width: the sidebar folds into a menu button.
    const menu = screen.getByRole('button', { name: 'Open menu' });
    expect(menu).toHaveAttribute('aria-controls', 'lb-sidebar');
    await userEvent.click(menu);
    expect(document.getElementById('lb-sidebar')).toHaveClass('is-open');
    await userEvent.click(screen.getByRole('button', { name: 'Close menu' }));
    expect(document.getElementById('lb-sidebar')).not.toHaveClass('is-open');
    // 23 Nov (rev 210): My job seekers, My businesses and My referral partners after Home; 18 Dec 2026: then Vacancies.
    expect(within(nav).getAllByRole('link').map((a) => a.textContent)).toEqual(['Home', 'My job seekers', 'My businesses', 'My referral partners', 'Vacancies', 'Matches', 'My follow-ups', 'Call requests', 'Complaints', 'Playbook', 'Call', 'WhatsApp', 'App chats', 'My targets', 'My quality', 'Attendance']);
    await userEvent.click(screen.getByRole('button', { name: 'Log out' }));
    expect(await screen.findByText('You have signed out.')).toBeInTheDocument();
  });

  it('the Matchmaker sidebar item shows only on the matchmaker lane (12 Dec 2026): not for the supply lane, nor for an agent with no lane', async () => {
    const homeWith = (lane: string | null, present = true) => ({ 'GET /call-work/home': present ? { matchmaker: { lane } } : { matchmaker: null } });
    const links = async (routes: Record<string, unknown>) => {
      signInAs('call_agent');
      mockApi({ ...routes } as never);
      const { unmount } = renderAt('/call-agent/follow-ups');
      const nav = await screen.findByRole('navigation', { name: 'Main' });
      // Let the lane answer arrive before reading the list.
      await new Promise((r) => setTimeout(r, 50));
      const names = within(nav).getAllByRole('link').map((a) => a.textContent);
      unmount();
      return names;
    };
    expect(await links(homeWith('matchmaker'))).toContain('Matchmaker');
    expect(await links(homeWith('supply', false))).not.toContain('Matchmaker');
    expect(await links(homeWith(null))).not.toContain('Matchmaker');
  });

  it('public pages need no sign-in, open in English, and carry an "English | Kannada" switch that is remembered (owner, 18 Dec 2026)', async () => {
    localStorage.removeItem('laboura_link_lang');
    mockApi({ 'GET /registration/abc123/status': { otpRequired: true, maskedPhone: '******2345', language: 'kn', registrationComplete: false } });
    const { unmount } = renderAt('/p/register/abc123');
    expect(await screen.findByRole('heading', { name: 'Complete your registration' })).toBeInTheDocument();
    const group = screen.getByRole('group', { name: 'Language' });
    expect(within(group).getByRole('button', { name: 'English' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(within(group).getByRole('button', { name: 'ಕನ್ನಡ' }));
    expect(await screen.findByRole('heading', { name: 'ನಿಮ್ಮ ನೋಂದಣಿ ಮುಗಿಸಿ' })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe('kn');
    expect(localStorage.getItem('laboura_link_lang')).toBe('kn');
    unmount();
    // The next step (or the next link) opened in this browser stays in Kannada.
    mockApi({ 'GET /registration/abc123/status': { otpRequired: true, maskedPhone: '******2345', language: 'en', registrationComplete: false } });
    const again = renderAt('/p/register/abc123');
    expect(await screen.findByRole('heading', { name: 'ನಿಮ್ಮ ನೋಂದಣಿ ಮುಗಿಸಿ' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'English' }));
    expect(await screen.findByRole('heading', { name: 'Complete your registration' })).toBeInTheDocument();
    again.unmount();
    localStorage.removeItem('laboura_link_lang');
    expect(document.documentElement.lang).toBe('en');
  });

  it('staff portals never show the language switch, whatever a link page chose', async () => {
    localStorage.setItem('laboura_link_lang', 'kn');
    signInAs('ceo');
    mockApi({ 'GET /login-codes/pending': [], 'GET /review-flags': [], 'GET /refunds/due': [] });
    renderAt('/ceo/nope/nothing');
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Language' })).toBeNull();
    localStorage.removeItem('laboura_link_lang');
  });

  it('field agents are pointed to Laboura Field', async () => {
    signInAs('field_agent');
    mockApi({});
    renderAt('/');
    expect(await screen.findByRole('heading', { name: 'Use the Laboura Field app' })).toBeInTheDocument();
  });

  it('the CEO staff address opens the team page instead of "Page not found" (5 Dec)', async () => {
    signInAs('ceo');
    mockApi({ 'GET /login-codes/pending': [], 'GET /review-flags': [], 'GET /refunds/due': [] });
    renderAt('/ceo/staff');
    expect(screen.queryByRole('heading', { name: 'Page not found' })).not.toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Team & access' })).toBeInTheDocument();
  });

  it('Vacancies is one page with two tabs, To fill now and Every vacancy (register); the old Open vacancies address still opens it (owner, 20 Dec 2026)', async () => {
    signInAs('ceo');
    const board = { now: '2026-12-20T06:00:00Z', lane: null, total: 0, offset: 0, limit: 50, rows: [], filters: { trades: [], areas: [] }, applied: { trade: null, area: null, q: null, ready: false } };
    mockApi({
      'GET /login-codes/pending': [], 'GET /review-flags': [], 'GET /refunds/due': [],
      'GET /call-work/vacancies': board,
      'GET /ceo/vacancies': { page: 1, pageSize: 25, total: 0, rows: [], facets: { trades: [], areas: [] }, summary: null },
    });
    renderAt('/ceo/open-vacancies');
    const nav = await screen.findByRole('navigation', { name: 'Main' });
    // One sidebar item, lit on both tabs.
    expect(within(nav).queryByRole('link', { name: /Open vacancies/ })).not.toBeInTheDocument();
    const item = within(nav).getByRole('link', { name: /^Vacancies/ });
    expect(item).toHaveAttribute('href', '/ceo/vacancies/open');
    const tabs = await screen.findByRole('navigation', { name: 'Vacancies' });
    expect(item).toHaveClass('active');
    expect(within(tabs).getByRole('link', { name: 'To fill now' })).toHaveClass('on');
    await userEvent.click(within(tabs).getByRole('link', { name: 'Every vacancy (register)' }));
    expect(await screen.findByText(/Every job, how long it has been open/)).toBeInTheDocument();
    expect(within(screen.getByRole('navigation', { name: 'Vacancies' })).getByRole('link', { name: 'Every vacancy (register)' })).toHaveClass('on');
    expect(within(nav).getByRole('link', { name: /^Vacancies/ })).toHaveClass('active');
  });

  it('the Manager gets the Open now tab too (owner, 20 Dec 2026)', async () => {
    signInAs('manager');
    const board = { now: '2026-12-20T06:00:00Z', lane: null, total: 0, offset: 0, limit: 50, rows: [], filters: { trades: [], areas: [] }, applied: { trade: null, area: null, q: null, ready: false } };
    mockApi({ 'GET /call-work/vacancies': board });
    renderAt('/manager/vacancies/open');
    const tabs = await screen.findByRole('navigation', { name: 'Vacancies' });
    expect(within(tabs).getByRole('link', { name: 'To fill now' })).toHaveClass('on');
    expect(within(tabs).getByRole('link', { name: 'Every vacancy (register)' })).toHaveAttribute('href', '/manager/vacancies');
  });

  it('unknown pages show not found', async () => {
    signInAs('ceo');
    mockApi({ 'GET /login-codes/pending': [], 'GET /review-flags': [], 'GET /refunds/due': [] });
    renderAt('/ceo/nope/nothing');
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
  });
});
