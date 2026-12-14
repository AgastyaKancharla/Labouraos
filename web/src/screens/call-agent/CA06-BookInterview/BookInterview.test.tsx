import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { jobs, NOW, seekerProfile } from '../_lib/fixtures';
import OfferSent from '../CA06b-OfferSent/index';
import BookInterview from './index';

describe('Book an interview (CA06)', () => {
  it('shows why the job suits him, the slots and the message, and sends the offer', async () => {
    const api = mockApi({
      'GET /call-work/people/JS-00198': seekerProfile(),
      'GET /call-work/people/JS-00198/jobs': jobs,
      'POST /interviews': { id: 'i9', replyDueAt: '2026-11-13T04:45:00Z' },
    });
    signInAs('call_agent');
    renderScreen(<BookInterview />, { portal: 'call-agent', path: '/call-agent/interviews/book?person=JS-00198&vacancy=v1', now: NOW });
    expect(await screen.findByText('Electrician · a hotel · HSR Layout')).toBeInTheDocument();
    expect(screen.getByText('3 of 8 km')).toBeInTheDocument();
    expect(screen.getByLabelText(/12 Nov · walk-in 10:30 AM – 6 PM · 4 places left/)).toBeChecked();
    expect(screen.getByLabelText(/13 Nov/)).toBeDisabled();
    expect(screen.getByText(/Laboura: Job offer for you — Electrician, HSR Layout/)).toBeInTheDocument();
    expect(api.calls('GET /call-work/people/JS-00198/jobs')[0]!.query.get('vacancy')).toBe('v1');
    await userEvent.click(screen.getByRole('button', { name: 'Send the offer' }));
    await waitFor(() => expect(api.calls('POST /interviews')).toHaveLength(1));
    expect(api.calls('POST /interviews')[0]!.body).toEqual({ vacancyId: 'v1', jobSeekerId: 'js1', slotId: 's1' });
  });

  // 3 Dec (bug 9 of 2 Dec): a slot that has already started is not offered.
  it('never offers a slot that has already started', async () => {
    const started = { id: 's0', startsAt: '2026-11-11T05:00:00Z', endsAt: '2026-11-11T12:30:00Z', placesLeft: 3 };
    mockApi({
      'GET /call-work/people/JS-00198': seekerProfile(),
      'GET /call-work/people/JS-00198/jobs': { ...jobs, jobs: [{ ...jobs.jobs[0]!, slots: [started, ...jobs.jobs[0]!.slots] }] },
    });
    signInAs('call_agent');
    renderScreen(<BookInterview />, { portal: 'call-agent', path: '/call-agent/interviews/book?person=JS-00198&vacancy=v1', now: NOW });
    expect(await screen.findByLabelText(/12 Nov · walk-in 10:30 AM – 6 PM · 4 places left/)).toBeChecked();
    expect(screen.queryByLabelText(/11 Nov/)).not.toBeInTheDocument();
  });

  it('walk-in job with no slot (added in Laboura Field): picks the day and books at the walk-in hours', async () => {
    const walkInJob = { ...jobs.jobs[0]!, slots: [], interviewType: 'walk_in', walkIn: { start: '10:30', end: '18:00' } };
    const api = mockApi({
      'GET /call-work/people/JS-00198': seekerProfile(),
      'GET /call-work/people/JS-00198/jobs': { ...jobs, jobs: [walkInJob] },
      'POST /interviews': { id: 'i9', replyDueAt: '2026-11-13T04:45:00Z' },
    });
    signInAs('call_agent');
    // 11:30 AM IST: today's walk-in has started, so the first day offered is tomorrow.
    renderScreen(<BookInterview />, { portal: 'call-agent', path: '/call-agent/interviews/book?person=JS-00198&vacancy=v1', now: NOW });
    expect(await screen.findByTestId('walk-in-pick')).toHaveTextContent('Walk-in interview: pick the day (10:30 AM to 6:00 PM)');
    expect(screen.queryByText('No interview slots are open for this job.')).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Thu, 12 Nov · walk in 10:30 AM to 6:00 PM/)).toBeChecked();
    await userEvent.click(screen.getByLabelText(/Fri, 13 Nov/));
    expect(screen.getByText(/Fri, 13 Nov/, { selector: '.script' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Send the offer' }));
    await waitFor(() => expect(api.calls('POST /interviews')).toHaveLength(1));
    expect(api.calls('POST /interviews')[0]!.body).toEqual({ vacancyId: 'v1', jobSeekerId: 'js1', walkInDate: '2026-11-13' });
  });
});

describe('Offer sent (CA06b)', () => {
  it('confirms the offer and lists what happens next', async () => {
    mockApi({ 'GET /call-work/people/JS-00198': seekerProfile() });
    signInAs('call_agent');
    renderScreen(<OfferSent />, { portal: 'call-agent', path: '/call-agent/interviews/sent?person=JS-00198&due=2026-11-13T04:45:00Z', now: NOW });
    expect(await screen.findByText(/Offer sent to Ramesh by SMS and WhatsApp · reply due 13 Nov, 10:15 AM/)).toBeInTheDocument();
    expect(screen.getByText('Owner records the result by OTP')).toBeInTheDocument();
  });

  // 4 Dec (live test): an interview that day said "reply by" a date two days later.
  it('an interview before the reply deadline: he must reply before the interview', async () => {
    mockApi({ 'GET /call-work/people/JS-00198': seekerProfile() });
    signInAs('call_agent');
    renderScreen(<OfferSent />, {
      portal: 'call-agent',
      path: '/call-agent/interviews/sent?person=JS-00198&due=2026-11-13T04:45:00Z&slot=2026-11-11T06:30:00Z',
      now: NOW,
    });
    expect(await screen.findByText(/Offer sent to Ramesh by SMS and WhatsApp · they must reply before the interview \(11 Nov, 12 PM\)/)).toBeInTheDocument();
    expect(screen.queryByText(/reply due 13 Nov/)).not.toBeInTheDocument();
  });

  // BUG-CA-02 (2 Dec, live QA): opening the screen with no sent-offer data
  // (e.g. a bare /call-agent/interviews/sent) must show a plain empty state,
  // never the "Offer sent to  by..." sentence with blank values.
  it('shows a plain empty state when there is no sent-offer data to show', async () => {
    signInAs('call_agent');
    renderScreen(<OfferSent />, { portal: 'call-agent', path: '/call-agent/interviews/sent', now: NOW });
    expect(await screen.findByText('No offer sent yet.')).toBeInTheDocument();
    expect(screen.queryByText(/Offer sent to/)).not.toBeInTheDocument();
    expect(screen.queryByText(/reply due/)).not.toBeInTheDocument();
    expect(screen.queryByText(/is asked/)).not.toBeInTheDocument();
  });

  it('shows the empty state when the person is given but no reply-due time', async () => {
    signInAs('call_agent');
    renderScreen(<OfferSent />, { portal: 'call-agent', path: '/call-agent/interviews/sent?person=JS-00198', now: NOW });
    expect(await screen.findByText('No offer sent yet.')).toBeInTheDocument();
    expect(screen.queryByText(/Offer sent to/)).not.toBeInTheDocument();
  });
});
