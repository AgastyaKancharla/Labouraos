import { Injectable } from '@nestjs/common';

/**
 * The human check asked for after repeated OTP requests (security review M5):
 * a CAPTCHA or a device attestation (Play Integrity / App Attest). No provider
 * is chosen yet, so the only implementation is a mock, picked the same way as
 * every other vendor (HUMAN_CHECK_PROVIDER_MODE, default mock).
 *
 * The mock accepts the token `mock-human-ok`. It proves nothing, so the step is
 * not asked while it is the only one (`asksForHumanCheck`, 28 Dec 2026: every
 * phone was stopped at 3 codes an hour). Add a real provider
 * before the public launch (docs/customer-app-api.md, DEPLOY.md).
 */
export const HUMAN_CHECK_PROVIDER = 'HUMAN_CHECK_PROVIDER';
export const MOCK_HUMAN_CHECK_TOKEN = 'mock-human-ok';

export interface HumanCheckProvider {
  readonly name: string;
  verify(token: unknown, context: { installationId: string | null; ip: string | null }): Promise<boolean>;
}

@Injectable()
export class MockHumanCheckProvider implements HumanCheckProvider {
  readonly name = 'mock';

  async verify(token: unknown): Promise<boolean> {
    return token === MOCK_HUMAN_CHECK_TOKEN;
  }
}

/** Fails closed: a mode with no implementation refuses every check. */
export class UnavailableHumanCheckProvider implements HumanCheckProvider {
  readonly name = 'unavailable';

  async verify(): Promise<boolean> {
    return false;
  }
}

/**
 * Is there a real check to ask for? With the mock, or with a mode nothing implements, the person could never pass it
 * (the app has no check to show), so it is not asked: the send limits (customer-otp-limiter.service.ts) still hold.
 */
export function asksForHumanCheck(provider: HumanCheckProvider): boolean {
  return provider.name !== 'mock' && provider.name !== 'unavailable';
}

export function humanCheckProviderFactory(): HumanCheckProvider {
  const mode = process.env.HUMAN_CHECK_PROVIDER_MODE?.trim().toLowerCase() || 'mock';
  return mode === 'mock' ? new MockHumanCheckProvider() : new UnavailableHumanCheckProvider();
}
