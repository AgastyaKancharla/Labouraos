import { useMemo } from 'react';
import { router, useLocalSearchParams, type Href } from 'expo-router';
import { isScreenName, type ScreenName } from './names';

export type { ScreenName } from './names';
export type Params = Record<string, string | number | boolean | null | undefined>;

/** The address of a screen: `/b/J17-JobDetails?job=…`. Only ids and small choices: never a name, a number or a secret. */
export function hrefOf(name: ScreenName, params?: Params): Href {
  const query = Object.entries(params ?? {})
    .filter(([, value]) => value !== undefined && value !== null && value !== '')
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
    .join('&');
  return `/b/${name}${query ? `?${query}` : ''}` as Href;
}

export type Side = 'js' | 'biz' | 'ref';
/** The bottom bar of each side. The first one is its Home. */
export const TABS = {
  js: [
    { key: 'home', label: 'Home', icon: 'home', to: 'J10-Home' },
    { key: 'jobs', label: 'Jobs', icon: 'bag', to: 'J14-Jobs' },
    { key: 'apps', label: 'Applications', icon: 'doc', to: 'J31-Applications' },
    { key: 'profile', label: 'Profile', icon: 'user', to: 'J45-Profile' },
  ],
  biz: [
    { key: 'home', label: 'Home', icon: 'home', to: 'B10-Home' },
    { key: 'jobs', label: 'Vacancies', icon: 'bag', to: 'B14-Jobs' },
    { key: 'people', label: 'People', icon: 'users', to: 'B17-Applicants' },
    { key: 'profile', label: 'Profile', icon: 'user', to: 'B34-Profile' },
  ],
  ref: [
    { key: 'home', label: 'Home', icon: 'home', to: 'R10-Home' },
    { key: 'people', label: 'My People', icon: 'users', to: 'R14-People' },
    { key: 'earn', label: 'Earnings', icon: 'rupee', to: 'R15-Earnings' },
    { key: 'profile', label: 'Profile', icon: 'user', to: 'R17-Profile' },
  ],
} as const;
export type TabKey<S extends Side = Side> = (typeof TABS)[S][number]['key'];

const TAB_SCREENS: ReadonlySet<ScreenName> = new Set(Object.values(TABS).flatMap((tabs) => tabs.map((tab) => tab.to)));
export const isTabScreen = (name: ScreenName): boolean => TAB_SCREENS.has(name);

/** One tap opens one page, however fast the finger is. */
let last = { at: 0, href: '' };
function twice(href: string): boolean {
  const now = Date.now();
  const same = last.href === href && now - last.at < 600;
  last = { at: now, href };
  return same;
}

/** Open a screen on top of this one. */
export function go(name: ScreenName, params?: Params): void {
  const href = hrefOf(name, params);
  if (!twice(String(href))) router.push(href);
}

/** Open a screen in place of this one: Back does not come here again (after a payment, a sent form). */
export function replace(name: ScreenName, params?: Params): void {
  router.replace(hrefOf(name, params));
}

/** Start again from this screen: nothing behind it (after signing in or out, at the end of a sign-up). */
export function reset(name: ScreenName, params?: Params): void {
  if (router.canDismiss()) router.dismissAll();
  router.replace(hrefOf(name, params));
}

/** One page back, as the phone's own Back button does. With nothing behind (opened from a message): `otherwise`, or the start. */
export function back(otherwise?: ScreenName): void {
  if (router.canGoBack()) router.back();
  else router.replace(otherwise ? hrefOf(otherwise) : ('/' as Href));
}

/** The bottom bar: Back from any tab comes to Home, and from Home it closes the app. */
export function openTab(side: Side, to: ScreenName, from: ScreenName | null): void {
  const home = TABS[side][0].to;
  if (to === from) return;
  if (to === home) reset(home);
  else if (from === home) go(to);
  else replace(to);
}

/** What the screen was opened with; a missing value is undefined. */
export function useParams(): Readonly<Record<string, string | undefined>> {
  const raw = useLocalSearchParams();
  return useMemo(() => Object.fromEntries(Object.entries(raw).map(([key, value]) => [key, Array.isArray(value) ? value[0] : value])), [raw]);
}

/** The name of the open screen: one file can draw several (J10-Home, J10b-HomeApplied…). Null outside a blue screen. */
export function useScreenName(): ScreenName | null {
  const name = useParams().page;
  return isScreenName(name) ? name : null;
}
