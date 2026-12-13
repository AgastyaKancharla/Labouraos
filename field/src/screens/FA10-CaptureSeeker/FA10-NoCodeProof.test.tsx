import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { withProofBody } from '@/lib/otp-send';
import { kiran, renderWithApp } from '@/test/render';
import { routeTable } from '@/test/selling-fixtures';
import CaptureSeekerScreen, { clearSeekerDraft } from '.';
import { createBody, EMPTY_FORM } from './payload';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));
beforeEach(() => {
  jest.clearAllMocks();
  clearSeekerDraft();
});

const base = {
  '/screens/call-registration/options': { city: 'Bengaluru', areas: [{ name: 'BTM Layout 2nd Stage', pincode: '560076', latitude: 12.91, longitude: 77.61 }] },
  '/trades': [{ id: 't', name: 'Housekeeping', salaryMinPaise: 1600000, salaryMaxPaise: 2300000, minimumWageLevel: 'unskilled', legalMinimumPaise: 2340000 }],
};
const on = { status: 'ok', smsCodes: false, cardPayments: false, noCodeProof: true, noCodeGates: [] as string[] };
const HI = { proved: true, method: 'whatsapp_inbound', label: 'x', provedAt: '2026-12-14T05:12:00Z', reason: null };
const NONE = { proved: false, method: null, label: null, provedAt: null, reason: 'none' };

describe('FA10 with NO_CODE_PROOF', () => {
  it('on: "Hi" instead of a code; proved shows Change number; no OTP route is called', async () => {
    let proved = false;
    const { route, calls } = routeTable({
      ...base,
      '/health': on,
      'POST /number-proof/check': () => ({ status: 200, body: { whatsapp: proved ? HI : NONE, call: NONE } }),
    });
    await renderWithApp(<CaptureSeekerScreen />, { signedInAs: kiran, route });
    await fireEvent.changeText(screen.getByTestId('mobile'), '9845012345');
    await waitFor(() => screen.getByTestId('mobile-otp-ask'));
    expect(screen.queryByTestId('mobile-otp-send')).toBeNull();
    proved = true;
    await fireEvent.press(screen.getByTestId('mobile-otp-check'));
    await waitFor(() => screen.getByTestId('change-number'));
    expect(screen.queryByTestId('mobile-otp-ask')).toBeNull();
    expect(calls.some((c) => c.path === '/otp/send' || c.path === '/otp/verify')).toBe(false);
    // Saving with something missing still says what is needed, and sends nothing.
    await fireEvent.press(screen.getByTestId('save-seeker'));
    await waitFor(() => screen.getByTestId('form-errors'));
    expect(calls.some((c) => c.path === '/job-seekers')).toBe(false);
  });

  it('off: the code step, exactly as before, and the proof route is never asked', async () => {
    const { route, calls } = routeTable({ ...base, 'POST /otp/send': { requestId: 'req-1', resendAvailableAt: '', resendsLeft: 3 } });
    await renderWithApp(<CaptureSeekerScreen />, { signedInAs: kiran, route });
    await fireEvent.changeText(screen.getByTestId('mobile'), '9845012345');
    await fireEvent.press(screen.getByTestId('mobile-otp-send'));
    await waitFor(() => screen.getByTestId('mobile-otp-code'));
    expect(screen.queryByTestId('mobile-otp-ask')).toBeNull();
    expect(calls.some((c) => c.path === '/number-proof/check')).toBe(false);
  });

  it('the save body carries proofMethod and no otpRequestId when proved; a real code stays as it is', () => {
    const proofBody = withProofBody(createBody({ ...EMPTY_FORM, name: 'Kavya', mobile: '9845012345' }, 'proof:whatsapp_inbound'));
    expect(proofBody).toHaveProperty('proofMethod', 'whatsapp_inbound');
    expect(proofBody).not.toHaveProperty('otpRequestId');
    const codeBody = withProofBody(createBody({ ...EMPTY_FORM, name: 'Kavya', mobile: '9845012345' }, 'req-1'));
    expect(codeBody).toHaveProperty('otpRequestId', 'req-1');
    expect(codeBody).not.toHaveProperty('proofMethod');
  });
});
