import { Alert, Text } from 'react-native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router, searchParams } from '@/test/expo-router-mock';
import { V2Provider, useV2 } from '../store';
import R1Register from './R1Register';
import R2Home from './R2Home';
import R3Refer from './R3Refer';
import R4Payouts from './R4Payouts';
import R5Ready from './R5Ready';
import R6Me from './R6Me';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

/** Shows what the sample store remembers about the partner. */
function Probe() {
  const { s } = useV2();
  return <Text>{s.refReady ? 'store: partner ready' : 'store: partner not ready'}</Text>;
}

describe('v2 referral partner app', () => {
  beforeEach(() => {
    searchParams.current = {};
    router.push.mockClear();
  });

  // ---------------------------------------------------------------- R1Register

  it('partner sign-up: starts with how you earn', async () => {
    await render(<R1Register />);
    expect(screen.getByText('How you earn')).toBeTruthy();
    expect(screen.getByText('Share your code or QR')).toBeTruthy();
    expect(screen.getByText('for each person you refer who joins a paid job.')).toBeTruthy();
  });

  it('partner sign-up: step 1 asks about you', async () => {
    searchParams.current = { step: '1' };
    await render(<R1Register />);
    expect(screen.getByText('About you')).toBeTruthy();
    expect(screen.getByText('You must be 18 or older.')).toBeTruthy();
    expect(screen.getByText('Security guard')).toBeTruthy();
  });

  it('partner sign-up: step 2 asks for the area', async () => {
    searchParams.current = { step: '2' };
    await render(<R1Register />);
    expect(screen.getByText('We use your area to show you where people near you need work.')).toBeTruthy();
  });

  it('partner sign-up: Continue moves from how you earn to about you', async () => {
    await render(<R1Register />);
    await fireEvent.press(screen.getByTestId('r1-cta'));
    expect(screen.getByText('You must be 18 or older.')).toBeTruthy();
  });

  it('partner sign-up: Become a partner needs the first three ticks', async () => {
    searchParams.current = { step: '3' };
    await render(<R1Register />);
    expect(screen.getByText('Fake or repeated sign-ups cancel your money.')).toBeTruthy();
    expect(screen.queryByText('Please tick this to continue')).toBeNull();

    await fireEvent.press(screen.getByTestId('r1-cta'));
    expect(screen.getAllByText('Please tick this to continue').length).toBe(3);
    expect(screen.queryByText('Your Partner ID is ready')).toBeNull();

    await fireEvent.press(screen.getByText('I agree to the partner terms.'));
    await fireEvent.press(screen.getByText('My calls with Laboura may be recorded.'));
    await fireEvent.press(screen.getByText('Laboura may check my ID before paying me.'));
    expect(screen.queryByText('Please tick this to continue')).toBeNull();

    await fireEvent.press(screen.getByTestId('r1-cta'));
    expect(screen.getByText('Your Partner ID is ready')).toBeTruthy();
  });

  it('partner sign-up: step 4 shows the Partner ID, not verified yet', async () => {
    searchParams.current = { step: '4' };
    await render(<R1Register />);
    expect(screen.getByText('Your Partner ID is ready')).toBeTruthy();
    expect(screen.getByText('Not verified yet')).toBeTruthy();
    expect(screen.getByText('PARTNER ID')).toBeTruthy();
    expect(screen.getAllByText('RF-00482').length).toBe(2);

    await fireEvent.press(screen.getByTestId('r1-ready'));
    expect(router.push).toHaveBeenCalledWith('/v2/R5Ready');
  });

  // ---------------------------------------------------------------- R5Ready

  it('get ready to be paid: starts with the three steps', async () => {
    await render(<R5Ready />);
    expect(screen.getByText('₹150 is waiting for you')).toBeTruthy();
    expect(screen.getByText('Why: the money goes straight to your own account')).toBeTruthy();
    expect(screen.getByText('Next')).toBeTruthy();
  });

  it('get ready to be paid: step 1 is the selfie', async () => {
    searchParams.current = { step: '1' };
    await render(<R5Ready />);
    expect(screen.getByText('Move closer · keep still')).toBeTruthy();
    expect(screen.getByText('Step 1 of 3')).toBeTruthy();
  });

  it('get ready to be paid: step 2 is the ID', async () => {
    searchParams.current = { step: '2' };
    await render(<R5Ready />);
    expect(screen.getByText('Point at the QR on your Aadhaar')).toBeTruthy();
    expect(screen.getByText('We keep only the last 4 digits of your Aadhaar number.')).toBeTruthy();
  });

  it('get ready to be paid: step 3 is the UPI', async () => {
    searchParams.current = { step: '3' };
    await render(<R5Ready />);
    expect(screen.getByText('Name on this UPI matches your ID: Ramesh Reddy.')).toBeTruthy();
  });

  it('get ready to be paid: step 4 shows the verified card', async () => {
    searchParams.current = { step: '4' };
    await render(<R5Ready />);
    expect(screen.getByText('You can now be paid')).toBeTruthy();
    expect(screen.getByText('VERIFIED')).toBeTruthy();
    expect(screen.queryByTestId('r5-cta')).toBeNull();
  });

  it('get ready to be paid: four presses of the main button reach the end', async () => {
    await render(<R5Ready />);
    await fireEvent.press(screen.getByTestId('r5-cta'));
    await fireEvent.press(screen.getByTestId('r5-cta'));
    await fireEvent.press(screen.getByTestId('r5-cta'));
    expect(screen.queryByText('You can now be paid')).toBeNull();
    await fireEvent.press(screen.getByTestId('r5-cta'));
    expect(screen.getByText('You can now be paid')).toBeTruthy();
    expect(screen.getByText('See payouts')).toBeTruthy();
  });

  it('get ready to be paid: reaching the end marks the partner as ready in the sample store', async () => {
    searchParams.current = { step: '4' };
    await render(
      <V2Provider>
        <R5Ready />
        <R2Home />
      </V2Provider>,
    );
    await waitFor(() => expect(screen.getAllByText('VERIFIED').length).toBe(2));
  });

  // ---------------------------------------------------------------- R2Home

  it('partner home: the card on top and what to do first', async () => {
    await render(<R2Home />);
    expect(screen.getByText('Kiran joined a job. ₹150 is waiting for you.')).toBeTruthy();
    expect(screen.getByText('Not verified yet')).toBeTruthy();
    expect(screen.getByText('Never take money from anyone')).toBeTruthy();
    expect(screen.queryByText('VERIFIED')).toBeNull();
  });

  it('partner home: the card is VERIFIED once the partner is ready', async () => {
    await render(
      <V2Provider start={{ refReady: true }}>
        <R2Home />
      </V2Provider>,
    );
    expect(screen.getByText('VERIFIED')).toBeTruthy();
    expect(screen.queryByText('Not verified yet')).toBeNull();
  });

  it('partner home: before the checks the card says ₹150 is waiting', async () => {
    await render(<R2Home />);
    expect(screen.getByText('₹150 waiting')).toBeTruthy();
    expect(screen.getByText('Do this first')).toBeTruthy();
    expect(screen.queryByText('You can be paid. ₹150 for Kiran reaches your UPI after approval.')).toBeNull();
  });

  it('partner home: once the partner is ready a green note replaces Do this first', async () => {
    await render(
      <V2Provider start={{ refReady: true }}>
        <R2Home />
      </V2Provider>,
    );
    expect(screen.getByText('You can be paid. ₹150 for Kiran reaches your UPI after approval.')).toBeTruthy();
    expect(screen.getByText('Can be paid')).toBeTruthy();
    expect(screen.queryByText('Do this first')).toBeNull();
    expect(screen.queryByText('Kiran joined a job. ₹150 is waiting for you.')).toBeNull();
    expect(screen.queryByText('₹150 waiting')).toBeNull();
  });

  it('partner home: Refer someone now opens the refer screen', async () => {
    await render(<R2Home />);
    await fireEvent.press(screen.getByTestId('r2-refer'));
    expect(router.push).toHaveBeenCalledWith('/v2/R3Refer');
  });

  // ---------------------------------------------------------------- R3Refer

  it('refer someone: the code and the invite form', async () => {
    await render(<R3Refer />);
    expect(screen.getByText('Let them scan this with their phone camera')).toBeTruthy();
    expect(screen.getByText('RF-00482')).toBeTruthy();
    expect(screen.getByText('Send invite on WhatsApp')).toBeTruthy();
    expect(screen.queryByText('Sent ✓')).toBeNull();
  });

  it('refer someone: Send invite on WhatsApp shows the invite as sent', async () => {
    await render(<R3Refer />);
    await fireEvent.press(screen.getByTestId('r3-send'));
    expect(screen.getByText('Invite sent to Naveen on WhatsApp with your code. They are now linked to you.')).toBeTruthy();
    expect(screen.getByText('Sent ✓')).toBeTruthy();
  });

  it('refer someone: Staff (business) says it earns nothing for now', async () => {
    await render(<R3Refer />);
    expect(screen.queryByText("Referring a business is welcome, but it earns nothing for now. We'll tell you if that changes.")).toBeNull();
    await fireEvent.press(screen.getByText('Staff (business)'));
    expect(screen.getByText("Referring a business is welcome, but it earns nothing for now. We'll tell you if that changes.")).toBeTruthy();
  });

  it('refer someone: Share on WhatsApp says it is not in this sample yet', async () => {
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await render(<R3Refer />);
    await fireEvent.press(screen.getByTestId('r3-share'));
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(alertSpy.mock.calls[0]?.[0]).toBe('Not in this sample yet');
    alertSpy.mockRestore();
  });

  // ---------------------------------------------------------------- R4Payouts

  it('payouts: the timeline and the statement', async () => {
    await render(<R4Payouts />);
    expect(screen.getByText('Laboura confirmed the joining')).toBeTruthy();
    expect(screen.getByText('PAID THIS YEAR')).toBeTruthy();
    expect(screen.getByText('Paid 13 Dec · ref 434512')).toBeTruthy();
    expect(screen.getByText('Add PAN now (optional)')).toBeTruthy();
  });

  it('payouts: Change explains the 48-hour wait', async () => {
    const words = "To change it we send a code to your WhatsApp. After changing, the next payout waits 48 hours, and Laboura's finance team is told. This protects your money.";
    await render(<R4Payouts />);
    expect(screen.queryByText(words)).toBeNull();
    await fireEvent.press(screen.getByTestId('r4-change'));
    expect(screen.getByText(words)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('r4-change'));
    expect(screen.queryByText(words)).toBeNull();
  });

  // ---------------------------------------------------------------- R6Me

  it('me: details and the checks to get paid', async () => {
    await render(<R6Me />);
    expect(screen.getByText('Finish your checks to be paid')).toBeTruthy();
    expect(screen.getByText('Referral partner · code RF-00482')).toBeTruthy();
    expect(screen.getAllByText('Change').length).toBe(4);
    expect(screen.getAllByText('To do').length).toBe(3);
  });

  it('me: a check opens Get ready to be paid, and Refer someone opens the refer screen', async () => {
    await render(<R6Me />);
    await fireEvent.press(screen.getByTestId('r6-check-1'));
    expect(router.push).toHaveBeenCalledWith('/v2/R5Ready');
    await fireEvent.press(screen.getByTestId('r6-refer'));
    expect(router.push).toHaveBeenCalledWith('/v2/R3Refer');
  });

  it('me: once the partner is ready the checks read Done', async () => {
    await render(
      <V2Provider start={{ refReady: true }}>
        <R6Me />
      </V2Provider>,
    );
    expect(screen.getByText('You can be paid')).toBeTruthy();
    expect(screen.getAllByText('Done').length).toBe(3);
    expect(screen.queryByText('Finish your checks to be paid')).toBeNull();
    expect(screen.queryByText('To do')).toBeNull();
    expect(screen.queryByText('Not done')).toBeNull();
    expect(screen.queryByText('Not added')).toBeNull();
  });

  it('me: Log out forgets the sample state and opens the first screen', async () => {
    await render(
      <V2Provider start={{ refReady: true }}>
        <R6Me />
        <Probe />
      </V2Provider>,
    );
    expect(screen.getByText('store: partner ready')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('r6-logout'));
    expect(await screen.findByText('store: partner not ready')).toBeTruthy();
    expect(router.push).toHaveBeenCalledWith('/v2/S1Welcome');
  });
});
