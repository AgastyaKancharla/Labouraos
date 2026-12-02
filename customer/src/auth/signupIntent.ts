import type { ProfileKind } from '@/api/types';

/**
 * The card tapped on the welcome screen (owner, 2 Dec 2026): Find a job, Hire staff or Refer and
 * earn. Kept in memory through sign-in; the start screen then opens that sign-up, or "Welcome
 * back" when the number already has a profile. Cleared once used.
 */
let wanted: ProfileKind | null = null;

export const signupIntent = {
  set(kind: ProfileKind | null) {
    wanted = kind;
  },
  get(): ProfileKind | null {
    return wanted;
  },
  clear() {
    wanted = null;
  },
};
