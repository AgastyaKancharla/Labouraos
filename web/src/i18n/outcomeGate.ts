import { interpolate, type TranslateVars } from './I18nProvider';

/* Outcome gate (owner, 21 Dec 2026): the full-screen outcome box at call end. English only, like the rest of the console. */
export const outcomeGateEn = {
  'og.title': 'Save what happened on your call with {name}',
  'og.unknown': 'Unknown number',
  'og.intro': 'Pick the outcome to go on. This box cannot be closed until it is saved.',
  'og.endedAt': 'Call ended {time}',
  'og.saved': 'Saved. Thank you.',
  'og.nowCall': 'Now call {name}',
  'og.nowCallThem': 'Now call the person you tried to call',
  'og.notNow': 'Not now',
} as const;

export type OutcomeGateKey = keyof typeof outcomeGateEn;

export function gateText(key: OutcomeGateKey, vars?: TranslateVars): string {
  return interpolate(outcomeGateEn[key], vars);
}
