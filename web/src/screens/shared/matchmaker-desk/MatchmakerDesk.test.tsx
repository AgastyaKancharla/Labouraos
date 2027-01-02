import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { outcomeGateStore } from '../../../phone/outcomeOwed';
import CAMatches from '../../call-agent/CA-Matches';
import { MatchmakerDesk } from './MatchmakerDesk';
import { outcomeOptionsFixture } from '../ContactOutcome/fixtures';
import { businessRows, cooks, deskRoutes, foodCartDesk, NOW, person, workRows, fits } from './fixtures';
import { readPlace, writePlace } from './match-call';

const at = (portal: 'call-agent' | 'ceo' | 'manager' | 'team-lead') => ({ portal, path: `/${portal}/matches`, now: NOW });
beforeEach(() => {
  sessionStorage.clear();
  // The desk opens on the side-by-side list (SideBySide.test.tsx); these tests are about the call lists.
  writePlace({ tab: 'work' });
});

async function card() {
  return screen.findByRole('article', { name: 'NASEEMA' });
}

describe('Matchmaker desk (owner, 28 Dec 2026)', () => {
  it('a call agent: the person card with every job that fits, and the result line after a saved call', async () => {
    const at1142 = '2026-12-28T06:12:00Z';
    mockApi({
      ...deskRoutes,
      'GET /matches/desk/by-work/cook/people': {
        ...cooks,
        people: [person({ answers: [{ matchInterestId: 'm1', vacancyId: 'v26', answer: 'yes', at: at1142, by: 'Sathya C', ownerSaidYes: false, ownerAnswer: null, closedReason: null }] })],
      },
    });
    signInAs('call_agent');
    renderScreen(<MatchmakerDesk />, at('call-agent'));
    const c = await card();
    expect(within(c).getByTestId('result-line')).toHaveTextContent('✓ Said YES to The Food Cart · 28 Dec 11:42 AM · Sathya C');
    expect(c).toHaveTextContent('wants ₹17,000–₹18,000');
    // Owner, 29 Dec 2026: the jobs are closed until pressed; then every one is there, the far, weak one too.
    expect(within(c).queryByRole('list', { name: 'Jobs that fit' })).not.toBeInTheDocument();
    const fold = within(c).getByRole('button', { name: /^2 jobs fit/ });
    expect(fold).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(fold);
    expect(within(c).getByRole('list', { name: 'Jobs that fit' })).toHaveTextContent('Royal classic');
    // Each job says what it is, so two vacancies of one business read differently.
    expect(within(c).getByRole('list', { name: 'Jobs that fit' })).toHaveTextContent('The Food Cart · Cook');
    expect(within(c).queryByRole('button', { name: /more$/ })).not.toBeInTheDocument();
    expect(within(c).getByRole('button', { name: '☎ Call' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Filters' }));
    expect(screen.queryByRole('button', { name: 'Handled by' })).not.toBeInTheDocument();
  });

  it.each([['ceo', '/ceo/business-page'], ['call-agent', '/call-agent/people']] as const)('a business name opens the business page with the Call button (%s; owner, 30 Dec 2026)', async (portal, page) => {
    mockApi(deskRoutes);
    signInAs(portal === 'ceo' ? 'ceo' : 'call_agent');
    renderScreen(<MatchmakerDesk />, at(portal));
    const c = await card();
    await userEvent.click(within(c).getByRole('button', { name: /jobs fit/ }));
    expect(within(c).getAllByRole('link', { name: 'The Food Cart' })[0]).toHaveAttribute('href', `${page}/BZ-00032`);
    expect(within(c).getByRole('link', { name: 'Royal classic' })).toHaveAttribute('href', `${page}/BZ-00012`);
  });

  it('every Send link has its Copy beside it; the person card sends nothing (owner, 29 Dec 2026)', async () => {
    mockApi(deskRoutes);
    signInAs('call_agent');
    renderScreen(<MatchmakerDesk />, at('call-agent'));
    await card();
    const check = () => {
      const groups = screen.queryAllByTestId('send-group');
      for (const g of groups) expect(within(g).getByRole('button', { name: /copy/i })).toBeInTheDocument();
      // No Send button lives outside such a group.
      for (const b of screen.queryAllByRole('button', { name: /whatsapp$|^send /i })) {
        if (b.closest('.lb-send')) expect(b.closest('[data-testid="send-group"]')).not.toBeNull();
      }
      return groups.length;
    };
    // The form and the fee links are on the profile, not on the card.
    expect(check()).toBe(0);
    expect(screen.queryByRole('button', { name: '☎ Call owner' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: '2 · Call owners · by business' }));
    await screen.findByRole('button', { name: '☎ Call owner' });
    // The Food Cart: agreement and first-hire fee.
    await waitFor(() => expect(check()).toBe(2));
  });

  it('tab 2 lists who fits and was not asked yet, all at once, and calls them from there', async () => {
    const many = Array.from({ length: 14 }, (_, n) => person({ id: `p${n}`, code: `JS-${n}`, name: `Person ${String(n).padStart(2, '0')}`, trades: ['Salesman', 'Store helper'] }));
    const said = person({ id: 'yes', code: 'JS-Y', name: 'Said Already' });
    const no = person({ id: 'no', code: 'JS-N', name: 'Said No', answers: [{ matchInterestId: 'm2', vacancyId: 'v26', answer: 'no', at: '2026-12-28T06:00:00Z', by: null, ownerSaidYes: false, ownerAnswer: null, closedReason: null }] });
    const v = foodCartDesk.vacancies[0]!;
    const waiting = { matchInterestId: 'm1', jobSeeker: { id: 'yes', code: 'JS-Y', name: 'Said Already', area: null, minSalaryPaise: 0, maxSalaryPaise: 0, salaryPeriod: null, paid99: false }, saidYesAt: null, ownerSaidYesAt: null, acceptsSalaryPaise: null, canStartOn: null, booked: false };
    const api = mockApi({
      ...deskRoutes,
      'GET /matches/desk/by-work/cook/people': { ...cooks, people: [...many, said, no] },
      'GET /matches/desk/by-business/b32': { ...foodCartDesk, vacancies: [{ ...v, counts: { ...v.counts, fit: 16, saidYes: 1 }, waitingForOwner: [waiting] }] },
      'POST /calls': { callRecordId: 'c1' },
    });
    signInAs('call_agent');
    renderScreen(<MatchmakerDesk />, at('call-agent'));
    await userEvent.click(await screen.findByRole('tab', { name: '2 · Call owners · by business' }));
    expect(await screen.findByRole('heading', { name: 'Said yes — ask the owner (1)' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Fit, not asked yet (14)' })).toBeInTheDocument();
    expect(screen.getAllByRole('article', { name: /^Person/ })).toHaveLength(14);
    expect(screen.queryByRole('button', { name: /^Show all/ })).not.toBeInTheDocument();
    expect(screen.getByRole('article', { name: 'Person 00' })).toHaveTextContent('Salesman, Store helper');
    // The business on top, with every open vacancy in one table.
    const head = screen.getByRole('region', { name: 'Business details' });
    expect(within(head).getByRole('table', { name: 'Open vacancies' })).toHaveTextContent('Cook ×2');
    expect(within(head).getByRole('table', { name: 'Open vacancies' })).toHaveTextContent('VC-00026');
    expect(screen.queryByRole('article', { name: 'Said No' })).not.toBeInTheDocument();
    expect(screen.queryByRole('article', { name: 'Said Already' })).not.toBeInTheDocument();
    await userEvent.click(within(screen.getByRole('article', { name: 'Person 00' })).getByRole('button', { name: '☎ Call' }));
    await waitFor(() => expect(api.calls('POST /calls').length).toBe(1));
    expect(api.calls('POST /calls')[0]!.body).toMatchObject({ subjectType: 'job_seeker', subjectId: 'p0', purpose: 'match_call' });
    expect(readPlace()).toMatchObject({ tab: 'owners', businessId: 'b32' });
  });

  it('both said yes: the distance and pay gaps warn and Book still works', async () => {
    const v = foodCartDesk.vacancies[0]!;
    const both = { matchInterestId: 'm1', jobSeeker: { id: 'yes', code: 'JS-Y', name: 'Both Yes', area: null, minSalaryPaise: 1_800_000, maxSalaryPaise: 1_800_000, salaryPeriod: 'month', paid99: true }, saidYesAt: null, ownerSaidYesAt: null, acceptsSalaryPaise: null, canStartOn: null, booked: false, gap: { kmOverLimit: 0.7, limitKm: 3, payGapPaise: 200_000 } };
    const api = mockApi({
      ...deskRoutes,
      'GET /matches/desk/by-business/b32': { business: { ...foodCartDesk.business, signed: true }, vacancies: [{ ...v, bothSaidYes: [both] }] },
      'POST /matchmaking/book': { id: 'i1' },
    });
    signInAs('call_agent');
    renderScreen(<MatchmakerDesk />, at('call-agent'));
    await userEvent.click(await screen.findByRole('tab', { name: '2 · Call owners · by business' }));
    const form = await screen.findByRole('group', { name: 'Book interview for Both Yes' });
    expect(form).toHaveTextContent('0.7 km more than the 3 km limit');
    expect(form).toHaveTextContent('pays ₹2,000 less than asked');
    await userEvent.type(within(form).getByLabelText('Date'), '2026-12-30');
    await userEvent.type(within(form).getByLabelText('Time'), '11:00');
    await userEvent.click(within(form).getByRole('button', { name: 'Book and send to both' }));
    await waitFor(() => expect(api.calls('POST /matchmaking/book')).toHaveLength(1));
  });

  it('29 Dec: the card has Call, Chat, Link and Add hit in one row; the form and the fee links are not on it', async () => {
    mockApi(deskRoutes);
    signInAs('call_agent');
    renderScreen(<MatchmakerDesk />, at('call-agent'));
    const c = await card();
    const names = within(c.querySelector('.md-foot') as HTMLElement).getAllByRole('button').map((b) => b.textContent);
    expect(names).toEqual(['☎ Call', '💬 Chat', '🔗 Link', 'Add hit']);
    expect(within(c).queryByRole('button', { name: /^Send|Copy/ })).not.toBeInTheDocument();
    // The number is only in the CEO's answers.
    expect(c).not.toHaveTextContent('📱');
  });

  it('without consent: the chip, and a general call (no job questions)', async () => {
    const api = mockApi({ ...deskRoutes, 'GET /matches/desk/by-work/cook/people': { ...cooks, people: [person({ consent: 'not_done' })] }, 'POST /calls': { callRecordId: 'c1' } });
    signInAs('call_agent');
    renderScreen(<MatchmakerDesk />, at('call-agent'));
    const c = await card();
    expect(c).toHaveTextContent('Consent not done — call to finish it');
    await userEvent.click(within(c).getByRole('button', { name: /jobs fit/ }));
    expect(c).toHaveTextContent('tick the permissions');
    await userEvent.click(within(c).getByRole('button', { name: '☎ Call' }));
    await waitFor(() => expect(api.calls('POST /calls').length).toBe(1));
    expect(api.calls('POST /calls')[0]!.body).toEqual({ subjectType: 'job_seeker', subjectId: 'js79', purpose: 'general' });
  });

  it('consent taken back: no Call button, and it says why', async () => {
    mockApi({ ...deskRoutes, 'GET /matches/desk/by-work/cook/people': { ...cooks, people: [person({ consent: 'withdrawn' })] } });
    signInAs('call_agent');
    renderScreen(<MatchmakerDesk />, at('call-agent'));
    const c = await card();
    expect(c).toHaveTextContent('no calls');
    expect(within(c).queryByRole('button', { name: '☎ Call' })).not.toBeInTheDocument();
  });

  it('Call places a match call and remembers the place', async () => {
    const api = mockApi({ ...deskRoutes, 'POST /calls': { callRecordId: 'c1' } });
    signInAs('call_agent');
    renderScreen(<MatchmakerDesk />, at('call-agent'));
    await userEvent.click(within(await card()).getByRole('button', { name: '☎ Call' }));
    await waitFor(() => expect(api.calls('POST /calls').length).toBe(1));
    expect(api.calls('POST /calls')[0]!.body).toMatchObject({ subjectType: 'job_seeker', subjectId: 'js79', purpose: 'match_call', relatedType: 'vacancy-match' });
    expect(readPlace()).toMatchObject({ tab: 'work', tradeKey: 'cook', calledId: 'js79' });
  });

  it('28 Dec: an unanswered call from Matches stays on Matches and is noted on the card', async () => {
    const api = mockApi({
      ...deskRoutes,
      'POST /calls': { callRecordId: 'c1' },
      'GET /call-work/calls/c1': {
        final: true,
        answered: false,
        subjectType: 'job_seeker',
        subjectId: 'js79',
        startedAt: '2026-12-28T08:27:00Z',
        noAnswer: { endedAt: '2026-12-28T08:28:00Z', whatsapp: { status: 'delivered', at: '2026-12-28T08:28:01Z' } },
      },
    });
    signInAs('call_agent');
    renderScreen(<MatchmakerDesk />, at('call-agent'));
    await userEvent.click(within(await card()).getByRole('button', { name: '☎ Call' }));
    expect(await within(await card()).findByTestId('no-answer-note')).toHaveTextContent('No answer 1:58 PM · WhatsApp sent · try later');
    expect(screen.queryByTestId('navigated-away')).not.toBeInTheDocument();
    // The desk is fetched again, where the agent is.
    await waitFor(() => expect(api.calls('GET /matches/desk/by-work').length).toBeGreaterThan(1));
  });

  it('pressing Call shows "Say first: this call is recorded" on Matches by itself, until the call ends', async () => {
    let final = false;
    mockApi({
      ...deskRoutes,
      'POST /calls': { callRecordId: 'c1' },
      'GET /call-work/calls/c1': () => ({ final, answered: false, subjectType: 'job_seeker', subjectId: 'js79', noAnswer: { endedAt: '2026-12-28T08:28:00Z', whatsapp: null } }),
    });
    signInAs('call_agent');
    renderScreen(<MatchmakerDesk />, at('call-agent'));
    const c = await card();
    expect(screen.queryByTestId('say-first')).not.toBeInTheDocument();
    await userEvent.click(within(c).getByRole('button', { name: '☎ Call' }));
    expect(await screen.findByTestId('say-first')).toHaveTextContent('Say first: This call is recorded for quality and service.');
    expect(screen.queryByTestId('navigated-away')).not.toBeInTheDocument();
    final = true;
    await waitFor(() => expect(screen.queryByTestId('say-first')).not.toBeInTheDocument(), { timeout: 4000 });
  });

  it('28 Dec: 409 OUTCOME_REQUIRED opens the old call’s box on the page', async () => {
    mockApi({
      ...deskRoutes,
      'POST /calls': { status: 409, body: { statusCode: 409, message: 'Save the outcome first', details: { code: 'OUTCOME_REQUIRED', callRecordId: 'c0' } } },
      'GET /contact-outcomes/pending': { pending: null, gate: false },
      'GET /contact-outcomes/options': outcomeOptionsFixture,
      'GET /call-work/calls/c0': { id: 'c0', subjectType: 'job_seeker', subjectId: 'js1', direction: 'outbound', purpose: 'general', relatedType: null, final: true, answered: true, agentOutcome: null },
    });
    signInAs('call_agent');
    renderScreen(<MatchmakerDesk />, at('call-agent'));
    await userEvent.click(within(await card()).getByRole('button', { name: '☎ Call' }));
    expect(await screen.findByTestId('outcome-gate')).toBeInTheDocument();
    expect(screen.queryByTestId('navigated-away')).not.toBeInTheDocument();
  });

  it('a Manager sees no rupee figure and no Call button', async () => {
    mockApi(deskRoutes);
    signInAs('manager');
    renderScreen(<MatchmakerDesk />, at('manager'));
    const c = await card();
    expect(document.querySelector('.md')!.textContent).not.toContain('₹');
    expect(within(c).queryByRole('button', { name: '☎ Call' })).not.toBeInTheDocument();
  });

  it('the CEO gets the desk with "Handled by", the mobile number, and a Call button that stays on the page (29 Dec 2026)', async () => {
    const api = mockApi({ ...deskRoutes, 'GET /matches/desk/by-work/cook/people': { ...cooks, people: [person({ phone: '+919811100011' })] }, 'POST /calls': { callRecordId: 'c1' } });
    signInAs('ceo');
    renderScreen(<CAMatches />, at('ceo'));
    const c = await card();
    await userEvent.click(screen.getByRole('button', { name: 'Filters' }));
    expect(screen.getByRole('button', { name: 'Handled by' })).toBeInTheDocument();
    expect(c).toHaveTextContent('98111 00011');
    // Not a tel: link: that would ring from his own SIM, unrecorded.
    expect(c.querySelector('a[href^="tel:"]')).toBeNull();
    expect(c).not.toHaveTextContent('Calls are made from the call agent console.');
    await userEvent.click(within(c).getByRole('button', { name: '☎ Call' }));
    await waitFor(() => expect(api.calls('POST /calls').length).toBe(1));
    // Only an agent answers the job questions after a call, so his is an ordinary call.
    expect(api.calls('POST /calls')[0]!.body).toEqual({ subjectType: 'job_seeker', subjectId: 'js79', purpose: 'general' });
    expect(screen.queryByTestId('navigated-away')).not.toBeInTheDocument();
  });

  it.each(['team_lead', 'manager'] as const)('the %s portal keeps the old Matches screen for now', async (role) => {
    const api = mockApi(deskRoutes);
    signInAs(role);
    renderScreen(<CAMatches />, at(role === 'team_lead' ? 'team-lead' : 'manager'));
    expect(screen.queryByRole('tab', { name: '1 · Call job seekers · by work' })).not.toBeInTheDocument();
    expect(api.calls('GET /matches/desk/summary')).toHaveLength(0);
  });

  describe('tab 2 and the "Kind of work" box (owner, 28 Dec 2026)', () => {
    const cook = foodCartDesk.vacancies[0]!;
    const waiter = { ...cook, id: 'v30', code: 'VC-00030', trade: 'Waiter', tradeKey: 'waiter', counts: { ...cook.counts, fit: 2, toCall: 2 } };
    const onlyCook = businessRows[0]!;
    const both = { ...onlyCook, id: 'b40', code: 'BZ-00040', name: 'Udupi Grand', vacancies: [{ id: 'v26', trade: 'Cook', tradeKey: 'cook', openings: 1 }, { id: 'v30', trade: 'Waiter', tradeKey: 'waiter', openings: 1 }] };
    const routes = {
      ...deskRoutes,
      'GET /matches/desk/by-work': { rows: [...workRows, { ...workRows[0]!, tradeKey: 'waiter', trade: 'Waiter' }] },
      'GET /matches/desk/by-work/waiter/people': { ...cooks, tradeKey: 'waiter', trade: 'Waiter', vacancies: [], people: [] },
      'GET /matches/desk/by-business': { rows: [onlyCook, both] },
      'GET /matches/desk/by-business/b40': { business: { ...foodCartDesk.business, id: 'b40', code: 'BZ-00040', name: 'Udupi Grand' }, vacancies: [cook, waiter] },
    };
    /** The choice in the Filters panel, opened again when a press outside has shut it. */
    const choice = async (name: string) => {
      if (!screen.queryByRole('group', { name: 'Kind of work' })) await userEvent.click(screen.getByRole('button', { name: /^Filters/ }));
      return within(screen.getByRole('group', { name: 'Kind of work' })).getByRole('checkbox', { name });
    };
    const listed = async () => within(await screen.findByRole('list', { name: 'Businesses with open work' })).getAllByRole('listitem').map((li) => li.querySelector('b')!.textContent);
    const tab = (name: string) => userEvent.click(screen.getByRole('tab', { name }));
    const tab1 = () => tab('1 · Call job seekers · by work');
    const tab2 = () => tab('2 · Call owners · by business');
    const open = async () => {
      mockApi(routes);
      signInAs('call_agent');
      renderScreen(<MatchmakerDesk />, at('call-agent'));
      await userEvent.click(await screen.findByRole('button', { name: 'Filters' }));
      await screen.findByRole('checkbox', { name: 'Waiter' });
    };

    it('opened directly it shows all; picking a work filters the list, puts that vacancy first, and stays on tab 2', async () => {
      await open();
      await tab2();
      expect(await choice('Cook')).not.toBeChecked();
      expect(await choice('Waiter')).not.toBeChecked();
      expect(await listed()).toEqual(['The Food Cart', 'Udupi Grand']);
      await userEvent.click(await choice('Waiter'));
      expect(screen.getByRole('tab', { name: '2 · Call owners · by business' })).toHaveAttribute('aria-selected', 'true');
      expect(await listed()).toEqual(['Udupi Grand']);
      const first = await screen.findByRole('region', { name: 'Waiter' });
      expect(first.compareDocumentPosition(screen.getByRole('region', { name: 'Cook' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      await userEvent.click(screen.getByRole('button', { name: 'Remove Kind of work: Waiter' }));
      expect(await listed()).toEqual(['The Food Cart', 'Udupi Grand']);
      // The pick stays for tab 1.
      await tab1();
      expect(await choice('Waiter')).toBeChecked();
    });

    it('the work picked in tab 1 comes along, and "N to call" goes back to tab 1 for that work', async () => {
      await open();
      await userEvent.click(await choice('Waiter'));
      await tab2();
      expect(await choice('Waiter')).toBeChecked();
      expect(await listed()).toEqual(['Udupi Grand']);
      await userEvent.click(await screen.findByRole('button', { name: '3 to call in Cook' }));
      expect(screen.getByRole('tab', { name: '1 · Call job seekers · by work' })).toHaveAttribute('aria-selected', 'true');
      expect(await choice('Cook')).toBeChecked();
    });

    it('says so when no business needs the picked work', async () => {
      writePlace({ tab: 'owners', tradeKey: 'waiter' });
      mockApi({ ...routes, 'GET /matches/desk/by-business': { rows: [onlyCook] } });
      signInAs('call_agent');
      renderScreen(<MatchmakerDesk />, at('call-agent'));
      expect(await screen.findByText('No business needs Waiter right now.')).toBeInTheDocument();
    });
  });

  it('small search boxes filter the lists and the people, and Esc or × clears them (owner, 28 Dec 2026)', async () => {
    // An earlier test pressed Call: its owed outcome box would swallow Esc.
    outcomeGateStore.reset();
    mockApi({
      ...deskRoutes,
      'GET /matches/desk/by-work': { rows: [...workRows, { ...workRows[0]!, tradeKey: 'waiter', trade: 'Waiter' }] },
      'GET /matches/desk/by-work/cook/people': { ...cooks, people: [person(), person({ id: 'p2', code: 'JS-00002', name: 'Ravi' })] },
    });
    signInAs('call_agent');
    renderScreen(<MatchmakerDesk />, at('call-agent'));
    await card();
    const works = screen.getByRole('list', { name: 'Kinds of work' });
    await userEvent.type(screen.getByRole('searchbox', { name: 'Find a kind of work' }), 'wait');
    expect(works).toHaveTextContent('Waiter');
    expect(within(works).queryByRole('button', { name: /^Cook/ })).not.toBeInTheDocument();
    // The people box is the desk's own search.
    const find = screen.getByRole('searchbox', { name: 'Find a person' });
    await userEvent.type(find, 'js-00002');
    expect(screen.queryByRole('article', { name: 'NASEEMA' })).not.toBeInTheDocument();
    expect(screen.getByRole('article', { name: 'Ravi' })).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Search' })).toHaveValue('js-00002');
    await userEvent.type(find, '{Escape}');
    expect(await card()).toBeInTheDocument();

    await userEvent.click(screen.getByRole('tab', { name: '2 · Call owners · by business' }));
    await screen.findByRole('article', { name: 'Ravi' });
    await userEvent.type(screen.getByRole('searchbox', { name: 'Find a person' }), 'rav');
    expect(screen.queryByRole('article', { name: 'NASEEMA' })).not.toBeInTheDocument();
    expect(screen.getByRole('article', { name: 'Ravi' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'The Food Cart' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear: Find a person' }));
    expect(screen.getByRole('article', { name: 'NASEEMA' })).toBeInTheDocument();
    const list = screen.getByRole('list', { name: 'Businesses with open work' });
    await userEvent.type(screen.getByRole('searchbox', { name: 'Find a business' }), 'zzz');
    expect(within(list).queryByRole('listitem')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'The Food Cart' })).toBeInTheDocument();
  });

  it('people can be found by language and by salary wanted (owner, 29 Dec 2026)', async () => {
    mockApi({ ...deskRoutes, 'GET /matches/desk/by-work/cook/people': { ...cooks, people: [person({ languages: ['Kannada'] }), person({ id: 'p2', code: 'JS-00002', name: 'Ravi', languages: ['Hindi'], minSalaryPaise: 3_000_000, maxSalaryPaise: 3_500_000 })] } });
    signInAs('call_agent');
    renderScreen(<MatchmakerDesk />, at('call-agent'));
    await card();
    const search = screen.getByRole('searchbox', { name: 'Search' });
    await userEvent.type(search, 'hindi');
    await userEvent.click(screen.getByRole('button', { name: /Language\s*Hindi/ }));
    expect(screen.queryByRole('article', { name: 'NASEEMA' })).not.toBeInTheDocument();
    expect(screen.getByRole('article', { name: 'Ravi' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    await userEvent.type(search, '18000');
    await userEvent.click(screen.getByRole('button', { name: /15,000 – 25,000/ }));
    expect(screen.getByRole('article', { name: 'NASEEMA' })).toBeInTheDocument();
    expect(screen.queryByRole('article', { name: 'Ravi' })).not.toBeInTheDocument();
  });

  it('a job with no known distance says so on the card', async () => {
    mockApi({ ...deskRoutes, 'GET /matches/desk/by-work/cook/people': { ...cooks, people: [person({ fits: [{ ...fits[0]!, distanceKm: null, withinTravel: null, kmOverLimit: 0 }] })] } });
    signInAs('call_agent');
    renderScreen(<MatchmakerDesk />, at('call-agent'));
    const c = await card();
    await userEvent.click(within(c).getByRole('button', { name: '1 job fits' }));
    expect(within(c).getByRole('list', { name: 'Jobs that fit' })).toHaveTextContent('distance not known');
  });
});
