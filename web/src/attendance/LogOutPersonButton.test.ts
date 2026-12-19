import { describe, expect, it } from 'vitest';
import { canLogOut } from './LogOutPersonButton';

describe('Log out a person button', () => {
  it('shows for someone working today, in any status', () => {
    for (const status of ['available', 'start_of_day', 'idle', 'lunch', 'on_call']) expect(canLogOut(status, 'a', 'me')).toBe(true);
  });
  it('hides when there is no open day, and on your own row', () => {
    for (const status of ['not_logged_in', 'logged_out', 'on_leave']) expect(canLogOut(status, 'a', 'me')).toBe(false);
    expect(canLogOut('available', 'me', 'me')).toBe(false);
  });
});
