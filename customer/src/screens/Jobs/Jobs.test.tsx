import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { ApiError } from '@/api/errors';
import { Linking } from 'react-native';
import type { Journey, JourneyEntry, ProfileHome } from '@/api/types';
import { account, jsProfile, runningJsHome } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import Jobs from '.';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

const entry = (over: Partial<JourneyEntry> & Pick<JourneyEntry, 'id' | 'kind'>): JourneyEntry => ({
  at: '2026-12-05T06:00:00Z', trade: 'Housekeeping', area: 'JP Nagar', salaryMinPaise: 1_700_000, salaryMaxPaise: 1_900_000, salaryPeriod: 'monthly',
  startsAt: null, replyDueAt: null, businessName: null, address: null, latitude: null, longitude: null, result: null, resultReason: null,
  selectedSalaryPaise: null, joiningDate: null, hit: false, interviewId: null, canReply: false, canAskTimeChange: false, timeChangeRequested: false,
  cancelReason: null, newStartsAt: null, ...over,
});

const journey = (over: Partial<Journey> = {}): Journey => ({
  guarantee: { day: 12, of: 30, startsAt: '2026-11-25T00:00:00Z', endsAt: '2026-12-25T00:00:00Z' },
  counts: { shared: 3, offers: 2, interviews: 1, hits: 1, hitsMax: 3 },
  entries: [
    entry({ id: 'e-offer', kind: 'offer', interviewId: 'iv-2', startsAt: '2099-01-02T06:00:00Z', replyDueAt: '2099-01-01T12:00:00Z', canReply: true }),
    entry({ id: 'e-booked', kind: 'interview_booked', interviewId: 'iv-1', businessName: 'Sri Sai Tea Stall', address: 'JP Nagar 8th Phase', latitude: 12.9, longitude: 77.6, startsAt: '2099-01-03T06:00:00Z' }),
    entry({ id: 'e-shared', kind: 'shared', businessName: null }),
    entry({ id: 'e-missed', kind: 'interview_missed', businessName: 'Reddy Mess', hit: true }),
  ],
  hits: [{ id: 'h-1', reason: 'interview_no_show', at: '2026-12-01T06:00:00Z', interviewId: 'iv-0', reversed: false }],
  ...over,
});

async function renderJobs(api = fakeApi({ journey: async () => journey() })) {
  if (api.home.getMockName().startsWith('unexpected:')) api.home = jest.fn(async (_id: string): Promise<ProfileHome> => runningJsHome());
  await renderWithApp(<Jobs />, { api, account: account({ profiles: [jsProfile] }), activeProfileId: jsProfile.id });
  return api;
}

describe('My jobs (app v3)', () => {
  it('shows the counts, every step newest first, and the hits with "Ask us"', async () => {
    await renderJobs();
    expect(await screen.findByTestId('jobs-counts')).toHaveTextContent(/Day 12 of 30/);
    expect(screen.getByTestId('jobs-count-hits')).toHaveTextContent(/1\/3/);
    expect(screen.getByTestId('jobs-entry-offer-e-offer')).toHaveTextContent(/NEW OFFER.*Housekeeping.*₹17,000 – ₹19,000\/month.*JP Nagar/);
    expect(screen.getByTestId('jobs-entry-interview_booked-e-booked')).toHaveTextContent(/Sri Sai Tea Stall/);
    expect(screen.getByTestId('jobs-entry-interview_missed-e-missed')).toHaveTextContent(/counted as a hit/);
    expect(screen.getByTestId('jobs-hit-h-1')).toHaveTextContent(/Did not go to an interview/);
    await fireEvent.press(screen.getByTestId('jobs-hit-wrong'));
    expect(await screen.findByTestId('hits-sheet')).toBeTruthy();
    expect(screen.getByTestId('hits-rule')).toHaveTextContent(/You have 2 left\. Paying ₹499 again starts fresh/);
    expect(screen.getByTestId('hit-slot-1-used')).toHaveTextContent(/Hit 1 · Tue 1 Dec/);
    expect(screen.getByTestId('hit-slot-2-free')).toBeTruthy();
  });

  it('never names the business on an offer or a profile share (no-bypass)', async () => {
    await renderJobs(fakeApi({ journey: async () => journey({ entries: [entry({ id: 'e-offer', kind: 'offer', businessName: 'Secret Shop', canReply: true, interviewId: 'iv-2' })] }) }));
    expect(await screen.findByTestId('jobs-entry-offer-e-offer')).toBeTruthy();
    expect(screen.queryByText(/Secret Shop/)).toBeNull();
  });

  it('Yes books the interview in the app', async () => {
    const api = await renderJobs(fakeApi({ journey: async () => journey(), replyToOffer: async () => journey({ entries: [] }) }));
    await fireEvent.press(await screen.findByTestId('jobs-yes-e-offer'));
    await waitFor(() => expect(api.replyToOffer).toHaveBeenCalledWith('p-js', 'iv-2', { answer: 'yes' }));
  });

  it('No: the server says it is a hit (409 CONFIRM_HIT) → "Saying No is a hit", then "Say No anyway" sends confirmHit', async () => {
    const confirmHit = new ApiError({ status: 409, messages: ['hit'], body: { code: 'CONFIRM_HIT', hitsNow: 1, hitsMax: 3 } });
    const reply = jest.fn().mockRejectedValueOnce(confirmHit).mockResolvedValueOnce(journey({ entries: [] }));
    const api = await renderJobs(fakeApi({ journey: async () => journey(), replyToOffer: reply }));
    await fireEvent.press(await screen.findByTestId('jobs-no-e-offer'));
    expect(await screen.findByTestId('jobs-hit-warning')).toHaveTextContent(/Saying No is a hit.*hit 2 of 3 and ends your ₹499 refund/);
    expect(api.replyToOffer).toHaveBeenNthCalledWith(1, 'p-js', 'iv-2', { answer: 'no' });
    await fireEvent.press(screen.getByTestId('jobs-no-confirm'));
    await waitFor(() => expect(api.replyToOffer).toHaveBeenNthCalledWith(2, 'p-js', 'iv-2', { answer: 'no', confirmHit: true }));
  });

  it('No to an offer that is not a hit is saved at once (no warning)', async () => {
    const api = await renderJobs(fakeApi({ journey: async () => journey(), replyToOffer: async () => journey({ entries: [] }) }));
    await fireEvent.press(await screen.findByTestId('jobs-no-e-offer'));
    await waitFor(() => expect(api.replyToOffer).toHaveBeenCalledWith('p-js', 'iv-2', { answer: 'no' }));
    expect(screen.queryByTestId('jobs-hit-warning')).toBeNull();
  });

  it('the offer sheet shows the job, salary, area and interview (walk-in), never a business', async () => {
    await renderJobs(fakeApi({ journey: async () => journey({ entries: [entry({ id: 'e-offer', kind: 'offer', interviewId: 'iv-2', startsAt: '2099-01-02T06:00:00Z', replyDueAt: '2099-01-01T12:00:00Z', canReply: true, interviewType: 'in_person' })] }) }));
    await fireEvent.press(await screen.findByTestId('jobs-open-offer-e-offer'));
    const sheet = await screen.findByTestId('offer-sheet');
    expect(sheet).toHaveTextContent(/New job offer.*Housekeeping.*JP Nagar.*Fri 2 Jan · 11:30 AM · walk-in/);
    expect(sheet).toHaveTextContent(/after you say Yes/);
  });

  it('filters: Offers shows only open offers; Results the finished steps', async () => {
    await renderJobs();
    await fireEvent.press(await screen.findByTestId('jobs-filter-offers'));
    expect(screen.getByTestId('jobs-entry-offer-e-offer')).toBeTruthy();
    expect(screen.queryByTestId('jobs-entry-interview_booked-e-booked')).toBeNull();
    await fireEvent.press(screen.getByTestId('jobs-filter-results'));
    expect(screen.getByTestId('jobs-entry-interview_missed-e-missed')).toBeTruthy();
    expect(screen.queryByTestId('jobs-entry-shared-e-shared')).toBeNull();
  });

  it('not selected is never a hit and says the 30 days continue', async () => {
    await renderJobs(fakeApi({ journey: async () => journey({ entries: [entry({ id: 'e-ns', kind: 'interview_done', result: 'not_selected', businessName: 'Annapoorna Hotel' })] }) }));
    expect(await screen.findByTestId('jobs-entry-interview_done-e-ns')).toHaveTextContent(/This is not a hit — your 30 days continue/);
  });

  it('21 Dec 2026: selected at less than the job offered shows what the job offered and that our team checks it', async () => {
    await renderJobs(fakeApi({ journey: async () => journey({ entries: [
      entry({ id: 'e-low', kind: 'interview_done', result: 'selected', businessName: 'Annapoorna Hotel', selectedSalaryPaise: 1_000_000, offeredSalaryPaise: 3_000_000 }),
      entry({ id: 'e-ok', kind: 'interview_done', result: 'selected', businessName: 'Reddy Mess', selectedSalaryPaise: 3_000_000 }),
    ] }) }));
    const low = await screen.findByTestId('jobs-entry-interview_done-e-low');
    expect(low).toHaveTextContent(/Salary ₹10,000/);
    expect(low).toHaveTextContent(/The job offered ₹30,000 a month\. Our team is checking the lower salary with the business\./);
    expect(screen.getByTestId('jobs-entry-interview_done-e-ok')).not.toHaveTextContent(/The job offered/);
  });

  it('a booked interview has Directions to its pin', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await renderJobs();
    await fireEvent.press(await screen.findByTestId('jobs-directions-e-booked'));
    expect(open).toHaveBeenCalledWith('https://www.google.com/maps/dir/?api=1&destination=12.9,77.6');
  });

  it('before the 30 days start: an empty state that points home', async () => {
    await renderJobs(fakeApi({ journey: async () => journey({ guarantee: null, entries: [], hits: [], counts: { shared: 0, offers: 0, interviews: 0, hits: 0, hitsMax: 3 } }) }));
    expect(await screen.findByTestId('jobs-empty')).toHaveTextContent(/starts after your payment and ID check/);
    expect(screen.getByTestId('jobs-hits-none')).toBeTruthy();
  });
});
