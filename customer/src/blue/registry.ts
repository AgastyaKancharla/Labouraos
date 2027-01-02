import { createElement, lazy, type ComponentType, type ReactElement } from 'react';
import type { ScreenName } from './names';
import { ACCOUNT_SCREENS } from './registry/account';
import { BUSINESS_SCREENS } from './registry/business';
import { SEEKER_SCREENS } from './registry/seeker';
import { START_SCREENS } from './registry/start';
import type { Registry } from './registry/types';

export const SCREENS: Registry = { ...START_SCREENS, ...SEEKER_SCREENS, ...BUSINESS_SCREENS, ...ACCOUNT_SCREENS };

const drawn = new Map<ScreenName, ComponentType>();

/** The screen, ready to draw, or null when nobody has built it yet. */
export function drawScreen(name: ScreenName): ReactElement | null {
  const load = SCREENS[name];
  if (!load) return null;
  const known = drawn.get(name) ?? lazy(load);
  drawn.set(name, known);
  return createElement(known);
}

export const isBuilt = (name: ScreenName): boolean => SCREENS[name] !== undefined;

/** Open to a person who is not signed in. Everything else needs a sign-in. */
export function isPublic(name: ScreenName): boolean {
  return name === 'Main' || /^(S0[2-6]|L0|X0[1-4]|H0[3789])/.test(name);
}
