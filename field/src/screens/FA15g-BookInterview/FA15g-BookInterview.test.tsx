import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { addDays, formatDateKey, todayKeyIst } from '@/components/form';
import { kiran, renderWithApp } from '@/test/render';
import { routeTable, settings } from '@/test/selling-fixtures';
import BookInterviewScreen from '.';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));
beforeEach(() => jest.clearAllMocks());
afterEach(() => jest.restoreAllMocks());

/** 3 Dec: today's time list starts after the time now, so the tests fix "now" at a time of today (IST). */
function nowTodayAt(utcClock: string): number {
  const today = todayKeyIst();
  const at = Date.parse(`${today}T${utcClock}:00.000Z`);
  jest.spyOn(Date, 'now').mockReturnValue(at);
  return at;
}

const ctx = { vacancyId: 'vac-1', trade: 'Cook', businessName: 'Annapoorna Mess', candidateFirstName: 'Manjunath', attendanceRequired: true, walkInStart: '10:30', walkInEnd: '18:00', threeWayCalls: true };

describe('FA15g Book interview', () => {
  it('books with a picked date and time; "I will attend" is ticked and locked for a first interview', async () => {
    nowTodayAt('03:00'); // 8:30 AM IST
    (useLocalSearchParams as jest.Mock).mockReturnValue({ vacancyId: 'vac-1', jobSeekerId: 'js-1' });
    const { route, calls } = routeTable({
      '/screens/field-selling/vacancies/vac-1/booking?jobSeekerId=js-1': ctx,
      '/screens/field-selling/settings': settings,
      'POST /field-selling/interviews': { interviewId: 'iv-7', type: 'at_shop', slotStartsAt: '', slotEndsAt: '', agentWillAttend: true },
    });
    await renderWithApp(<BookInterviewScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByText('Manjunath → Annapoorna Mess · Cook'));
    expect(screen.getByTestId('attend')).toBeDisabled();
    expect(screen.getByTestId('book')).toBeDisabled();
    const today = todayKeyIst();
    await fireEvent.press(screen.getByTestId('date'));
    await fireEvent.press(screen.getByTestId(`date-day-${today}`));
    await fireEvent.press(screen.getByTestId('time'));
    await fireEvent.press(screen.getByTestId('time-option-12:00'));
    await fireEvent.press(screen.getByTestId('book'));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/businesses/interview/iv-7/booked'));
    expect(calls).toContainEqual({
      method: 'POST', path: '/field-selling/interviews',
      body: { date: today, time: '12:00', type: 'at_shop', agentWillAttend: true, vacancyId: 'vac-1', jobSeekerId: 'js-1' },
    });
  });

  // 3 Dec (bug 9 of 2 Dec): the time list offered times that had already passed today.
  it('for today, offers only times later than now', async () => {
    nowTodayAt('09:20'); // 2:50 PM IST
    (useLocalSearchParams as jest.Mock).mockReturnValue({ vacancyId: 'vac-1', jobSeekerId: 'js-1' });
    const { route } = routeTable({
      '/screens/field-selling/vacancies/vac-1/booking?jobSeekerId=js-1': ctx,
      '/screens/field-selling/settings': settings,
    });
    await renderWithApp(<BookInterviewScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByText('Manjunath → Annapoorna Mess · Cook'));
    await fireEvent.press(screen.getByTestId('date'));
    await fireEvent.press(screen.getByTestId(`date-day-${todayKeyIst()}`));
    await fireEvent.press(screen.getByTestId('time'));
    expect(screen.queryByTestId('time-option-14:45')).toBeNull();
    expect(screen.queryByTestId('time-option-10:00')).toBeNull();
    expect(screen.getByTestId('time-option-15:00')).toBeTruthy();
  });

  it('from "Wants to meet" it books through the in-shop interview; walk-in uses the window', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ vacancyId: 'vac-1', jobSeekerId: 'js-1', from: 'iv-1' });
    const { route, calls } = routeTable({
      '/screens/field-selling/vacancies/vac-1/booking?jobSeekerId=js-1': { ...ctx, attendanceRequired: false, threeWayCalls: false },
      '/screens/field-selling/settings': settings,
      'POST /field-selling/interviews/iv-1/meet': { interviewId: 'iv-8', type: 'walk_in', slotStartsAt: '', slotEndsAt: '', agentWillAttend: false },
    });
    await renderWithApp(<BookInterviewScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('type'));
    expect(screen.getByText(/3-way calls/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('type'));
    expect(screen.queryByTestId('type-option-phone')).toBeNull();
    await fireEvent.press(screen.getByTestId('type-option-walk_in'));
    await fireEvent.press(screen.getByTestId('date'));
    await fireEvent.press(screen.getByTestId(`date-day-${todayKeyIst()}`));
    await fireEvent.press(screen.getByTestId('book'));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/businesses/interview/iv-8/booked'));
    expect(calls).toContainEqual({ method: 'POST', path: '/field-selling/interviews/iv-1/meet', body: { date: todayKeyIst(), time: '10:30', type: 'walk_in', agentWillAttend: false } });
  });

  // 4 Dec (live test): times up to 9 PM were offered for an in-person interview.
  it('in person: only times inside the walk-in hours (the hour ends by 6 PM); a phone interview keeps its own 9 AM – 9 PM hours', async () => {
    nowTodayAt('03:00'); // 8:30 AM IST
    (useLocalSearchParams as jest.Mock).mockReturnValue({ vacancyId: 'vac-1', jobSeekerId: 'js-1' });
    const { route } = routeTable({
      '/screens/field-selling/vacancies/vac-1/booking?jobSeekerId=js-1': { ...ctx, inPersonTimes: { from: '10:30', to: '17:00' } },
      '/screens/field-selling/settings': settings,
    });
    await renderWithApp(<BookInterviewScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByText('Manjunath → Annapoorna Mess · Cook'));
    await fireEvent.press(screen.getByTestId('date'));
    await fireEvent.press(screen.getByTestId(`date-day-${todayKeyIst()}`));
    await fireEvent.press(screen.getByTestId('time'));
    expect(screen.getByTestId('time-option-10:30')).toBeTruthy();
    expect(screen.getByTestId('time-option-17:00')).toBeTruthy();
    for (const late of ['10:15', '17:15', '18:00', '20:00', '21:00']) expect(screen.queryByTestId(`time-option-${late}`)).toBeNull();
    // Phone: Laboura calls both, inside the phone interview hours.
    await fireEvent.press(screen.getByTestId('time-option-17:00'));
    await fireEvent.press(screen.getByTestId('type'));
    await fireEvent.press(screen.getByTestId('type-option-phone'));
    await fireEvent.press(screen.getByTestId('time'));
    expect(screen.getByTestId('time-option-20:30')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('time-option-20:30'));
    // Back to in person: 8:30 PM is not an in-person time, so it is picked again.
    await fireEvent.press(screen.getByTestId('type'));
    await fireEvent.press(screen.getByTestId('type-option-at_shop'));
    expect(screen.getByTestId('book')).toBeDisabled();
  });

  it('without the server\'s window (older server) the walk-in hours from the booking still limit the list', async () => {
    nowTodayAt('03:00');
    (useLocalSearchParams as jest.Mock).mockReturnValue({ vacancyId: 'vac-1', jobSeekerId: 'js-1' });
    const { route } = routeTable({
      '/screens/field-selling/vacancies/vac-1/booking?jobSeekerId=js-1': ctx,
      '/screens/field-selling/settings': settings,
    });
    await renderWithApp(<BookInterviewScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByText('Manjunath → Annapoorna Mess · Cook'));
    await fireEvent.press(screen.getByTestId('time'));
    expect(screen.getByTestId('time-option-17:00')).toBeTruthy();
    expect(screen.queryByTestId('time-option-21:00')).toBeNull();
  });

  // 4 Dec: an interview sooner than the 48-hour reply window needs his answer before it.
  it('an interview before the reply window ends says "reply before the interview"; a later one keeps the 48 hours', async () => {
    nowTodayAt('03:00'); // 8:30 AM IST
    (useLocalSearchParams as jest.Mock).mockReturnValue({ vacancyId: 'vac-1', jobSeekerId: 'js-1' });
    const { route } = routeTable({
      '/screens/field-selling/vacancies/vac-1/booking?jobSeekerId=js-1': ctx,
      '/screens/field-selling/settings': { ...settings, offerReplyHours: 48 },
    });
    await renderWithApp(<BookInterviewScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByText('Manjunath → Annapoorna Mess · Cook'));
    await waitFor(() => expect(screen.getByTestId('fa15g-note')).toHaveTextContent(/have 48 hours to reply/));
    const today = todayKeyIst();
    await fireEvent.press(screen.getByTestId('date'));
    await fireEvent.press(screen.getByTestId(`date-day-${today}`));
    await fireEvent.press(screen.getByTestId('time'));
    await fireEvent.press(screen.getByTestId('time-option-12:00'));
    expect(screen.getByTestId('fa15g-note')).toHaveTextContent(new RegExp(`must reply before the interview \\(${formatDateKey(today)}, 12:00 PM\\)`));
    expect(screen.getByTestId('fa15g-note')).not.toHaveTextContent(/48 hours/);
    const later = addDays(today, 5);
    await fireEvent.press(screen.getByTestId('date'));
    if (later.slice(0, 7) !== today.slice(0, 7)) await fireEvent.press(screen.getByLabelText('Next month'));
    await fireEvent.press(screen.getByTestId(`date-day-${later}`));
    expect(screen.getByTestId('fa15g-note')).toHaveTextContent(/have 48 hours to reply/);
  });

  // Field QA pass, 14 Dec 2026: opened with no vacancy/candidate in the link, this used to spin
  // on "Loading…" forever (the query stayed disabled, so it never left isPending).
  it('with no vacancy or candidate in the link, says so at once instead of spinning forever', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({});
    const { route } = routeTable({});
    await renderWithApp(<BookInterviewScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('missing-context'));
    await fireEvent.press(screen.getByTestId('missing-context-back'));
    expect(router.replace).toHaveBeenCalledWith('/businesses');
  });
});
