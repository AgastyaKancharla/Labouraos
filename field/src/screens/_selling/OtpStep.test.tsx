import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { kiran, renderWithApp } from '@/test/render';
import { OtpStep } from './OtpStep';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

const sent = (id: string) => ({ otpRequestId: id, sentToLast4: '8133', contactName: 'Jayachandra' });

describe('OtpStep (owner codes in Laboura Field)', () => {
  afterEach(() => jest.restoreAllMocks());

  it('29 Nov: when the first code has expired, Resend asks for a new code instead of failing', async () => {
    const base = Date.now();
    let clock = base;
    jest.spyOn(Date, 'now').mockImplementation(() => clock);
    let fresh = 0;
    const send = jest.fn(async (previous?: string): Promise<ReturnType<typeof sent>> => {
      if (previous === 'o1') throw new Error('OTP request is no longer active; request a new code');
      if (previous) return sent('o-resent');
      fresh += 1;
      return sent(fresh === 1 ? 'o1' : 'o2');
    });
    await renderWithApp(
      <OtpStep send={send} verify={async () => undefined} intro={(s) => `Sent ${s.otpRequestId}`} sendLabel="Send code" verifyLabel="Confirm" />,
      { signedInAs: kiran },
    );
    await fireEvent.press(screen.getByTestId('otp-send'));
    await waitFor(() => screen.getByText('Sent o1'));
    clock = base + 6 * 60_000; // the owner took 6 minutes
    await waitFor(() => expect(screen.getByTestId('otp-resend')).not.toBeDisabled(), { timeout: 3000 });
    await fireEvent.press(screen.getByTestId('otp-resend'));
    await waitFor(() => screen.getByText('Sent o2'));
    expect(send.mock.calls.map((c: [string?]) => c[0])).toEqual([undefined, 'o1', undefined]);
  });
});
