import type { IconName } from '@/components/Icon';
import type { ProfileKind } from '@/api/types';
import type { MessageKey } from '@/i18n';
import { routes } from './routes';

/**
 * App v3 (6 Dec 2026): each role's own tabs, on every main screen (research
 * doc "Navigation and Home"). Four places plus, for a business and a
 * referral partner, a round button in the middle for their main action.
 * Messages are the bell in the header (with the unread count); Help,
 * Settings, Privacy and the profile switcher live in Me.
 */
export type TabKey = 'home' | 'jobs' | 'payments' | 'hiring' | 'staff' | 'referrals' | 'earnings' | 'me';

export interface TabDef {
  key: TabKey;
  label: MessageKey;
  icon: IconName;
  route: string;
}

export interface CentreDef {
  key: 'add-vacancy' | 'share';
  label: MessageKey;
  icon: IconName;
}

const HOME: TabDef = { key: 'home', label: 'nav.home', icon: 'home', route: routes.home };
const ME: TabDef = { key: 'me', label: 'tabs.profile', icon: 'user', route: routes.me };

const TABS: Record<ProfileKind, TabDef[]> = {
  job_seeker: [
    HOME,
    { key: 'jobs', label: 'tabs.jobs', icon: 'briefcase', route: routes.jobs },
    { key: 'payments', label: 'tabs.payments', icon: 'rupee', route: routes.payments },
    ME,
  ],
  business: [
    HOME,
    { key: 'hiring', label: 'tabs.hiring', icon: 'briefcase', route: routes.hiring },
    { key: 'staff', label: 'tabs.staff', icon: 'users', route: routes.staff },
    ME,
  ],
  referral_partner: [
    HOME,
    { key: 'referrals', label: 'tabs.referrals', icon: 'users', route: routes.referrals },
    { key: 'earnings', label: 'tabs.earnings', icon: 'rupee', route: routes.earnings },
    ME,
  ],
};

const CENTRE: Partial<Record<ProfileKind, CentreDef>> = {
  business: { key: 'add-vacancy', label: 'nav.addVacancy', icon: 'plus' },
  referral_partner: { key: 'share', label: 'tabs.share', icon: 'share' },
};

/** The tabs of a role (no profile yet: Home and Me only). */
export function tabsFor(kind: ProfileKind | null | undefined): TabDef[] {
  return kind ? TABS[kind] : [HOME, ME];
}

/** The round middle button of a role, if it has one. */
export function centreFor(kind: ProfileKind | null | undefined): CentreDef | null {
  return (kind && CENTRE[kind]) ?? null;
}
