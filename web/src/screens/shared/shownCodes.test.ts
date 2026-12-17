import { describe, expect, it } from 'vitest';
import { closeShownCode, keepShownCode, withShownCodes } from './shownCodes';

/** Owner, 17 Dec 2026: a shown login code stays on screen after the request leaves the waiting list, until × or expiry. */
describe('shown login codes', () => {
  const future = new Date(Date.now() + 5 * 60_000).toISOString();
  it('keeps a revealed request on the list after the server stops listing it, until it is closed', () => {
    const r1 = { id: 'r1', expiresAt: future };
    keepShownCode(r1, '503827');
    const kept = [{ request: r1, code: '503827' }];
    expect(withShownCodes([], kept).map((r) => r.id)).toEqual(['r1']);
    expect(withShownCodes([{ id: 'r2', expiresAt: future }, r1], kept).map((r) => r.id)).toEqual(['r2', 'r1']);
    closeShownCode('r1');
  });
});
