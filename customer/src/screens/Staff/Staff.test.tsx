import { fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { account, bizProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import { staffMembers } from '@/test/v3bFixtures';
import Staff from '.';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

describe('My staff (v3, 6 Dec 2026)', () => {
  beforeEach(() => jest.clearAllMocks());

  it('shows everyone hired with the guarantee bar and replacements left; "A worker left" opens the report', async () => {
    const api = fakeApi({ staff: jest.fn(async () => staffMembers()) });
    await renderWithApp(<Staff />, { api, account: account({ profiles: [bizProfile] }), activeProfileId: 'p-biz' });
    expect(await screen.findByTestId('staff-row-pl-1')).toHaveTextContent(/Ravi/);
    expect(screen.getByTestId('staff-row-pl-1')).toHaveTextContent(/Housekeeping · Joined/);
    expect(screen.getByTestId('staff-row-pl-1')).toHaveTextContent(/₹18,000/);
    expect(screen.getByTestId('staff-guarantee-pl-1')).toHaveTextContent(/Day 18 of 60/);
    expect(screen.getByTestId('staff-guarantee-pl-1')).toHaveTextContent(/2 free replacements left/);
    expect(screen.getByTestId('staff-starter-pl-2')).toHaveTextContent(/No replacement on the ₹499 first hire|no free replacement/);
    await fireEvent.press(screen.getByTestId('staff-left-pl-1'));
    expect(router.push).toHaveBeenCalledWith('/workers');
    // The owner's Team (who else uses the app for this business) opens from here too.
    await fireEvent.press(screen.getByTestId('staff-team-open'));
    expect(router.push).toHaveBeenCalledWith('/team');
  });

  it('nobody hired yet, and no report button when none can be reported', async () => {
    const api = fakeApi({ staff: jest.fn(async () => []) });
    await renderWithApp(<Staff />, { api, account: account({ profiles: [bizProfile] }), activeProfileId: 'p-biz' });
    expect(await screen.findByText('No staff hired yet. Once someone joins, they show here.')).toBeTruthy();
    expect(screen.queryByTestId('staff-worker-left')).toBeNull();
  });
});
