import { Linking } from 'react-native';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { kiran, renderWithApp } from '@/test/render';
import { routeTable } from '@/test/selling-fixtures';
import { OtpStep } from './OtpStep';
import { PROOF_POLL_MS } from './ProofStep';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

// A test can hold back the next live call (the automatic check) to make the "Check pressed meanwhile" race certain.
let mockHold: Promise<void> | null = null;
let mockLiveCalls = 0;
jest.mock('@/device/offline-queue/liveOnly', () => {
  const real = jest.requireActual('@/device/offline-queue/liveOnly');
  return {
    ...real,
    runLive: (online: unknown, step: unknown) => {
      mockLiveCalls += 1;
      const hold = mockHold;
      mockHold = null;
      return hold ? hold.then(() => real.runLive(online, step)) : real.runLive(online, step);
    },
  };
});

/** NO_CODE_PROOF (13 Dec 2026): the owner or job seeker proves the number by sending "Hi", not a code. */
const NONE = { proved: false, method: null, label: null, provedAt: null, reason: 'none' };
const HI = { proved: true, method: 'whatsapp_inbound', label: 'Number proved: they messaged us on WhatsApp', provedAt: '2026-12-14T05:12:00Z', reason: null };
const on = { status: 'ok', smsCodes: false, cardPayments: false, noCodeProof: true, noCodeGates: [] as string[] };
const off = { status: 'ok', smsCodes: false, cardPayments: false };
const sent = { otpRequestId: 'o1', sentToLast4: '2345', contactName: null };

function step(onProved = jest.fn()) {
  return (
    <OtpStep
      send={async () => sent}
      verify={async () => undefined}
      intro={() => 'Code sent'}
      sendLabel="Send code"
      verifyLabel="Confirm"
      proof={{ gate: 'agent_form', phone: '9845012345', purpose: 'job_seeker', onProved }}
    />
  );
}

afterEach(() => jest.useRealTimers());

describe('OtpStep with NO_CODE_PROOF', () => {
  it('off: exactly the code step, and the proof route is never asked', async () => {
    const { route, calls } = routeTable({ '/health': off });
    await renderWithApp(step(), { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('otp-send'));
    expect(screen.queryByTestId('otp-check')).toBeNull();
    expect(calls.some((c) => c.path === '/number-proof/check')).toBe(false);
  });

  it('on: no code is sent; asks for Hi, checks by itself, then turns green and tells the form (marker, never a code)', async () => {
    let asked = 0;
    const onProved = jest.fn();
    const { route, calls } = routeTable({
      '/health': on,
      'POST /number-proof/check': () => ({ status: 200, body: { whatsapp: ++asked < 3 ? NONE : HI, call: NONE } }),
    });
    await renderWithApp(step(onProved), { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('otp-ask'));
    expect(screen.queryByTestId('otp-send')).toBeNull();
    expect(screen.getByText(/send "Hi" to the Laboura WhatsApp number from \*\*\*\*\*\*2345/)).toBeTruthy();
    expect(screen.queryByText(/OTP|code/i)).toBeNull();
    // The paper fallback is said plainly; no call button (a call from the field goes only to a business on file).
    expect(screen.getByText(/Use the paper form and tell your Team Lead/)).toBeTruthy();
    expect(screen.queryByText(/use my call/i)).toBeNull();
    await fireEvent.press(screen.getByTestId('otp-check'));
    await waitFor(() => screen.getByText('Not yet: no WhatsApp message from this number.'));
    await waitFor(() => expect(onProved).toHaveBeenCalledWith('proof:whatsapp_inbound'), { timeout: PROOF_POLL_MS * 2 + 1000 });
    await waitFor(() => screen.getByTestId('otp-proved'));
    expect(screen.getByTestId('otp-proved')).toHaveTextContent(/Number proved: WhatsApp message received/);
    expect(calls.find((c) => c.path === '/number-proof/check')!.body).toEqual({ phone: '9845012345', purpose: 'job_seeker' });
    expect(calls.some((c) => c.path === '/otp/send')).toBe(false);
  });

  it('on but the gate is not named: the code step stays', async () => {
    const { route, calls } = routeTable({ '/health': { ...on, noCodeGates: ['link_page'] } });
    await renderWithApp(step(), { signedInAs: kiran, route });
    // Gates do not name agent_form: the code step shows, before and after /health answers.
    await waitFor(() => screen.getByTestId('otp-send'));
    await waitFor(() => expect(calls.some((c) => c.path === '/health')).toBe(true));
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByTestId('otp-send')).toBeTruthy();
    expect(screen.queryByTestId('otp-ask')).toBeNull();
  });

  it('a server refusal is shown in its own words and nothing is proved', async () => {
    const onProved = jest.fn();
    const { route } = routeTable({
      '/health': on,
      'POST /number-proof/check': () => ({ status: 403, body: { statusCode: 403, message: 'Not allowed to check this number.' } }),
    });
    await renderWithApp(step(onProved), { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('otp-ask'));
    await fireEvent.press(screen.getByTestId('otp-check'));
    await waitFor(() => screen.getByTestId('otp-error'));
    expect(screen.getByTestId('otp-error')).toHaveTextContent('Not allowed to check this number.');
    expect(onProved).not.toHaveBeenCalled();
  });

  it('Check pressed while the automatic check is still out is answered by that answer (the CI race of 14 Dec)', async () => {
    // The first (automatic) check is held back until after the button is pressed.
    let release: () => void = () => undefined;
    mockHold = new Promise<void>((resolve) => {
      release = resolve;
    });
    mockLiveCalls = 0;
    const { route } = routeTable({ '/health': on, 'POST /number-proof/check': { whatsapp: NONE, call: NONE } });
    await renderWithApp(step(), { signedInAs: kiran, route });
    await waitFor(() => expect(mockLiveCalls).toBeGreaterThanOrEqual(1));
    await fireEvent.press(screen.getByTestId('otp-check'));
    expect(screen.getByTestId('otp-status')).toHaveTextContent(/checks again by itself/);
    await act(async () => {
      release();
    });
    await waitFor(() => expect(screen.getByTestId('otp-status')).toHaveTextContent('Not yet: no WhatsApp message from this number.'));
  });

  it('shows Laboura\'s WhatsApp number as +91 xxxxx xxxxx with a tap-to-open link; no number, no button', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    const { route } = routeTable({ '/health': { ...on, whatsappNumber: '919876543210' }, 'POST /number-proof/check': { whatsapp: NONE, call: NONE } });
    await renderWithApp(step(), { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('otp-whatsapp'));
    expect(screen.getByText('Laboura WhatsApp: +91 98765 43210 (tap to open)')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('otp-whatsapp'));
    expect(open).toHaveBeenCalledWith('https://wa.me/919876543210?text=Hi');
    open.mockRestore();
  });

  it('without a number from the server there is no broken link', async () => {
    const { route } = routeTable({ '/health': on, 'POST /number-proof/check': { whatsapp: NONE, call: NONE } });
    await renderWithApp(step(), { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('otp-ask'));
    expect(screen.queryByTestId('otp-whatsapp')).toBeNull();
  });
});
