import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { apiError, mockApi, renderScreen, signInAs } from '../../../test/utils';
import { homeData, jobs, NOW, seekerProfile, workItem } from '../_lib/fixtures';
import Profile from './index';

const opts = { portal: 'call-agent' as const, path: '/call-agent/people/JS-00198', route: '/call-agent/people/:id', now: NOW };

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
    });
    signInAs('call_agent');
    renderScreen(<Profile />, opts2);
    expect(await screen.findByText('VC-00031 · 1 needed · Waiting for owner')).toBeInTheDocument();
    expect(screen.getByText('VC-00032 · 2 needed')).toBeInTheDocument();
    expect(screen.queryByText('No open vacancies.')).toBeNull();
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
    });
    signInAs('call_agent');
    renderScreen(<Profile />, opts2);
    expect(await screen.findByRole('button', { name: '☎ Call Murugan' })).toBeInTheDocument();
    expect(screen.queryByText(/tea_coffee_stall/)).toBeNull();
    expect(screen.getByText('Not yet · the field visit assigns one')).toBeInTheDocument();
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
    });
    signInAs('call_agent');
    renderScreen(<Profile />, opts2);
    expect(await screen.findByText(/Flower shop/)).toBeInTheDocument();
    expect(screen.queryByText(/Other \(type it\)/)).toBeNull();
  });

  it('shows why he is on the list, details, glance, best jobs and history, and calls through the calling system', async () => {
    const api = mockApi({
      'GET /call-work/people/JS-00198': seekerProfile(),
      'GET /call-work/people/JS-00198/jobs': jobs,
      'GET /call-work/home': homeData(),
      'POST /calls': { callRecordId: 'c9' },
    });
    signInAs('call_agent');
    renderScreen(<Profile />, opts);
    expect(await screen.findByRole('heading', { level: 2, name: 'Ramesh Gowda' })).toBeInTheDocument();
    expect(screen.getByText(/day 27 of their 30 days/)).toBeInTheDocument();
    expect(screen.getByText('Electrician (4 yrs)')).toBeInTheDocument();
    // Owner, 19 Dec 2026: every detail we took, with his age.
    expect(screen.getByText(/2 Apr 1996 \(30 years\)/)).toBeInTheDocument();
    // Owner, 20 Dec 2026: his age and the other facts that matter are in the facts grid at the top.
    expect(within(screen.getByTestId('profile-facts')).getByText('30 · Male')).toBeInTheDocument();
    expect(screen.getByText('Helper at Sri Electricals')).toBeInTheDocument();
    expect(screen.getByText('10th · ITI Electrician')).toBeInTheDocument();
    expect(screen.getByText('Needs a place to stay')).toBeInTheDocument();
    expect(screen.getByText('Paid · day 27 of 30')).toBeInTheDocument();
    expect(screen.getByText('1 of 3')).toBeInTheDocument();
    expect(screen.getByText('10 AM – 7 PM')).toBeInTheDocument();
    expect(await screen.findByText('Electrician · HSR Layout')).toBeInTheDocument();
    expect(screen.getByText('Call answered')).toBeInTheDocument();
    expect(screen.getByText(/3 min · you/)).toBeInTheDocument();
    expect(screen.getByText('₹499 confirmed by the bank')).toBeInTheDocument();
    expect(screen.getByText(/Editing is locked/)).toBeInTheDocument();
    expect(screen.getByTestId('manual-hit-button')).toBeInTheDocument(); // 26 Dec 2026: the manual Add hit button
    await userEvent.click(screen.getByRole('button', { name: '☎ Call Ramesh' }));
    await waitFor(() => expect(api.calls('POST /calls')).toHaveLength(1));
    expect(api.calls('POST /calls')[0]!.body).toEqual({ subjectType: 'job_seeker', subjectId: 'js1', purpose: 'general' });
  });

  it('Message on WhatsApp starts a chat with him (owner, 19 Dec 2026)', async () => {
    const api = mockApi({
      'GET /call-work/people/JS-00198': seekerProfile(),
      'GET /call-work/people/JS-00198/jobs': jobs,
      'GET /call-work/home': homeData(),
      'POST /whatsapp/start': { conversationId: 'conv1', sent: true, windowOpen: false },
    });
    signInAs('call_agent');
    renderScreen(<Profile />, opts);
    await userEvent.click(await screen.findByRole('button', { name: '💬 Message on WhatsApp' }));
    await waitFor(() => expect(api.calls('POST /whatsapp/start')).toHaveLength(1));
    expect(api.calls('POST /whatsapp/start')[0]!.body).toEqual({ subjectType: 'job_seeker', subjectId: 'js1' });
  });

  it('29 Nov: paid but waiting for the ID check says paid, not "Not paid yet"', async () => {
    const base = seekerProfile();
    mockApi({
      'GET /call-work/people/JS-00198': seekerProfile({ status: 'paid_waiting_id', glance: { ...base.glance, paid: true, guaranteeDay: null, daysLeft: null, priority: false } }),
      'GET /call-work/people/JS-00198/jobs': jobs,
      'GET /call-work/home': homeData(),
    });
    signInAs('call_agent');
    renderScreen(<Profile />, opts);
    expect(await screen.findByText('Paid · 30 days start after the ID check')).toBeInTheDocument();
    expect(screen.queryByText('Not paid yet')).not.toBeInTheDocument();
  });

  it('4 Dec: a partly verified Aadhaar says so on his page, with why and what to tell him', async () => {
    const base = seekerProfile();
    mockApi({
      'GET /call-work/people/JS-00198': seekerProfile({
        status: 'paid_waiting_id',
        glance: { ...base.glance, paid: true, aadhaar: 'pending', guaranteeDay: null, daysLeft: null, priority: false },
        partlyVerified: {
          status: 'Aadhaar partly verified · waiting for Team Lead',
          reason: 'The Aadhaar is genuine (checked with UIDAI) and he is 18 or over. But the name on it, Ramesh Kumar Naik, is different from the name registered, R Naik. A Team Lead will compare the photo and details today.',
          hint: 'Initials used instead of full name',
          tellHim: "Your Aadhaar is fine. Our team is checking that the name is yours, because it is written differently. We'll call you once it's done. If your name is spelt differently, we'll use the name on your Aadhaar.",
          anotherIdRequested: true,
        },
      }),
      'GET /call-work/people/JS-00198/jobs': jobs,
      'GET /call-work/home': homeData(),
    });
    signInAs('call_agent');
    renderScreen(<Profile />, opts);
    const box = await screen.findByTestId('partly-verified');
    expect(box).toHaveTextContent('Aadhaar partly verified · waiting for Team Lead');
    expect(box).toHaveTextContent('Ramesh Kumar Naik');
    expect(box).toHaveTextContent('Likely cause: Initials used instead of full name');
    expect(screen.getByTestId('partly-verified-another-id')).toHaveTextContent('The Team Lead asked him for another ID');
    expect(screen.getByTestId('partly-verified-tell')).toHaveTextContent('What to tell him:');
  });

  it('does not lock Call outside his best time (owner, 5 Dec 2026: calls at any time); his best time is shown', async () => {
    mockApi({
      'GET /call-work/people/JS-00198': seekerProfile({ withinBestTimeNow: false, bestTime: { start: '15:00', end: '18:00' } }),
      'GET /call-work/people/JS-00198/jobs': jobs,
      'GET /call-work/home': homeData(),
    });
    signInAs('call_agent');
    renderScreen(<Profile />, opts);
    expect(await screen.findByRole('button', { name: '☎ Call Ramesh' })).toBeEnabled();
    expect(screen.getByText('3 PM – 6 PM')).toBeInTheDocument();
    expect(screen.queryByText(/his time/)).toBeNull();
  });

  it('shows the follow-up view: businesses he was introduced to and what happened', async () => {
    mockApi({
      'GET /call-work/people/JS-00198': seekerProfile({
        onList: workItem({ kind: 'follow_up', category: 'follow_ups', priority: false, detail: { followUpKind: 'not_selected_day_30', businessName: 'Green Leaf Café', followUpTaskId: 'f1' } }),
        introductions: [
          { interviewId: 'i1', businessId: 'b1', businessName: 'Green Leaf Café', trade: 'Security guard', slotStartsAt: '2026-10-10T05:00:00Z', offerSentAt: '2026-10-08T05:00:00Z', status: 'completed', result: 'not_selected', feePaid: false },
          { interviewId: 'i2', businessId: 'b2', businessName: 'Metro Mart', trade: 'Night guard', slotStartsAt: '2026-10-28T05:00:00Z', offerSentAt: '2026-10-27T05:00:00Z', status: 'declined', result: null, feePaid: false },
        ],
        followUpDue: { id: 'f1', kind: 'not_selected_day_30', dueAt: '2026-11-11T04:00:00Z' },
      }),
      'GET /call-work/people/JS-00198/jobs': jobs,
      'GET /call-work/home': homeData(),
    });
    signInAs('call_agent');
    renderScreen(<Profile />, { ...opts, path: '/call-agent/people/JS-00198?followUp=f1' });
    expect(await screen.findByText(/Green Leaf Café said “not selected”/)).toBeInTheDocument();
    expect(screen.getByText('Not selected (owner, OTP)')).toBeInTheDocument();
    expect(screen.getByText('They said no · 1 hit')).toBeInTheDocument();
    expect(screen.getByText('Today · day-30 check')).toBeInTheDocument();
  });

  it('4 Dec 2026: a live interview has Change time and Cancel; a moved one says "Rescheduled to"', async () => {
    const api = mockApi({
      'GET /call-work/people/JS-00198': seekerProfile({
        introductions: [
          { interviewId: 'i3', businessId: 'b3', businessName: 'Metro Mart', trade: 'Night guard', slotStartsAt: '2026-11-12T05:00:00Z', offerSentAt: '2026-11-08T05:00:00Z', status: 'confirmed', result: null, feePaid: false, canChange: true },
          { interviewId: 'i2', businessId: 'b3', businessName: 'Metro Mart', trade: 'Night guard', slotStartsAt: '2026-11-11T05:00:00Z', offerSentAt: '2026-11-07T05:00:00Z', status: 'rescheduled', result: null, feePaid: false, canChange: false, rescheduledTo: '2026-11-12T05:00:00Z' },
        ],
      }),
      'GET /call-work/people/JS-00198/jobs': jobs,
      'GET /call-work/home': homeData(),
      // 26 Dec 2026: the automatic hit rule is paused unless this says true; this test is about the rule being on.
      'GET /runtime-switches/mine': { outcomeGate: true, inboxScreen: false, floodMode: false, automaticHits: true },
      'GET /interviews/i3/change-options': {
        interviewId: 'i3', code: 'INT-00003', canChange: true, blockedReason: null, rescheduleCount: 0, agentLimit: 2, needsSenior: false,
        types: ['walk_in', 'at_shop', 'laboura_office'], askedBy: ['business_owner', 'job_seeker', 'laboura'],
        cancelReasons: ['business_filled_elsewhere', 'business_closed_or_unavailable', 'vacancy_changed', 'booked_by_mistake', 'job_seeker_does_not_want'],
        walkInStart: '10:30', walkInEnd: '18:00', currentType: 'at_shop', slotStartsAt: '2026-11-12T05:00:00Z', needsNewTime: false,
      },
      'POST /interviews/i3/reschedule': { interview: { id: 'i4', code: 'INT-00004', slotStartsAt: '2026-11-13T05:30:00Z' }, messageSent: true, callOwner: true, hit: false },
      'POST /interviews/i3/cancel': { status: 'declined', hit: true },
    });
    signInAs('call_agent');
    renderScreen(<Profile />, opts);
    expect(await screen.findByTestId('live-interviews')).toBeInTheDocument();
    expect(screen.queryByTestId('iv-change-i2')).toBeNull();

    await userEvent.click(screen.getByTestId('iv-change-i3'));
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
  });


  it('26 Dec 2026: while automatic hits are paused, "He doesn\'t want it" says it is not a hit', async () => {
    mockApi({
      'GET /call-work/people/JS-00198': seekerProfile({
        introductions: [
          { interviewId: 'i3', businessId: 'b3', businessName: 'Metro Mart', trade: 'Night guard', slotStartsAt: '2026-11-12T05:00:00Z', offerSentAt: '2026-11-08T05:00:00Z', status: 'confirmed', result: null, feePaid: false, canChange: true },
          { interviewId: 'i2', businessId: 'b3', businessName: 'Metro Mart', trade: 'Night guard', slotStartsAt: '2026-11-11T05:00:00Z', offerSentAt: '2026-11-07T05:00:00Z', status: 'rescheduled', result: null, feePaid: false, canChange: false, rescheduledTo: '2026-11-12T05:00:00Z' },
        ],
      }),
      'GET /call-work/people/JS-00198/jobs': jobs,
      'GET /call-work/home': homeData(),
      // 26 Dec 2026: the automatic hit rule is paused unless this says true; this test is about the rule being on.
      'GET /runtime-switches/mine': { outcomeGate: true, inboxScreen: false, floodMode: false, automaticHits: false },
      'GET /interviews/i3/change-options': {
        interviewId: 'i3', code: 'INT-00003', canChange: true, blockedReason: null, rescheduleCount: 0, agentLimit: 2, needsSenior: false,
        types: ['walk_in', 'at_shop', 'laboura_office'], askedBy: ['business_owner', 'job_seeker', 'laboura'],
        cancelReasons: ['business_filled_elsewhere', 'business_closed_or_unavailable', 'vacancy_changed', 'booked_by_mistake', 'job_seeker_does_not_want'],
        walkInStart: '10:30', walkInEnd: '18:00', currentType: 'at_shop', slotStartsAt: '2026-11-12T05:00:00Z', needsNewTime: false,
      },
      'POST /interviews/i3/reschedule': { interview: { id: 'i4', code: 'INT-00004', slotStartsAt: '2026-11-13T05:30:00Z' }, messageSent: true, callOwner: true, hit: false },
      'POST /interviews/i3/cancel': { status: 'declined', hit: true },
    });
    signInAs('call_agent');
    renderScreen(<Profile />, opts);
    expect(await screen.findByTestId('live-interviews')).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('iv-cancel-i3'));
    await userEvent.click(await screen.findByTestId('iv-reason-job_seeker_does_not_want'));
    await waitFor(() => expect(screen.getByTestId('iv-decline-warning')).toHaveTextContent(/Hits are paused for now, so it is not a hit/));
    expect(screen.getByTestId('iv-cancel-save')).toHaveTextContent('Record his no');
  });
  it('4 Dec 2026: an agent at the 2-change limit is told a Team Lead must change it', async () => {
    mockApi({
      'GET /call-work/people/JS-00198': seekerProfile({
        introductions: [
          { interviewId: 'i3', businessId: 'b3', businessName: 'Metro Mart', trade: 'Night guard', slotStartsAt: '2026-11-12T05:00:00Z', offerSentAt: '2026-11-08T05:00:00Z', status: 'offered', result: null, feePaid: false, canChange: true },
        ],
      }),
      'GET /call-work/people/JS-00198/jobs': jobs,
      'GET /call-work/home': homeData(),
      'GET /interviews/i3/change-options': {
        interviewId: 'i3', code: 'INT-00003', canChange: true, blockedReason: null, rescheduleCount: 2, agentLimit: 2, needsSenior: true,
        types: ['walk_in'], askedBy: ['laboura'], cancelReasons: ['booked_by_mistake'], walkInStart: '10:30', walkInEnd: '18:00', currentType: 'walk_in', slotStartsAt: '2026-11-12T05:00:00Z', needsNewTime: false,
      },
    });
    signInAs('call_agent');
    renderScreen(<Profile />, opts);
    await userEvent.click(await screen.findByTestId('iv-change-i3'));
    expect(await screen.findByTestId('iv-change-senior')).toHaveTextContent('Another change needs a Team Lead, Manager or the CEO.');
    expect(screen.getByTestId('iv-change-save')).toBeDisabled();
  });

  it('shows an error with retry', async () => {
    mockApi({ 'GET /call-work/people/JS-00198': apiError(404, 'No one found'), 'GET /call-work/home': homeData() });
    signInAs('call_agent');
    renderScreen(<Profile />, opts);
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
      'GET /call-work/people/JS-00198/jobs': jobs,
      'GET /call-work/home': homeData(),
    });
    signInAs('call_agent');
    renderScreen(<Profile />, opts);
    expect(await screen.findByText(/the owner of Reddy mess liked them for Electrician, but fa test couldn’t reach them from the shop/)).toBeInTheDocument();
    const book = screen.getByTestId('book-liked');
    expect(book).toHaveTextContent('Book: Electrician at Reddy mess');
    expect(book.getAttribute('href')).toMatch(/\/call-agent\/book\?person=JS-00198&vacancy=vac-9$|vacancy=vac-9/);
  });
});
