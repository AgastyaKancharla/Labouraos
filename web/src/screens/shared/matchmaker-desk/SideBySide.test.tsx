import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { cooks, deskRoutes, fits, NOW, person, sideBySide } from './fixtures';
import { MatchmakerDesk } from './MatchmakerDesk';
import { readPlace } from './match-call';
import type { DeskPerson, PersonAnswer } from './types';

const at = (portal: 'call-agent' | 'ceo' | 'manager') => ({ portal, path: `/${portal}/matches`, now: NOW });
const answer = (over: Partial<PersonAnswer>): PersonAnswer => ({ matchInterestId: 'm1', vacancyId: 'v26', answer: 'yes', at: '2026-12-28T06:00:00Z', by: null, ownerSaidYes: false, ownerAnswer: null, closedReason: null, ...over });
const withPeople = (people: DeskPerson[], jobs = sideBySide.jobs) => ({ ...deskRoutes, 'GET /matches/desk/side-by-side': { jobs, people } });
const right = () => screen.getByRole('region', { name: 'People who fit' });
const names = (where: HTMLElement) => within(where).getAllByRole('article').map((a) => a.getAttribute('aria-label'));
beforeEach(() => sessionStorage.clear());

describe('Matches side by side (owner, 31 Dec 2026)', () => {
  it('opens first: every job on the left with work, need, pay and area; a tap changes the people on the right', async () => {
    const near = person({ id: 'p2', code: 'JS-00002', name: 'Ravi', paid99: true, fits: [{ ...fits[0]!, label: 'full', distanceKm: 1, withinTravel: true, kmOverLimit: 0, payGapPaise: 0 }] });
    mockApi(withPeople([person(), near]));
    signInAs('call_agent');
    renderScreen(<MatchmakerDesk />, at('call-agent'));
    const jobs = await screen.findByRole('list', { name: 'Open jobs' });
    const cart = within(jobs).getByRole('button', { name: /The Food Cart/ });
    expect(cart).toHaveTextContent('Cook · 2 people');
    expect(cart).toHaveTextContent('₹12,000–₹16,000 · BTM Layout');
    expect(cart).toHaveTextContent('3 fit · 1 full match');
    // The job with full matches is open at once; best match first.
    expect(cart).toHaveAttribute('aria-pressed', 'true');
    expect(names(right())).toEqual(['Ravi', 'NASEEMA']);
    await userEvent.click(within(jobs).getByRole('button', { name: /Royal classic/ }));
    expect(names(right())).toEqual(['NASEEMA']);
    expect(readPlace()).toMatchObject({ vacancyId: 'v6' });
  });

  it('Call, Chat, Send ₹99 with its Copy, and Book are on the row; paid people get no ₹99 button', async () => {
    const api = mockApi({ ...withPeople([person(), person({ id: 'p2', code: 'JS-00002', name: 'Ravi', paid99: true })]), 'POST /calls': { callRecordId: 'c1' } });
    signInAs('call_agent');
    renderScreen(<MatchmakerDesk />, at('call-agent'));
    const row = await screen.findByRole('article', { name: 'NASEEMA' });
    expect(within(row).getByRole('button', { name: 'Send ₹99' })).toBeInTheDocument();
    expect(within(within(row).getByTestId('send-group')).getByRole('button', { name: /copy/i })).toBeInTheDocument();
    expect(within(row).getByRole('button', { name: '📅 Book' })).toBeInTheDocument();
    expect(within(screen.getByRole('article', { name: 'Ravi' })).queryByTestId('send-group')).not.toBeInTheDocument();
    await userEvent.click(within(row).getByRole('button', { name: '☎ Call' }));
    await waitFor(() => expect(api.calls('POST /calls').length).toBe(1));
    expect(api.calls('POST /calls')[0]!.body).toMatchObject({ subjectId: 'js79', purpose: 'match_call', relatedId: 'cook' });
    expect(readPlace()).toMatchObject({ tab: 'side', vacancyId: 'v26', calledId: 'js79' });
  });

  it('details open over the page and close back to the same place', async () => {
    mockApi(deskRoutes);
    signInAs('call_agent');
    renderScreen(<MatchmakerDesk />, at('call-agent'));
    await userEvent.click(await screen.findByRole('button', { name: 'More' }));
    const panel = await screen.findByRole('dialog', { name: 'NASEEMA · JS-00079' });
    expect(panel).toHaveTextContent('wants ₹17,000–₹18,000');
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('button', { name: 'Job and business details' }));
    const job = await screen.findByRole('dialog', { name: 'The Food Cart · BZ-00032' });
    expect(within(job).getByRole('button', { name: '☎ Call owner' })).toBeInTheDocument();
    expect(job).toHaveTextContent('Not signed');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(names(right())).toEqual(['NASEEMA']);
  });

  it('names open the whole page, the business card has Call and Chat, and the row shows the person (owner, 1 Jan 2027)', async () => {
    const lost = person({ id: 'p3', code: 'JS-00003', name: 'Asha', fits: [{ ...fits[0]!, label: 'close', distanceKm: null, withinTravel: null, kmOverLimit: 0, payGapPaise: 0 }] });
    const api = mockApi({ ...withPeople([lost, person()]), 'POST /calls': { callRecordId: 'c1' } });
    signInAs('call_agent');
    renderScreen(<MatchmakerDesk />, at('call-agent'));
    const jobs = await screen.findByRole('list', { name: 'Open jobs' });
    const card = within(jobs).getAllByRole('listitem')[0]!;
    expect(within(card).getByRole('link', { name: 'The Food Cart' })).toHaveAttribute('href', expect.stringContaining('BZ-00032'));
    await userEvent.click(within(card).getByRole('button', { name: '☎ Call' }));
    await waitFor(() => expect(api.calls('POST /calls')[0]!.body).toMatchObject({ subjectType: 'business', subjectId: 'b32' }));
    const row = screen.getByRole('article', { name: 'NASEEMA' });
    expect(within(row).getByRole('link', { name: 'NASEEMA' })).toHaveAttribute('href', expect.stringContaining('JS-00079'));
    expect(row).toHaveTextContent('Bommanahalli');
    expect(row).toHaveTextContent('wants ₹17,000–₹18,000');
    // Someone whose place is not saved cannot be measured: last, and said so.
    expect(names(right())).toEqual(['NASEEMA', 'Asha']);
    expect(right()).toHaveTextContent('Within 20 km, or further when they said they can travel more. 1 has no distance');
  });

  it('starts from the job seeker: the person on the left, every job that fits on the right', async () => {
    mockApi(deskRoutes);
    signInAs('call_agent');
    renderScreen(<MatchmakerDesk />, at('call-agent'));
    await userEvent.click(await screen.findByRole('button', { name: 'Start from a job seeker' }));
    expect(within(screen.getByRole('list', { name: 'Job seekers who fit a job' })).getByRole('button', { name: /NASEEMA/ })).toHaveTextContent('2 jobs fit · Not paid');
    expect(names(screen.getByRole('region', { name: 'Jobs that fit' }))).toEqual(['The Food Cart', 'Royal classic']);
  });

  it('yes on both sides opens the booking there; a "no" goes to the end', async () => {
    const signed = sideBySide.jobs.map((j) => ({ ...j, signed: true }));
    mockApi(withPeople([
      person({ id: 'a', name: 'Said No', answers: [answer({ answer: 'no', closedReason: 'seeker:too_far' })] }),
      person({ id: 'b', name: 'Not Asked' }),
      person({ id: 'c', name: 'Both Yes', paid99: true, answers: [answer({ ownerSaidYes: true, ownerAnswer: 'yes' })] }),
    ], signed));
    signInAs('call_agent');
    renderScreen(<MatchmakerDesk />, at('call-agent'));
    await screen.findByRole('article', { name: 'Both Yes' });
    expect(names(right())).toEqual(['Both Yes', 'Not Asked', 'Said No']);
    await userEvent.click(within(screen.getByRole('article', { name: 'Both Yes' })).getByRole('button', { name: '📅 Book interview' }));
    expect(screen.getByRole('group', { name: 'Book interview for Both Yes' })).toBeInTheDocument();
    expect(screen.getByRole('article', { name: 'Said No' })).toHaveTextContent('Said no to this job');
  });

  it('the quick filters and the search box narrow the right side', async () => {
    mockApi(withPeople([person(), person({ id: 'p2', code: 'JS-00002', name: 'Ravi', paid99: true })]));
    signInAs('call_agent');
    renderScreen(<MatchmakerDesk />, at('call-agent'));
    await screen.findByRole('article', { name: 'Ravi' });
    await userEvent.click(within(right()).getByRole('button', { name: 'Paid' }));
    expect(names(right())).toEqual(['Ravi']);
    await userEvent.type(screen.getByRole('searchbox', { name: 'Find a person' }), 'nas');
    expect(right()).toHaveTextContent('Nobody left with these filters.');
  });

  it('a job with nobody says so, and a Manager sees no rupee figure and no Call', async () => {
    mockApi(withPeople(cooks.people, [...sideBySide.jobs, { ...sideBySide.jobs[0]!, id: 'v9', code: 'VC-00009', fit: 0, fullMatches: 0, business: { id: 'b9', code: 'BZ-00009', name: 'Empty Shop' } }]));
    signInAs('manager');
    renderScreen(<MatchmakerDesk />, at('manager'));
    const empty = await screen.findByRole('button', { name: /Empty Shop/ });
    expect(document.querySelector('.md')!.textContent).not.toContain('₹');
    expect(screen.queryByRole('button', { name: '☎ Call' })).not.toBeInTheDocument();
    await userEvent.click(empty);
    expect(right()).toHaveTextContent('Nobody of ours near enough fits this job yet. Tell the field team.');
  });
});
