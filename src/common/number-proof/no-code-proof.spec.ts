import { assertNoCodeProofSafe, noCodeGateOn, noCodeProofOn } from './no-code-proof';
import { isProofMethod, proofLabel, provesNumber } from './proof-methods';

describe('NO_CODE_PROOF setting', () => {
  it('is off when unset, empty or off: every gate keeps its code', () => {
    for (const env of [{}, { NO_CODE_PROOF: '' }, { NO_CODE_PROOF: 'off' }, { NO_CODE_PROOF: ' OFF ' }, { NO_CODE_PROOF: 'undefined' }]) {
      expect(noCodeProofOn(env)).toBe(false);
      expect(noCodeGateOn('agent_form', env)).toBe(false);
      expect(() => assertNoCodeProofSafe(env)).not.toThrow();
    }
  });

  it('on with no gate list means every gate', () => {
    const env = { NO_CODE_PROOF: 'on' };
    expect(noCodeProofOn(env)).toBe(true);
    for (const gate of ['agent_form', 'link_page', 'agreement', 'vacancy', 'partner'] as const) expect(noCodeGateOn(gate, env)).toBe(true);
  });

  it('a gate list lets codes come back one gate at a time', () => {
    const env = { NO_CODE_PROOF: 'on', NO_CODE_GATES: 'agent_form, Link_Page' };
    expect(noCodeGateOn('agent_form', env)).toBe(true);
    expect(noCodeGateOn('link_page', env)).toBe(true);
    expect(noCodeGateOn('agreement', env)).toBe(false);
    expect(noCodeGateOn('vacancy', env)).toBe(false);
    expect(noCodeGateOn('partner', env)).toBe(false);
  });

  it('a gate list does nothing while the setting is off', () => {
    expect(noCodeGateOn('agent_form', { NO_CODE_PROOF: 'off', NO_CODE_GATES: 'agent_form' })).toBe(false);
  });

  it('the start-up check refuses a wrong value and a wrong gate name', () => {
    expect(() => assertNoCodeProofSafe({ NO_CODE_PROOF: 'yes' })).toThrow(/on or off/);
    expect(() => assertNoCodeProofSafe({ NO_CODE_PROOF: 'on', NO_CODE_GATES: 'agent_form,bank' })).toThrow(/bank/);
    expect(() => assertNoCodeProofSafe({ NO_CODE_PROOF: 'off', NO_CODE_GATES: 'nonsense' })).toThrow(/nonsense/);
    expect(() => assertNoCodeProofSafe({ NO_CODE_PROOF: 'on', NO_CODE_GATES: 'agent_form,vacancy' })).not.toThrow();
  });

  it('on the live setup `on` is refused while WhatsApp and telephony are both pretend', () => {
    const live = { LABOURA_SETUP: 'live', NO_CODE_PROOF: 'on' };
    expect(() => assertNoCodeProofSafe(live)).toThrow(/pretend/);
    expect(() => assertNoCodeProofSafe({ ...live, WHATSAPP_PROVIDER_MODE: 'mock', TELEPHONY_PROVIDER_MODE: 'mock' })).toThrow(/pretend/);
    expect(() => assertNoCodeProofSafe({ ...live, WHATSAPP_PROVIDER_MODE: 'meta' })).not.toThrow();
    expect(() => assertNoCodeProofSafe({ ...live, TELEPHONY_PROVIDER_MODE: 'telecmi' })).not.toThrow();
    // Off on the live setup is always fine, and the test setup may run on pretend vendors (the automatic tests do).
    expect(() => assertNoCodeProofSafe({ LABOURA_SETUP: 'live', NO_CODE_PROOF: 'off' })).not.toThrow();
    expect(() => assertNoCodeProofSafe({ LABOURA_SETUP: 'test', NO_CODE_PROOF: 'on' })).not.toThrow();
  });
});

describe('proof methods and their honest labels', () => {
  it('knows the five values and nothing else', () => {
    for (const m of ['code', 'whatsapp_inbound', 'recorded_call', 'paper', 'app_pin']) expect(isProofMethod(m)).toBe(true);
    expect(isProofMethod('otp')).toBe(false);
    expect(isProofMethod(null)).toBe(false);
  });

  it('only code, WhatsApp message and recorded call prove the number', () => {
    expect(provesNumber('code')).toBe(true);
    expect(provesNumber('whatsapp_inbound')).toBe(true);
    expect(provesNumber('recorded_call')).toBe(true);
    expect(provesNumber('paper')).toBe(false);
    expect(provesNumber('app_pin')).toBe(false);
    expect(provesNumber(undefined)).toBe(false);
  });

  it('no label says code or OTP unless a code was typed', () => {
    for (const m of ['whatsapp_inbound', 'recorded_call', 'paper', 'app_pin']) {
      expect(proofLabel(m)).not.toMatch(/otp|code|verified/i);
    }
    expect(proofLabel('code')).toBe('Code typed');
    expect(proofLabel('whatsapp_inbound')).toBe('Number proved: they messaged us on WhatsApp');
    expect(proofLabel('recorded_call')).toBe('Number proved: answered our recorded call');
    expect(proofLabel('paper')).toBe('Signed on paper, photo on file');
    expect(proofLabel('app_pin')).toBe('App PIN, number not proved');
    expect(proofLabel(null)).toBe('Not recorded');
  });
});
