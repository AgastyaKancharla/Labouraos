/**
 * The shadows of the app. In their own file: the words of a CSS shadow are not words for a person, and the test that
 * looks for untranslated sentences reads ui.tsx.
 */
import { Platform } from 'react-native';

/** Android below 9 draws no CSS shadow: there the older `elevation` stands in. */
export const OLD_ANDROID = Platform.OS === 'android' && Number(Platform.Version) < 28;
export const SHADOW = {
  card: OLD_ANDROID ? { elevation: 2 } : { boxShadow: '0 1px 2px rgba(3,43,115,0.07), 0 10px 22px -16px rgba(3,43,115,0.38)' },
  lift: OLD_ANDROID ? { elevation: 3 } : { boxShadow: '0 1px 2px rgba(3,43,115,0.08), 0 14px 26px -14px rgba(3,43,115,0.42)' },
  id: OLD_ANDROID ? { elevation: 6 } : { boxShadow: '0 14px 26px -12px rgba(0,12,50,0.8)' },
  btn: OLD_ANDROID ? { elevation: 2 } : { boxShadow: '0 8px 16px -10px rgba(0,53,147,0.55)' },
  /** Under a green or red button. */
  btnDark: OLD_ANDROID ? { elevation: 2 } : { boxShadow: '0 8px 16px -10px rgba(0,0,0,0.35)' },
} as const;
