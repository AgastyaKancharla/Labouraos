import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { ApiError } from '@/api/errors';
import { PIN_PROOF, type MyPermission } from '@/api/types';
import { account, jsProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import { MyPermissions } from './MyPermissions';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

const jobs = (given: boolean): MyPermission => ({ purpose: 'job_matching', title: '1. Find jobs for me', description: 'Laboura may use my details to find jobs that suit me.', withdrawal: 'Laboura stops matching you. After paying, this ends your refund.', required: true, given, givenAt: null });
const show = (api: ReturnType<typeof fakeApi>) => renderWithApp(<MyPermissions profileId="p1" />, { api, account: account({ profiles: [jsProfile] }) });

it('says what taking a permission back means, asks the PIN, and shows it off afterwards', async () => {
  const setPermission = jest.fn(async () => [jobs(false)]);
  await show(fakeApi({ myPermissions: async () => [jobs(true)], setPermission }));
  await fireEvent(await screen.findByRole('switch'), 'valueChange', false);
  expect(screen.getByText('Laboura stops matching you. After paying, this ends your refund.')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('mp-save'));
  expect(setPermission).not.toHaveBeenCalled(); // no PIN yet
  await fireEvent.changeText(screen.getByTestId('mp-pin'), '4821');
  await fireEvent.press(screen.getByTestId('mp-save'));
  await waitFor(() => expect(setPermission).toHaveBeenCalledWith('p1', 'job_matching', false, { requestId: PIN_PROOF, code: '4821' }));
  expect(await screen.findByText('Laboura cannot find you a job while one of the first five is off.')).toBeTruthy();
});

it('a wrong PIN keeps the permission as it was and says so', async () => {
  await show(fakeApi({ myPermissions: async () => [jobs(true)], setPermission: async () => { throw new ApiError({ status: 401, messages: ['Wrong PIN'], body: { code: 'PIN_WRONG' } }); } }));
  await fireEvent(await screen.findByRole('switch'), 'valueChange', false);
  await fireEvent.changeText(screen.getByTestId('mp-pin'), '1111');
  await fireEvent.press(screen.getByTestId('mp-save'));
  expect(await screen.findByTestId('mp-problem')).toBeTruthy();
});
