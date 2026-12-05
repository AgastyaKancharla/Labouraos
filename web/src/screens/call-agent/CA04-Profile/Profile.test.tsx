import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { apiError, mockApi, renderScreen, signInAs } from '../../../test/utils';
import { homeData, jobs, NOW, seekerProfile, workItem } from '../_lib/fixtures';
import Profile from './index';

const opts = { portal: 'call-agent' as const, path: '/call-agent/people/JS-00198', route: '/call-agent/people/:id', now: NOW };

describe('Profile (CA04 / CA04b)', () => {
  it('30 Nov: a business reads its type in words, calls its contact person, and says when no account agent is set yet', async () => {
    const opts2 = { portal: 'call-agent' as const, path: '/call-agent/people/BZ-00013', route: '/call-agent/people/:id', now: NOW };
    mockApi({
      'GET /call-work/people/BZ-00013': {
        type: 'business', onList: null, history: [], canCallNow: true, attendanceAvailable: true, inCallingHours: true,
        callingHours: { start: '09:00', end: '21:00' }, id: 'b13', code: 'BZ-00013', name: 'Sri Sai Tea Stall', maskedPhone: '******0002',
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
        type: 'business', onList: null, history: [], canCallNow: true, attendanceAvailable: true, inCallingHours: true,
        callingHours: { start: '09:00', end: '21:00' }, id: 'b14', code: 'BZ-00014', name: 'Lakshmi Flowers', maskedPhone: '******0003',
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
    expect(screen.getByText('Paid · day 27 of 30')).toBeInTheDocument();
    expect(screen.getByText('1 of 3')).toBeInTheDocument();
    expect(screen.getByText('10 AM – 7 PM')).toBeInTheDocument();
    expect(await screen.findByText('Electrician · HSR Layout')).toBeInTheDocument();
    expect(screen.getByText(/Call answered · 3 min · you/)).toBeInTheDocument();
    expect(screen.getByText('₹499 confirmed by the bank')).toBeInTheDocument();
    expect(screen.getByText(/Editing is locked/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '☎ Call Ramesh' }));
    await waitFor(() => expect(api.calls('POST /calls')).toHaveLength(1));
    expect(api.calls('POST /calls')[0]!.body).toEqual({ subjectType: 'job_seeker', subjectId: 'js1', purpose: 'general' });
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

  it('locks Call outside his best time and says why', async () => {
    mockApi({
      'GET /call-work/people/JS-00198': seekerProfile({ withinBestTimeNow: false, bestTime: { start: '15:00', end: '18:00' } }),
      'GET /call-work/people/JS-00198/jobs': jobs,
      'GET /call-work/home': homeData(),
    });
    signInAs('call_agent');
    renderScreen(<Profile />, opts);
    expect(await screen.findByRole('button', { name: '☎ Call Ramesh' })).toBeDisabled();
    expect(screen.getByText('their time 3 PM – 6 PM')).toBeInTheDocument();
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
