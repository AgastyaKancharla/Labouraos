import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { Linking } from 'react-native';
import type { Journey, JourneyEntry } from '@/api/types';
import { account, jsProfile } from '@/test/fixtures';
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
  await renderWithApp(<Jobs />, { api, account: account({ profiles: [jsProfile] }), activeProfileId: jsProfile.id });
  return api;
}

describe('My jobs (app v3)', () => {
  it('shows the counts, every step newest first, and the hits with "Ask us"', async () => {
    await renderJobs();
    expect(await screen.findByTestId('jobs-counts')).toHaveTextContent(/Day 12 of 30/);
    expect(screen.getByTestId('jobs-count-hits')).toHaveTextContent(/1\/3/);
    expect(screen.getByTestId('jobs-entry-offer-e-offer')).toHaveTextContent(/Interview offer: Housekeeping in JP Nagar/);
    expect(screen.getByTestId('jobs-entry-interview_booked-e-booked')).toHaveTextContent(/Sri Sai Tea Stall/);
    expect(screen.getByTestId('jobs-entry-interview_missed-e-missed')).toHaveTextContent(/counted as a hit/);
    expect(screen.getByTestId('jobs-hit-h-1')).toHaveTextContent(/Did not go to an interview/);
    await fireEvent.press(screen.getByTestId('jobs-hit-wrong'));
    expect(router.push).toHaveBeenCalledWith('/help?topic=interview');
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

  it('No warns about the hit first, asks why, then sends with confirmHit', async () => {
    const api = await renderJobs(fakeApi({ journey: async () => journey(), replyToOffer: async () => journey({ entries: [] }) }));
    await fireEvent.press(await screen.findByTestId('jobs-no-e-offer'));
    expect(screen.getByTestId('jobs-hit-warning')).toHaveTextContent(/hit 2 of 3/);
    expect(screen.getByTestId('jobs-no-confirm')).toBeDisabled();
    expect(api.replyToOffer).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('jobs-decline-reason-distance'));
    await fireEvent.press(screen.getByTestId('jobs-no-confirm'));
    await waitFor(() => expect(api.replyToOffer).toHaveBeenCalledWith('p-js', 'iv-2', { answer: 'no', reason: 'It is too far', confirmHit: true }));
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
