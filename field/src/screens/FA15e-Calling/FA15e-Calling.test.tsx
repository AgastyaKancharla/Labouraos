import { Linking } from 'react-native';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { kiran, renderWithApp } from '@/test/render';
import { candidate, routeTable } from '@/test/selling-fixtures';
import CallingScreen from '.';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));
beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  (useLocalSearchParams as jest.Mock).mockReturnValue({ vacancyId: 'vac-1', jobSeekerId: 'js-1' });
});

const api = () =>
  routeTable({
    '/screens/field-selling/candidates/js-1?vacancyId=vac-1': candidate,
    'POST /field-selling/dialpad-calls': { dialpadCallId: 'dp-1', phone: '+919900011122', firstName: 'Manjunath' },
    'POST /field-selling/dialpad-calls/dp-1/result': { dialpadCallId: 'dp-1', madeCall: true, outcome: 'interested' },
  });

describe('FA15e Calling the job seeker from the phone dial pad', () => {
  it('asks the owner first, then Call opens the dial pad with the number', async () => {
    const { route, calls } = api();
    await renderWithApp(<CallingScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('ask-owner'));
    expect(screen.getByTestId('script')).toHaveTextContent(/Namaskara Manjunath, this is Kiran from Laboura\. We found a cook job for you near BTM Layout: day shift, ₹16,000–20,000 a month/);
    expect(screen.queryByTestId('made-yes')).toBeNull();
    await fireEvent.press(screen.getByTestId('place-call'));
    await waitFor(() => expect(Linking.openURL).toHaveBeenCalledWith('tel:+919900011122'));
    expect(calls).toContainEqual({ method: 'POST', path: '/field-selling/dialpad-calls', body: { vacancyId: 'vac-1', jobSeekerId: 'js-1' } });
    await waitFor(() => screen.getByTestId('made-yes'));
  });

  it('Yes → how it went + a note; interested saves and goes to booking the interview', async () => {
    const { route, calls } = api();
    await renderWithApp(<CallingScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('place-call'));
    await fireEvent.press(screen.getByTestId('place-call'));
    await waitFor(() => screen.getByTestId('made-yes'));
    await fireEvent.press(screen.getByTestId('made-yes'));
    expect(screen.getByTestId('save-result')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('outcome-interested'));
    await fireEvent.changeText(screen.getByTestId('note'), 'Can come at 11');
    await fireEvent.press(screen.getByTestId('save-result'));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/businesses/book?vacancyId=vac-1&jobSeekerId=js-1'));
    expect(calls).toContainEqual({
      method: 'POST', path: '/field-selling/dialpad-calls/dp-1/result',
      body: { madeCall: true, outcome: 'interested', note: 'Can come at 11' },
    });
  });

  it('not interested saves and goes back to the next candidate (never a hit)', async () => {
    const { route, calls } = api();
    await renderWithApp(<CallingScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('place-call'));
    await fireEvent.press(screen.getByTestId('place-call'));
    await waitFor(() => screen.getByTestId('made-yes'));
    await fireEvent.press(screen.getByTestId('made-yes'));
    await fireEvent.press(screen.getByTestId('outcome-not_interested'));
    await fireEvent.press(screen.getByTestId('save-result'));
    await waitFor(() => expect(router.back).toHaveBeenCalled());
    expect(calls).toContainEqual({
      method: 'POST', path: '/field-selling/dialpad-calls/dp-1/result',
      body: { madeCall: true, outcome: 'not_interested', note: undefined },
    });
  });

  it('No, I did not call → saves that and lets him call again', async () => {
    const { route, calls } = api();
    await renderWithApp(<CallingScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('place-call'));
    await fireEvent.press(screen.getByTestId('place-call'));
    await waitFor(() => screen.getByTestId('made-no'));
    await fireEvent.press(screen.getByTestId('made-no'));
    expect(screen.queryByTestId('outcome-interested')).toBeNull();
    await fireEvent.press(screen.getByTestId('save-result'));
    await waitFor(() => expect(screen.queryByTestId('made-no')).toBeNull());
    expect(calls).toContainEqual({
      method: 'POST', path: '/field-selling/dialpad-calls/dp-1/result',
      body: { madeCall: false, outcome: undefined, note: undefined },
    });
    expect(router.back).not.toHaveBeenCalled();
    expect(screen.getByTestId('place-call')).toBeTruthy();
  });

  it('owner busy → book an interview for later', async () => {
    const { route } = api();
    await renderWithApp(<CallingScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('owner-busy'));
    await fireEvent.press(screen.getByTestId('owner-busy'));
    expect(router.push).toHaveBeenCalledWith('/businesses/book?vacancyId=vac-1&jobSeekerId=js-1');
  });

  // Field QA pass, 14 Dec 2026: opened with no vacancy/candidate in the link, this used to spin
  // on "Loading…" forever (the query stayed disabled, so it never left isPending).
  it('with no vacancy or candidate in the link, says so at once instead of spinning forever', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({});
    const { route } = routeTable({});
    await renderWithApp(<CallingScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('missing-context'));
    expect(screen.queryByTestId('ask-owner')).toBeNull();
    await fireEvent.press(screen.getByTestId('missing-context-back'));
    expect(router.replace).toHaveBeenCalledWith('/businesses');
  });
});
