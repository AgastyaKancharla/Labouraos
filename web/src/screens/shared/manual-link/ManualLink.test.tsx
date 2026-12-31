import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { MatchmakerDesk } from '../matchmaker-desk/MatchmakerDesk';
import { deskRoutes, NOW } from '../matchmaker-desk/fixtures';
import { writePlace } from '../matchmaker-desk/match-call';
import { BusinessProfile } from '../profiles/business/BusinessProfile';
import { businessFixture } from '../profiles/business/fixture';
import { profileFixture, timelineFixture } from '../profiles/job-seeker/fixture';
import { JobSeekerProfile } from '../profiles/job-seeker/JobSeekerProfile';
import { ManualLinkButton } from './ManualLink';

const at = (portal: 'call-agent' | 'ceo' | 'team-lead') => ({ portal, path: `/${portal}/matches`, now: NOW });
beforeEach(() => sessionStorage.clear());

const routes = {
  'GET /matchmaking/manual-link/vacancies': { rows: [{ id: 'v9', code: 'VC-9', trade: 'Salesman', business: 'Art of brass', area: 'JP Nagar', openings: 1 }] },
  'GET /matchmaking/manual-link/preview': { warnings: [{ code: 'distance', message: 'Far: 9 km, 4 km more than he goes' }] },
  'POST /matchmaking/manual-link': { matchInterestId: 'm9', vacancyId: 'v9', signed: true, jobSeeker: { id: 'js1', code: 'JS-1', name: 'Bhanu', paid99: true }, warnings: [] },
  'POST /matchmaking/book': { id: 'i1' },
  'GET /matches/follow-up-agents': [{ id: 'a1', name: 'Sathya' }],
};

describe('Manual link (owner, 28 Dec 2026)', () => {
  it('a call agent: search, the gaps as a warning, link, then the booking form at once', async () => {
    const api = mockApi(routes);
    signInAs('call_agent');
    renderScreen(<ManualLinkButton jobSeeker={{ id: 'js1', label: 'Bhanu' }} />, at('call-agent'));
    await userEvent.click(screen.getByRole('button', { name: '🔗 Link' }));
    const dialog = await screen.findByRole('dialog', { name: 'Link Bhanu to a vacancy' });
    await userEvent.click(await within(dialog).findByRole('button', { name: /Art of brass · Salesman/ }));
    expect(await within(dialog).findByRole('list', { name: 'Gaps' })).toHaveTextContent('Far: 9 km');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Link · both said yes' }));
    const form = await within(dialog).findByRole('group', { name: 'Book interview for Bhanu' });
    expect(api.calls('POST /matchmaking/manual-link')[0]!.body).toEqual({ vacancyId: 'v9', jobSeekerId: 'js1' });
    await userEvent.type(within(form).getByLabelText('Date'), '2026-12-30');
    await userEvent.type(within(form).getByLabelText('Time'), '11:00');
    await userEvent.click(within(form).getByRole('button', { name: 'Book and send to both' }));
    await waitFor(() => expect(api.calls('POST /matchmaking/book').length).toBe(1));
    expect(api.calls('POST /matchmaking/book')[0]!.body).toMatchObject({ vacancyId: 'v9', jobSeekerId: 'js1', mode: 'in_person' });
    expect(await within(dialog).findByText(/Interview booked/)).toBeInTheDocument();
  });

  it('a refusal from the server is shown and there is nothing to press', async () => {
    mockApi({ ...routes, 'GET /matchmaking/manual-link/preview': { status: 409, body: { statusCode: 409, message: 'This vacancy is closed or filled' } } });
    signInAs('ceo');
    renderScreen(<ManualLinkButton jobSeeker={{ id: 'js1', label: 'Bhanu' }} />, at('ceo'));
    await userEvent.click(screen.getByRole('button', { name: '🔗 Link' }));
    await userEvent.click(await screen.findByRole('button', { name: /Art of brass/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('closed or filled');
    expect(screen.queryByRole('button', { name: 'Link · both said yes' })).not.toBeInTheDocument();
  });

  it.each([['call_agent', 'call-agent', true], ['ceo', 'ceo', true], ['team_lead', 'team-lead', false]] as const)(
    'Matches desk cards: a Link button for %s (%s → %s)',
    async (role, portal, shown) => {
      writePlace({ tab: 'work' });
      mockApi(deskRoutes);
      signInAs(role);
      renderScreen(<MatchmakerDesk />, at(portal));
      const card = await screen.findByRole('article', { name: 'NASEEMA' });
      expect(within(card).queryAllByRole('button', { name: '🔗 Link' })).toHaveLength(shown ? 1 : 0);
      await userEvent.click(screen.getByRole('tab', { name: '2 · Call owners · by business' }));
      await screen.findAllByText(/VC-/);
      await waitFor(() => expect(screen.queryAllByRole('button', { name: '🔗 Link' }).length > 0).toBe(shown));
    },
  );

  it.each([['ceo', 'ceo'], ['call_agent', 'call-agent']] as const)('job seeker and business profiles have the button for %s', async (role, portal) => {
    mockApi({ 'GET /profiles/job-seekers/js96': profileFixture(role), 'GET /person-timeline/job-seekers/js96': timelineFixture });
    signInAs(role);
    const seeker = renderScreen(<JobSeekerProfile id="js96" />, { portal, path: `/${portal}/job-seekers/js96`, route: `/${portal}/job-seekers/:id`, now: NOW });
    expect(await screen.findByRole('button', { name: '🔗 Link to a vacancy' })).toBeInTheDocument();
    seeker.unmount();
    mockApi({ 'GET /profiles/businesses/b22': businessFixture(role), 'GET /person-timeline/businesses/b22': timelineFixture });
    renderScreen(<BusinessProfile id="b22" />, { portal, path: `/${portal}/businesses/b22`, route: `/${portal}/businesses/:id`, now: NOW });
    await screen.findByTestId('business-profile');
    expect(screen.getAllByRole('button', { name: '🔗 Link a job seeker' }).length).toBeGreaterThan(0);
  });

  it('tab 2: the business header and each person card have the button; a card knows both sides', async () => {
    const api = mockApi({ ...deskRoutes, ...routes });
    signInAs('call_agent');
    renderScreen(<MatchmakerDesk />, at('call-agent'));
    await userEvent.click(await screen.findByRole('tab', { name: '2 · Call owners · by business' }));
    const header = await screen.findByRole('region', { name: 'Business details' });
    expect(within(header).getAllByRole('button', { name: '🔗 Link' }).length).toBeGreaterThan(0);
    const card = await screen.findByRole('article', { name: 'NASEEMA' });
    await userEvent.click(within(card).getByRole('button', { name: '🔗 Link' }));
    const dialog = await screen.findByRole('dialog', { name: /^Link NASEEMA to / });
    expect(within(dialog).queryByRole('searchbox')).not.toBeInTheDocument();
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Link · both said yes' }));
    await waitFor(() => expect(api.calls('POST /matchmaking/manual-link').length).toBe(1));
    expect(api.calls('POST /matchmaking/manual-link')[0]!.body).toMatchObject({ jobSeekerId: 'js79', vacancyId: expect.any(String) });
  });
});
