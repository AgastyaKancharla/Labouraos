import { Linking } from 'react-native';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as Location from 'expo-location';
import { router } from 'expo-router';
import { networkError } from '@/api/errors';
import { OfflineQueue } from '@/device/offline-queue/queue';
import { createMemoryQueueStore } from '@/device/offline-queue/types';
import { kiran, renderWithApp, type FetchRoute } from '@/test/render';
import { todayView } from '@/test/redesign-fixtures';
import { translate } from '@/i18n';
import HomeScreen, { STATUS_CHOICES } from '.';
import { DayControls } from '../_attendance/DayControls';
import { groupNeeds } from './groupNeeds';
import { sessionReasonKey } from '../FA01-Login/messages';

/** The full day controls (My day, My attendance): Log out and the status bar left Today on 22 Nov. */
const FullDay = () => <DayControls />;

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

const notLoggedIn = {
  date: '2026-11-09',
  status: null,
  loginAt: null,
  logoutAt: null,
  lateMinutes: 0,
  productionSeconds: 0,
  breakSeconds: 0,
  idleSeconds: 0,
  shortfallSeconds: 28800,
  clocks: { shiftStart: '09:30', shiftEnd: '18:30', now: '2026-11-09T03:30:00Z' },
  flagged: false,
  closedReason: null,
  dayType: 'open',
};
const loggedIn = { ...notLoggedIn, status: 'travelling', loginAt: '2026-11-09T03:42:00Z' };
const dashboard = {
  scope: 'agent',
  period: { year: 2026, month: 11, daysInMonth: 30, currentDay: 9, asOf: '' },
  agent: {
    staff: { id: 'fa-1', code: 'FA-00017', name: 'Kiran Kumar', role: 'field_agent' },
    achieved: { placementsClosed: 9 },
    metrics: { placementsClosed: { metric: 'placementsClosed', achieved: 9, effectiveTarget: 12 } },
    isBehindPace: false,
    isBreached: false,
  },
};

function api(today: object, extra?: FetchRoute): FetchRoute {
  return (url, init) => {
    const hit = extra?.(url, init);
    if (hit) return hit;
    if (url.endsWith('/attendance/today')) return { status: 200, body: today };
    if (url.endsWith('/targets/dashboard')) return { status: 200, body: dashboard };
    return undefined;
  };
}

beforeEach(() => jest.clearAllMocks());

describe('FA03 Today', () => {
  it('shows the agent, the shift and the Login button before the day starts', async () => {
    await renderWithApp(<HomeScreen />, { signedInAs: kiran, route: api(notLoggedIn) });
    await waitFor(() => screen.getByTestId('attendance-not-logged-in'));
    expect(screen.getByTestId('attendance-not-logged-in')).toHaveTextContent(/Not logged in yet.*Shift 9:30 AM – 6:30 PM/);
    expect(screen.getByText('Kiran Kumar · Mon 9 Nov')).toBeTruthy();
  });

  it('starts the day with the GPS location (field agents\' location is saved at login)', async () => {
    const sent: unknown[] = [];
    await renderWithApp(<HomeScreen />, {
      signedInAs: kiran,
      route: api(notLoggedIn, (url, init) => {
        if (url.endsWith('/attendance/login')) {
          sent.push(JSON.parse(String(init.body)));
          return { status: 200, body: loggedIn };
        }
        return undefined;
      }),
    });
    await waitFor(() => screen.getByTestId('attendance-login'));
    await fireEvent.press(screen.getByTestId('attendance-login'));
    // 22 Nov (rev 207): no "Logged in at" card on Today; the status shows under the bell.
    await waitFor(() => screen.getByTestId('header-status'));
    expect(sent).toEqual([{ latitude: 12.9116, longitude: 77.6389 }]);
    expect(screen.queryByTestId('attendance-logged-in')).toBeNull();
    expect(screen.getByTestId('header-status')).toHaveTextContent(/Travelling/);
  });

  it('explains when location is off instead of logging in without it', async () => {
    (Location.getForegroundPermissionsAsync as jest.Mock).mockResolvedValueOnce({ granted: false, canAskAgain: false });
    const { fetchImpl } = await renderWithApp(<HomeScreen />, { signedInAs: kiran, route: api(notLoggedIn) });
    await waitFor(() => screen.getByTestId('attendance-login'));
    await fireEvent.press(screen.getByTestId('attendance-login'));
    await waitFor(() => expect(screen.getByTestId('attendance-login-error')).toHaveTextContent(/location is saved at login.*turned off/i));
    expect(fetchImpl.mock.calls.some(([url]) => String(url).endsWith('/attendance/login'))).toBe(false);
  });

  it('shows the late login; today’s numbers wait for the server (a dash, never an invented number)', async () => {
    await renderWithApp(<HomeScreen />, { signedInAs: kiran, route: api({ ...loggedIn, lateMinutes: 12 }) });
    await waitFor(() => screen.getByTestId('header-status'));
    // 22 Nov: lateness stays on My attendance, never on Today; no Log out here (it is in Me).
    expect(screen.queryByText(/12 min late/)).toBeNull();
    expect(screen.queryByTestId('attendance-logout')).toBeNull();
    expect(screen.getByTestId('stat-shopsVisited')).toHaveTextContent(/^—shops visited$/);
  });

  it('today’s numbers each open Today’s work on what they count; a small targets bar', async () => {
    await renderWithApp(<HomeScreen />, { signedInAs: kiran, route: api(loggedIn, (url) => (url.endsWith('/field-work/today') ? { status: 200, body: todayView() } : undefined)) });
    await waitFor(() => expect(screen.getByTestId('stat-shopsVisited')).toHaveTextContent(/^4shops visited$/));
    expect(screen.getByTestId('stat-onboarded')).toHaveTextContent(/^1onboarded$/);
    expect(screen.getByTestId('stat-vacanciesConfirmed')).toHaveTextContent(/^2vacancies confirmed$/);
    expect(screen.getByTestId('stat-candidatesShown')).toHaveTextContent(/^6shown$/);
    expect(screen.getByTestId('stat-interviewsBooked')).toHaveTextContent(/^1interview0 attended$/);
    expect(screen.getByTestId('targets-bar')).toHaveTextContent(/3 \/ 10/);
    await fireEvent.press(screen.getByTestId('stat-onboarded'));
    expect(router.push).toHaveBeenLastCalledWith('/visits/work?date=2026-11-16&kind=onboarded');
    await fireEvent.press(screen.getByTestId('stat-shopsVisited'));
    expect(router.push).toHaveBeenLastCalledWith('/visits/work?date=2026-11-16&kind=visit');
    await fireEvent.press(screen.getByTestId('stat-vacanciesConfirmed'));
    expect(router.push).toHaveBeenLastCalledWith('/businesses');
  });

  it('21 Nov: a verification visit is a job card on Today (address, owner, phone, Call owner, Open in Maps, Verify)', async () => {
    const job = {
      assignmentId: 'va-1', purpose: 'business_signup', requestedFor: null,
      business: { id: 'b-7', code: 'BZ-00007', name: 'Sri Sai Tiffins', address: '12, 9th Cross, JP Nagar', locality: 'JP Nagar', ownerName: 'Ramesh', contactName: null, phoneLast4: '4321', phone: '98765 44321', latitude: 12.91, longitude: 77.58 },
      lastAttempt: { visitId: 'v-5', outcome: 'owner_not_there', at: '2026-11-15T06:00:00.000Z', revisitOn: '2026-11-16', revisitTime: '16:30' },
      unfinishedVisitId: null,
    };
    const view = todayView();
    view.needsYou = [
      { id: 'verification_visit:va-1', kind: 'verification_visit', title: 'Sri Sai Tiffins', subtitle: '12, 9th Cross, JP Nagar', at: null, due: 'today', target: { type: 'verification', id: 'va-1', step: 'verify', businessId: 'b-7', assignmentId: 'va-1' }, job } as never,
      ...view.needsYou,
    ];
    const { fetchImpl } = await renderWithApp(<HomeScreen />, {
      signedInAs: kiran,
      route: api(loggedIn, (url, init) =>
        url.endsWith('/field-work/today') ? { status: 200, body: view } : url.endsWith('/calls') && init.method === 'POST' ? { status: 201, body: { callRecordId: 'c-1' } } : undefined,
      ),
    });
    await waitFor(() => screen.getByTestId('needs-verification_visit:va-1'));
    const card = screen.getByTestId('needs-verification_visit:va-1');
    expect(card).toHaveTextContent(/Sri Sai Tiffins/);
    expect(screen.getByTestId('job-address')).toHaveTextContent('12, 9th Cross, JP Nagar · JP Nagar');
    expect(screen.getByTestId('job-owner')).toHaveTextContent('Owner: Ramesh');
    expect(screen.getByTestId('job-phone')).toHaveTextContent('Phone 98765 44321');
    expect(screen.getByTestId('job-last-try')).toHaveTextContent(/owner not there · Come back .*4:30 PM/);
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await fireEvent.press(screen.getByTestId('job-maps'));
    expect(openURL).toHaveBeenLastCalledWith('https://www.google.com/maps/search/?api=1&query=12.91,77.58');
    await fireEvent.press(screen.getByTestId('job-call-owner'));
    await waitFor(() => screen.getByTestId('job-calling'));
    const call = fetchImpl.mock.calls.find(([url, init]) => String(url).endsWith('/calls') && (init as RequestInit).method === 'POST');
    expect(JSON.parse(String((call![1] as RequestInit).body))).toEqual({ subjectType: 'business', subjectId: 'b-7', purpose: 'verification' });
    await fireEvent.press(screen.getByTestId('job-verify'));
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/visit/verify', params: { businessId: 'b-7', assignmentId: 'va-1' } });
  });

  it('Needs you now: one list of everything waiting, each opening the exact step of its job', async () => {
    await renderWithApp(<HomeScreen />, { signedInAs: kiran, route: api(loggedIn, (url) => (url.endsWith('/field-work/today') ? { status: 200, body: todayView() } : undefined)) });
    await waitFor(() => screen.getByTestId('needs-interview_today:iv-1'));
    expect(screen.getByTestId('needs-interview_today:iv-1')).toHaveTextContent(/Sri Sai Hotel.*Interview at 12:00 PM · Ramesh G\..*Today/);
    // 22 Nov (rev 207): one row per business, its open items under it; the row opens the business.
    expect(screen.getByTestId('needs-group-b:b-1-open')).toHaveTextContent(/Sri Sai Bakery.*Agreement link expired · resend it.*Check and send to the owner · Cook × 2.*JP Nagar/);
    expect(screen.getAllByText('Sri Sai Bakery')).toHaveLength(1);
    expect(screen.getByTestId('needs-agreement_waiting:b-1')).toHaveTextContent(/Agreement link expired · resend it/);
    expect(screen.getByTestId('needs-vacancy_draft:vac-1')).toHaveTextContent(/Check and send to the owner · Cook × 2/);
    expect(screen.getByTestId('needs-revisit_due:v-9')).toHaveTextContent(/Lakshmi Tiffins.*Revisit due.*Overdue/);
    // 17 Nov: a heads-up per business with vacancies to fill, opening that business.
    expect(screen.getByTestId('needs-group-b:b-4-open')).toHaveTextContent(/Green Leaf Café.*Ready to show candidates.*2 vacancies to fill · Waiter, Cook.*Jayanagar/);
    expect(screen.getAllByText('Green Leaf Café')).toHaveLength(1);
    await fireEvent.press(screen.getByTestId('needs-group-b:b-1-open'));
    expect(router.push).toHaveBeenLastCalledWith('/businesses/b-1');
    const expected: [string, unknown][] = [
      ['interview_today:iv-1', '/visit/interview/iv-1/day'],
      ['visit_unfinished:v-3', { pathname: '/visit/business', params: { visitId: 'v-3' } }],
      ['agreement_waiting:b-1', { pathname: '/visit/owner-link', params: { businessId: 'b-1' } }],
      ['vacancy_awaiting_owner:vac-2', '/businesses/vacancy/vac-2'],
      ['vacancy_draft:vac-1', '/businesses/vacancy/vac-1'],
      ['ready_show_candidates:b-4', '/businesses/candidates/b-4?vacancyId=vac-9'],
      ['vacancies_to_fill:b-4', '/businesses/b-4'],
      ['joining_due:pl-1', '/businesses/placement/pl-1/joining'],
      ['revisit_due:v-9', { pathname: '/visit/start', params: { revisitOf: 'v-9', name: 'Lakshmi Tiffins' } }],
      // 21 Nov (M4): a follow-up task opens its own screen (call, what they said, Done).
      ['followup_task:t-1', '/follow-up/t-1'],
    ];
    for (const [id, href] of expected) {
      await fireEvent.press(screen.getByTestId(`needs-${id}`));
      expect(router.push).toHaveBeenLastCalledWith(href);
    }
  });

  it('5 Dec 2026 (owner): the day before, a joining is a reminder call; on the day, confirm the joining', async () => {
    const view = todayView();
    await renderWithApp(<HomeScreen />, { signedInAs: kiran, route: api(loggedIn, (url) => (url.endsWith('/field-work/today') ? { status: 200, body: view } : undefined)) });
    await waitFor(() => screen.getByTestId('needs-joining_due:pl-1'));
    expect(screen.getByTestId('needs-joining_due:pl-1')).toHaveTextContent(/Joining tomorrow · call Suresh to remind/);
    expect(screen.getByTestId('needs-joining_due:pl-1')).not.toHaveTextContent(/joined/);
  });

  it('Needs you now never repeats the trade ("Cook · Cook") when the server also sends it as the subtitle (A8)', async () => {
    const view = todayView();
    view.needsYou = view.needsYou.map((n) => (n.vacancy ? { ...n, subtitle: n.vacancy.trade } : n));
    await renderWithApp(<HomeScreen />, { signedInAs: kiran, route: api(loggedIn, (url) => (url.endsWith('/field-work/today') ? { status: 200, body: view } : undefined)) });
    await waitFor(() => screen.getByTestId('needs-vacancy_draft:vac-1'));
    expect(screen.getByTestId('needs-vacancy_draft:vac-1')).toHaveTextContent(/Check and send to the owner · Cook × 2$/);
    expect(screen.getByTestId('needs-vacancy_awaiting_owner:vac-2')).not.toHaveTextContent(/Helper · Helper/);
    // Other subtitles (the area) still show.
    expect(screen.getByTestId('needs-group-b:b-1-open')).toHaveTextContent(/JP Nagar/);
  });

  it('dates are in English (rev 193)', async () => {
    await renderWithApp(<HomeScreen />, { signedInAs: kiran, route: api(loggedIn, (url) => (url.endsWith('/field-work/today') ? { status: 200, body: todayView() } : undefined)) });
    await waitFor(() => expect(screen.getByTestId('today-hero')).toHaveTextContent(/Mon 16 Nov/));
  });

  it('the status chip offers exactly the statuses a person can pick; Travelling shows as the current status only (A2)', async () => {
    const sent: unknown[] = [];
    await renderWithApp(<HomeScreen />, {
      signedInAs: kiran,
      route: api(loggedIn, (url, init) => {
        if (url.endsWith('/attendance/status')) {
          sent.push(JSON.parse(String(init.body)));
          return { status: 200, body: { ...loggedIn, status: 'lunch' } };
        }
        return undefined;
      }),
    });
    // 22 Nov (rev 207): the status button sits under the bell.
    await waitFor(() => screen.getByTestId('header-status'));
    expect(screen.getByTestId('header-status')).toHaveTextContent(/Travelling/);
    await fireEvent.press(screen.getByTestId('header-status'));
    // 22 Nov: Active, Team meeting, One-to-one, Training, System problem, Short break, Lunch (no calls for field agents).
    const offered = ['available', 'team_meeting', 'one_to_one', 'training', 'system_problem', 'short_break', 'lunch'];
    for (const s of offered) expect(screen.getByTestId(`status-choice-${s}`)).toBeTruthy();
    for (const s of ['on_visit', 'travelling', 'on_call', 'after_call_notes', 'start_of_day']) expect(screen.queryByTestId(`status-choice-${s}`)).toBeNull();
    expect(STATUS_CHOICES).toEqual(offered);
    expect(screen.getByTestId('status-automatic')).toHaveTextContent(/Now: Travelling/);
    await fireEvent.press(screen.getByTestId('status-choice-lunch'));
    await waitFor(() => expect(screen.getByTestId('header-status')).toHaveTextContent(/Lunch/));
    expect(sent).toEqual([{ status: 'lunch' }]);
  });

  it('a refused status shows the app\'s own sentence, never the server\'s message (A2)', async () => {
    await renderWithApp(<HomeScreen />, {
      signedInAs: kiran,
      route: api(loggedIn, (url) =>
        url.endsWith('/attendance/status')
          ? { status: 400, body: { statusCode: 400, message: 'Status on_visit is set automatically', details: { code: 'STATUS_NOT_PICKABLE' } } }
          : undefined,
      ),
    });
    await waitFor(() => screen.getByTestId('header-status'));
    await fireEvent.press(screen.getByTestId('header-status'));
    await fireEvent.press(screen.getByTestId('status-choice-training'));
    await waitFor(() => screen.getByTestId('header-status-error'));
    expect(screen.getByTestId('header-status-error')).toHaveTextContent(translate('en', 'today.statusFailed'));
    expect(screen.getByTestId('header-status-error')).not.toHaveTextContent(/set automatically/);
  });

  it('Log out asks first, then ends the day: no Log in again today (17 Nov)', async () => {
    let ended = false;
    await renderWithApp(<FullDay />, {
      signedInAs: kiran,
      route: api(loggedIn, (url) => {
        if (url.endsWith('/attendance/logout')) {
          ended = true;
          return { status: 200, body: { ...loggedIn, logoutAt: '2026-11-09T13:00:00Z' } };
        }
        return undefined;
      }),
    });
    await waitFor(() => screen.getByTestId('attendance-logout'));
    expect(screen.getByTestId('attendance-logout')).toHaveTextContent('Log out');
    await fireEvent.press(screen.getByTestId('attendance-logout'));
    expect(ended).toBe(false);
    await fireEvent.press(screen.getByTestId('attendance-logout-confirm'));
    await waitFor(() => screen.getByTestId('attendance-ended'));
    expect(ended).toBe(true);
    expect(screen.getByTestId('attendance-ended')).toHaveTextContent(/Logged in 9:12 AM · logged out 6:30 PM.*log in again tomorrow/);
    expect(screen.queryByTestId('attendance-login')).toBeNull();
    expect(screen.queryByTestId('attendance-status')).toBeNull();
  });

  it('22 Nov: the day opened at sign-in in Start of day — no Log in button; one tap starts work as Active', async () => {
    const sent: unknown[] = [];
    const startOfDay = { ...loggedIn, status: 'start_of_day', statusSince: '2026-11-09T03:42:00Z', startsAtSignIn: true, locationSaved: true };
    await renderWithApp(<HomeScreen />, {
      signedInAs: kiran,
      route: api(startOfDay, (url, init) => {
        if (url.endsWith('/attendance/status')) {
          sent.push(JSON.parse(String(init.body)));
          return { status: 200, body: { ...startOfDay, status: 'available' } };
        }
        return undefined;
      }),
    });
    await waitFor(() => screen.getByTestId('attendance-start-of-day'));
    expect(screen.queryByTestId('attendance-login')).toBeNull();
    expect(screen.getByTestId('header-status')).toHaveTextContent(/Start of day/);
    expect(screen.getByTestId('attendance-start-of-day')).toHaveTextContent(/Start of day · since 9:12 AM.*Pick your status to start work/);
    await fireEvent.press(screen.getByTestId('header-status'));
    expect(screen.queryByTestId('status-choice-start_of_day')).toBeNull();
    expect(screen.getByTestId('status-automatic')).toHaveTextContent(/Start of day \(since you signed in\)/);
    expect(screen.getByTestId('status-choice-available')).toHaveTextContent(/Active/);
    await fireEvent.press(screen.getByTestId('attendance-start-work'));
    await waitFor(() => expect(sent).toEqual([{ status: 'available' }]));
    await waitFor(() => expect(screen.queryByTestId('attendance-start-of-day')).toBeNull());
  });

  it('22 Nov: a day opened at sign-in without a location saves it right away (the GPS rule stays)', async () => {
    const sent: unknown[] = [];
    const opened = { ...loggedIn, status: 'start_of_day', statusSince: '2026-11-09T03:42:00Z', startsAtSignIn: true, locationSaved: false };
    await renderWithApp(<HomeScreen />, {
      signedInAs: kiran,
      route: api(opened, (url, init) => {
        if (url.endsWith('/attendance/login')) {
          sent.push(JSON.parse(String(init.body)));
          return { status: 200, body: { ...opened, locationSaved: true } };
        }
        return undefined;
      }),
    });
    await waitFor(() => expect(sent).toEqual([{ latitude: 12.9116, longitude: 77.6389 }]));
    await waitFor(() => expect(screen.queryByTestId('attendance-location')).toBeNull());
  });

  it('22 Nov: a day that did not open at sign-in asks to sign in again, never Log in', async () => {
    await renderWithApp(<HomeScreen />, { signedInAs: kiran, route: api({ ...notLoggedIn, startsAtSignIn: true }) });
    await waitFor(() => screen.getByTestId('attendance-sign-in-starts'));
    expect(screen.queryByTestId('attendance-login')).toBeNull();
    expect(screen.getByTestId('attendance-sign-in-again')).toHaveTextContent('Sign in again');
  });

  it('3 Dec: on approved leave today it warns first; confirming starts work with the GPS and cancels today', async () => {
    const sent: unknown[] = [];
    const onLeave = { ...notLoggedIn, dayType: 'leave', onApprovedLeave: true, startsAtSignIn: true };
    await renderWithApp(<HomeScreen />, {
      signedInAs: kiran,
      route: api(onLeave, (url, init) => {
        if (url.endsWith('/attendance/login')) {
          sent.push(JSON.parse(String(init.body)));
          return { status: 200, body: { ...loggedIn, status: 'start_of_day', statusSince: '2026-11-09T03:42:00Z', startsAtSignIn: true, locationSaved: true } };
        }
        return undefined;
      }),
    });
    await waitFor(() => screen.getByTestId('attendance-on-leave'));
    expect(screen.getByTestId('attendance-on-leave')).toHaveTextContent(
      /If you start work, today’s leave is cancelled and the day goes back to your leave balance\./,
    );
    // Never "Sign in again" or a plain Log in on a leave day.
    expect(screen.queryByTestId('attendance-sign-in-again')).toBeNull();
    expect(screen.queryByTestId('attendance-login')).toBeNull();
    expect(screen.getByTestId('attendance-on-leave-confirm')).toHaveTextContent('Start work and cancel today’s leave');
    await fireEvent.press(screen.getByTestId('attendance-on-leave-confirm'));
    await waitFor(() => expect(sent).toEqual([{ latitude: 12.9116, longitude: 77.6389, cancelTodaysLeave: true }]));
    await waitFor(() => screen.getByTestId('attendance-start-of-day'));
  });

  it('3 Dec: “Stay on leave” starts nothing and signs out — “Enjoy your leave — you’ve been signed out.”', async () => {
    const onLeave = { ...notLoggedIn, dayType: 'leave', onApprovedLeave: true, startsAtSignIn: true };
    const { store, fetchImpl } = await renderWithApp(<HomeScreen />, {
      signedInAs: kiran,
      route: api(onLeave, (url) => (url.endsWith('/auth/logout') ? { status: 200, body: { success: true } } : undefined)),
    });
    await waitFor(() => screen.getByTestId('attendance-on-leave-stay'));
    await fireEvent.press(screen.getByTestId('attendance-on-leave-stay'));
    await waitFor(() => expect(store.get()).toBeNull());
    expect(fetchImpl.mock.calls.some(([url]) => String(url).endsWith('/auth/logout'))).toBe(true);
    expect(fetchImpl.mock.calls.some(([url]) => String(url).endsWith('/attendance/login'))).toBe(false);
    expect(sessionReasonKey('on_leave')).toBe('session.on_leave');
    expect(translate('en', 'session.on_leave')).toBe("Enjoy your leave — you've been signed out.");
  });

  it('Log out also signs out of Laboura Field (21 Nov: the sign-in lasts until Log out)', async () => {
    const { store, fetchImpl } = await renderWithApp(<FullDay />, {
      signedInAs: kiran,
      route: api(loggedIn, (url) => {
        if (url.endsWith('/attendance/logout')) return { status: 200, body: { ...loggedIn, logoutAt: '2026-11-09T13:00:00Z', canResume: true } };
        if (url.endsWith('/auth/logout')) return { status: 200, body: { success: true } };
        return undefined;
      }),
    });
    await waitFor(() => screen.getByTestId('attendance-logout'));
    await fireEvent.press(screen.getByTestId('attendance-logout'));
    await fireEvent.press(screen.getByTestId('attendance-logout-confirm'));
    await waitFor(() => expect(store.get()).toBeNull());
    expect(fetchImpl.mock.calls.some(([url]) => String(url).endsWith('/auth/logout'))).toBe(true);
  });

  it('a day ended with Log out today offers Resume my day; it opens the day again (21 Nov)', async () => {
    let resumed = false;
    const ended = { ...loggedIn, logoutAt: '2026-11-09T08:00:00Z', closedReason: 'logout', canResume: true };
    await renderWithApp(<FullDay />, {
      signedInAs: kiran,
      route: api(ended, (url) => {
        if (url.endsWith('/attendance/resume')) {
          resumed = true;
          return { status: 200, body: { ...loggedIn, status: 'available', canResume: false } };
        }
        return undefined;
      }),
    });
    await waitFor(() => screen.getByTestId('attendance-resume'));
    expect(screen.getByTestId('attendance-ended')).toHaveTextContent(/Resume your day/);
    await fireEvent.press(screen.getByTestId('attendance-resume'));
    await waitFor(() => screen.getByTestId('attendance-logged-in'));
    expect(resumed).toBe(true);
  });

  it('a day closed by the night clean-up has no Resume button', async () => {
    await renderWithApp(<HomeScreen />, {
      signedInAs: kiran,
      route: api({ ...loggedIn, logoutAt: '2026-11-09T08:00:00Z', closedReason: 'auto_closed_no_logout', canResume: false }),
    });
    await waitFor(() => screen.getByTestId('attendance-ended'));
    expect(screen.queryByTestId('attendance-resume')).toBeNull();
  });

  it('after the lunch allowance asks "Back from lunch?" and one tap makes him Available (21 Nov)', async () => {
    const sent: unknown[] = [];
    const onLunch = {
      ...loggedIn,
      status: 'lunch',
      statusSince: new Date(Date.now() - 35 * 60_000).toISOString(),
      policy: { lunchMinutes: 30, shortBreakMinutes: 15, idleAfterMinutes: 30 },
    };
    await renderWithApp(<HomeScreen />, {
      signedInAs: kiran,
      route: api(onLunch, (url, init) => {
        if (url.endsWith('/attendance/status')) {
          sent.push(JSON.parse(String(init.body)));
          return { status: 200, body: { ...onLunch, status: 'available', statusSince: new Date().toISOString() } };
        }
        return undefined;
      }),
    });
    await waitFor(() => screen.getByTestId('attendance-back-prompt'));
    expect(screen.getByTestId('attendance-back-prompt')).toHaveTextContent(/Back from lunch\?.*30-minute allowance/);
    await fireEvent.press(screen.getByTestId('attendance-back'));
    await waitFor(() => expect(screen.queryByTestId('attendance-back-prompt')).toBeNull());
    expect(sent).toEqual([{ status: 'available' }]);
  });

  it('inside the lunch allowance there is no prompt; the own shift shows before Log in', async () => {
    await renderWithApp(<HomeScreen />, {
      signedInAs: kiran,
      route: api({ ...notLoggedIn, clocks: { ...notLoggedIn.clocks, shiftStart: '12:00', shiftEnd: '21:00' }, ownShift: true }),
    });
    await waitFor(() => screen.getByTestId('attendance-not-logged-in'));
    expect(screen.getByTestId('attendance-not-logged-in')).toHaveTextContent(/Your shift 12:00 PM – 9:00 PM/);
    expect(screen.queryByTestId('attendance-back-prompt')).toBeNull();
  });

  it('the Log in button says Log in, and a second Log in on an ended day shows the day, not an error', async () => {
    let closed = false;
    await renderWithApp(<HomeScreen />, {
      signedInAs: kiran,
      route: (url) => {
        if (url.endsWith('/attendance/today')) return { status: 200, body: closed ? { ...loggedIn, logoutAt: '2026-11-09T08:00:00Z' } : notLoggedIn };
        if (url.endsWith('/attendance/login')) {
          closed = true;
          return { status: 400, body: { statusCode: 400, message: 'This day is already closed', details: { code: 'DAY_ALREADY_ENDED' } } };
        }
        return undefined;
      },
    });
    await waitFor(() => screen.getByTestId('attendance-login'));
    expect(screen.getByTestId('attendance-login')).toHaveTextContent('Log in');
    await fireEvent.press(screen.getByTestId('attendance-login'));
    await waitFor(() => screen.getByTestId('attendance-ended'));
    expect(screen.queryByTestId('attendance-login-error')).toBeNull();
  });

  it('Log out refused because the day already ended elsewhere shows the ended day, never an error', async () => {
    let closed = false;
    await renderWithApp(<FullDay />, {
      signedInAs: kiran,
      route: (url) => {
        if (url.endsWith('/attendance/today')) return { status: 200, body: closed ? { ...loggedIn, logoutAt: '2026-11-09T08:00:00Z' } : loggedIn };
        if (url.endsWith('/attendance/logout')) {
          closed = true;
          return { status: 400, body: { statusCode: 400, message: 'Log in before logging out', details: { code: 'DAY_NOT_STARTED' } } };
        }
        return undefined;
      },
    });
    await waitFor(() => screen.getByTestId('attendance-logout'));
    await fireEvent.press(screen.getByTestId('attendance-logout'));
    await fireEvent.press(screen.getByTestId('attendance-logout-confirm'));
    await waitFor(() => screen.getByTestId('attendance-ended'));
    expect(screen.queryByTestId('attendance-error')).toBeNull();
  });

  it('shows "Saved on phone, sends when signal returns" with the photo count', async () => {
    const queue = new OfflineQueue({ store: createMemoryQueueStore(), send: async () => Promise.reject(networkError()) });
    await queue.enqueue('fa-1', 'Shop photo', {
      method: 'POST',
      path: '/businesses/BZ-1/photo',
      files: [{ field: 'photo', name: 'a.jpg', type: 'image/jpeg', uri: 'file:///a.jpg' }],
    });
    await renderWithApp(<HomeScreen />, { signedInAs: kiran, route: api(loggedIn), queue });
    await waitFor(() => screen.getByTestId('queue-row'));
    expect(screen.getByTestId('queue-row')).toHaveTextContent(/Saved on phone, sends when signal returns.*1 photo/);
  });

  it('opens the quick actions and search', async () => {
    await renderWithApp(<HomeScreen />, { signedInAs: kiran, route: api(loggedIn) });
    await fireEvent.press(screen.getByTestId('quick-visit'));
    await fireEvent.press(screen.getByTestId('quick-job-seeker'));
    await fireEvent.press(screen.getByTestId('quick-vacancy'));
    await fireEvent.press(screen.getByTestId('quick-referral'));
    await fireEvent.press(screen.getByTestId('quick-fee'));
    await fireEvent.press(screen.getByRole('search'));
    expect((router.push as jest.Mock).mock.calls.map((c) => c[0])).toEqual([
      '/visit/start',
      '/job-seekers/new',
      '/businesses/vacancy/new',
      '/job-seekers/referral-partner/new',
      '/fee-calculator',
      '/search',
    ]);
  });

  it('shows a retry when attendance cannot load, and signs out on 401', async () => {
    const { store } = await renderWithApp(<HomeScreen />, {
      signedInAs: kiran,
      route: (url) =>
        url.endsWith('/attendance/today') ? { status: 401, body: { message: 'Session ended after being idle' } } : undefined,
    });
    await waitFor(() => expect(store.get()).toBeNull());
  });

  it('logs out from the avatar menu', async () => {
    const { store, fetchImpl } = await renderWithApp(<HomeScreen />, {
      signedInAs: kiran,
      route: api(loggedIn, (url) => (url.endsWith('/auth/logout') ? { status: 200, body: { success: true } } : undefined)),
    });
    await fireEvent.press(screen.getByTestId('account-menu'));
    await fireEvent.press(screen.getByTestId('logout-button'));
    await waitFor(() => expect(store.get()).toBeNull());
    expect(fetchImpl.mock.calls.some(([url]) => String(url).endsWith('/auth/logout'))).toBe(true);
  });

  it('shows English, with no language switcher (rev 193)', async () => {
    await renderWithApp(<HomeScreen />, { signedInAs: kiran, route: api(notLoggedIn) });
    await waitFor(() => expect(screen.getByTestId('attendance-not-logged-in')).toHaveTextContent(/Not logged in yet/));
    expect(screen.queryByTestId('language-switcher')).toBeNull();
  });
});

describe('22 Nov (rev 207): Today groups Needs you now per business', () => {
  const item = (id: string, kind: string, title: string, target: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
    ({ id, kind, title, subtitle: null, at: null, due: null, target: { type: 'business', id: 'x', ...target }, ...extra }) as never;
  it('one group per business (screenshot ed67613a: Andhra ruchilu ×3, Reddy mess ×2), most urgent first, an unregistered shop by its name', () => {
    const groups = groupNeeds([
      item('ready_show_candidates:b-7', 'ready_show_candidates', 'Andhra ruchilu', { type: 'business', id: 'b-7' }),
      item('ready_show_candidates:b-8', 'ready_show_candidates', 'Andhra foods', { type: 'business', id: 'b-8' }),
      item('vacancies_to_fill:b-7', 'vacancies_to_fill', 'Andhra ruchilu', { type: 'business', id: 'b-7' }),
      item('revisit_due:v-1', 'revisit_due', 'Reddy mess', { type: 'revisit', id: 'v-1', businessId: null }, { due: 'overdue' }),
      item('revisit_due:v-2', 'revisit_due', 'Andhra ruchilu', { type: 'revisit', id: 'v-2', businessId: 'b-7' }, { due: 'overdue' }),
      item('revisit_due:v-3', 'revisit_due', 'Reddy  Mess ', { type: 'revisit', id: 'v-3', businessId: null }, { due: 'today' }),
      item('verification_visit:a-1', 'verification_visit', 'Andhra ruchilu', { type: 'verification', id: 'a-1', businessId: 'b-7' }),
    ]);
    expect(groups.map((g) => [g.title, g.items.length, g.due])).toEqual([
      ['Andhra ruchilu', 3, 'overdue'],
      ['Andhra foods', 1, null],
      ['Reddy mess', 2, 'overdue'],
      ['Andhra ruchilu', 1, null],
    ]);
    expect(groups[0].businessId).toBe('b-7');
    expect(groups[2].businessId).toBeNull();
  });
});
