import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { PROOF_POLL_MS } from '../../../components/fields/NumberProofBox';
import { proofBody, VerifiedMobile, WhatsAppField, type MobileState } from './kit';

/**
 * NO_CODE_PROOF (13 Dec 2026), office forms: with the setting on, the mobile box proves the number by
 * a WhatsApp "Hi" or the agent's own answered call; with it off it is exactly the code box.
 */
const NONE = { proved: false, method: null, label: null, provedAt: null, reason: 'none' as const };
const HI = { proved: true, method: 'whatsapp_inbound' as const, label: 'Number proved: they messaged us on WhatsApp', provedAt: '2026-12-14T05:12:00Z', reason: null };
const CALL = { proved: true, method: 'recorded_call' as const, label: 'Number proved: answered our recorded call', provedAt: '2026-12-14T05:20:00Z', reason: null };

let latest: MobileState = { mobile: '', requestId: null, verifiedAt: null };

function Form({ mobile = '9876543210', purpose = 'business_contact' as const }) {
  const [state, setState] = useState<MobileState>({ mobile, requestId: null, verifiedAt: null });
  const [same, setSame] = useState(true);
  const [wa, setWa] = useState('');
  latest = state;
  return (
    <VerifiedMobile
      purpose={purpose}
      value={state}
      onChange={setState}
      whatsapp={{ same, value: wa }}
      whatsappField={<WhatsAppField same={same} onSame={setSame} value={wa} onChange={setWa} />}
    />
  );
}

const health = (on: boolean, extra: Record<string, unknown> = {}) => ({ status: 'ok', smsCodes: false, cardPayments: false, noCodeProof: on, ...extra });

afterEach(() => vi.useRealTimers());

describe('Mobile box with NO_CODE_PROOF', () => {
  it('off: the code box is exactly as before (Send OTP, no Hi, no proof route)', async () => {
    const api = mockApi({ 'GET /health': health(false) });
    signInAs('call_agent');
    renderScreen(<Form />, { portal: 'call-agent', path: '/call-agent/x' });
    expect(await screen.findByRole('button', { name: /send otp/i })).toBeInTheDocument();
    expect(screen.queryByText(/Is this their WhatsApp number/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Check' })).not.toBeInTheDocument();
    expect(api.calls('POST /number-proof/check')).toHaveLength(0);
  });

  it('on: no Send code; asks for Hi, checks by itself, and turns green with an honest label', async () => {
    const user = userEvent.setup();
    let answers = 0;
    const api = mockApi({
      'GET /health': health(true),
      'POST /number-proof/check': () => (++answers < 3 ? { whatsapp: NONE, call: NONE } : { whatsapp: HI, call: NONE }),
    });
    signInAs('call_agent');
    renderScreen(<Form />, { portal: 'call-agent', path: '/call-agent/x' });
    expect(await screen.findByText('Is this their WhatsApp number?')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /send otp/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/OTP/)).not.toBeInTheDocument();
    expect(await screen.findByText(/send "Hi" to the Laboura WhatsApp number from \*\*\*\*\*\*3210/)).toBeInTheDocument();
    // The Check button is pressed once by hand; the page also asks by itself.
    await user.click(screen.getByRole('button', { name: 'Check' }));
    expect(await screen.findByText('Not yet: no WhatsApp message from this number.')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText(/Number proved: WhatsApp message received/)).toBeInTheDocument(), { timeout: PROOF_POLL_MS * 2 });
    expect(screen.getByText(/WhatsApp message received \d{1,2}:\d{2}/)).toBeInTheDocument();
    expect(latest.proof?.method).toBe('whatsapp_inbound');
    expect(latest.requestId).toBeTruthy();
    expect(api.calls('POST /number-proof/check')[0].body).toEqual({ phone: '9876543210', callPhone: '9876543210', purpose: 'business_contact' });
    // Save sends the proof kind, never a code.
    expect(proofBody({ otpRequestId: latest.requestId, phone: '9876543210' }, latest)).toEqual({ phone: '9876543210', proofMethod: 'whatsapp_inbound' });
  });

  it('on: "No" reveals a separate WhatsApp number, says where the link goes, and the Hi is asked from that number', async () => {
    const user = userEvent.setup();
    const api = mockApi({ 'GET /health': health(true), 'POST /number-proof/check': { whatsapp: NONE, call: NONE } });
    signInAs('call_agent');
    renderScreen(<Form />, { portal: 'call-agent', path: '/call-agent/x' });
    await screen.findByText('Is this their WhatsApp number?');
    await user.click(screen.getByLabelText('No'));
    await user.type(screen.getByLabelText(/Their WhatsApp number/), '9123456789');
    expect(screen.getAllByText(/The link goes to \*\*\*\*\*\*6789/).length).toBeGreaterThan(0);
    expect(await screen.findByText(/send "Hi" to the Laboura WhatsApp number from \*\*\*\*\*\*6789/)).toBeInTheDocument();
    await waitFor(() =>
      expect(api.calls('POST /number-proof/check').some((c) => (c.body as { phone: string }).phone === '9123456789')).toBe(true),
    );
    const last = api.calls('POST /number-proof/check').at(-1)!.body as { phone: string; callPhone: string };
    expect(last).toMatchObject({ phone: '9123456789', callPhone: '9876543210' });
  });

  it('on: "No WhatsApp: use my call" works only after the agent\'s own answered call', async () => {
    const user = userEvent.setup();
    let called = false;
    mockApi({
      'GET /health': health(true),
      'POST /number-proof/check': () => ({ whatsapp: NONE, call: called ? CALL : NONE }),
    });
    signInAs('call_agent');
    renderScreen(<Form />, { portal: 'call-agent', path: '/call-agent/x' });
    await user.click(await screen.findByRole('button', { name: 'No WhatsApp: use my call' }));
    expect(await screen.findByText(/No answered call from you to this number yet/)).toBeInTheDocument();
    expect(latest.requestId).toBeNull();
    called = true;
    await user.click(screen.getByRole('button', { name: 'No WhatsApp: use my call' }));
    expect(await screen.findByText(/Number proved: answered recorded call/)).toBeInTheDocument();
    expect(latest.proof?.method).toBe('recorded_call');
    expect(proofBody({ otpRequestId: 'x' }, latest)).toEqual({ proofMethod: 'recorded_call' });
  });

  it('on: a server refusal is shown as the server words it, and nothing is ticked', async () => {
    const user = userEvent.setup();
    mockApi({
      'GET /health': health(true),
      'POST /number-proof/check': { status: 403, body: { statusCode: 403, message: 'Not allowed to check this number.', requestId: 'r' } },
    });
    signInAs('call_agent');
    renderScreen(<Form />, { portal: 'call-agent', path: '/call-agent/x' });
    await user.click(await screen.findByRole('button', { name: 'Check' }));
    expect(await screen.findByText('Not allowed to check this number.')).toBeInTheDocument();
    expect(latest.requestId).toBeNull();
  });

  it('on, gates named without agent_form: the code box stays', async () => {
    mockApi({ 'GET /health': health(true, { noCodeGates: ['link_page'] }) });
    signInAs('call_agent');
    renderScreen(<Form />, { portal: 'call-agent', path: '/call-agent/x' });
    expect(await screen.findByRole('button', { name: /send otp/i })).toBeInTheDocument();
  });

  it('on: a check left over from a code (a resumed draft) is not a proof', async () => {
    mockApi({ 'GET /health': health(true), 'POST /number-proof/check': { whatsapp: NONE, call: NONE } });
    signInAs('call_agent');
    function Resumed() {
      const [state, setState] = useState<MobileState>({ mobile: '9876543210', requestId: 'draft:business', verifiedAt: null });
      latest = state;
      return <VerifiedMobile purpose="business_contact" value={state} onChange={setState} />;
    }
    renderScreen(<Resumed />, { portal: 'call-agent', path: '/call-agent/x' });
    await waitFor(() => expect(screen.queryByText(/Number proved:/)).not.toBeInTheDocument());
    await waitFor(() => expect(latest.requestId).toBeNull());
  });

  it('the page asks again every few seconds while waiting', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const api = mockApi({ 'GET /health': health(true), 'POST /number-proof/check': { whatsapp: NONE, call: NONE } });
    signInAs('call_agent');
    renderScreen(<Form />, { portal: 'call-agent', path: '/call-agent/x' });
    await screen.findByText('Is this their WhatsApp number?');
    await waitFor(() => expect(api.calls('POST /number-proof/check').length).toBeGreaterThanOrEqual(1));
    const before = api.calls('POST /number-proof/check').length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(PROOF_POLL_MS * 3 + 100);
    });
    expect(api.calls('POST /number-proof/check').length).toBeGreaterThanOrEqual(before + 3);
  });

  it('on: shows Laboura\'s WhatsApp number as +91 xxxxx xxxxx with a tap-to-open link; no number, no link', async () => {
    mockApi({ 'GET /health': health(true, { whatsappNumber: '919876543210' }), 'POST /number-proof/check': { whatsapp: NONE, call: NONE } });
    signInAs('call_agent');
    const first = renderScreen(<Form />, { portal: 'call-agent', path: '/call-agent/x' });
    const link = await screen.findByRole('link', { name: 'Laboura WhatsApp: +91 98765 43210 (tap to open)' });
    expect(link).toHaveAttribute('href', 'https://wa.me/919876543210?text=Hi');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    first.unmount();
    mockApi({ 'GET /health': health(true), 'POST /number-proof/check': { whatsapp: NONE, call: NONE } });
    renderScreen(<Form />, { portal: 'call-agent', path: '/call-agent/x' });
    await screen.findByText('Is this their WhatsApp number?');
    expect(screen.queryByRole('link', { name: /Laboura WhatsApp/ })).not.toBeInTheDocument();
  });
});
