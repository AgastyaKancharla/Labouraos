import { describe, expect, it } from 'vitest';
import { signInAs } from '../../test/utils';
import { closeShownCode, keepShownCode, shownCodesNow, withShownCodes } from './shownCodes';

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

describe('shown login codes and the signed-in person', () => {
  it('drops every shown code when someone else signs in on the tab (review on #464)', () => {
    signInAs('team_lead');
    keepShownCode({ id: 'r9', expiresAt: new Date(Date.now() + 60_000).toISOString() }, '111222');
    expect(shownCodesNow()).toHaveLength(1);
    signInAs('manager');
    expect(shownCodesNow()).toHaveLength(0);
  });
});
