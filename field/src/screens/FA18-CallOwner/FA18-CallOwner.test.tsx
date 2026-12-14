import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { kiran, renderWithApp } from '@/test/render';
import { business, recordingQueue, routeTable } from '@/test/selling-fixtures';
import CallOwnerScreen, { istIso } from '.';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));
beforeEach(() => {
  jest.clearAllMocks();
  (useLocalSearchParams as jest.Mock).mockReturnValue({ businessId: 'biz-1' });
});

describe('FA18 Call the owner', () => {
  it('places a masked call and records a complaint for the Team Lead (saved on the phone if the signal drops)', async () => {
    const { route, calls } = routeTable({ '/screens/field-selling/businesses/biz-1': business, 'POST /calls': { callRecordId: 'call-5' }, '/calls/call-5': { id: 'call-5', answered: true, providerStatus: 'in-progress' } });
    const { queue, sent } = recordingQueue({ callRecordId: 'call-5' });
    await renderWithApp(<CallOwnerScreen />, { signedInAs: kiran, route, queue });
    await waitFor(() => screen.getByTestId('call-owner'));
    await fireEvent.press(screen.getByTestId('call-owner'));
    await waitFor(() => screen.getByTestId('on-call'));
    expect(calls).toContainEqual({ method: 'POST', path: '/calls', body: { subjectType: 'business', subjectId: 'biz-1', purpose: 'check_in' } });
    await fireEvent.press(screen.getByTestId('outcome-complaint'));
    expect(screen.getByTestId('save')).toBeDisabled();
    await fireEvent.changeText(screen.getByTestId('note'), 'Worker late every day');
    await fireEvent.press(screen.getByTestId('save'));
    await waitFor(() => screen.getByTestId('saved'));
    expect(sent[0].request).toMatchObject({ path: '/field-selling/owner-calls/call-5/outcome', json: { outcome: 'complaint', note: 'Worker late every day' } });
  });

  it('needs more staff → save & add a vacancy', async () => {
    const { route } = routeTable({ '/screens/field-selling/businesses/biz-1': business, 'POST /calls': { callRecordId: 'call-6' }, '/calls/call-6': { id: 'call-6', answered: true, providerStatus: 'in-progress' } });
    await renderWithApp(<CallOwnerScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('call-owner'));
    await fireEvent.press(screen.getByTestId('call-owner'));
    await waitFor(() => screen.getByTestId('outcome-needs_staff'));
    await fireEvent.press(screen.getByTestId('outcome-needs_staff'));
    await fireEvent.press(screen.getByTestId('save-add'));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/businesses/vacancy/new?businessId=biz-1'));
  });

  it('29 Nov: until the owner picks up, the answer cannot be saved; on the test server "Pretend they answered" unlocks it', async () => {
    let answered = false;
    const { route, calls } = routeTable({
      '/screens/field-selling/businesses/biz-1': business,
      'POST /calls': { callRecordId: 'call-7' },
      '/calls/call-7': () => ({ status: 200, body: { id: 'call-7', answered, providerStatus: answered ? 'in-progress' : 'ringing', endedAt: null, testMode: true } }),
      'POST /calls/call-7/test-mode': () => {
        answered = true;
        return { status: 201, body: { id: 'call-7' } };
      },
    });
    await renderWithApp(<CallOwnerScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('call-owner'));
    await fireEvent.press(screen.getByTestId('call-owner'));
    await waitFor(() => screen.getByTestId('wait-answer'));
    await fireEvent.press(screen.getByTestId('outcome-happy'));
    expect(screen.getByTestId('save')).toBeDisabled();
    await waitFor(() => screen.getByTestId('call-test-answered'));
    await fireEvent.press(screen.getByTestId('call-test-answered'));
    await waitFor(() => expect(screen.getByTestId('save')).not.toBeDisabled());
    expect(screen.queryByTestId('wait-answer')).toBeNull();
    expect(calls).toContainEqual({ method: 'POST', path: '/calls/call-7/test-mode', body: { outcome: 'answered' } });
  });

  it('30 Nov: once the call ends, the header says "Call over" with its length instead of counting on', async () => {
    const { route } = routeTable({
      '/screens/field-selling/businesses/biz-1': business,
      'POST /calls': { callRecordId: 'call-8' },
      '/calls/call-8': { id: 'call-8', answered: true, providerStatus: 'completed', endedAt: '2026-11-30T07:02:08Z', durationSec: 21 },
    });
    await renderWithApp(<CallOwnerScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('call-owner'));
    await fireEvent.press(screen.getByTestId('call-owner'));
    await waitFor(() => expect(screen.getByTestId('call-title')).toHaveTextContent('Call over · 0:21 · recorded'));
  });

  it('turns an IST date and time into an instant', () => {
    expect(istIso('2026-11-16', '11:00')).toBe('2026-11-16T05:30:00.000Z');
  });

  // Field QA pass, 14 Dec 2026: opened with no businessId in the link, this used to spin on
  // "Loading…" forever (the query stayed disabled, so it never left isPending).
  it('with no business in the link, says so at once instead of spinning forever', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({});
    const { route } = routeTable({});
    await renderWithApp(<CallOwnerScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('missing-context'));
    expect(screen.queryByTestId('call-owner')).toBeNull();
    await fireEvent.press(screen.getByTestId('missing-context-back'));
    expect(router.replace).toHaveBeenCalledWith('/businesses');
  });
});
