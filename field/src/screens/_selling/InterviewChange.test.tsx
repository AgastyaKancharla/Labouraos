import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { todayKeyIst } from '@/components/form';
import { kiran, renderWithApp } from '@/test/render';
import { interview, routeTable, settings } from '@/test/selling-fixtures';
import BookedScreen from '../FA15h-Booked';
import InterviewDayScreen from '../FA16-InterviewDay';
import { changeTimeRange } from './InterviewChange';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

const options = (over: Record<string, unknown> = {}) => ({
  interviewId: 'iv-20', code: 'IV-00020', canChange: true, blockedReason: null, rescheduleCount: 0, agentLimit: 2, needsSenior: false,
  types: ['walk_in', 'at_shop', 'laboura_office'], askedBy: ['business_owner', 'job_seeker', 'laboura'],
  cancelReasons: ['business_filled_elsewhere', 'business_closed_or_unavailable', 'vacancy_changed', 'booked_by_mistake', 'job_seeker_does_not_want'],
  walkInStart: '10:30', walkInEnd: '18:00', callingHoursStart: '09:00', callingHoursEnd: '21:00',
  currentType: 'at_shop', slotStartsAt: '2026-11-12T05:30:00Z', slotEndsAt: '2026-11-12T06:30:00Z', needsNewTime: false,
  ...over,
});
const future = () => new Date(Date.now() + 3 * 24 * 3600_000).toISOString();

describe('Laboura Field: change the time or cancel an interview (4 Dec 2026)', () => {
  it('in-person times start 10:30 AM–5:00 PM; phone times inside the calling hours', () => {
    const o = options();
    expect(changeTimeRange('at_shop', o)).toEqual({ from: '10:30', to: '17:00' });
    expect(changeTimeRange('walk_in', o)).toEqual({ from: '10:30', to: '17:00' });
    expect(changeTimeRange('phone', o)).toEqual({ from: '09:00', to: '20:30' });
  });

  it('FA15h: Change time sends the new time, who asked and why; says to call the owner; opens the new interview', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ id: 'iv-20' });
    const { route, calls } = routeTable({
      '/screens/field-selling/interviews/iv-20': interview({ id: 'iv-20', status: 'confirmed', interviewType: 'at_shop', slotStartsAt: future(), slotEndsAt: future(), canChange: true, rescheduleCount: 0 }),
      '/screens/field-selling/settings': settings,
      '/interviews/iv-20/change-options': options(),
      'POST /interviews/iv-20/reschedule': {
        interview: { id: 'iv-21', code: 'IV-00021', status: 'offered', slotStartsAt: future(), slotEndsAt: future(), interviewType: 'walk_in', replyDueAt: future(), rescheduleCount: 1 },
        rescheduledFrom: { id: 'iv-20', code: 'IV-00020', status: 'rescheduled' },
        messageSent: true, callOwner: true, hit: false,
      },
    });
    await renderWithApp(<BookedScreen />, { signedInAs: kiran, route });
    await fireEvent.press(await screen.findByTestId('ivc-change'));
    await fireEvent.press(await screen.findByTestId('ivc-type'));
    await fireEvent.press(screen.getByTestId('ivc-type-option-walk_in'));
    await fireEvent.press(screen.getByTestId('ivc-date'));
    await fireEvent.press(screen.getByTestId(`ivc-date-day-${todayKeyIst()}`));
    expect(screen.getByTestId('ivc-change-save')).toBeDisabled(); // who asked and why are still missing
    await fireEvent.press(screen.getByTestId('ivc-asked-job_seeker'));
    await fireEvent.changeText(screen.getByTestId('ivc-reason'), 'He has an exam that morning');
    await fireEvent.press(screen.getByTestId('ivc-change-save'));
    await waitFor(() => expect(calls).toContainEqual({
      method: 'POST', path: '/interviews/iv-20/reschedule',
      body: { date: todayKeyIst(), type: 'walk_in', askedBy: 'job_seeker', reason: 'He has an exam that morning' },
    }));
    expect(await screen.findByTestId('ivc-done')).toHaveTextContent('New time sent. He has to accept it. Call the owner and tell him.');
    await fireEvent.press(screen.getByTestId('ivc-open-new'));
    expect(router.replace).toHaveBeenCalledWith('/businesses/interview/iv-21/booked');
  });

  it('after 2 changes an agent is told a Team Lead, Manager or the CEO must change it (no form)', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ id: 'iv-20' });
    const { route } = routeTable({
      '/screens/field-selling/interviews/iv-20': interview({ id: 'iv-20', status: 'offered', slotStartsAt: future(), slotEndsAt: future(), canChange: true, rescheduleCount: 2 }),
      '/screens/field-selling/settings': settings,
      '/interviews/iv-20/change-options': options({ rescheduleCount: 2, needsSenior: true }),
    });
    await renderWithApp(<BookedScreen />, { signedInAs: kiran, route });
    await fireEvent.press(await screen.findByTestId('ivc-change'));
    expect(await screen.findByTestId('ivc-limit')).toHaveTextContent(
      "This interview's time has already been changed 2 times. Another change needs a Team Lead, Manager or the CEO.",
    );
    expect(screen.queryByTestId('ivc-change-save')).toBeNull();
  });

  it('FA16: Cancel with a reason; "doesn\'t want it" warns that it is a hit before it is recorded', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ id: 'iv-20' });
    const { route, calls } = routeTable({
      '/screens/field-selling/interviews/iv-20': interview({ id: 'iv-20', status: 'confirmed', interviewType: 'at_shop', slotStartsAt: future(), slotEndsAt: future(), canChange: true }),
      '/screens/field-selling/settings': settings,
      '/interviews/iv-20/change-options': options(),
      'POST /interviews/iv-20/cancel': { id: 'iv-20', code: 'IV-00020', status: 'cancelled', cancelReason: 'booked_by_mistake', hit: false, callJobSeeker: true, callOwner: false },
    });
    await renderWithApp(<InterviewDayScreen />, { signedInAs: kiran, route });
    await fireEvent.press(await screen.findByTestId('ivc-cancel'));
    await fireEvent.press(await screen.findByTestId('ivc-reason-job_seeker_does_not_want'));
    expect(screen.getByTestId('ivc-decline-warning')).toHaveTextContent(/which is a hit/);
    expect(screen.getByTestId('ivc-cancel-save')).toHaveTextContent('Record his no');
    await fireEvent.press(screen.getByTestId('ivc-reason-booked_by_mistake'));
    expect(screen.getByTestId('ivc-no-hit')).toHaveTextContent(/No message goes to the job seeker for this reason/);
    await fireEvent.press(screen.getByTestId('ivc-cancel-save'));
    await waitFor(() => expect(calls).toContainEqual({ method: 'POST', path: '/interviews/iv-20/cancel', body: { reason: 'booked_by_mistake' } }));
    expect(await screen.findByTestId('ivc-done')).toHaveTextContent('Interview cancelled. No hit. No message went to the job seeker: call him and tell him.');
  });

  it('a moved interview says so and opens the new time; a cancelled one says why; no buttons on either', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ id: 'iv-20' });
    const { route } = routeTable({
      '/screens/field-selling/interviews/iv-20': interview({ id: 'iv-20', status: 'rescheduled', canChange: false, rescheduledTo: { id: 'iv-21', slotStartsAt: '2026-11-12T05:30:00Z' } }),
      '/screens/field-selling/settings': settings,
    });
    await renderWithApp(<BookedScreen />, { signedInAs: kiran, route });
    expect(await screen.findByTestId('ivc-moved')).toHaveTextContent(/moved to Thu 12 Nov 11:00 AM/);
    expect(screen.queryByTestId('booked')).toBeNull();
    expect(screen.queryByTestId('ivc-change')).toBeNull();
    await fireEvent.press(screen.getByTestId('ivc-open-new'));
    expect(router.replace).toHaveBeenCalledWith('/businesses/interview/iv-21/booked');
  });

  it('a cancelled interview names the reason', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ id: 'iv-22' });
    const { route } = routeTable({
      '/screens/field-selling/interviews/iv-22': interview({ id: 'iv-22', status: 'cancelled', canChange: false, cancelReason: 'vacancy_changed' }),
      '/screens/field-selling/settings': settings,
    });
    await renderWithApp(<BookedScreen />, { signedInAs: kiran, route });
    expect(await screen.findByTestId('ivc-cancelled')).toHaveTextContent('This interview is cancelled: Vacancy changed.');
    expect(screen.queryByTestId('ivc-cancel')).toBeNull();
  });

  it('a yes after the interview time asks the agent for a new time and offers Change time', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ id: 'iv-23' });
    const past = new Date(Date.now() - 3600_000).toISOString();
    const { route } = routeTable({
      '/screens/field-selling/interviews/iv-23': interview({ id: 'iv-23', status: 'offered', slotStartsAt: past, slotEndsAt: past, canChange: true, needsNewTime: true }),
      '/screens/field-selling/settings': settings,
    });
    await renderWithApp(<InterviewDayScreen />, { signedInAs: kiran, route });
    expect(await screen.findByTestId('ivc-needs-new-time')).toHaveTextContent(/said yes after the interview time had passed/);
    expect(screen.getByTestId('ivc-change')).toBeTruthy();
    expect(screen.queryByTestId('came-arrived')).toBeNull();
  });
});
