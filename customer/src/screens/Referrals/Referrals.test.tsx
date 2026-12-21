import { fireEvent, screen } from '@testing-library/react-native';
import { Linking } from 'react-native';
import { account, refProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import { referralTracks } from '@/test/v3bFixtures';
import Referrals, { filterMatch, stepsReached } from '.';
import { whatsappUrl } from '../partner/share';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

describe('My people (redesign, 7 Dec 2026)', () => {
  it('a tracker per person, the reward once joined, a reminder only for someone who has not paid, and filters', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    const api = fakeApi({ referrals: jest.fn(async () => referralTracks()) });
    await renderWithApp(<Referrals />, { api, account: account({ profiles: [refProfile] }), activeProfileId: 'p-ref' });
    expect(await screen.findByTestId('ref-row-r-1')).toHaveTextContent(/Suma/);
    expect(screen.getByTestId('ref-row-r-1')).toHaveTextContent(/Joined · ₹150 paid/);
    expect(screen.getByTestId('ref-row-r-1')).toHaveTextContent(/Signed up.*Paid.*Interview.*Joined/);
    expect(screen.getByTestId('ref-row-r-2')).toHaveTextContent(/Not paid yet/);
    expect(screen.getByTestId('ref-row-r-3')).toHaveTextContent(/Kiran/);
    expect(screen.getByTestId('ref-row-r-3')).toHaveTextContent(/Lead you sent/);
    expect(screen.getByTestId('ref-row-r-4')).toHaveTextContent(/Did not join/);

    expect(screen.queryByTestId('ref-remind-r-1')).toBeNull();
    await fireEvent.press(screen.getByTestId('ref-remind-r-2'));
    expect(open).toHaveBeenCalledWith(expect.stringMatching(/^https:\/\/wa\.me\/\?text=Hi%20Mohan/));
    // No phone number anywhere in the message: the partner picks the person in WhatsApp.
    expect(decodeURIComponent(open.mock.calls[0][0])).not.toMatch(/\d{10}/);

    await fireEvent.press(screen.getByTestId('referrals-filter-joined'));
    expect(screen.queryByTestId('ref-row-r-2')).toBeNull();
    expect(screen.getByTestId('ref-row-r-1')).toBeTruthy();
    open.mockRestore();
  });

  it('a joined person whose payout the bank refused shows the amount as failed, never nothing (21 Dec 2026)', async () => {
    const [joined] = referralTracks();
    const api = fakeApi({ referrals: jest.fn(async () => [{ ...joined, earning: { amountPaise: 15_000, status: 'failed' as const, paidAt: null, referenceLast4: null } }]) });
    await renderWithApp(<Referrals />, { api, account: account({ profiles: [refProfile] }), activeProfileId: 'p-ref' });
    expect(await screen.findByTestId('ref-row-r-1')).toHaveTextContent(/Joined · ₹150 payment failed/);
  });

  it('filters, steps reached and the WhatsApp link are plain', () => {
    const [joined, registered, lead, notJoined] = referralTracks();
    expect(referralTracks().filter((r) => filterMatch(r, 'nudge')).map((r) => r.id)).toEqual(['r-2']);
    expect(referralTracks().filter((r) => filterMatch(r, 'progress')).map((r) => r.id)).toEqual(['r-3']);
    expect(filterMatch(joined, 'joined')).toBe(true);
    expect([joined, registered, lead, notJoined].map(stepsReached)).toEqual([4, 1, 0, 3]);
    expect(whatsappUrl('a b')).toBe('https://wa.me/?text=a%20b');
  });

  it('nobody yet', async () => {
    const api = fakeApi({ referrals: jest.fn(async () => []) });
    await renderWithApp(<Referrals />, { api, account: account({ profiles: [refProfile] }), activeProfileId: 'p-ref' });
    expect(await screen.findByText('No one yet. Share your link to start.')).toBeTruthy();
  });
});
