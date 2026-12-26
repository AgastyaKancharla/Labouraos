import { fireEvent, render, screen } from '@testing-library/react-native';
import { Alert, Linking, Text } from 'react-native';
import { router, searchParams } from '@/test/expo-router-mock';
import { V2Provider, useV2 } from '../store';
import J6Interview from './J6Interview';
import J7MyJobs from './J7MyJobs';
import J8Me from './J8Me';
import Q3InterviewIssues from './Q3InterviewIssues';
import Q4Appeal from './Q4Appeal';
import X1Alerts from './X1Alerts';
import X2Help from './X2Help';
import X3Delete from './X3Delete';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

/** Shows what the sample store remembers, so a test can read it. */
function StoreProbe() {
  const { s } = useV2();
  return <Text>{`store: ${s.jsPaid ? 'paid' : 'not paid'}, ${s.jsUsed} used`}</Text>;
}

/** Catches the "Not in this sample yet" notice, so a test can see that a button answered. */
const catchNotice = () => jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
/** Catches a link handed to the phone (dialler, mail app), so nothing is really opened. */
const catchOpenURL = () => jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);

describe('v2 job seeker app, part 2, and shared screens', () => {
  let notice: ReturnType<typeof catchNotice>;
  let openURL: ReturnType<typeof catchOpenURL>;

  beforeEach(() => {
    searchParams.current = {};
    router.push.mockClear();
    router.replace.mockClear();
    router.back.mockClear();
    notice = catchNotice();
    openURL = catchOpenURL();
  });

  afterEach(() => {
    notice.mockRestore();
    openURL.mockRestore();
  });

  // ---------------------------------------------------------------- J6Interview

  it('interview day: before the interview it shows the time and the checklist', async () => {
    await render(<J6Interview />);
    expect(screen.getByText('In 21 hours · reach by 10:50')).toBeTruthy();
    expect(screen.getByText('Take with you')).toBeTruthy();
  });

  it('interview day: reaching the shop checks him in', async () => {
    await render(<J6Interview />);
    await fireEvent.press(screen.getByTestId('j6-checkin'));
    expect(screen.getByText("You're here")).toBeTruthy();
    expect(screen.getByText('Checked in at 10:46 am')).toBeTruthy();
    expect(screen.queryByText('Take with you')).toBeNull();
  });

  it('interview day: the change-the-time sheet opens', async () => {
    await render(<J6Interview />);
    await fireEvent.press(screen.getByTestId('j6-change'));
    expect(screen.getByText('Ask for another time')).toBeTruthy();
  });

  it('interview day: checked in, then the result', async () => {
    searchParams.current = { stage: 'Arrived' };
    await render(<J6Interview />);
    expect(screen.getByText('After the interview')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('j6-result'));
    expect(screen.getByText("You're selected")).toBeTruthy();
  });

  it('interview day: on the result, "I joined" says thank you', async () => {
    searchParams.current = { stage: 'Result' };
    await render(<J6Interview />);
    expect(screen.getByText('I joined')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('j6-joined'));
    expect(screen.getByText('Joined · thank you!')).toBeTruthy();
  });

  it('interview day: Call Laboura opens Help, Directions is not in this sample yet', async () => {
    await render(<J6Interview />);
    await fireEvent.press(screen.getByTestId('j6-call'));
    expect(router.push).toHaveBeenCalledWith('/v2/X2Help');
    await fireEvent.press(screen.getByTestId('j6-directions'));
    expect(notice).toHaveBeenCalledTimes(1);
  });

  // ---------------------------------------------------------------- J7MyJobs

  it('my jobs: shows the active jobs and no warnings', async () => {
    await render(<J7MyJobs />);
    expect(screen.getByText('No warnings. All clear.')).toBeTruthy();
    expect(screen.getByText('Interview tomorrow · 11:00 am')).toBeTruthy();
  });

  it('my jobs: the Closed tab shows the closed jobs', async () => {
    await render(<J7MyJobs />);
    await fireEvent.press(screen.getByText('Closed · 2'));
    expect(screen.getByText('Not selected · no warning')).toBeTruthy();
    expect(screen.queryByText('Interview tomorrow · 11:00 am')).toBeNull();
  });

  it('my jobs: the Joined tab is empty for now, and a job opens the interview', async () => {
    await render(<J7MyJobs />);
    await fireEvent.press(screen.getByText('Cook · [Shop name]'));
    expect(router.push).toHaveBeenCalledWith('/v2/J6Interview');
    await fireEvent.press(screen.getByText('Joined'));
    expect(screen.getByText('Nothing here yet')).toBeTruthy();
  });

  // ---------------------------------------------------------------- J8Me

  it('me: shows the salary he wants and how many jobs pay it', async () => {
    await render(<J8Me />);
    expect(screen.getByText('Salary you want')).toBeTruthy();
    expect(screen.getByText('₹16,000')).toBeTruthy();
    expect(screen.getByText('4 jobs near you pay this much. Good range.')).toBeTruthy();
  });

  it('me: raising the salary changes the amount and the advice', async () => {
    await render(<J8Me />);
    await fireEvent.press(screen.getByLabelText('Raise'));
    expect(screen.getByText('₹17,000')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Raise'));
    await fireEvent.press(screen.getByLabelText('Raise'));
    expect(screen.getByText('₹19,000')).toBeTruthy();
    expect(screen.getByText('2 jobs near you pay this much. Lowering it shows you more jobs.')).toBeTruthy();
  });

  it('me: Delete my account opens the delete screen', async () => {
    await render(<J8Me />);
    await fireEvent.press(screen.getByTestId('j8-delete'));
    expect(router.push).toHaveBeenCalledWith('/v2/X3Delete');
  });

  it('me: Log out forgets the sample state and opens the first screen', async () => {
    await render(
      <V2Provider start={{ jsVerified: true, jsPaid: true, jsUsed: 2 }}>
        <J8Me />
        <StoreProbe />
      </V2Provider>,
    );
    expect(screen.getByText('store: paid, 2 used')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('j8-logout'));
    expect(screen.getByText('store: not paid, 0 used')).toBeTruthy();
    expect(router.push).toHaveBeenCalledWith('/v2/S1Welcome');
  });

  it('me: a row that cannot work yet says so', async () => {
    await render(<J8Me />);
    await fireEvent.press(screen.getByText('Change PIN'));
    expect(notice).toHaveBeenCalledTimes(1);
    expect(notice.mock.calls[0][0]).toBe('Not in this sample yet');
    await fireEvent.press(screen.getByTestId('j8-receipt'));
    expect(notice).toHaveBeenCalledTimes(2);
  });

  // ---------------------------------------------------------------- Q3InterviewIssues

  it('interview problems: the safety button case', async () => {
    await render(<Q3InterviewIssues />);
    expect(screen.getByText('What happened?')).toBeTruthy();
    expect(screen.getByText('Call 112 (police)')).toBeTruthy();
  });

  it('interview problems: the business cancelled', async () => {
    searchParams.current = { issue: 'Business cancelled' };
    await render(<Q3InterviewIssues />);
    expect(screen.getByText("The restaurant cancelled today's interview")).toBeTruthy();
    expect(screen.queryByText('What happened?')).toBeNull();
  });

  it('interview problems: the shop is closed on arrival', async () => {
    searchParams.current = { issue: 'Closed on arrival' };
    await render(<Q3InterviewIssues />);
    expect(screen.getByText('You reached, but nobody is there')).toBeTruthy();
  });

  it("interview problems: Call 112 opens the phone's dialler", async () => {
    await render(<Q3InterviewIssues />);
    await fireEvent.press(screen.getByTestId('q3-call-112'));
    expect(openURL).toHaveBeenCalledWith('tel:112');
  });

  it('interview problems: Call Laboura to reach the business opens Help', async () => {
    searchParams.current = { issue: 'Closed on arrival' };
    await render(<Q3InterviewIssues />);
    await fireEvent.press(screen.getByTestId('q3-call-laboura'));
    expect(router.push).toHaveBeenCalledWith('/v2/X2Help');
  });

  // ---------------------------------------------------------------- Q4Appeal

  it('appeal: the form, then the timeline after sending', async () => {
    await render(<Q4Appeal />);
    expect(screen.getByText('Interview at Mess, Puttenahalli')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('q4-send'));
    expect(screen.getByText('Team lead checking')).toBeTruthy();
    expect(screen.getByText('Back to My jobs')).toBeTruthy();
    expect(screen.queryByText('Send appeal')).toBeNull();
  });

  // ---------------------------------------------------------------- X1Alerts

  it('alerts: a job seeker sees who is interested', async () => {
    await render(<X1Alerts />);
    expect(screen.getByText('A business is interested in you')).toBeTruthy();
  });

  it('alerts: a business sees its own alerts', async () => {
    searchParams.current = { side: 'Business' };
    await render(<X1Alerts />);
    expect(screen.getByText('Rahul said yes')).toBeTruthy();
    expect(screen.queryByText('A business is interested in you')).toBeNull();
  });

  it('alerts: the Payments filter and Mark all read', async () => {
    await render(<X1Alerts />);
    expect(screen.getAllByTestId('x1-unread-dot').length).toBe(2);
    await fireEvent.press(screen.getByTestId('x1-read-all'));
    expect(screen.queryAllByTestId('x1-unread-dot').length).toBe(0);
    await fireEvent.press(screen.getByText('Payments'));
    expect(screen.getByText('Payment received')).toBeTruthy();
    expect(screen.queryByText('A business is interested in you')).toBeNull();
  });

  // ---------------------------------------------------------------- X2Help

  it('help: the office is open by default', async () => {
    await render(<X2Help />);
    expect(screen.getByText('Talk to Laboura')).toBeTruthy();
    expect(screen.getByText('Open now')).toBeTruthy();
    expect(screen.getByText('LABOURA PRIVATE LIMITED')).toBeTruthy();
  });

  it('help: the office is closed', async () => {
    searchParams.current = { open: '0' };
    await render(<X2Help />);
    expect(screen.getByText('Closed · opens 9 am')).toBeTruthy();
  });

  it('help: opening a question shows its answer', async () => {
    await render(<X2Help />);
    expect(screen.queryByText(/A refund reaches your UPI within 3 working days after our check/)).toBeNull();
    await fireEvent.press(screen.getByText('When do I get my refund?'));
    expect(screen.getByText(/A refund reaches your UPI within 3 working days after our check/)).toBeTruthy();
  });

  it('help: the call-back sheet opens', async () => {
    await render(<X2Help />);
    await fireEvent.press(screen.getByTestId('x2-callback'));
    expect(screen.getByText("We'll call you back")).toBeTruthy();
  });

  it('help: Call and Email open the phone and the mail app, Chat is not in this sample yet', async () => {
    await render(<X2Help />);
    await fireEvent.press(screen.getByTestId('x2-call'));
    expect(openURL).toHaveBeenCalledWith('tel:08048318000');
    await fireEvent.press(screen.getByTestId('x2-email'));
    expect(openURL).toHaveBeenCalledWith('mailto:hello@laboura.com');
    expect(notice).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('x2-chat'));
    expect(notice).toHaveBeenCalledTimes(1);
  });

  // ---------------------------------------------------------------- X3Delete

  it('delete account: the first step says what happens', async () => {
    await render(<X3Delete />);
    expect(screen.getByText('This removes your Laboura account')).toBeTruthy();
    expect(screen.getByText('Job seeker')).toBeTruthy();
  });

  it('delete account: the delete button waits for the tick', async () => {
    await render(<X3Delete />);
    await fireEvent.press(screen.getByTestId('x3-continue'));
    expect(screen.getByTestId('x3-delete')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('x3-delete'));
    expect(screen.queryByText('Your account is deleted')).toBeNull();
    await fireEvent.press(screen.getByText('I understand my Placement service ends now, and I give up any refund I have not asked for.'));
    expect(screen.getByTestId('x3-delete')).not.toBeDisabled();
    await fireEvent.press(screen.getByTestId('x3-delete'));
    expect(screen.getByText('Your account is deleted')).toBeTruthy();
  });

  it('delete account: a business gets its own sentence to tick', async () => {
    searchParams.current = { who: 'Business' };
    await render(<X3Delete />);
    expect(screen.getByText('Business')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('x3-continue'));
    await fireEvent.press(screen.getByTestId('x3-tick'));
    expect(screen.getByText('I understand my vacancies close now, and I give up any refund I have not asked for.')).toBeTruthy();
    expect(screen.getByTestId('x3-delete')).not.toBeDisabled();
  });

  it('delete account: a referral partner is told about the money that is waiting', async () => {
    searchParams.current = { who: 'Referral partner' };
    await render(<X3Delete />);
    expect(screen.getByText('You have ₹150 waiting. Get paid first, we cannot pay a deleted account.')).toBeTruthy();
  });

  it('delete account: Keep my account opens the Me screen of a job seeker', async () => {
    await render(<X3Delete />);
    await fireEvent.press(screen.getByTestId('x3-keep'));
    expect(router.push).toHaveBeenCalledWith('/v2/J8Me');
  });

  it('delete account: Keep my account opens the Account screen of a business', async () => {
    searchParams.current = { who: 'Business' };
    await render(<X3Delete />);
    await fireEvent.press(screen.getByTestId('x3-keep'));
    expect(router.push).toHaveBeenCalledWith('/v2/B7Account');
  });

  it('delete account: Keep my account opens the Me screen of a referral partner', async () => {
    searchParams.current = { who: 'Referral partner' };
    await render(<X3Delete />);
    await fireEvent.press(screen.getByTestId('x3-keep'));
    expect(router.push).toHaveBeenCalledWith('/v2/R6Me');
  });

  it('delete account: the last step has no back button', async () => {
    await render(<X3Delete />);
    expect(screen.getByLabelText('Back')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('x3-continue'));
    await fireEvent.press(screen.getByTestId('x3-tick'));
    await fireEvent.press(screen.getByTestId('x3-delete'));
    expect(screen.getByText('Your account is deleted')).toBeTruthy();
    expect(screen.queryByLabelText('Back')).toBeNull();
  });
});
