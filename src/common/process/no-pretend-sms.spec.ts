import { assertNoPretendSmsOnLive } from './no-pretend-sms';
import { OffSmsProvider } from '../../modules/message/sms.provider';

describe('the live site never pretends an SMS went (3 Dec 2026)', () => {
  it('refuses the pretend sender on the live setup, also when the setting is missing', () => {
    expect(() => assertNoPretendSmsOnLive({ LABOURA_SETUP: 'live', SMS_PROVIDER_MODE: 'mock' })).toThrow(/SMS_PROVIDER_MODE/);
    expect(() => assertNoPretendSmsOnLive({ LABOURA_SETUP: 'live' })).toThrow(/off/);
  });

  it('allows off and real on live, and anything on the test setup', () => {
    expect(() => assertNoPretendSmsOnLive({ LABOURA_SETUP: 'live', SMS_PROVIDER_MODE: 'off' })).not.toThrow();
    expect(() => assertNoPretendSmsOnLive({ LABOURA_SETUP: 'live', SMS_PROVIDER_MODE: 'real' })).not.toThrow();
    expect(() => assertNoPretendSmsOnLive({ LABOURA_SETUP: 'test', SMS_PROVIDER_MODE: 'mock' })).not.toThrow();
    expect(() => assertNoPretendSmsOnLive({})).not.toThrow();
  });

  it('with SMS off, every SMS is recorded as failed, never as sent', async () => {
    await expect(new OffSmsProvider().sendTemplate()).resolves.toMatchObject({ status: 'failed', error: 'SMS is not set up (WhatsApp only)' });
  });
});
