import { fireEvent, render, screen } from '@testing-library/react-native';
import { Alert, Text } from 'react-native';
import { router, searchParams } from '@/test/expo-router-mock';
import { V2Provider, useV2 } from '../store';
import J1Register from './J1Register';
import J9Verify from './J9Verify';
import J9jOtherID from './J9jOtherID';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

/** Shows what the sample store remembers, so a test can read it. */
function StoreProbe() {
  const { s } = useV2();
  return <Text>{s.jsVerified ? 'store: verified' : 'store: not verified'}</Text>;
}

describe('v2 job seeker sign-up and ID check', () => {
  beforeEach(() => {
    searchParams.current = {};
    router.push.mockClear();
  });

  // ---------------------------------------------------------------- J1Register

  it('sign-up: starts with the date of birth', async () => {
    await render(<J1Register />);
    expect(screen.getByText('Tell us your date of birth. You must be 18 or older to get a job here.')).toBeTruthy();
    expect(screen.getByText('1 of 10')).toBeTruthy();
    expect(screen.getByText('How old are you?')).toBeTruthy();
  });

  it('sign-up: Continue on the first step moves to the work step', async () => {
    await render(<J1Register />);
    await fireEvent.press(screen.getByTestId('j1-next'));
    expect(screen.getByText('What work do you do?')).toBeTruthy();
    expect(screen.getByText('2 of 10')).toBeTruthy();
    expect(screen.getByText('Or tap a picture')).toBeTruthy();
  });

  it('sign-up: picking the year 2009 shows the under 18 message', async () => {
    await render(<J1Register />);
    expect(screen.queryByText('You are under 18.')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Year: 1996'));
    await fireEvent.press(screen.getByText('2009'));
    expect(screen.getByText('You are under 18.')).toBeTruthy();
  });

  it('sign-up: the work list opened shows the groups and the way back to the pictures', async () => {
    searchParams.current = { step: '1', open: '1' };
    await render(<J1Register />);
    expect(screen.getByText('Restaurant, hotel and food')).toBeTruthy();
    expect(screen.getByText('Show the pictures')).toBeTruthy();
    expect(screen.queryByText('Or tap a picture')).toBeNull();
  });

  it('sign-up: typing a work that is not in the list offers to add it', async () => {
    searchParams.current = { step: '1', open: '1', q: 'pat' };
    await render(<J1Register />);
    expect(screen.getByText('Add "pat" as my work')).toBeTruthy();
  });

  it('sign-up: I am new sets the experience to none', async () => {
    searchParams.current = { step: '2' };
    await render(<J1Register />);
    expect(screen.getByText('How many years have you worked as a cook?')).toBeTruthy();
    await fireEvent.press(screen.getByText('I am new'));
    expect(screen.getByText('no experience yet')).toBeTruthy();
  });

  it('sign-up: a Bengaluru person sees jobs near home and in the other places', async () => {
    searchParams.current = { step: '4' };
    await render(<J1Register />);
    expect(screen.getByText('14 cook jobs for you')).toBeTruthy();
    expect(screen.getByText('6 near your home · 8 in your other places')).toBeTruthy();
  });

  it('sign-up: a Tumakuru person is asked to add other places', async () => {
    searchParams.current = { step: '4', home: 'Tumakuru' };
    await render(<J1Register />);
    expect(screen.getByText('0 cook jobs for you')).toBeTruthy();
    expect(screen.getByText('None near your home yet. Add other places to see more.')).toBeTruthy();
  });

  it('sign-up: the salary step says how many jobs pay that much', async () => {
    searchParams.current = { step: '5' };
    await render(<J1Register />);
    expect(screen.getByText('14 jobs pay ₹16,000 or more.')).toBeTruthy();
  });

  it('sign-up: new and under a year are one choice, and years stay whole numbers', async () => {
    searchParams.current = { step: '2' };
    await render(<J1Register />);
    expect(screen.queryByText('Less than 1 year')).toBeNull();
    await fireEvent.press(screen.getByText('I am new, or less than 1 year'));
    expect(screen.getByText('New')).toBeTruthy();
    expect(screen.getByText('or less than 1 year')).toBeTruthy();
  });

  it('sign-up: the hoped-for salary never falls below the lowest one', async () => {
    searchParams.current = { step: '5' };
    await render(<J1Register />);
    expect(screen.getByText('₹20,000')).toBeTruthy();
    for (let i = 0; i < 5; i += 1) await fireEvent.press(screen.getByLabelText('Raise'));
    expect(screen.getAllByText('₹21,000').length).toBe(2);
    await fireEvent.press(screen.getByLabelText('Hope for less'));
    expect(screen.getAllByText('₹21,000').length).toBe(2);
  });

  it('sign-up: the salary can be by the day', async () => {
    searchParams.current = { step: '5' };
    await render(<J1Register />);
    await fireEvent.press(screen.getByText('Each day'));
    expect(screen.getByText('₹600')).toBeTruthy();
    expect(screen.getByText('₹800')).toBeTruthy();
    expect(screen.queryByText('14 jobs pay ₹16,000 or more.')).toBeNull();
  });

  it('sign-up: asks when the person can start', async () => {
    searchParams.current = { step: '6' };
    await render(<J1Register />);
    expect(screen.getByText('When can you start?')).toBeTruthy();
    expect(screen.getByText('In 1 week')).toBeTruthy();
  });

  it('sign-up: Enter Laboura without the three needed ticks asks for them', async () => {
    searchParams.current = { step: '9' };
    await render(<J1Register />);
    expect(screen.queryAllByText('Please tick this to continue').length).toBe(0);
    await fireEvent.press(screen.getByTestId('j1-next'));
    expect(screen.getAllByText('Please tick this to continue').length).toBe(3);
    expect(screen.queryByText('Your Laboura ID is ready')).toBeNull();
  });

  it('sign-up: with the three needed ticks Enter Laboura shows the new Laboura ID', async () => {
    searchParams.current = { step: '9' };
    await render(<J1Register />);
    await fireEvent.press(screen.getByText('Use my details (name, mobile number, date of birth, gender, work, experience, area, salary, languages) to find jobs that fit me.'));
    await fireEvent.press(screen.getByText('Record my calls with Laboura, and calls with businesses made through Laboura, for safety and to settle complaints.'));
    await fireEvent.press(screen.getByText('Send me job, interview and payment messages on WhatsApp and by phone call.'));
    await fireEvent.press(screen.getByTestId('j1-next'));
    expect(screen.getByText('Your Laboura ID is ready')).toBeTruthy();
    expect(screen.getByText('You are in')).toBeTruthy();
  });

  it('sign-up: the last step opens the ID check', async () => {
    searchParams.current = { step: '10' };
    await render(<J1Register />);
    expect(screen.getByText('14 cook jobs are waiting for you.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('j1-photo'));
    expect(router.push).toHaveBeenCalledWith('/v2/J9Verify');
  });

  it('sign-up: More languages says it is not in this sample yet', async () => {
    const notice = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    searchParams.current = { step: '8' };
    await render(<J1Register />);
    await fireEvent.press(screen.getByTestId('j1-more-languages'));
    const calls = notice.mock.calls.length;
    notice.mockRestore();
    expect(calls).toBe(1);
  });

  // ---------------------------------------------------------------- J9Verify

  it('ID check: starts with the live selfie', async () => {
    await render(<J9Verify />);
    expect(screen.getByText('Live selfie')).toBeTruthy();
    expect(screen.getByText('Step 1 of 2')).toBeTruthy();
    expect(screen.getByText('Move closer · keep still')).toBeTruthy();
  });

  it('ID check: opened from Interested it explains the two steps first', async () => {
    searchParams.current = { step: '0', opened: 'Confirm interview' };
    await render(<J9Verify />);
    expect(screen.getByText('2 quick steps first')).toBeTruthy();
    expect(screen.getByText('Before you say Interested')).toBeTruthy();
    expect(screen.getByText('Do it later')).toBeTruthy();
  });

  it('ID check: the ID step offers another ID', async () => {
    searchParams.current = { step: '2' };
    await render(<J9Verify />);
    expect(screen.getByText('Point at the QR on your Aadhaar')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('j9-other-id'));
    expect(router.push).toHaveBeenCalledWith('/v2/J9jOtherID');
  });

  it('ID check: the Verified result is remembered by the sample store', async () => {
    searchParams.current = { step: '3' };
    await render(
      <V2Provider>
        <J9Verify />
        <StoreProbe />
      </V2Provider>,
    );
    expect(screen.getByText("You're verified, Ravi")).toBeTruthy();
    expect(screen.getByText('See jobs for me')).toBeTruthy();
    expect(screen.getByText('store: verified')).toBeTruthy();
  });

  it('ID check: a different name on the ID is confirmed with Yes, this is me', async () => {
    searchParams.current = { step: '3', result: 'Confirm ID details' };
    await render(<J9Verify />);
    expect(screen.getByText('Is this you?')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('j9-next'));
    expect(screen.getByText("You're verified, Ravi")).toBeTruthy();
  });

  it('ID check: the team lead result goes back to Home', async () => {
    searchParams.current = { step: '3', result: 'Team lead check' };
    await render(<J9Verify />);
    expect(screen.getByText("We're checking your ID")).toBeTruthy();
    await fireEvent.press(screen.getByTestId('j9-end'));
    expect(router.push).toHaveBeenCalledWith('/v2/J2Home');
  });

  it('ID check: Take it again returns to the selfie step', async () => {
    searchParams.current = { step: '3', result: 'Selfie not clear' };
    await render(<J9Verify />);
    expect(screen.getByText('Your selfie is not clear')).toBeTruthy();
    expect(screen.getByText('Take it again')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('j9-next'));
    expect(screen.getByText('Live selfie')).toBeTruthy();
    expect(screen.getByText('Move closer · keep still')).toBeTruthy();
  });

  it('ID check: more about your work is optional', async () => {
    searchParams.current = { step: '4' };
    await render(<J9Verify />);
    expect(screen.getByText('All optional. It helps businesses choose you.')).toBeTruthy();
    expect(screen.getByText('Save and go to Home')).toBeTruthy();
  });

  // ---------------------------------------------------------------- J9jOtherID

  it('other ID: asks which ID and for a PAN number', async () => {
    await render(<J9jOtherID />);
    expect(screen.getByText('Which ID do you have?')).toBeTruthy();
    expect(screen.getByText('Take a photo of the front of your PAN card')).toBeTruthy();
    expect(screen.getByPlaceholderText('ABCDE1234F')).toBeTruthy();
  });

  it('other ID: picking the driving licence changes the words', async () => {
    await render(<J9jOtherID />);
    await fireEvent.press(screen.getByText('Driving licence'));
    expect(screen.getByText('Take a photo of the front of your Driving licence')).toBeTruthy();
    expect(screen.getByPlaceholderText('Number on the card')).toBeTruthy();
  });

  it('other ID: sending the photo opens the team lead result', async () => {
    await render(<J9jOtherID />);
    await fireEvent.press(screen.getByTestId('j9j-send'));
    expect(router.push).toHaveBeenCalledWith('/v2/J9Verify?step=3&result=Team%20lead%20check');
  });
});
