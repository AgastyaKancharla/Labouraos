import { fireEvent, render, screen } from '@testing-library/react-native';
import { Alert, Text } from 'react-native';
import { router, searchParams } from '@/test/expo-router-mock';
import { V2Provider, useV2 } from '../store';
import J2Home from './J2Home';
import J2fSalaryNudge from './J2fSalaryNudge';
import J3Jobs from './J3Jobs';
import J4Job from './J4Job';
import J5Requests from './J5Requests';
import P1Pay from './P1Pay';
import Q1Payment from './Q1Payment';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

/** Shows what the sample store remembers, so a test can read it. */
function StoreProbe() {
  const { s } = useV2();
  return <Text>{`store: ${s.jsPaid ? 'paid' : 'not paid'}, ${s.jsUsed} used`}</Text>;
}

/** Catches the "Not in this sample yet" notice, so a test can see that a button answered. */
const catchNotice = () => jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);

describe('v2 job seeker app: home, jobs, Interested, pay', () => {
  let notice: ReturnType<typeof catchNotice>;

  beforeEach(() => {
    searchParams.current = {};
    router.push.mockClear();
    notice = catchNotice();
  });

  afterEach(() => {
    notice.mockRestore();
  });

  // ---------------------------------------------------------------- J2Home

  it('home: a new person is asked to complete the profile', async () => {
    await render(<J2Home />);
    expect(screen.getByText('Take a selfie and show your ID')).toBeTruthy();
    expect(screen.getByText('Not verified yet')).toBeTruthy();
    expect(screen.queryByText('Latest')).toBeNull();
  });

  it('home: verified shows the pay-once card', async () => {
    searchParams.current = { state: 'Verified' };
    await render(<J2Home />);
    expect(screen.getByText('Start your job search · ₹499')).toBeTruthy();
    expect(screen.getByText('VERIFIED')).toBeTruthy();
    expect(screen.queryByText('Take a selfie and show your ID')).toBeNull();
  });

  it('home: search active shows the days left and the next interview', async () => {
    searchParams.current = { state: 'Search active' };
    await render(<J2Home />);
    expect(screen.getByText('Your job search is on')).toBeTruthy();
    expect(screen.getByText('Next interview')).toBeTruthy();
    expect(screen.getByText('Reply now')).toBeTruthy();
  });

  it('home: joined asks if he is still working', async () => {
    searchParams.current = { state: 'Joined' };
    await render(<J2Home />);
    expect(screen.getByText('You got the job')).toBeTruthy();
    expect(screen.getByText('Yes, still working')).toBeTruthy();
    expect(screen.queryByText('Jobs for you')).toBeNull();
  });

  it('home: refund due shows the refund steps', async () => {
    searchParams.current = { state: 'Refund due' };
    await render(<J2Home />);
    expect(screen.getByText('You chose your ₹499 back')).toBeTruthy();
    expect(screen.getByText('Quick check')).toBeTruthy();
  });

  it('home: with no starting state it follows the sample store', async () => {
    await render(
      <V2Provider start={{ jsVerified: true, jsPaid: true }}>
        <J2Home />
      </V2Provider>,
    );
    expect(screen.getByText('Your job search is on')).toBeTruthy();
  });

  it('home: the main button opens the next step', async () => {
    await render(<J2Home />);
    await fireEvent.press(screen.getByTestId('j2-next'));
    expect(router.push).toHaveBeenCalledWith('/v2/J9Verify');
  });

  it('home: drawn from the store, "Your 3 jobs" follows the store', async () => {
    await render(
      <V2Provider start={{ jsVerified: true, jsPaid: true, jsUsed: 1 }}>
        <J2Home />
      </V2Provider>,
    );
    expect(screen.getByText('1 used · 2 left')).toBeTruthy();
    expect(screen.queryByText('2 used · 1 left')).toBeNull();
  });

  it('home: the jobs used never show more than 3', async () => {
    await render(
      <V2Provider start={{ jsVerified: true, jsPaid: true, jsUsed: 7 }}>
        <J2Home />
      </V2Provider>,
    );
    expect(screen.getByText('3 used · 0 left')).toBeTruthy();
  });

  it('home: an artboard keeps the fixed "2 used · 1 left"', async () => {
    searchParams.current = { state: 'Search active' };
    await render(
      <V2Provider start={{ jsVerified: true, jsPaid: true, jsUsed: 0 }}>
        <J2Home />
      </V2Provider>,
    );
    expect(screen.getByText('2 used · 1 left')).toBeTruthy();
  });

  it('home: "Yes, still working" says it is not in this sample yet', async () => {
    searchParams.current = { state: 'Joined' };
    await render(<J2Home />);
    await fireEvent.press(screen.getByTestId('j2-still-working'));
    expect(notice).toHaveBeenCalledTimes(1);
    expect(notice.mock.calls[0][0]).toBe('Not in this sample yet');
  });

  // ---------------------------------------------------------------- J2fSalaryNudge

  it('salary reminder: starts with no jobs at the salary asked', async () => {
    await render(<J2fSalaryNudge />);
    expect(screen.getByText('Lowest salary you will take')).toBeTruthy();
    expect(screen.getByText('0 jobs at ₹40,000. Tap − to see jobs appear.')).toBeTruthy();
    expect(screen.getByText('Save')).toBeTruthy();
  });

  it('salary reminder: lowering the salary brings jobs', async () => {
    await render(<J2fSalaryNudge />);
    for (let i = 0; i < 9; i += 1) {
      await fireEvent.press(screen.getByLabelText('Lower'));
    }
    expect(screen.getByText('2 jobs available at ₹22,000')).toBeTruthy();
    expect(screen.getByText('Save and show 2 jobs')).toBeTruthy();
  });

  // ---------------------------------------------------------------- J3Jobs

  it('jobs: shows the salary wanted and the jobs that pay it', async () => {
    await render(<J3Jobs />);
    expect(screen.getByText('Salary you want')).toBeTruthy();
    expect(screen.getByText('4 match you')).toBeTruthy();
    expect(screen.getByText('Lower to ₹14,000 to see 2 more jobs')).toBeTruthy();
  });

  it('jobs: raising the salary lowers the count shown', async () => {
    await render(<J3Jobs />);
    expect(screen.getByText('4 match you')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Raise salary'));
    expect(screen.getByText('3 match you')).toBeTruthy();
    expect(screen.queryByText('4 match you')).toBeNull();
  });

  it('jobs: a salary no business pays shows the empty state', async () => {
    await render(<J3Jobs />);
    for (let i = 0; i < 7; i += 1) {
      await fireEvent.press(screen.getByLabelText('Raise salary'));
    }
    expect(screen.getByText('0 match you')).toBeTruthy();
    expect(screen.getByText('No jobs at this salary yet')).toBeTruthy();
  });

  it('jobs: adding places says it is not in this sample yet', async () => {
    await render(<J3Jobs />);
    await fireEvent.press(screen.getByTestId('j3-add-places'));
    expect(notice).toHaveBeenCalledTimes(1);
  });

  // ---------------------------------------------------------------- J4Job

  it('job details: shows the job and the pay-once button', async () => {
    await render(<J4Job />);
    expect(screen.getByText('You see this after you both say yes')).toBeTruthy();
    expect(screen.getByText("I'm interested · pay ₹499 once")).toBeTruthy();
  });

  it('job details: Interested opens the pay sheet, and paying sends the interest', async () => {
    await render(<J4Job />);
    await fireEvent.press(screen.getByTestId('j4-cta'));
    expect(screen.getByText('Pay once, then say Interested')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('j4-pay'));
    expect(screen.getByText('Interest sent to the business')).toBeTruthy();
    expect(screen.queryByText('Pay once, then say Interested')).toBeNull();
  });

  it('job details: someone who already paid sends the interest with no sheet', async () => {
    searchParams.current = { alreadyPaid: '1' };
    await render(<J4Job />);
    expect(screen.getByText('You already paid the Placement service fee.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('j4-cta'));
    expect(screen.getByText('Interest sent to the business')).toBeTruthy();
    expect(screen.queryByText('Pay once, then say Interested')).toBeNull();
  });

  it('job details: Interested by someone who paid uses one more of the 3 jobs', async () => {
    await render(
      <V2Provider start={{ jsVerified: true, jsPaid: true, jsUsed: 1 }}>
        <J4Job />
        <StoreProbe />
      </V2Provider>,
    );
    expect(screen.getByText('store: paid, 1 used')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('j4-cta'));
    expect(screen.getByText('Interest sent to the business')).toBeTruthy();
    expect(screen.getByText('store: paid, 2 used')).toBeTruthy();
  });

  it('job details: with all 3 jobs used the button is off and says where to go', async () => {
    await render(
      <V2Provider start={{ jsVerified: true, jsPaid: true, jsUsed: 3 }}>
        <J4Job />
        <StoreProbe />
      </V2Provider>,
    );
    expect(screen.getByText('You have used your 3 jobs')).toBeTruthy();
    expect(screen.getByTestId('j4-cta')).toBeDisabled();
    expect(screen.getByText('If they did not work out, choose your ₹499 back or 3 more jobs in My jobs.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('j4-cta'));
    expect(screen.queryByText('Interest sent to the business')).toBeNull();
    expect(screen.getByText('store: paid, 3 used')).toBeTruthy();
  });

  it('job details: after Interested, Call Laboura opens Help', async () => {
    searchParams.current = { alreadyPaid: '1' };
    await render(<J4Job />);
    await fireEvent.press(screen.getByTestId('j4-cta'));
    await fireEvent.press(screen.getByTestId('j4-call'));
    expect(router.push).toHaveBeenCalledWith('/v2/X2Help');
  });

  // ---------------------------------------------------------------- J5Requests

  it('requests: shows the business that is interested', async () => {
    await render(<J5Requests />);
    expect(screen.getByText('A restaurant in JP Nagar is interested in you')).toBeTruthy();
    expect(screen.getByText("Yes, I'm interested · pay ₹499 once")).toBeTruthy();
  });

  it('requests: someone who already paid has nothing to pay', async () => {
    searchParams.current = { alreadyPaid: '1' };
    await render(<J5Requests />);
    expect(screen.getByText('You already paid the Placement service fee.')).toBeTruthy();
    expect(screen.getByText("Yes, I'm interested")).toBeTruthy();
  });

  it('requests: Not interested opens the reasons, and Send says no', async () => {
    await render(<J5Requests />);
    await fireEvent.press(screen.getByTestId('j5-decline'));
    expect(screen.getByText('Why not this job?')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('j5-send'));
    expect(screen.getByText('You said no to this one.')).toBeTruthy();
    expect(screen.queryByText('Why not this job?')).toBeNull();
  });

  it('requests: saying yes shows that Laboura is fixing the interview', async () => {
    await render(<J5Requests />);
    await fireEvent.press(screen.getByTestId('j5-accept'));
    expect(screen.getByText('You both said yes · Laboura is fixing the interview')).toBeTruthy();
  });

  it('requests: saying yes uses one more of the 3 jobs, never more than 3', async () => {
    await render(
      <V2Provider start={{ jsVerified: true, jsPaid: true, jsUsed: 2 }}>
        <J5Requests />
        <StoreProbe />
      </V2Provider>,
    );
    await fireEvent.press(screen.getByTestId('j5-accept'));
    expect(screen.getByText('store: paid, 3 used')).toBeTruthy();
  });

  it('requests: saying yes with 3 jobs used keeps the count at 3', async () => {
    await render(
      <V2Provider start={{ jsVerified: true, jsPaid: true, jsUsed: 3 }}>
        <J5Requests />
        <StoreProbe />
      </V2Provider>,
    );
    await fireEvent.press(screen.getByTestId('j5-accept'));
    expect(screen.getByText('You both said yes · Laboura is fixing the interview')).toBeTruthy();
    expect(screen.getByText('store: paid, 3 used')).toBeTruthy();
  });

  // ---------------------------------------------------------------- P1Pay

  it('pay: a job seeker sees what the ₹499 pays for and goes to the payment', async () => {
    await render(<P1Pay />);
    expect(screen.getByText('Start your job search')).toBeTruthy();
    expect(screen.getByText('What the fee pays for')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('p1-pay-btn'));
    expect(router.push).toHaveBeenCalledWith('/v2/Q1Payment?who=Job%20seeker');
  });

  it('pay: a business picks an option and the total follows', async () => {
    searchParams.current = { who: 'Business' };
    await render(<P1Pay />);
    expect(screen.getByText('Pay once for this vacancy')).toBeTruthy();
    expect(screen.getByText('Pay ₹3,540')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('p1-plan-flat'));
    expect(screen.getByText('Pay ₹588.82')).toBeTruthy();
  });

  it('pay: a business starts from the option it picked before', async () => {
    searchParams.current = { who: 'Business' };
    await render(
      <V2Provider start={{ bizPlan: 'flat' }}>
        <P1Pay />
      </V2Provider>,
    );
    expect(screen.getByText('Pay ₹588.82')).toBeTruthy();
  });

  // ---------------------------------------------------------------- Q1Payment

  it('payment: waits for the bank, and Check again shows it paid', async () => {
    await render(<Q1Payment />);
    expect(screen.getByText('Waiting for your bank')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('q1-check'));
    expect(screen.getByText('Paid ₹499')).toBeTruthy();
    expect(screen.getByText('Back to the job')).toBeTruthy();
  });

  it('payment: a failed payment can be tried again', async () => {
    searchParams.current = { state: 'Failed' };
    await render(<Q1Payment />);
    expect(screen.getByText("Payment didn't go through")).toBeTruthy();
    await fireEvent.press(screen.getByTestId('q1-retry'));
    expect(screen.getByText('Waiting for your bank')).toBeTruthy();
  });

  it('payment: a business sees its own amount', async () => {
    searchParams.current = { state: 'Paid', who: 'Business' };
    await render(<Q1Payment />);
    expect(screen.getByText('Paid ₹3,540')).toBeTruthy();
    expect(screen.getByText('GST added')).toBeTruthy();
    expect(screen.getByText('Back to the person')).toBeTruthy();
    expect(screen.queryByText('Back to the job')).toBeNull();
  });
});
