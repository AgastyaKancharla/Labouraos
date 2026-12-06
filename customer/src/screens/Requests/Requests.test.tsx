import { screen } from '@testing-library/react-native';
import { account, jsProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import Requests from '.';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

describe('My requests (app v3)', () => {
  it('lists my call-back requests with their status', async () => {
    const api = fakeApi({
      callbackRequests: async () => [
        { id: 'cb-2', topic: 'profile_change', status: 'assigned', preferredFrom: '10:00', preferredTo: '12:00', createdAt: '2026-12-06T05:00:00Z', doneAt: null },
        { id: 'cb-1', topic: 'payment', status: 'done', preferredFrom: null, preferredTo: null, createdAt: '2026-12-01T05:00:00Z', doneAt: '2026-12-01T09:00:00Z' },
      ],
    });
    await renderWithApp(<Requests />, { api, account: account({ profiles: [jsProfile] }), activeProfileId: jsProfile.id });
    expect(await screen.findByTestId('requests-cb-2')).toHaveTextContent(/Change my details.*Agent will call/);
    expect(screen.getByTestId('requests-cb-1')).toHaveTextContent(/Done/);
  });

  it('empty: says none yet', async () => {
    await renderWithApp(<Requests />, { api: fakeApi({ callbackRequests: async () => [] }), account: account({ profiles: [jsProfile] }), activeProfileId: jsProfile.id });
    expect(await screen.findByText('You have not asked for a call yet.')).toBeTruthy();
  });
});
