import { fireEvent, screen } from '@testing-library/react-native';
import { Linking } from 'react-native';
import { account, refProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import { referralTracks } from '@/test/v3bFixtures';
import Referrals, { inFilter, remindUrl } from '.';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

describe('My referrals (v3, 6 Dec 2026)', () => {
  it('a tracker per person, what happens next, the ₹150 once joined, and filters', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    const api = fakeApi({ referrals: jest.fn(async () => referralTracks()) });
    await renderWithApp(<Referrals />, { api, account: account({ profiles: [refProfile] }), activeProfileId: 'p-ref' });
    expect(await screen.findByTestId('ref-track-r-1')).toHaveTextContent(/Suma/);
    expect(screen.getByTestId('ref-track-earning-r-1')).toHaveTextContent(/₹150 paid/);
    expect(screen.getByTestId('ref-track-r-2')).toHaveTextContent(/Next: he pays ₹499 to start/);
    expect(screen.getByTestId('ref-track-r-3')).toHaveTextContent(/Kiran · Lead/);
    expect(screen.getByTestId('ref-track-r-4')).toHaveTextContent(/Not joined/);

    // Only people still on the way get a reminder; the text carries no Laboura number.
    expect(screen.queryByTestId('ref-track-remind-r-1')).toBeNull();
    await fireEvent.press(screen.getByTestId('ref-track-remind-r-2'));
    expect(open).toHaveBeenCalledWith(expect.stringMatching(/^https:\/\/wa\.me\/\?text=Hi%20Mohan/));
    expect(decodeURIComponent(open.mock.calls[0][0])).not.toMatch(/\d{10}/);

    await fireEvent.press(screen.getByTestId('referrals-filter-joined'));
    expect(screen.queryByTestId('ref-track-r-2')).toBeNull();
    expect(screen.getByTestId('ref-track-r-1')).toBeTruthy();
    open.mockRestore();
  });

  it('filters and the WhatsApp link are plain', () => {
    const [joined, registered, lead, notJoined] = referralTracks();
    expect([joined, registered, lead, notJoined].filter((r) => inFilter(r, 'progress')).map((r) => r.id)).toEqual(['r-2', 'r-3']);
    expect(inFilter(notJoined, 'not_joined')).toBe(true);
    expect(remindUrl('a b')).toBe('https://wa.me/?text=a%20b');
  });

  it('nobody yet', async () => {
    const api = fakeApi({ referrals: jest.fn(async () => []) });
    await renderWithApp(<Referrals />, { api, account: account({ profiles: [refProfile] }), activeProfileId: 'p-ref' });
    expect(await screen.findByText('Nobody yet. Share your link to start earning.')).toBeTruthy();
  });
});
