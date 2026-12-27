import { errorText } from '@/api/errorText';
import { isApiError } from '@/api/errors';
import type { DeletionBlocker, ProfileKind } from '@/api/types';
import { useAuth } from '@/auth/AuthProvider';
import type { V2Route } from '../artboards';
import { useNav } from '../nav';
import { Li, List, Tile } from '../ui';
import { plainError } from './jobSeekerForm';

/** What "Delete my account" and the waiting page both say. */

type Translate = Parameters<typeof errorText>[0];

export const ALREADY_ASKED = 'Your request to delete your account is already being handled.';
export const TOO_LATE = 'Our team has already started on it, so it cannot be taken back here. Talk to Laboura from Help.';

/** Why the request was refused, in the person's words. The server's own wording is never shown. */
export function deleteProblem(t: Translate, err: unknown): string {
  if (isApiError(err) && !err.isNetworkError) {
    if (err.code === 'PIN_INVALID') return typeof err.field<number>('attemptsLeft') === 'number' ? errorText(t, err) : 'Wrong PIN. Please try again.';
    if (err.code === 'DELETION_PENDING') return ALREADY_ASKED;
    if (err.code === 'STEP_UP_REQUIRED') return 'We could not check your PIN. Please try again.';
  }
  return plainError(t, err);
}

interface Way {
  words: string;
  /** The page where the person can finish it, when the app has one. */
  link?: { label: string; to: V2Route };
}

const HELP = { label: 'Help', to: 'X2Help' } as const;
const PAYMENTS = { label: 'Payments', to: 'Q1Payment' } as const;
const CHECKING: Way = { words: 'Our team is checking something on your account.', link: HELP };
const REFUND: Way = { words: 'Your refund is still to be paid. We pay it first.', link: PAYMENTS };
const SHARED: Way = { words: 'Other people use this business in the app.', link: HELP };

/** One reason in the way. A code this app does not know reads as "our team is checking". */
function wayOf({ code, profileKind }: DeletionBlocker): Way {
  const business = profileKind === 'business';
  switch (code) {
    case 'refund_owed':
    case 'refund_pending':
      return REFUND;
    case 'money_pending':
      return { words: 'A payment is still open.', link: PAYMENTS };
    case 'open_interview':
      return { words: 'You have an interview fixed. Cancel it or finish it first.', link: { label: 'Interviews', to: business ? 'B5Hiring' : 'J6Interview' } };
    case 'live_placement':
      return { words: 'A job through Laboura is still running.', link: business ? { label: 'My staff', to: 'B6Staff' } : { label: 'My jobs', to: 'J7MyJobs' } };
    case 'open_vacancy':
      return { words: 'You have an open vacancy. Close it first.', link: { label: 'Vacancies', to: 'B2Home' } };
    case 'staff_member':
    case 'shared_business':
      return SHARED;
    default:
      return CHECKING;
  }
}

/** What is in the way, one row each, in the person's words. */
export function BlockerRows({ blockers }: { blockers: readonly DeletionBlocker[] }) {
  const nav = useNav();
  const { account, activeProfile, setActiveProfileId } = useAuth();
  if (blockers.length === 0) return null;
  const rows = new Map<string, { way: Way; kind: ProfileKind | null }>();
  for (const blocker of blockers) {
    const way = wayOf(blocker);
    if (!rows.has(way.words)) rows.set(way.words, { way, kind: blocker.profileKind });
  }
  const open = (to: V2Route, kind: ProfileKind | null) => {
    // The page reads the profile that is open: the one the reason belongs to.
    const profile = kind && kind !== activeProfile?.kind ? account?.profiles.find((item) => item.kind === kind) : undefined;
    if (profile) setActiveProfileId(profile.id);
    nav.go(to);
  };
  const list = [...rows.values()];
  return (
    <List>
      {list.map(({ way, kind }, i) => {
        const link = way.link;
        return (
          <Li
            key={way.words}
            left={<Tile small tone="orange">!</Tile>}
            title={way.words}
            sub={link?.label}
            chevron={Boolean(link)}
            onPress={link ? () => open(link.to, kind) : undefined}
            last={i === list.length - 1}
            testID={`delete-blocker-${i}`}
          />
        );
      })}
    </List>
  );
}
