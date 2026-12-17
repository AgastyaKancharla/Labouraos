import { describe, expect, it } from 'vitest';
import { placesCall } from './client';

describe('placesCall (17 Dec 2026): every Call button tells the browser phone to answer the agent\'s own ring', () => {
  it.each([
    '/calls',
    '/call-work/call-next',
    '/call-tab/dial',
    '/call-tab/recent/abc-123/redial',
    '/call-tab/missed/5c4410d2-9711-4430-bace-f94e6389c1a/call',
    '/whatsapp/conversations/conv-1/call',
    '/referral-leads/lead-1/call',
  ])('%s places a call', (path) => expect(placesCall(path)).toBe(true));

  it.each(['/call-tab/recent/abc/prefill', '/call-tab/missed/x/prefill', '/calls/c1/outcome', '/telephony/callbacks/t1/complete', '/call-tab/recent'])(
    '%s does not',
    (path) => expect(placesCall(path)).toBe(false),
  );
});
