import { fireEvent, screen } from '@testing-library/react-native';
import { searchParams } from '@/test/expo-router-mock';
import { account, bizProfile, jsProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import { V2Provider } from '../store';
import LiveQ3InterviewIssues from './LiveQ3InterviewIssues';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));
const mockOpen = jest.fn();
jest.mock('@/screens/shared/useSupport', () => ({ ...jest.requireActual('@/screens/shared/useSupport'), openUrl: (url: string) => mockOpen(url) }));

beforeEach(() => jest.clearAllMocks());
afterEach(() => {
  searchParams.current = {};
});

describe('interview day problems, connected (LiveQ3InterviewIssues)', () => {
  it.each([['job_seeker', jsProfile, 'I feel unsafe here', /job seeker feels unsafe/], ['business', bizProfile, 'The person did not come', /the person did not come/]] as const)('%s: tells the team what happened', async (side, profile, words, note) => {
    searchParams.current = { for: side };
    const api = fakeApi({ requestCallback: async () => ({}) as never });
    await renderWithApp(<V2Provider><LiveQ3InterviewIssues /></V2Provider>, { api, account: account({ profiles: [profile] }) });
    expect(await screen.findByTestId('q3-send')).toBeDisabled();
    await fireEvent.press(screen.getByText(words));
    await fireEvent.press(screen.getByTestId('q3-send'));
    expect(await screen.findByTestId('q3-sent')).toHaveTextContent(/will call you back/);
    expect(api.requestCallback.mock.calls[0]?.[0]).toMatchObject({ topic: 'interview', note: expect.stringMatching(note) });
    await fireEvent.press(screen.getByTestId('q3-call-112'));
    expect(mockOpen).toHaveBeenCalledWith('tel:112');
  });

  it('names the time of the interview it was opened from, and promises no minutes or location', async () => {
    searchParams.current = { for: 'job_seeker', at: '2099-01-03T05:30:00Z' };
    await renderWithApp(<V2Provider><LiveQ3InterviewIssues /></V2Provider>, { api: fakeApi(), account: account({ profiles: [jsProfile] }) });
    expect(await screen.findByText('Sat 3 Jan, 11:00 AM')).toBeTruthy();
    expect(screen.queryByText(/minutes|location/i)).toBeNull();
  });
});
