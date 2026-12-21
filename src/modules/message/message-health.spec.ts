import { failureLineOf } from './message-health.service';
import { missedCallMessageOn } from './missed-call-message-switch';

describe('message health helpers', () => {
  it('131048 gets the plain line; unknown codes a generic one; no code none', () => {
    expect(failureLineOf('131048')).toBe('Meta has restricted sending from our number; check quality in WhatsApp Manager.');
    expect(failureLineOf('999999')).toMatch(/Meta refused/);
    expect(failureLineOf(null)).toBeNull();
  });
  it('MISSED_CALL_MESSAGE: on by default, off for off/false/0/no', () => {
    expect(missedCallMessageOn({})).toBe(true);
    expect(missedCallMessageOn({ MISSED_CALL_MESSAGE: 'on' })).toBe(true);
    for (const v of ['off', 'OFF', ' false ', '0', 'no']) expect(missedCallMessageOn({ MISSED_CALL_MESSAGE: v })).toBe(false);
  });
});
