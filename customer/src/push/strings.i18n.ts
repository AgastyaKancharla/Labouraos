/**
 * The inbox and notification-settings words in the app's other languages (1 Dec).
 * A key missing here shows in English. The notification texts themselves come from the server (English).
 */
import { push_hi } from './strings.hi';
import { push_kn } from './strings.kn';
import { push_ml } from './strings.ml';
import { push_ta } from './strings.ta';
import { push_te } from './strings.te';

type PushTexts = Partial<Record<string, string>>;

export const PUSH_TRANSLATIONS: { hi: PushTexts; kn: PushTexts; te: PushTexts; ta: PushTexts; ml: PushTexts } = {
  hi: push_hi,
  kn: push_kn,
  te: push_te,
  ta: push_ta,
  ml: push_ml,
};
