import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { ApiError } from '@/api/errors';
import { searchParams } from '@/test/expo-router-mock';
import { account, bizProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import { mockInterviewToken, mockStepsApi, onMockInterview } from '@/verify/mockSteps';
import type { StepsApi } from '@/verify/stepsApi';
import { StepsApiProvider } from '@/verify/StepsApiProvider';
import InterviewResultScreen from './index';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

const IV = 'iv-p-biz-1';
const results: [string, string, string | null][] = [];
let slot = { startsAt: '2026-11-01T06:30:00Z', endsAt: '2026-11-01T07:30:00Z' };

function spiedSteps(legalMinimumPaise: number | null = null): jest.Mocked<StepsApi> {
  onMockInterview(
    (id) => (id === IV ? { id, candidateFirstName: 'Ravi', businessName: 'Hotel Annapoorna', job: 'Cook', ...slot, salaryMinPaise: 1_500_000, legalMinimumPaise } : null),
    (id, result, reason) => void results.push([id, result, reason]),
  );
  const steps = mockStepsApi(0);
  for (const key of Object.keys(steps) as (keyof StepsApi)[]) jest.spyOn(steps, key);
  return steps as jest.Mocked<StepsApi>;
}

async function renderResult(steps: StepsApi, link?: () => Promise<{ url: string }>) {
  searchParams.current = { profileId: 'p-biz', interviewId: IV };
  const api = fakeApi({ interviewResultLink: link ?? (async () => ({ url: `https://app.test/p/interview-result/${mockInterviewToken(IV)}` })) });
  return renderWithApp(
    <StepsApiProvider api={steps}>
      <InterviewResultScreen />
    </StepsApiProvider>,
    { api, account: account({ profiles: [bizProfile] }), activeProfileId: 'p-biz' },
  );
}

async function confirmWithCode() {
  await fireEvent.press(screen.getByTestId('iv-result-otp-send'));
  await fireEvent.changeText(await screen.findByTestId('iv-result-otp-code'), '123456');
}

beforeEach(() => {
  jest.clearAllMocks();
  results.length = 0;
  slot = { startsAt: '2026-11-01T06:30:00Z', endsAt: '2026-11-01T07:30:00Z' };
});

describe('Interview result in the app (26 Nov)', () => {
  it('happened → Selected with salary and joining date → code; "Pay now" shows but is switched off', async () => {
    const steps = spiedSteps();
    const { api } = await renderResult(steps);
    expect(await screen.findByTestId('iv-result-form')).toHaveTextContent(/Ravi · Cook interview/);
    expect(api.interviewResultLink).toHaveBeenCalledWith('p-biz', IV);

    // Nothing answered yet: the code is not sent.
    await fireEvent.press(screen.getByTestId('iv-result-otp-send'));
    expect(await screen.findByText('Answer the questions above first.')).toBeTruthy();
    expect(steps.sendInterviewResultOtp).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId('iv-result-happened-yes'));
    await fireEvent.press(screen.getByTestId('iv-result-decision-selected'));
    expect(screen.getByTestId('iv-result-salary').props.value).toBe('15,000'); // starts at the vacancy's salary
    await fireEvent.changeText(screen.getByTestId('iv-result-salary'), '16000');
    await fireEvent.changeText(screen.getByTestId('iv-result-joining-type'), '15/01/2030');
    await confirmWithCode();
    await waitFor(() =>
      expect(steps.submitInterviewResult).toHaveBeenCalledWith(mockInterviewToken(IV), expect.stringMatching(/^otp-/), '123456', {
        result: 'selected',
        selectedSalaryPaise: 1_600_000,
        selectedJoiningDate: '2030-01-15T00:00:00.000Z',
      }),
    );
    expect(await screen.findByTestId('iv-result-done')).toHaveTextContent(/Ravi is selected/);
    // 5 Dec: no dead "Pay now (coming soon)" button; the fee's payment link goes by SMS / WhatsApp.
    expect(screen.queryByTestId('iv-result-pay-now')).toBeNull();
    expect(screen.getByTestId('iv-result-pay-body')).toHaveTextContent(/payment link/);
    expect(results).toEqual([[IV, 'selected', null]]);
    await fireEvent.press(screen.getByTestId('iv-result-home'));
    expect(router.replace).toHaveBeenCalledWith('/home');
  });

  it('21 Dec 2026: Selected below the legal minimum shows the warning and needs the tick; below the job post it says our team checks it', async () => {
    const steps = spiedSteps(1_200_000);
    await renderResult(steps);
    await fireEvent.press(await screen.findByTestId('iv-result-happened-yes'));
    await fireEvent.press(screen.getByTestId('iv-result-decision-selected'));
    // At the vacancy's own salary (₹15,000, above the ₹12,000 minimum): no warning, no note.
    expect(screen.queryByTestId('iv-result-min-wage')).toBeNull();
    expect(screen.queryByTestId('iv-result-below-offer')).toBeNull();
    await fireEvent.changeText(screen.getByTestId('iv-result-salary'), '13000');
    expect(screen.queryByTestId('iv-result-min-wage')).toBeNull();
    expect(screen.getByTestId('iv-result-below-offer')).toHaveTextContent('Lower than the ₹15,000 a month in your job post. Our team will check it with you and Ravi.');
    await fireEvent.changeText(screen.getByTestId('iv-result-salary'), '8000');
    expect(screen.getByTestId('iv-result-min-wage')).toHaveTextContent(/Below the legal minimum wage/);
    expect(screen.getByTestId('iv-result-min-wage')).toHaveTextContent(/₹12,000/);
    await fireEvent.changeText(screen.getByTestId('iv-result-joining-type'), '15/01/2030');
    // Without the tick the code is not sent.
    await fireEvent.press(screen.getByTestId('iv-result-otp-send'));
    expect(await screen.findByText('Answer the questions above first.')).toBeTruthy();
    expect(steps.sendInterviewResultOtp).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('iv-result-min-wage-tick'));
    await confirmWithCode();
    await waitFor(() =>
      expect(steps.submitInterviewResult).toHaveBeenCalledWith(mockInterviewToken(IV), expect.stringMatching(/^otp-/), '123456', {
        result: 'selected',
        selectedSalaryPaise: 800_000,
        selectedJoiningDate: '2030-01-15T00:00:00.000Z',
        ownerToldMinimumWage: true,
      }),
    );
    expect(await screen.findByTestId('iv-result-done')).toHaveTextContent(/Ravi is selected/);
  });

  it('Not selected needs a reason; then "we will send more profiles"', async () => {
    const steps = spiedSteps();
    await renderResult(steps);
    await fireEvent.press(await screen.findByTestId('iv-result-happened-yes'));
    await fireEvent.press(screen.getByTestId('iv-result-decision-not_selected'));
    await fireEvent.press(screen.getByTestId('iv-result-reason-salary_expectation'));
    await confirmWithCode();
    await waitFor(() => expect(steps.submitInterviewResult).toHaveBeenCalledWith(expect.any(String), expect.any(String), '123456', { result: 'not_selected', resultReason: 'salary_expectation' }));
    expect(await screen.findByTestId('iv-result-done')).toHaveTextContent(/more profiles in the coming days/);
    expect(screen.queryByTestId('iv-result-pay')).toBeNull();
  });

  it('did not happen: "did not come" is sent', async () => {
    const steps = spiedSteps();
    await renderResult(steps);
    await fireEvent.press(await screen.findByTestId('iv-result-happened-no'));
    await confirmWithCode();
    await waitFor(() => expect(steps.submitInterviewResult).toHaveBeenCalledWith(expect.any(String), expect.any(String), '123456', { result: 'candidate_no_show' }));
    expect(await screen.findByTestId('iv-result-done')).toHaveTextContent(/more profiles/);
  });

  it('"did not come" waits for the end of the slot (it costs him his refund): a walk-in window still running', async () => {
    const start = Date.now() - 90 * 60_000;
    slot = { startsAt: new Date(start).toISOString(), endsAt: new Date(start + 8 * 60 * 60_000).toISOString() };
    const steps = spiedSteps();
    await renderResult(steps);
    expect(await screen.findByTestId('iv-result-happened-yes')).toBeTruthy();
    expect(screen.queryByTestId('iv-result-happened-no')).toBeNull();
    expect(screen.getByTestId('iv-result-no-show-later')).toHaveTextContent(/If Ravi did not come, you can mark it after/);
  });

  it('too early: the server says when it opens', async () => {
    const steps = spiedSteps();
    await renderResult(steps, async () => {
      throw new ApiError({ status: 409, messages: ['You can give the result after the interview'], body: { statusCode: 409, code: 'NOT_ALLOWED', message: 'x', opensAt: '2026-11-26T07:30:00.000Z' } });
    });
    expect(await screen.findByTestId('iv-result-early')).toHaveTextContent(/about an hour after the interview starts/);
    expect(steps.interviewResultDetails).not.toHaveBeenCalled();
  });

  it('already given (on WhatsApp) or closed: says so instead of "too early"', async () => {
    const steps = spiedSteps();
    await renderResult(steps, async () => {
      throw new ApiError({ status: 409, messages: ['This interview is no longer waiting for a result'], body: { statusCode: 409, code: 'NOT_ALLOWED', message: 'x' } });
    });
    expect(await screen.findByTestId('iv-result-closed')).toHaveTextContent(/already given/);
    expect(screen.queryByTestId('iv-result-retry')).toBeNull();
  });
});
