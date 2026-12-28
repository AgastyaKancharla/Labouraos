import { readFileSync } from 'fs';
import { join } from 'path';
import { Linking } from 'react-native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ApiError, networkError } from '@/api/errors';
import type { CallbackRequestItem, CompanyDetails, SupportContact } from '@/api/types';
import { router, searchParams } from '@/test/expo-router-mock';
import { account, bizProfile, jsProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import X2Help from '../screens/X2Help';
import { V2Provider } from '../store';
import { OFFICE_HOURS, officeOpen } from './designPartner';
import LiveX2Help, { CALL_WINDOWS, requestLine } from './LiveX2Help';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

/** GET /config as the server answers it, with these contact details (made up for the test). */
const configWith = (support: SupportContact | null, company: CompanyDetails | null = null) => async () => ({
  googleSignIn: false,
  googleWebClientId: null,
  googleIosClientId: null,
  appleSignIn: false,
  otpTestMode: false,
  signInMode: 'pin' as const,
  support,
  company,
});

const both: SupportContact = { phone: '+91 80 1234 5678', email: 'hello@laboura.test' };

const request = (over: Partial<CallbackRequestItem> = {}): CallbackRequestItem => ({
  id: 'cb-1',
  topic: 'payment',
  status: 'done',
  preferredFrom: null,
  preferredTo: null,
  createdAt: '2026-12-01T05:00:00Z',
  doneAt: '2026-12-01T09:00:00Z',
  ...over,
});

const draw = (api = fakeApi({ callbackRequests: async () => [] }), me = account({ profiles: [jsProfile] })) =>
  renderWithApp(
    <V2Provider>
      <LiveX2Help />
    </V2Provider>,
    { api, account: me },
  );

beforeEach(() => {
  jest.clearAllMocks();
});

describe('the connected Help (LiveX2Help)', () => {
  it('shows only the server\'s phone and email: Call opens the dialler, Email the mail app', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await draw(fakeApi({ config: configWith(both), callbackRequests: async () => [] }));
    expect(await screen.findByTestId('x2-phone')).toHaveTextContent(/\+91 80 1234 5678/);
    expect(screen.getByTestId('x2-mail')).toHaveTextContent(/hello@laboura\.test/);
    expect(await screen.findByTestId('x2-code')).toHaveTextContent('JS-1234');

    await fireEvent.press(screen.getByTestId('x2-call'));
    expect(openURL).toHaveBeenLastCalledWith('tel:+918012345678');
    await fireEvent.press(screen.getByTestId('x2-email'));
    expect(openURL).toHaveBeenLastCalledWith(`mailto:hello@laboura.test?subject=${encodeURIComponent('Help · JS-1234')}`);

    // Nothing of the sample page: its numbers, its email, its ID, chat or its answers about fees.
    for (const sample of [/4831 8000/, /08048318000/, /91803 12719/, /hello@laboura\.com/, /LB-20481/, /WhatsApp/, /^Chat$/, /₹/, /3 jobs/, /Placement service/, /FFK Tower/]) {
      expect(screen.queryByText(sample)).toBeNull();
    }
    openURL.mockRestore();
  });

  it('hides a way of contact the server does not give', async () => {
    await draw(fakeApi({ config: configWith({ phone: null, email: 'hello@laboura.test' }), callbackRequests: async () => [] }));
    expect(await screen.findByTestId('x2-mail')).toBeTruthy();
    expect(screen.queryByTestId('x2-phone')).toBeNull();
    expect(screen.queryByTestId('x2-call')).toBeNull();
  });

  it('with no contact details from the server it shows none, and a call back can still be asked', async () => {
    const api = fakeApi({ config: configWith(null), callbackRequests: async () => [] });
    await draw(api);
    expect(await screen.findByTestId('x2-callback')).toBeTruthy();
    await waitFor(() => expect(api.config).toHaveBeenCalled());
    expect(screen.queryByTestId('x2-phone')).toBeNull();
    expect(screen.queryByTestId('x2-mail')).toBeNull();
    expect(screen.queryByTestId('x2-company')).toBeNull();
    expect(screen.queryByText(/Laboura Private Limited/i)).toBeNull();
    expect(screen.getByTestId('x2-callback')).toBeTruthy();
  });

  it('a call-back request sends exactly what was picked, and the list then shows the server\'s state', async () => {
    const waiting = request({ id: 'cb-9', topic: 'interview', status: 'open', preferredFrom: '16:00', preferredTo: '21:00', createdAt: '2026-12-06T05:00:00Z', doneAt: null });
    const callbackRequests = jest.fn().mockResolvedValueOnce([]).mockResolvedValue([waiting]);
    const api = fakeApi({ config: configWith(both), callbackRequests, requestCallback: async () => ({ id: 'cb-9' }) });
    await draw(api);
    // The account is loaded: the request is for this profile.
    await screen.findByTestId('x2-code');
    await screen.findByTestId('x2-callback');

    await fireEvent.press(screen.getByTestId('x2-callback'));
    // Nothing is picked yet, so nothing can be sent.
    expect(screen.getByTestId('x2-request-callback')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('x2-request-callback'));
    expect(api.requestCallback).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByText('Interview'));
    expect(screen.getByTestId('x2-request-callback')).not.toBeDisabled();
    // "At a time I choose" needs a time.
    await fireEvent.press(screen.getByText('At a time I choose'));
    expect(screen.getByTestId('x2-request-callback')).toBeDisabled();
    await fireEvent.press(screen.getByText('Evening · 4 PM to 9 PM'));
    await fireEvent.press(screen.getByTestId('x2-request-callback'));

    await waitFor(() => expect(api.requestCallback).toHaveBeenCalledTimes(1));
    expect(api.requestCallback).toHaveBeenCalledWith({ profileId: 'p-js', topic: 'interview', when: 'later', from: '16:00', to: '21:00', note: null });
    // The list is read again from the server and shows its state.
    expect(await screen.findByTestId('x2-request-cb-9')).toHaveTextContent(/Interview.*Asked on Sun 6 Dec, 10:30 AM · call between 4:00 PM and 9:00 PM.*Waiting/);
    expect(screen.getByTestId('x2-waiting')).toBeTruthy();
    // One waiting request at a time on the server: a second one is not offered.
    expect(screen.queryByTestId('x2-callback')).toBeNull();
  });

  it('"As soon as possible" for a business sends the business profile and no time', async () => {
    const api = fakeApi({ callbackRequests: async () => [], requestCallback: async () => ({ id: 'cb-3' }) });
    await draw(api, account({ profiles: [bizProfile] }));
    expect(await screen.findByTestId('x2-code')).toHaveTextContent('BZ-0318');
    await screen.findByTestId('x2-callback');
    await fireEvent.press(screen.getByTestId('x2-callback'));
    await fireEvent.press(screen.getByText('My business'));
    await fireEvent.press(screen.getByTestId('x2-request-callback'));
    await waitFor(() => expect(api.requestCallback).toHaveBeenCalledWith({ profileId: 'p-biz', topic: 'business', when: 'now', from: null, to: null, note: null }));
    expect(await screen.findByTestId('x2-callback-done')).toHaveTextContent('We have your request. Someone from our team will call you.');
    expect(screen.queryByTestId('x2-callback')).toBeNull();
  });

  it('the person\'s own requests show with their real state; a waiting one means no second request', async () => {
    const api = fakeApi({
      callbackRequests: async () => [request({ id: 'cb-2', topic: 'profile_change', status: 'assigned', preferredFrom: '10:00', preferredTo: '12:00', createdAt: '2026-12-06T05:00:00Z', doneAt: null }), request()],
    });
    await draw(api);
    expect(await screen.findByTestId('x2-request-cb-2')).toHaveTextContent(/Change my details.*call between 10:00 AM and 12:00 PM.*Agent will call/);
    expect(screen.getByTestId('x2-request-cb-1')).toHaveTextContent(/Payment.*Asked on Tue 1 Dec, 10:30 AM · done on Tue 1 Dec.*Done/);
    expect(screen.getByTestId('x2-waiting')).toBeTruthy();
    expect(screen.queryByTestId('x2-callback')).toBeNull();
    expect(screen.queryByTestId('x2-callback')).toBeNull();
    expect(api.requestCallback).not.toHaveBeenCalled();
  });

  it('a refused request says so in plain words, never in the server\'s', async () => {
    const refused = new ApiError({ status: 400, messages: ['topic must be one of signup, payment'], body: { code: 'VALIDATION_FAILED', message: 'topic must be one of signup, payment' } });
    const api = fakeApi({ callbackRequests: async () => [], requestCallback: jest.fn().mockRejectedValue(refused) });
    await draw(api);
    await screen.findByTestId('x2-code');
    await screen.findByTestId('x2-callback');
    await fireEvent.press(screen.getByTestId('x2-callback'));
    await fireEvent.press(screen.getByText('Refund'));
    await fireEvent.press(screen.getByTestId('x2-request-callback'));
    expect(await screen.findByTestId('x2-callback-error')).toHaveTextContent('Something went wrong. Please try again.');
    expect(screen.queryByText(/topic must be/)).toBeNull();
    expect(screen.queryByTestId('x2-callback-done')).toBeNull();
  });

  it('a list that cannot be loaded says so and can be tried again', async () => {
    const callbackRequests = jest.fn().mockRejectedValueOnce(networkError()).mockResolvedValue([]);
    await draw(fakeApi({ callbackRequests }));
    expect(await screen.findByText('Could not reach Laboura. Check your internet and try again.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('x2-requests-retry'));
    await waitFor(() => expect(screen.queryByTestId('x2-requests-retry')).toBeNull());
  });

  it('shows the company and its Grievance Officer only as the server sends them', async () => {
    const company: CompanyDetails = {
      legalName: 'Laboura Test Pvt Ltd',
      cin: 'U00000KA2026PTC000000',
      registeredOffice: '1 Test Road, Bengaluru',
      gstin: null,
      grievanceOfficer: { name: 'Test Officer', phone: null, email: 'grievance@laboura.test' },
    };
    await draw(fakeApi({ config: configWith(both, company), callbackRequests: async () => [] }));
    const card = await screen.findByTestId('x2-company');
    expect(card).toHaveTextContent(/Laboura Test Pvt Ltd/);
    expect(card).toHaveTextContent(/CIN U00000KA2026PTC000000/);
    expect(card).toHaveTextContent(/1 Test Road, Bengaluru/);
    expect(card).toHaveTextContent(/Grievance Officer: Test Officer · grievance@laboura\.test/);
    expect(screen.queryByText(/U78100KA2026PTC232414/)).toBeNull();
    expect(screen.queryByText(/Kancharla/)).toBeNull();
  });

  it('the hours are the company\'s own office hours, the same as on the server', async () => {
    const source = readFileSync(join(__dirname, '../../../../src/common/office-hours.ts'), 'utf8');
    expect(source).toContain(`OFFICE_HOURS_TEXT = '${OFFICE_HOURS}'`);
    expect(source).toContain('OFFICE_OPEN_MINUTE = 9 * 60');
    expect(source).toContain('OFFICE_CLOSE_MINUTE = 19 * 60');
    expect(source).toContain('OFFICE_CLOSED_DAYS: readonly number[] = [0]');
    // Saturday 26 Dec 2026, India time.
    expect(officeOpen(Date.parse('2026-12-26T08:59:00+05:30'))).toBe(false);
    expect(officeOpen(Date.parse('2026-12-26T09:00:00+05:30'))).toBe(true);
    expect(officeOpen(Date.parse('2026-12-26T18:59:00+05:30'))).toBe(true);
    expect(officeOpen(Date.parse('2026-12-26T19:00:00+05:30'))).toBe(false);
    expect(officeOpen(Date.parse('2026-12-27T11:00:00+05:30'))).toBe(false);
    await draw();
    expect(await screen.findByTestId('x2-hours')).toHaveTextContent('Mon–Sat, 9 AM–7 PM');
    expect(screen.getByText(/^(Open|Closed) now$/)).toBeTruthy();
  });

  it('a common question opens and shuts its answer', async () => {
    await draw();
    await fireEvent.press(await screen.findByTestId('x2-faq-3'));
    expect(screen.getByTestId('x2-faq-3')).toHaveTextContent(/This app does not show your number/);
    await fireEvent.press(screen.getByTestId('x2-faq-3'));
    expect(screen.queryByText(/This app does not show your number/)).toBeNull();
  });

  it('"Report a problem" is a real call-back request that tells the agent what is reported', async () => {
    const api = fakeApi({ callbackRequests: async () => [], requestCallback: async () => ({ id: 'cb-4' }) });
    await draw(api);
    await screen.findByTestId('x2-code');
    await fireEvent.press(screen.getByTestId('x2-report-0'));
    expect(screen.getByTestId('x2-reporting')).toHaveTextContent('You are reporting: Someone asked me for money');
    await fireEvent.press(screen.getByTestId('x2-request-callback'));
    await waitFor(() => expect(api.requestCallback).toHaveBeenCalledWith({ profileId: 'p-js', topic: 'other', when: 'now', from: null, to: null, note: 'Someone asked me for money' }));
    expect(await screen.findByTestId('x2-callback-done')).toBeTruthy();
    // One request at a time: nothing more is offered while this one waits.
    expect(screen.queryByTestId('x2-report-0')).toBeNull();
  });

  it('"Report this job" opens the report at once and names the job for the agent, never a long number', async () => {
    searchParams.current = { report: 'Cook · 1a2b3c4d' };
    const api = fakeApi({ callbackRequests: async () => [], requestCallback: async () => ({ id: 'cb-5' }) });
    await draw(api);
    expect(await screen.findByTestId('x2-reporting')).toHaveTextContent('You are reporting: Fake job or fake person');
    await fireEvent.press(screen.getByTestId('x2-request-callback'));
    await waitFor(() => expect(api.requestCallback).toHaveBeenCalledWith(expect.objectContaining({ topic: 'other', note: 'Fake job or fake person · Cook · 1a2b3c4d' })));
    searchParams.current = {};
  });

  it('while a request waits nothing can be reported by a second one', async () => {
    await draw(fakeApi({ callbackRequests: async () => [request({ id: 'cb-2', status: 'open', doneAt: null })] }));
    expect(await screen.findByTestId('x2-waiting')).toBeTruthy();
    expect(screen.queryByTestId('x2-report-0')).toBeNull();
  });

  it('Privacy opens the remade privacy page', async () => {
    await draw();
    await fireEvent.press(await screen.findByTestId('x2-privacy'));
    expect(router.push).toHaveBeenCalledWith('/v2/X4Privacy');
  });

  it('writes a request\'s times in 12-hour India time and offers times the server takes', () => {
    expect(requestLine(request())).toBe('Asked on Tue 1 Dec, 10:30 AM · done on Tue 1 Dec');
    expect(requestLine(request({ preferredFrom: '09:00', preferredTo: '12:00', doneAt: null }))).toBe('Asked on Tue 1 Dec, 10:30 AM · call between 9:00 AM and 12:00 PM');
    for (const w of CALL_WINDOWS) {
      expect(w.from).toMatch(/^([01]\d|2[0-3]):[0-5]\d$/);
      expect(w.to).toMatch(/^([01]\d|2[0-3]):[0-5]\d$/);
      expect(w.from < w.to).toBe(true);
    }
  });
});

describe('the switch in X2Help', () => {
  afterEach(() => {
    delete process.env.EXPO_PUBLIC_V2;
  });

  it('every other build still draws the sample page, with no providers', async () => {
    await render(
      <V2Provider>
        <X2Help />
      </V2Provider>,
    );
    expect(screen.getByTestId('x2-help')).toBeTruthy();
    expect(screen.getByText('LB-20481')).toBeTruthy();
  });

  it('the connected build draws the real Help, with none of the sample\'s contact details', async () => {
    process.env.EXPO_PUBLIC_V2 = '1';
    await renderWithApp(
      <V2Provider>
        <X2Help />
      </V2Provider>,
      { api: fakeApi({ config: configWith(both), callbackRequests: async () => [] }), account: account({ profiles: [jsProfile] }) },
    );
    expect(await screen.findByTestId('x2-help-live')).toBeTruthy();
    expect(await screen.findByTestId('x2-phone')).toHaveTextContent(/\+91 80 1234 5678/);
    expect(screen.queryByTestId('x2-help')).toBeNull();
    expect(screen.queryByText(/4831 8000/)).toBeNull();
    expect(screen.queryByText('LB-20481')).toBeNull();
  });
});
