import { describe, expect, it } from 'vitest';
import { canResendResultLink } from './ResendResultLink';

describe('Resend the result link (4 Dec 2026)', () => {
  const asked = { resultRequestSentAt: '2026-12-04T12:00:00Z', resultRecordedAt: null, result: null };
  it('only a booked interview still waiting for the owner', () => {
    expect(canResendResultLink({ status: 'confirmed', ...asked })).toBe(true);
    expect(canResendResultLink({ status: 'confirmed', ...asked, result: 'selected' })).toBe(false);
  });
  it('a moved or cancelled interview has no result to wait for', () => {
    expect(canResendResultLink({ status: 'rescheduled', ...asked })).toBe(false);
    expect(canResendResultLink({ status: 'cancelled', ...asked })).toBe(false);
  });
});
