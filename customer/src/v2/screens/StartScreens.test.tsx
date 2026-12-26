import { fireEvent, render, screen } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { router, searchParams } from '@/test/expo-router-mock';
import { mayShowCallRecord, signInRules } from '../signIn';
import { FILM_SCENES } from '../data/howItWorks';
import Q2Problems from './Q2Problems';
import S1Welcome from './S1Welcome';
import S2Login, { tenDigits } from './S2Login';
import X4Privacy from './X4Privacy';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

/** Catches the "Not in this sample yet" notice, so a test can see that a button answered. */
const catchNotice = () => jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);

/** Types a 4-digit PIN on the login keypad. */
async function typePin() {
  for (const digit of ['1', '2', '3', '4']) await fireEvent.press(screen.getByTestId(`s2-key-${digit}`));
}

describe('v2 start screens', () => {
  let notice: ReturnType<typeof catchNotice>;

  beforeEach(() => {
    searchParams.current = {};
    router.push.mockClear();
    router.replace.mockClear();
    router.back.mockClear();
    notice = catchNotice();
  });

  afterEach(() => {
    notice.mockRestore();
  });

  // ------------------------------------------------------------ S1Welcome

  it('welcome: starts on the language picker', async () => {
    await render(<S1Welcome />);
    expect(screen.getByText('Choose your language')).toBeTruthy();
    expect(screen.getByText('All other languages coming soon.')).toBeTruthy();
    expect(screen.queryByText('Get started')).toBeNull();
  });

  it('welcome: picking a language then Continue shows the welcome screen', async () => {
    await render(<S1Welcome />);
    await fireEvent.press(screen.getByTestId('s1-lang-English'));
    expect(screen.getByText('Continue in English')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('s1-continue'));
    expect(screen.getByText('Laboura brings workers and businesses together, and stays with you till the interview.')).toBeTruthy();
    expect(screen.getByText('In English')).toBeTruthy();
    expect(screen.queryByText('Choose your language')).toBeNull();
  });

  it('welcome: the welcome artboard shows the three promises', async () => {
    searchParams.current = { step: 'welcome' };
    await render(<S1Welcome />);
    expect(screen.getByText('Free to join and look around')).toBeTruthy();
    expect(screen.getByText('Checked before an interview')).toBeTruthy();
    expect(screen.getByText('Your number stays private')).toBeTruthy();
  });

  it('welcome: Get started opens the sign-up', async () => {
    searchParams.current = { step: 'welcome' };
    await render(<S1Welcome />);
    await fireEvent.press(screen.getByTestId('s1-start'));
    expect(router.push).toHaveBeenCalledWith('/v2/S2Login');
  });

  it('welcome: the privacy link opens the privacy page', async () => {
    searchParams.current = { step: 'welcome' };
    await render(<S1Welcome />);
    await fireEvent.press(screen.getByTestId('s1-privacy'));
    expect(router.push).toHaveBeenCalledWith('/v2/X4Privacy');
  });

  it('welcome: the language line goes back to the language picker', async () => {
    searchParams.current = { step: 'welcome' };
    await render(<S1Welcome />);
    await fireEvent.press(screen.getByTestId('s1-change-lang'));
    expect(screen.getByText('Choose your language')).toBeTruthy();
  });

  it('welcome: the play button opens the film "How Laboura works", and Close shuts it', async () => {
    searchParams.current = { step: 'welcome' };
    await render(<S1Welcome />);
    expect(screen.queryByTestId('film')).toBeNull();
    await fireEvent.press(screen.getByTestId('s1-video'));
    expect(notice).not.toHaveBeenCalled();
    expect(screen.getByTestId('film')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('film-close'));
    expect(screen.queryByTestId('film')).toBeNull();
  });

  it('welcome: the film plays in the language picked', async () => {
    await render(<S1Welcome />);
    await fireEvent.press(screen.getByTestId('s1-lang-Kannada'));
    await fireEvent.press(screen.getByTestId('s1-continue'));
    expect(screen.getByText('In ಕನ್ನಡ')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('s1-video'));
    expect(screen.getByText('Laboura ಏನು ಮಾಡುತ್ತದೆ')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('film-close'));

    await fireEvent.press(screen.getByTestId('s1-change-lang'));
    await fireEvent.press(screen.getByTestId('s1-lang-Tamil'));
    await fireEvent.press(screen.getByTestId('s1-continue'));
    expect(screen.getByText('In தமிழ்')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('s1-video'));
    expect(screen.getByText(FILM_SCENES[0]!.title.ta)).toBeTruthy();
  });

  // ------------------------------------------------------------ S2Login

  it('login: starts by asking what the person is looking for', async () => {
    await render(<S2Login />);
    expect(screen.getByText('How can we help you?')).toBeTruthy();
    expect(screen.getByText('Step 1 of 3')).toBeTruthy();
    expect(screen.getByText('I need staff')).toBeTruthy();
    expect(screen.getByText('I want to refer people')).toBeTruthy();
  });

  it('login: picking "I want a job" moves to the number step', async () => {
    await render(<S2Login />);
    await fireEvent.press(screen.getByTestId('s2-role-job'));
    expect(screen.getByText('Which number do you use for WhatsApp?')).toBeTruthy();
    expect(screen.getByText('Step 2 of 3')).toBeTruthy();
    expect(screen.queryByText('I need staff')).toBeNull();
  });

  it('login: the number step goes on to the PIN step', async () => {
    searchParams.current = { step: '1' };
    await render(<S2Login />);
    expect(screen.getByText('Your mobile number')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('s2-next'));
    expect(screen.getByText('Choose your 4-digit PIN')).toBeTruthy();
  });

  it('login: typing 4 keypad digits fills the PIN, a fifth is ignored, Delete removes one', async () => {
    searchParams.current = { step: '2' };
    await render(<S2Login />);
    expect(screen.getByText('Create a PIN')).toBeTruthy();
    expect(screen.queryAllByText('•').length).toBe(0);
    await fireEvent.press(screen.getByTestId('s2-key-1'));
    await fireEvent.press(screen.getByTestId('s2-key-2'));
    await fireEvent.press(screen.getByTestId('s2-key-3'));
    await fireEvent.press(screen.getByTestId('s2-key-4'));
    expect(screen.getAllByText('•').length).toBe(4);
    await fireEvent.press(screen.getByTestId('s2-key-5'));
    expect(screen.getAllByText('•').length).toBe(4);
    await fireEvent.press(screen.getByTestId('s2-key-del'));
    expect(screen.getAllByText('•').length).toBe(3);
  });

  it('login: a business goes on to the business sign-up after the PIN', async () => {
    await render(<S2Login />);
    await fireEvent.press(screen.getByTestId('s2-role-biz'));
    await fireEvent.press(screen.getByTestId('s2-next'));
    // Without 4 digits the button does nothing.
    await fireEvent.press(screen.getByTestId('s2-pin-continue'));
    expect(router.push).not.toHaveBeenCalled();
    await typePin();
    await fireEvent.press(screen.getByTestId('s2-pin-continue'));
    expect(router.push).toHaveBeenCalledWith('/v2/B1Register');
  });

  it('login: a returning person types the number first, and no name shows before the PIN', async () => {
    searchParams.current = { mode: 'Returning user' };
    await render(<S2Login />);
    expect(screen.getByText('Type the number you signed up with')).toBeTruthy();
    expect(screen.queryByText('Enter your PIN')).toBeNull();
    // No number, or half a number, does not go on.
    await fireEvent.press(screen.getByTestId('s2-next'));
    await fireEvent.changeText(screen.getByTestId('s2-phone'), '98765');
    await fireEvent.press(screen.getByTestId('s2-next'));
    expect(screen.queryByText('Enter your PIN')).toBeNull();
    await fireEvent.changeText(screen.getByTestId('s2-phone'), '9000000002');
    await fireEvent.press(screen.getByTestId('s2-next'));
    expect(screen.getByText('Welcome back')).toBeTruthy();
    expect(screen.getByText('+91 90000 00002')).toBeTruthy();
    expect(screen.queryByText(/Ravi/)).toBeNull();
    expect(screen.getByText('Enter your PIN')).toBeTruthy();
    expect(screen.getByText('5 wrong PINs lock the app for 30 minutes.')).toBeTruthy();
    expect(screen.queryByText('Step 3 of 3')).toBeNull();
    await fireEvent.press(screen.getByTestId('s2-log-in'));
    expect(router.push).not.toHaveBeenCalled();
    await typePin();
    await fireEvent.press(screen.getByTestId('s2-log-in'));
    expect(router.push).toHaveBeenCalledWith('/v2/J2Home');
  });

  it('login: today a number alone never shows what the team wrote down on a call', async () => {
    searchParams.current = { step: '1' };
    await render(<S2Login />);
    await fireEvent.changeText(screen.getByTestId('s2-phone'), '90000 00001');
    await fireEvent.press(screen.getByTestId('s2-next'));
    // No code is asked today: the PIN comes straight after the number.
    expect(screen.queryByTestId('s2-code')).toBeNull();
    expect(screen.getByText('Step 3 of 3')).toBeTruthy();
    await typePin();
    await fireEvent.press(screen.getByTestId('s2-pin-continue'));
    expect(router.push).toHaveBeenCalledWith('/v2/J1Register');
    expect(router.push).not.toHaveBeenCalledWith('/v2/J0Details');
  });

  describe('when SMS codes are switched on later', () => {
    const today = { ...signInRules };
    beforeEach(() => {
      signInRules.numberProof = 'otp';
      signInRules.callRecordJoin = 'otp';
    });
    afterEach(() => Object.assign(signInRules, today));

    it('login: the code step comes between the number and the PIN, and needs all 6 digits', async () => {
      searchParams.current = { step: '1' };
      await render(<S2Login />);
      expect(screen.getByText('Step 2 of 4')).toBeTruthy();
      await fireEvent.changeText(screen.getByTestId('s2-phone'), '90000 00001');
      await fireEvent.press(screen.getByTestId('s2-next'));
      expect(screen.getByText('Type the code')).toBeTruthy();
      expect(screen.getByText('Step 3 of 4')).toBeTruthy();
      expect(screen.queryByText('Choose your 4-digit PIN')).toBeNull();
      await fireEvent.changeText(screen.getByTestId('s2-code'), '12345');
      await fireEvent.press(screen.getByTestId('s2-code-next'));
      expect(screen.queryByText('Choose your 4-digit PIN')).toBeNull();
      await fireEvent.changeText(screen.getByTestId('s2-code'), '123456');
      await fireEvent.press(screen.getByTestId('s2-code-next'));
      expect(screen.getByText('Choose your 4-digit PIN')).toBeTruthy();
      expect(screen.getByText('Step 4 of 4')).toBeTruthy();
      // The number is proven, so the person the team registered sees those details.
      await typePin();
      await fireEvent.press(screen.getByTestId('s2-pin-continue'));
      expect(router.push).toHaveBeenCalledWith('/v2/J0Details');
    });

    it('login: a returning person also types the code before the PIN', async () => {
      searchParams.current = { mode: 'Returning user' };
      await render(<S2Login />);
      await fireEvent.changeText(screen.getByTestId('s2-phone'), '9000000002');
      await fireEvent.press(screen.getByTestId('s2-next'));
      expect(screen.queryByText('Enter your PIN')).toBeNull();
      await fireEvent.changeText(screen.getByTestId('s2-code'), '123456');
      await fireEvent.press(screen.getByTestId('s2-code-next'));
      expect(screen.getByText('Enter your PIN')).toBeTruthy();
    });
  });

  it('call details are never shown on a typed number alone, whatever the settings', () => {
    const nothing = { codePassed: false, staffConfirmed: false };
    expect(mayShowCallRecord({ numberProof: 'none', callRecordJoin: 'off' }, { codePassed: true, staffConfirmed: true })).toBe(false);
    // A wrong setting (join by code while no code is asked) still shows nothing.
    expect(mayShowCallRecord({ numberProof: 'none', callRecordJoin: 'otp' }, { codePassed: true, staffConfirmed: false })).toBe(false);
    expect(mayShowCallRecord({ numberProof: 'otp', callRecordJoin: 'otp' }, nothing)).toBe(false);
    expect(mayShowCallRecord({ numberProof: 'otp', callRecordJoin: 'otp' }, { codePassed: true, staffConfirmed: false })).toBe(true);
    expect(mayShowCallRecord({ numberProof: 'none', callRecordJoin: 'staff_confirmed' }, nothing)).toBe(false);
    expect(mayShowCallRecord({ numberProof: 'none', callRecordJoin: 'staff_confirmed' }, { codePassed: false, staffConfirmed: true })).toBe(true);
    // Today's settings.
    expect(signInRules).toEqual({ numberProof: 'none', callRecordJoin: 'off' });
  });

  it('login: a number is read with or without spaces and +91, and a wrong one is not', () => {
    expect(tenDigits('90000 00001')).toBe('9000000001');
    expect(tenDigits('+91 90000 00001')).toBe('9000000001');
    expect(tenDigits('12345 67890')).toBe('');
    expect(tenDigits('90000')).toBe('');
  });

  it('login: Use fingerprint says it is not in this sample yet', async () => {
    searchParams.current = { mode: 'Returning user' };
    await render(<S2Login />);
    await fireEvent.changeText(screen.getByTestId('s2-phone'), '9000000002');
    await fireEvent.press(screen.getByTestId('s2-next'));
    await fireEvent.press(screen.getByTestId('s2-fingerprint'));
    expect(notice).toHaveBeenCalledTimes(1);
  });

  // ------------------------------------------------------------ X4Privacy

  it('privacy: shows the company and its choices', async () => {
    await render(<X4Privacy />);
    expect(screen.getByText('LABOURA PRIVATE LIMITED')).toBeTruthy();
    expect(screen.getByText('Privacy and terms')).toBeTruthy();
    expect(screen.getByText('Grievance Officer')).toBeTruthy();
  });

  it('privacy: Delete my account opens the delete page', async () => {
    await render(<X4Privacy />);
    await fireEvent.press(screen.getByTestId('x4-delete'));
    expect(router.push).toHaveBeenCalledWith('/v2/X3Delete');
  });

  it('privacy: a document row says it is not in this sample yet', async () => {
    await render(<X4Privacy />);
    await fireEvent.press(screen.getByText('Terms for job seekers'));
    expect(notice).toHaveBeenCalledTimes(1);
    expect(router.push).not.toHaveBeenCalled();
  });

  // ------------------------------------------------------------ Q2Problems

  it('problems: the default case is No network', async () => {
    await render(<Q2Problems />);
    expect(screen.getByText('No internet right now')).toBeTruthy();
    expect(screen.getByText('You are offline')).toBeTruthy();
    expect(screen.getByText('Try again')).toBeTruthy();
  });

  it('problems: the main button says it is not in this sample yet', async () => {
    await render(<Q2Problems />);
    await fireEvent.press(screen.getByTestId('q2-main'));
    expect(notice).toHaveBeenCalledTimes(1);
  });

  it('problems: Account stopped lists the three missed interviews', async () => {
    searchParams.current = { problem: 'Account stopped' };
    await render(<Q2Problems />);
    expect(screen.getByText('Your job search is stopped')).toBeTruthy();
    expect(screen.getByText('Missed interview on 22 Dec')).toBeTruthy();
    expect(screen.getByText('Appeal')).toBeTruthy();
  });

  it('problems: Under 18 has no main button, only Talk to Laboura', async () => {
    searchParams.current = { problem: 'Under 18' };
    await render(<Q2Problems />);
    expect(screen.getByText('You must be 18 to use Laboura')).toBeTruthy();
    expect(screen.queryByTestId('q2-main')).toBeNull();
    await fireEvent.press(screen.getByTestId('q2-second'));
    expect(router.push).toHaveBeenCalledWith('/v2/X2Help');
  });

  it('problems: Selfie rejected has its own words', async () => {
    searchParams.current = { problem: 'Selfie rejected' };
    await render(<Q2Problems />);
    expect(screen.getByText('Please take the selfie again')).toBeTruthy();
    expect(screen.getByText('Need help?')).toBeTruthy();
  });
});
