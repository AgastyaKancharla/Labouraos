import { assertNoPretendOtpOnLive } from './no-pretend-otp';
import { CODE_NOT_DELIVERED_MESSAGE, CodeNotDeliveredException, OffOtpProvider } from '../otp/off-otp.provider';

describe('the live site never uses the pretend code sender (audit B1/R1, 9 Dec 2026)', () => {
  it('refuses OTP_PROVIDER_MODE mock on the live setup, also when the setting is missing or says "undefined"', () => {
    expect(() => assertNoPretendOtpOnLive({ LABOURA_SETUP: 'live', OTP_PROVIDER_MODE: 'mock' })).toThrow(/OTP_PROVIDER_MODE/);
    expect(() => assertNoPretendOtpOnLive({ LABOURA_SETUP: 'live', OTP_PROVIDER_MODE: ' MOCK ' })).toThrow(/off/);
    expect(() => assertNoPretendOtpOnLive({ LABOURA_SETUP: 'live' })).toThrow(/OTP_PROVIDER_MODE/);
    expect(() => assertNoPretendOtpOnLive({ LABOURA_SETUP: 'live', OTP_PROVIDER_MODE: 'undefined' })).toThrow(/OTP_PROVIDER_MODE/);
  });

  it('allows off and the real vendors on live, and anything on the test setup, dev and CI', () => {
    for (const mode of ['off', 'real', 'msg91', 'dlt']) {
      expect(() => assertNoPretendOtpOnLive({ LABOURA_SETUP: 'live', OTP_PROVIDER_MODE: mode })).not.toThrow();
    }
    expect(() => assertNoPretendOtpOnLive({ LABOURA_SETUP: 'test', OTP_PROVIDER_MODE: 'mock' })).not.toThrow();
    expect(() => assertNoPretendOtpOnLive({ OTP_PROVIDER_MODE: 'mock' })).not.toThrow();
    expect(() => assertNoPretendOtpOnLive({})).not.toThrow();
  });

  it('with codes off, a send is refused with the honest WhatsApp message and nothing is recorded as sent', async () => {
    const off = new OffOtpProvider();
    await expect(off.sendOtp()).rejects.toBeInstanceOf(CodeNotDeliveredException);
    await expect(off.sendOtp()).rejects.toMatchObject({
      status: 409,
      response: { code: 'CODE_NOT_DELIVERED', message: CODE_NOT_DELIVERED_MESSAGE },
    });
    expect(CODE_NOT_DELIVERED_MESSAGE).toBe(
      'Code not received on WhatsApp. Check the number has WhatsApp, then try again or ask your Team Lead.',
    );
    expect(CODE_NOT_DELIVERED_MESSAGE).not.toMatch(/sms/i);
    await expect(off.verifyOtp()).resolves.toBe(false);
  });
});
