import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { account, bizProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import { teamMembers } from '@/test/v3bFixtures';
import Team from '.';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

describe('Team (v3, 6 Dec 2026)', () => {
  it('the owner removes a manager after confirming; never himself', async () => {
    const api = fakeApi({
      team: jest.fn().mockResolvedValueOnce(teamMembers()).mockResolvedValue(teamMembers().filter((m) => m.isMe)),
      removeTeamMember: jest.fn(async () => undefined),
    });
    await renderWithApp(<Team />, { api, account: account({ profiles: [bizProfile] }), activeProfileId: 'p-biz' });
    expect(await screen.findByTestId('team-row-p-biz')).toHaveTextContent(/Murugan \(You\)/);
    expect(screen.queryByTestId('team-remove-p-biz')).toBeNull();
    expect(screen.getByTestId('team-row-p-m2')).toHaveTextContent(/Manager/);
    await fireEvent.press(screen.getByTestId('team-remove-p-m2'));
    expect(screen.getByTestId('team-confirm')).toHaveTextContent(/Prakash can no longer see or change your business/);
    await fireEvent.press(screen.getByTestId('team-remove-confirm'));
    await waitFor(() => expect(api.removeTeamMember).toHaveBeenCalledWith('p-biz', 'p-m2'));
    expect(await screen.findByTestId('team-notice')).toHaveTextContent(/Prakash was removed/);
  });

  it('a manager sees the team but cannot remove anyone', async () => {
    const api = fakeApi({ team: jest.fn(async () => teamMembers().map((m) => ({ ...m, isMe: m.profileId === 'p-m2' }))) });
    await renderWithApp(<Team />, { api, account: account({ profiles: [{ ...bizProfile, businessRole: 'manager' }] }), activeProfileId: 'p-biz' });
    expect(await screen.findByTestId('team-owner-only')).toBeTruthy();
    expect(screen.queryByTestId('team-remove-p-biz')).toBeNull();
  });
});
