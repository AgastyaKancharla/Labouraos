import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { useLocalSearchParams } from 'expo-router';
import { router, segments } from '@/test/expo-router-mock';
import { kiran, renderWithApp } from '@/test/render';
import { routeTable } from '@/test/selling-fixtures';
import { businessPage, pageVacancy, viewOnlyPage } from '@/test/redesign-fixtures';
import VacancyOtpScreen, { VACANCY_POLL_MS } from '.';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

beforeEach(() => {
  jest.clearAllMocks();
  segments.current = ['(app)', '(tabs)', 'businesses', 'vacancy', '[id]'];
});

afterEach(() => {
  jest.useRealTimers();
});

const raw = (id: string, status: string) => ({ id, code: 'VC', businessId: 'b-1', status, confirmedAt: null, confirmedByName: null });

describe('FA17b a vacancy and its next step', () => {
  it('waiting: uses the code already sent; the owner reads it out; or a link is sent for later; confirmed → Show candidates', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ id: 'vac-2', otp: 'otp-3', last4: '4321' });
    let confirmed = false;
    const { route, calls } = routeTable({
      '/vacancies/vac-2': () => ({ status: 200, body: { ...raw('vac-2', confirmed ? 'open' : 'awaiting_confirmation'), confirmedAt: confirmed ? '2026-11-11T07:10:00Z' : null, confirmedByName: confirmed ? 'Manjunath' : null } }),
      '/field-work/businesses/b-1/page': () => {
        const page = businessPage();
        if (confirmed) page.vacancies[1] = { ...page.vacancies[1], status: 'open', nextStep: { kind: 'show_candidates', shown: 0 } };
        return { status: 200, body: page };
      },
      'POST /vacancies/vac-2/confirm': () => {
        confirmed = true;
        return { status: 201, body: {} };
      },
      'POST /vacancies/vac-2/confirmation-link': { expiresAt: '', sentToLast4: '4321' },
    });
    await renderWithApp(<VacancyOtpScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('vacancy-otp-sent'));
    expect(screen.getByText(/We sent an OTP to Manjunath \(owner, \*\*\*\*\*\*4321\)/)).toBeTruthy();
    expect(screen.getByTestId('show-matches')).toBeDisabled();
    // Rev 211: "Send on WhatsApp" (SMS as backup) or the small "Send by SMS".
    await fireEvent.press(screen.getByTestId('send-link-sms'));
    await waitFor(() => expect(screen.getByTestId('send-link')).toHaveTextContent(/Link sent to \*\*\*\*\*\*4321/));
    await fireEvent.changeText(screen.getByTestId('vacancy-otp-code'), '714026');
    await waitFor(() => screen.getByTestId('vacancy-confirmed'));
    expect(calls).toContainEqual({ method: 'POST', path: '/vacancies/vac-2/confirm', body: { otpRequestId: 'otp-3', code: '714026', method: 'code_on_visit' } });
    expect(screen.getByTestId('show-matches')).not.toBeDisabled();
    await fireEvent.press(screen.getByTestId('show-matches'));
    expect(router.replace).toHaveBeenCalledWith('/businesses/candidates/b-1?vacancyId=vac-2');
  });

  it('1 Dec: below the legal minimum, the owner ticks on the phone before his code confirms', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ id: 'vac-2', otp: 'otp-3', last4: '4321' });
    const { route, calls } = routeTable({
      '/vacancies/vac-2': { ...raw('vac-2', 'awaiting_confirmation') },
      '/field-work/businesses/b-1/page': () => {
        const page = businessPage();
        page.vacancies[1] = { ...page.vacancies[1], belowLegalMinimum: true };
        return { status: 200, body: page };
      },
      'POST /vacancies/vac-2/confirm': {},
    });
    await renderWithApp(<VacancyOtpScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('vacancy-owner-accepts'));
    await fireEvent.changeText(screen.getByTestId('vacancy-otp-code'), '714026');
    await waitFor(() => expect(screen.getByText(/Hand the phone to the owner/)).toBeTruthy());
    expect(calls.some((c) => c.path === '/vacancies/vac-2/confirm')).toBe(false);
    await fireEvent.press(screen.getByTestId('vacancy-owner-accepts'));
    await fireEvent.press(screen.getByTestId('vacancy-otp-verify'));
    await waitFor(() =>
      expect(calls).toContainEqual({ method: 'POST', path: '/vacancies/vac-2/confirm', body: { otpRequestId: 'otp-3', code: '714026', method: 'code_on_visit', acceptBelowMinimum: true } }),
    );
  });

  it('draft from the business form: "Check and send to owner" moves it on, then the owner’s code is entered here (never "this one is draft")', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ id: 'vac-1' });
    const { route, calls } = routeTable({
      '/vacancies/vac-1': raw('vac-1', 'draft'),
      '/field-work/businesses/b-1/page': businessPage(),
      'POST /vacancies/vac-1/submit-for-confirmation': { id: 'vac-1', code: 'VC-00031', status: 'awaiting_confirmation', confirmation: { otpRequestId: 'otp-7', sentToLast4: '4321', contactName: 'Manjunath' } },
    });
    await renderWithApp(<VacancyOtpScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('vacancy-draft'));
    expect(screen.getByTestId('vacancy-draft')).toHaveTextContent(/Read the details to Manjunath/);
    expect(screen.queryByTestId('vacancy-otp-send')).toBeNull();
    await fireEvent.press(screen.getByTestId('vacancy-send'));
    await waitFor(() => screen.getByTestId('vacancy-otp-sent'));
    expect(calls).toContainEqual({ method: 'POST', path: '/vacancies/vac-1/submit-for-confirmation', body: {} });
    expect(calls.some((c) => c.path.includes('/confirmation/send-code'))).toBe(false);
    expect(screen.getByText(/We sent an OTP to Manjunath/)).toBeTruthy();
  });

  it('a draft whose salary is below the legal minimum needs the "owner told" tick; a server refusal is explained', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ id: 'vac-1' });
    const page = businessPage({ vacancies: [pageVacancy({ nextStep: { kind: 'send_to_owner', missing: [], needsMinimumWageTick: true, legalMinimumPaise: 1600000 } })] });
    const { route } = routeTable({
      '/vacancies/vac-1': raw('vac-1', 'draft'),
      '/field-work/businesses/b-1/page': page,
      'POST /vacancies/vac-1/submit-for-confirmation': () => ({ status: 400, body: { statusCode: 400, code: 'DRAFT_CHANGED', message: 'changed' } }),
    });
    await renderWithApp(<VacancyOtpScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('vacancy-send'));
    expect(screen.getByTestId('vacancy-send')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('vacancy-told'));
    await fireEvent.press(screen.getByTestId('vacancy-send'));
    await waitFor(() => expect(screen.getByTestId('vacancy-send-error')).toHaveTextContent(/changed just now/));
  });

  it('29 Nov: an open vacancy can be changed; below the legal minimum the tick is asked; then the owner confirms again', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ id: 'vac-1' });
    let status = 'open';
    const page = () => businessPage({ vacancies: [pageVacancy({ status, nextStep: { kind: 'enter_code', linkSentAt: null, linkExpiresAt: null, sentToLast4: '4321' } as never })] });
    let patches = 0;
    const { route, calls } = routeTable({
      '/vacancies/vac-1': () => ({ status: 200, body: { ...raw('vac-1', status), confirmedAt: status === 'open' ? '2026-11-29T07:10:00Z' : null, confirmedByName: status === 'open' ? 'Manjunath' : null } }),
      '/field-work/businesses/b-1/page': () => ({ status: 200, body: page() }),
      'PATCH /vacancies/vac-1': (init: RequestInit) => {
        patches += 1;
        const body = JSON.parse(String(init.body));
        if (!body.ownerToldMinimumWage) {
          return { status: 400, body: { statusCode: 400, code: 'MINIMUM_WAGE_TICK_REQUIRED', message: 'below', legalMinimumPaise: 2337600 } };
        }
        status = 'awaiting_confirmation';
        return { status: 200, body: { id: 'vac-1', status } };
      },
    });
    await renderWithApp(<VacancyOtpScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('vacancy-edit-open'));
    await fireEvent.press(screen.getByTestId('vacancy-edit-open'));
    await fireEvent.press(screen.getByTestId('vacancy-edit-save'));
    await waitFor(() => screen.getByTestId('vacancy-edit-below'));
    expect(screen.getByTestId('vacancy-edit-below')).toHaveTextContent(/23,376/);
    expect(screen.getByTestId('vacancy-edit-save')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('vacancy-edit-told'));
    await fireEvent.press(screen.getByTestId('vacancy-edit-save'));
    await waitFor(() => screen.getByTestId('vacancy-edited'));
    expect(patches).toBe(2);
    expect(calls.filter((c) => c.method === 'PATCH').at(-1)!.body).toMatchObject({ headcount: 2, salaryMinPaise: 1500000, salaryMaxPaise: 1800000, startDate: '2026-11-20', ownerToldMinimumWage: true });
    // Back to waiting: the owner's code step shows again, and candidates stay locked.
    await waitFor(() => screen.getByTestId('vacancy-otp-send'));
    expect(screen.getByTestId('show-matches')).toBeDisabled();
  });

  it('4 Dec: after "Save — owner confirms again" the waiting step and the new details show at once, even while the reload is slow', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ id: 'vac-1' });
    let saved = false;
    const row = () =>
      pageVacancy(
        saved
          ? { status: 'awaiting_confirmation', salaryMinPaise: 1700000, startDate: '2026-12-05', nextStep: { kind: 'enter_code', linkSentAt: null, linkExpiresAt: null, sentToLast4: '4321' } }
          : { status: 'open', startDate: '2026-12-03', confirmedAt: '2026-12-03T05:00:00Z', nextStep: { kind: 'show_candidates', shown: 0 } },
      );
    const { route, calls } = routeTable({
      '/vacancies/vac-1': () => ({ status: 200, body: { ...raw('vac-1', saved ? 'awaiting_confirmation' : 'open'), confirmedAt: saved ? null : '2026-12-03T05:00:00Z', confirmedByName: saved ? null : 'Manjunath' } }),
      '/field-work/businesses/b-1/page': () => ({ status: 200, body: businessPage({ vacancies: [row()] }) }),
      'PATCH /vacancies/vac-1': () => {
        saved = true;
        // The server's answer: the saved row, back to waiting for the owner.
        return { status: 200, body: { id: 'vac-1', status: 'awaiting_confirmation', headcount: 2, salaryMinPaise: 1700000, salaryMaxPaise: 1800000, startDate: '2026-12-05T00:00:00.000Z', confirmedAt: null, confirmedByName: null, ownerMustConfirmAgain: true } };
      },
    });
    const { fetchImpl, queryClient } = await renderWithApp(<VacancyOtpScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('vacancy-confirmed'));
    expect(screen.getByText(/from Thu 3 Dec/)).toBeTruthy();
    const invalidate = jest.spyOn(queryClient, 'invalidateQueries');
    await fireEvent.press(screen.getByTestId('vacancy-edit-open'));
    await fireEvent.changeText(screen.getByTestId('vacancy-edit-salary-min'), '17000');
    // Weak signal: the reload after the save does not come back yet.
    const answer = fetchImpl.getMockImplementation()!;
    fetchImpl.mockImplementation((input, init = {}) => (String(input).endsWith('/vacancies/vac-1') && init.method === 'PATCH' ? answer(input, init) : new Promise<Response>(() => undefined)));
    await fireEvent.press(screen.getByTestId('vacancy-edit-save'));
    await waitFor(() => screen.getByTestId('vacancy-edited'));
    expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(1);
    expect(screen.queryByTestId('vacancy-confirmed')).toBeNull();
    expect(screen.getByTestId('vacancy-otp-send')).toBeTruthy();
    expect(screen.getByTestId('vacancy-watching')).toBeTruthy();
    expect(screen.getByTestId('show-matches')).toBeDisabled();
    expect(screen.getByText(/from Sat 5 Dec/)).toBeTruthy();
    expect(screen.queryByText(/from Thu 3 Dec/)).toBeNull();
    expect(screen.getByText(/17,000/)).toBeTruthy();
    // …and this screen, the business page, Today and Needs you now are read again.
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['selling'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['field-work'] });
  });

  it('4 Dec: a save whose answer never came (no signal, timed out) reads the vacancy again, so a change that did reach the server shows', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ id: 'vac-1' });
    let saved = false;
    const { route } = routeTable({
      '/vacancies/vac-1': () => ({ status: 200, body: { ...raw('vac-1', saved ? 'awaiting_confirmation' : 'open'), confirmedAt: saved ? null : '2026-12-03T05:00:00Z', confirmedByName: saved ? null : 'Manjunath' } }),
      '/field-work/businesses/b-1/page': () => ({
        status: 200,
        body: businessPage({
          vacancies: [
            pageVacancy(saved
              ? { status: 'awaiting_confirmation', startDate: '2026-12-05', nextStep: { kind: 'enter_code', linkSentAt: null, linkExpiresAt: null, sentToLast4: '4321' } }
              : { status: 'open', startDate: '2026-12-03', nextStep: { kind: 'show_candidates', shown: 0 } }),
          ],
        }),
      }),
    });
    const { fetchImpl } = await renderWithApp(<VacancyOtpScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('vacancy-confirmed'));
    await fireEvent.press(screen.getByTestId('vacancy-edit-open'));
    const answer = fetchImpl.getMockImplementation()!;
    fetchImpl.mockImplementation((input, init = {}) => {
      if (init.method === 'PATCH') {
        saved = true; // the server saved it, but the answer is lost on the way back
        return Promise.reject(new TypeError('Network request failed'));
      }
      return answer(input, init);
    });
    await fireEvent.press(screen.getByTestId('vacancy-edit-save'));
    await waitFor(() => expect(screen.queryByTestId('vacancy-confirmed')).toBeNull());
    await waitFor(() => screen.getByText(/from Sat 5 Dec/));
    expect(screen.getByTestId('show-matches')).toBeDisabled();
  });

  it('another agent’s business: view only, no code, no link', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ id: 'vac-1' });
    const { route } = routeTable({ '/vacancies/vac-1': raw('vac-1', 'awaiting_confirmation'), '/field-work/businesses/b-1/page': viewOnlyPage() });
    await renderWithApp(<VacancyOtpScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('vacancy-view-only'));
    expect(screen.queryByTestId('vacancy-otp-send')).toBeNull();
    expect(screen.queryByTestId('send-link')).toBeNull();
    expect(screen.getByTestId('show-matches')).toBeDisabled();
  });

  it('waiting: looks again every few seconds, shows the owner\'s confirmation from his link, refreshes the business page, then stops (A3)', async () => {
    jest.useFakeTimers();
    (useLocalSearchParams as jest.Mock).mockReturnValue({ id: 'vac-2', otp: 'otp-3', last4: '4321' });
    let confirmed = false;
    let reads = 0;
    const { route } = routeTable({
      '/vacancies/vac-2': () => {
        reads += 1;
        return { status: 200, body: { ...raw('vac-2', confirmed ? 'open' : 'awaiting_confirmation'), confirmedAt: confirmed ? '2026-11-11T07:10:00Z' : null, confirmedByName: confirmed ? 'Manjunath' : null } };
      },
      '/field-work/businesses/b-1/page': () => {
        const page = businessPage();
        if (confirmed) page.vacancies[1] = { ...page.vacancies[1], status: 'open', nextStep: { kind: 'show_candidates', shown: 0 } };
        return { status: 200, body: page };
      },
    });
    const { queryClient } = await renderWithApp(<VacancyOtpScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('vacancy-otp-sent'));
    expect(screen.getByTestId('vacancy-watching')).toBeTruthy();
    const invalidate = jest.spyOn(queryClient, 'invalidateQueries');
    const before = reads;
    await act(async () => {
      await jest.advanceTimersByTimeAsync(VACANCY_POLL_MS + 100);
    });
    expect(reads).toBeGreaterThan(before);
    expect(screen.queryByTestId('vacancy-confirmed')).toBeNull();
    // The owner confirms from the SMS link, on his own phone.
    confirmed = true;
    await act(async () => {
      await jest.advanceTimersByTimeAsync(VACANCY_POLL_MS + 100);
    });
    await waitFor(() => screen.getByTestId('vacancy-confirmed'));
    expect(screen.getByTestId('vacancy-confirmed')).toHaveTextContent(/Manjunath/);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['field-work'] });
    expect(screen.getByTestId('show-matches')).not.toBeDisabled();
    const afterConfirm = reads;
    await act(async () => {
      await jest.advanceTimersByTimeAsync(VACANCY_POLL_MS * 3);
    });
    expect(reads).toBe(afterConfirm);
  });

  it('stops looking once the screen is closed (A3)', async () => {
    jest.useFakeTimers();
    (useLocalSearchParams as jest.Mock).mockReturnValue({ id: 'vac-2', otp: 'otp-3', last4: '4321' });
    let reads = 0;
    const { route } = routeTable({
      '/vacancies/vac-2': () => {
        reads += 1;
        return { status: 200, body: raw('vac-2', 'awaiting_confirmation') };
      },
      '/field-work/businesses/b-1/page': businessPage(),
    });
    const { unmount } = await renderWithApp(<VacancyOtpScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('vacancy-otp-sent'));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(VACANCY_POLL_MS + 100);
    });
    expect(reads).toBeGreaterThan(1);
    await act(async () => {
      unmount();
    });
    const closedAt = reads;
    await act(async () => {
      await jest.advanceTimersByTimeAsync(VACANCY_POLL_MS * 3);
    });
    expect(reads).toBe(closedAt);
  });

  it('a draft or a confirmed vacancy is not polled', async () => {
    jest.useFakeTimers();
    (useLocalSearchParams as jest.Mock).mockReturnValue({ id: 'vac-1' });
    let reads = 0;
    const { route } = routeTable({
      '/vacancies/vac-1': () => {
        reads += 1;
        return { status: 200, body: raw('vac-1', 'draft') };
      },
      '/field-work/businesses/b-1/page': businessPage(),
    });
    await renderWithApp(<VacancyOtpScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('vacancy-draft'));
    const first = reads;
    await act(async () => {
      await jest.advanceTimersByTimeAsync(VACANCY_POLL_MS * 3);
    });
    expect(reads).toBe(first);
  });
});
