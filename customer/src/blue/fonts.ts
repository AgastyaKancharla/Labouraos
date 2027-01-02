import { useEffect, useState } from 'react';
import { loadAsync, useFonts } from 'expo-font';
import { NotoSansDevanagari_500Medium } from '@expo-google-fonts/noto-sans-devanagari/500Medium';
import { NotoSansDevanagari_700Bold } from '@expo-google-fonts/noto-sans-devanagari/700Bold';
import { NotoSansDevanagari_800ExtraBold } from '@expo-google-fonts/noto-sans-devanagari/800ExtraBold';
import { NotoSansKannada_500Medium } from '@expo-google-fonts/noto-sans-kannada/500Medium';
import { NotoSansKannada_700Bold } from '@expo-google-fonts/noto-sans-kannada/700Bold';
import { NotoSansKannada_800ExtraBold } from '@expo-google-fonts/noto-sans-kannada/800ExtraBold';
import { NotoSansMalayalam_500Medium } from '@expo-google-fonts/noto-sans-malayalam/500Medium';
import { NotoSansMalayalam_700Bold } from '@expo-google-fonts/noto-sans-malayalam/700Bold';
import { NotoSansMalayalam_800ExtraBold } from '@expo-google-fonts/noto-sans-malayalam/800ExtraBold';
import { NotoSansTamil_500Medium } from '@expo-google-fonts/noto-sans-tamil/500Medium';
import { NotoSansTamil_700Bold } from '@expo-google-fonts/noto-sans-tamil/700Bold';
import { NotoSansTamil_800ExtraBold } from '@expo-google-fonts/noto-sans-tamil/800ExtraBold';
import { NotoSansTelugu_500Medium } from '@expo-google-fonts/noto-sans-telugu/500Medium';
import { NotoSansTelugu_700Bold } from '@expo-google-fonts/noto-sans-telugu/700Bold';
import { NotoSansTelugu_800ExtraBold } from '@expo-google-fonts/noto-sans-telugu/800ExtraBold';
import { PlusJakartaSans_500Medium } from '@expo-google-fonts/plus-jakarta-sans/500Medium';
import { PlusJakartaSans_600SemiBold } from '@expo-google-fonts/plus-jakarta-sans/600SemiBold';
import { PlusJakartaSans_700Bold } from '@expo-google-fonts/plus-jakarta-sans/700Bold';
import { PlusJakartaSans_800ExtraBold } from '@expo-google-fonts/plus-jakarta-sans/800ExtraBold';

/** English letters, numbers and the LABOURA lettering: needed for the first page. */
const FIRST = {
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
  PlusJakartaSans_800ExtraBold,
  LabouraName: require('../../assets/blue/fonts/laboura.otf') as number,
};

/** The Indian scripts: read while the opening film plays. */
const INDIAN = {
  NotoSansDevanagari_500Medium,
  NotoSansDevanagari_700Bold,
  NotoSansDevanagari_800ExtraBold,
  NotoSansKannada_500Medium,
  NotoSansKannada_700Bold,
  NotoSansKannada_800ExtraBold,
  NotoSansTelugu_500Medium,
  NotoSansTelugu_700Bold,
  NotoSansTelugu_800ExtraBold,
  NotoSansTamil_500Medium,
  NotoSansTamil_700Bold,
  NotoSansTamil_800ExtraBold,
  NotoSansMalayalam_500Medium,
  NotoSansMalayalam_700Bold,
  NotoSansMalayalam_800ExtraBold,
};

export type Script = 'latin' | 'kn' | 'hi' | 'te' | 'ta' | 'ml';
export const WORDMARK_FONT = 'LabouraName';

const NOTO = { kn: 'NotoSansKannada', hi: 'NotoSansDevanagari', te: 'NotoSansTelugu', ta: 'NotoSansTamil', ml: 'NotoSansMalayalam' } as const;

/** The font file for a script and a weight. The Indian scripts have 500, 700 and 800 (600 is drawn with 700). */
export function fontFor(script: Script, weight: string | number | undefined): string {
  const w = Number(weight === 'bold' ? 700 : weight === 'normal' || weight === undefined ? 500 : weight) || 500;
  if (script === 'latin') return w >= 800 ? 'PlusJakartaSans_800ExtraBold' : w >= 700 ? 'PlusJakartaSans_700Bold' : w >= 600 ? 'PlusJakartaSans_600SemiBold' : 'PlusJakartaSans_500Medium';
  return `${NOTO[script]}_${w >= 800 ? '800ExtraBold' : w >= 600 ? '700Bold' : '500Medium'}`;
}

/**
 * Loads the fonts bundled with the app. True once English is ready OR failed: a missing font must never keep the app on a
 * blank screen. The Indian scripts follow right after; the second value turns true then, so the page is drawn again with them.
 */
export function useBlueFonts(): { ready: boolean; indian: boolean } {
  const [loaded, error] = useFonts(FIRST);
  const [indian, setIndian] = useState(false);
  useEffect(() => {
    let live = true;
    const done = () => live && setIndian(true);
    loadAsync(INDIAN).then(done, done);
    return () => {
      live = false;
    };
  }, []);
  return { ready: loaded || error !== null, indian };
}
