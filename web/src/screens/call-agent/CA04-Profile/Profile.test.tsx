import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { apiError, mockApi, renderScreen, signInAs } from '../../../test/utils';
import { homeData, NOW, seekerProfile, workItem } from '../_lib/fixtures';
import Profile from './index';
import { interviewAs, personFixture, timelineFixture } from '../../shared/profiles/job-seeker/fixture';
import type { JobSeekerProfile } from '../../shared/profiles/job-seeker/api';
import { businessFixture, vacancy } from '../../shared/profiles/business/fixture';
import type { BusinessProfile } from '../../shared/profiles/business/api';

const opts = { portal: 'call-agent' as const, path: '/call-agent/people/JS-00198', route: '/call-agent/people/:id', now: NOW };

/** A business opens the one-page profile (owner, 28 Dec 2026). */
const onePage = (id: string, over: Partial<BusinessProfile['contact']> = {}, about: Partial<BusinessProfile['about']> = {}, more: Partial<BusinessProfile> = {}) => {
  const base = businessFixture('call_agent', more);
  return { [`GET /profiles/businesses/${id}`]: { ...base, header: { ...base.header, id }, contact: { ...base.contact, ...over }, about: { ...base.about, ...about } } };
};

describe('Profile (CA04 / CA04b)', () => {
  it('18 Dec: a vacancy still waiting for the owner is listed and says so', async () => {
    const opts2 = { portal: 'call-agent' as const, path: '/call-agent/people/BZ-00003', route: '/call-agent/people/:id', now: NOW };
    mockApi({
      'GET /call-work/people/BZ-00003': {
        type: 'business', onList: null, history: [], canCallNow: true, attendanceAvailable: true,
        id: 'b3', code: 'BZ-00003', name: 'Tumbledry', maskedPhone: '******0003', businessType: 'other', businessTypeOther: 'Laundry', locality: 'Chamrajpet',
        contactName: 'Owner', contactRole: 'owner', verificationStatus: 'lead', accountAgent: null,
        openVacancies: [
          { id: 'v1', code: 'VC-00031', tradeSkill: 'Washerman', headcount: 1, roleTitle: null, status: 'awaiting_confirmation' },
          { id: 'v2', code: 'VC-00032', tradeSkill: 'Ironing', headcount: 2, roleTitle: null, status: 'open' },
        ],
      },
      'GET /call-work/home': homeData(),
      ...onePage('b3', {}, {}, {
        vacancies: [
          vacancy({ id: 'v1', code: 'VC-00031', trade: 'Washerman', headcount: 1, status: 'awaiting_confirmation', state: 'owner_not_confirmed' }),
          vacancy({ id: 'v2', code: 'VC-00032', trade: 'Ironing', headcount: 2 }),
        ],
      }),
    });
    signInAs('call_agent');
    renderScreen(<Profile />, opts2);
    expect(await screen.findByTestId('vacancy-VC-00031')).toHaveTextContent(/needs 1 .*Owner not confirmed/);
    expect(screen.getByTestId('vacancy-VC-00032')).toHaveTextContent(/needs 2/);
    expect(screen.queryByText('No vacancies yet.')).toBeNull();
  });

  it('30 Nov: a business reads its type in words, calls its contact person, and says when no account agent is set yet', async () => {
    const opts2 = { portal: 'call-agent' as const, path: '/call-agent/people/BZ-00013', route: '/call-agent/people/:id', now: NOW };
    mockApi({
      'GET /call-work/people/BZ-00013': {
        type: 'business', onList: null, history: [], canCallNow: true, attendanceAvailable: true,
        id: 'b13', code: 'BZ-00013', name: 'Sri Sai Tea Stall', maskedPhone: '******0002',
        businessType: 'tea_coffee_stall', locality: 'JP Nagar', contactName: 'Murugan S', contactRole: 'owner', verificationStatus: 'lead',
        accountAgent: null, openVacancies: [],
      },
      'GET /call-work/home': homeData(),
      ...onePage('b13', { personName: 'Murugan S', addedBy: null }, { type: 'tea_coffee_stall' }),
    });
    signInAs('call_agent');
    renderScreen(<Profile />, opts2);
    expect(await screen.findByRole('button', { name: '☎ Call Murugan' })).toBeInTheDocument();
    expect(screen.queryByText(/tea_coffee_stall/)).toBeNull();
    expect(screen.getByText('No account agent yet')).toBeInTheDocument();
  });

  it('30 Nov: an "Other" business shows the type its owner typed', async () => {
    const opts2 = { portal: 'call-agent' as const, path: '/call-agent/people/BZ-00014', route: '/call-agent/people/:id', now: NOW };
    mockApi({
      'GET /call-work/people/BZ-00014': {
        type: 'business', onList: null, history: [], canCallNow: true, attendanceAvailable: true,
        id: 'b14', code: 'BZ-00014', name: 'Lakshmi Flowers', maskedPhone: '******0003',
        businessType: 'other', businessTypeOther: 'Flower shop', locality: 'JP Nagar', contactName: 'Lakshmi', contactRole: 'owner',
        verificationStatus: 'lead', accountAgent: null, openVacancies: [],
      },
      'GET /call-work/home': homeData(),
      ...onePage('b14', {}, { type: 'other', typeOther: 'Flower shop' }),
    });
    signInAs('call_agent');
    renderScreen(<Profile />, opts2);
    expect((await screen.findAllByText(/Flower shop/)).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Other \(type it\)/)).toBeNull();
  });

  // A job seeker opens the one-page profile (owner, 28 Dec 2026), with why they are on the list above it.
  const ramesh = (over: Partial<JobSeekerProfile> = {}) => personFixture('call_agent', 'js1', 'JS-00198', 'Ramesh Gowda', over);
  const seeker = (over: Partial<JobSeekerProfile> = {}, agent: Parameters<typeof seekerProfile>[0] = {}, routes: Record<string, unknown> = {}) =>
    mockApi({
      'GET /call-work/people/JS-00198': seekerProfile(agent),
      'GET /call-work/home': homeData(),
      'GET /profiles/job-seekers/js1': ramesh(over),
      'GET /person-timeline/job-seekers/js1': timelineFixture,
      'GET /matches/job-seekers/js1/vacancies': { jobs: [] },
      ...routes,
    });
  const open = (path = opts.path) => {
    signInAs('call_agent');
    renderScreen(<Profile />, { ...opts, path });
  };

  it('shows why he is on the list, the one-page profile and Add hit, and calls through the calling system', async () => {
    const api = seeker({}, {}, { 'POST /calls': { callRecordId: 'c9' } });
    open();
    expect(await screen.findByRole('heading', { level: 2, name: 'Ramesh Gowda' })).toBeInTheDocument();
    expect(screen.getByText(/day 27 of their 30 days/)).toBeInTheDocument();
    for (const col of ['Contact', 'What he wants', 'About him', 'Where he is now']) expect(screen.getByRole('heading', { level: 3, name: col })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Add hit/ }).length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole('button', { name: '☎ Call' }));
    await waitFor(() => expect(api.calls('POST /calls')).toHaveLength(1));
    expect(api.calls('POST /calls')[0]!.body).toEqual({ subjectType: 'job_seeker', subjectId: 'js1', purpose: 'general' });
  }, 20_000);

  it.each([
    ['not asked yet', false, null],
    ['taken back', true, /cannot call them/],
  ])('consent %s: Call is off only when it was answered and not given', async (_label, answered, reason) => {
    const glance = { ...seekerProfile().glance, callRecordingConsent: false, callRecordingAnswered: answered };
    const api = seeker({}, { glance }, { 'POST /calls': { callRecordId: 'c9' } });
    open();
    const button = await screen.findByRole('button', { name: '☎ Call' });
    if (reason) {
      expect(button).toBeDisabled();
      expect(screen.getByText(reason)).toBeInTheDocument();
      return;
    }
    await userEvent.click(button);
    await waitFor(() => expect(api.calls('POST /calls')).toHaveLength(1));
    expect(api.calls('POST /calls')[0]!.body).toEqual({ subjectType: 'job_seeker', subjectId: 'js1', purpose: 'general' });
  }, 20_000);

  it('Message on WhatsApp starts a chat with him (owner, 19 Dec 2026)', async () => {
    const api = seeker({ contact: { ...ramesh().contact, chat: null } }, {}, { 'POST /whatsapp/start': { conversationId: 'conv1', sent: true, windowOpen: false } });
    open();
    await userEvent.click(await screen.findByRole('button', { name: '💬 Message on WhatsApp' }));
    await waitFor(() => expect(api.calls('POST /whatsapp/start')).toHaveLength(1));
    expect(api.calls('POST /whatsapp/start')[0]!.body).toEqual({ subjectType: 'job_seeker', subjectId: 'js1' });
  });

  it('29 Nov: paid but waiting for the ID check says so, and the payment shows as received', async () => {
    seeker({ header: { ...ramesh().header, status: 'paid_waiting_id', statusLabel: 'Paid, waiting for ID', activeSince: null, promise: null } });
    open();
    expect((await screen.findAllByText('Paid, waiting for ID')).length).toBeGreaterThan(0);
    expect(within(screen.getByRole('group', { name: 'Payments' })).getByText('Received')).toBeInTheDocument();
    expect(screen.queryByText('Not paid yet')).not.toBeInTheDocument();
  });

  it('4 Dec: a partly verified Aadhaar says so on his page, with why and what to tell him', async () => {
    seeker({}, {
      partlyVerified: {
        status: 'Aadhaar partly verified · waiting for Team Lead',
        reason: 'The name on it, Ramesh Kumar Naik, is different from the name registered, R Naik.',
        hint: 'Initials used instead of full name',
        tellHim: 'Your Aadhaar is fine. Our team is checking that the name is yours.',
        anotherIdRequested: true,
      },
    });
    open();
    const box = await screen.findByTestId('partly-verified');
    expect(box).toHaveTextContent('Aadhaar partly verified · waiting for Team Lead');
    expect(box).toHaveTextContent('Ramesh Kumar Naik');
    expect(box).toHaveTextContent('Likely cause: Initials used instead of full name');
    expect(screen.getByTestId('partly-verified-another-id')).toHaveTextContent('The Team Lead asked him for another ID');
    expect(screen.getByTestId('partly-verified-tell')).toHaveTextContent('What to tell him:');
  });

  it('does not lock Call outside his best time (owner, 5 Dec 2026: calls at any time); his best time is shown', async () => {
    seeker({ contact: { ...ramesh().contact, bestTime: { from: '3:00 PM', to: '6:00 PM' } } }, { withinBestTimeNow: false, bestTime: { start: '15:00', end: '18:00' } });
    open();
    expect(await screen.findByRole('button', { name: '☎ Call' })).toBeEnabled();
    expect(screen.getByTestId('profile-columns')).toHaveTextContent(/3:00 PM.*6:00 PM/);
    expect(screen.queryByText(/his time/)).toBeNull();
  });

  it('shows the follow-up view: businesses he was introduced to and what happened', async () => {
    seeker(
      {
        interviews: [
          interviewAs('i1', 'completed', 'Green Leaf Café', { result: { state: 'failed', detail: 'not_selected' } }),
          interviewAs('i2', 'declined', 'Metro Mart', { reply: { state: 'failed', detail: 'no' } }),
        ],
      },
      {
        onList: workItem({ kind: 'follow_up', category: 'follow_ups', priority: false, detail: { followUpKind: 'not_selected_day_30', businessName: 'Green Leaf Café', followUpTaskId: 'f1' } }),
        followUpDue: { id: 'f1', kind: 'not_selected_day_30', dueAt: '2026-11-11T04:00:00Z' },
      },
    );
    open('/call-agent/people/JS-00198?followUp=f1');
    expect(await screen.findByText(/Green Leaf Café said “not selected”/)).toBeInTheDocument();
    expect(within(screen.getByTestId('interview-i1')).getAllByText('Result: Not selected').length).toBeGreaterThan(0);
    expect(within(screen.getByTestId('interview-i2')).getAllByText('He said NO').length).toBeGreaterThan(0);
    expect(screen.getByTestId('follow-up-due')).toHaveTextContent('Today · day-30 check');
  });

  const changeOptions = {
    interviewId: 'i3', code: 'INT-00003', canChange: true, blockedReason: null, rescheduleCount: 0, agentLimit: 2, needsSenior: false,
    types: ['walk_in', 'at_shop', 'laboura_office'], askedBy: ['business_owner', 'job_seeker', 'laboura'],
    cancelReasons: ['business_filled_elsewhere', 'business_closed_or_unavailable', 'vacancy_changed', 'booked_by_mistake', 'job_seeker_does_not_want'],
    walkInStart: '10:30', walkInEnd: '18:00', currentType: 'at_shop', slotStartsAt: '2026-11-12T05:00:00Z', needsNewTime: false,
  };
  const live = [interviewAs('i3', 'confirmed', 'Metro Mart'), interviewAs('i2', 'rescheduled', 'Metro Mart')];
  const change = (automaticHits: boolean, options: object = changeOptions) =>
    seeker({ interviews: live }, {}, {
      // 26 Dec 2026: the automatic hit rule is paused unless this says true.
      'GET /runtime-switches/mine': { outcomeGate: true, inboxScreen: false, floodMode: false, automaticHits },
      'GET /interviews/i3/change-options': options,
      'POST /interviews/i3/reschedule': { interview: { id: 'i4', code: 'INT-00004', slotStartsAt: '2026-11-13T05:30:00Z' }, messageSent: true, callOwner: true, hit: false },
      'POST /interviews/i3/cancel': { status: 'declined', hit: true },
    });

  it('4 Dec 2026: a live interview has Change time and Cancel; a moved one does not', async () => {
    const api = change(true);
    open();
    await userEvent.click(await screen.findByTestId('iv-change-i3'));
    expect(screen.queryByTestId('iv-change-i2')).toBeNull();
    const save = await screen.findByTestId('iv-change-save');
    expect(save).toBeDisabled();
    await userEvent.type(screen.getByTestId('iv-change-date'), '2026-11-13');
    await userEvent.type(screen.getByTestId('iv-change-time'), '11:00');
    await userEvent.click(screen.getByTestId('iv-asked-business_owner'));
    await userEvent.type(screen.getByTestId('iv-change-reason'), 'Owner away');
    await userEvent.click(save);
    await waitFor(() => expect(api.calls('POST /interviews/i3/reschedule')).toHaveLength(1));
    expect(api.calls('POST /interviews/i3/reschedule')[0]!.body).toEqual({ date: '2026-11-13', time: '11:00', type: 'at_shop', askedBy: 'business_owner', reason: 'Owner away' });
    // The owner had been told who comes: no approved template for a moved time, so the agent calls him.
    expect(await screen.findByText('New time sent. He has to accept it. Call the owner and tell him.')).toBeInTheDocument();

    // "He doesn't want it" is not a cancel: the screen says it is a hit before it is confirmed.
    await userEvent.click(screen.getByTestId('iv-cancel-i3'));
    await userEvent.click(await screen.findByTestId('iv-reason-job_seeker_does_not_want'));
    expect(screen.getByTestId('iv-decline-warning')).toHaveTextContent(/which is a hit/);
    expect(screen.getByTestId('iv-cancel-save')).toHaveTextContent('Record his no');
    await userEvent.click(screen.getByTestId('iv-cancel-save'));
    await waitFor(() => expect(api.calls('POST /interviews/i3/cancel')[0]!.body).toEqual({ reason: 'job_seeker_does_not_want' }));
    expect(await screen.findByText('Recorded as his no to the offer.')).toBeInTheDocument();
  }, 20_000);

  it('26 Dec 2026: while automatic hits are paused, "He doesn\'t want it" says it is not a hit', async () => {
    change(false);
    open();
    await userEvent.click(await screen.findByTestId('iv-cancel-i3'));
    await userEvent.click(await screen.findByTestId('iv-reason-job_seeker_does_not_want'));
    await waitFor(() => expect(screen.getByTestId('iv-decline-warning')).toHaveTextContent(/Hits are paused for now, so it is not a hit/));
    expect(screen.getByTestId('iv-cancel-save')).toHaveTextContent('Record his no');
  });

  it('4 Dec 2026: an agent at the 2-change limit is told a Team Lead must change it', async () => {
    change(false, { ...changeOptions, rescheduleCount: 2, needsSenior: true, types: ['walk_in'], askedBy: ['laboura'], cancelReasons: ['booked_by_mistake'], currentType: 'walk_in' });
    open();
    await userEvent.click(await screen.findByTestId('iv-change-i3'));
    expect(await screen.findByTestId('iv-change-senior')).toHaveTextContent('Another change needs a Team Lead, Manager or the CEO.');
    expect(screen.getByTestId('iv-change-save')).toBeDisabled();
  });

  it('shows an error with retry', async () => {
    mockApi({ 'GET /call-work/people/JS-00198': apiError(404, 'No one found'), 'GET /call-work/home': homeData() });
    open();
    expect(await screen.findByRole('button', { name: /try again/i })).toBeInTheDocument();
  });

  it('1 Dec: the owner liked him but the field agent could not reach him: why, and Book that job', async () => {
    mockApi({
      'GET /call-work/people/JS-00198': seekerProfile({
        onList: workItem({
          kind: 'retry', category: 'callbacks', priority: false,
          detail: { taskId: 't1', likedVacancyId: 'vac-9', vacancyId: 'vac-9', likedTrade: 'Electrician', likedBusiness: 'Reddy mess', likedByName: 'fa test' },
        }),
      }),
      'GET /call-work/home': homeData(),
      'GET /profiles/job-seekers/js1': ramesh(),
      'GET /person-timeline/job-seekers/js1': timelineFixture,
    });
    signInAs('call_agent');
    renderScreen(<Profile />, opts);
    expect(await screen.findByText(/the owner of Reddy mess liked them for Electrician, but fa test couldn’t reach them from the shop/)).toBeInTheDocument();
    const book = await screen.findByTestId('book-liked');
    expect(book).toHaveTextContent('Book: Electrician at Reddy mess');
    expect(book.getAttribute('href')).toMatch(/\/call-agent\/book\?person=JS-00198&vacancy=vac-9$|vacancy=vac-9/);
  });
});
