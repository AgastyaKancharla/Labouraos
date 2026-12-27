import { useFonts } from 'expo-font';

/**
 * Loads Laboura's letters (Anek, SIL Open Font License, see assets/fonts/OFL.txt) from files bundled with the app, so
 * they work offline. Each file holds all six languages of the app (English, Hindi, Kannada, Telugu, Tamil, Malayalam) in
 * one weight and width, so a page looks the same in each of them.
 *
 * Returns true once the fonts are ready OR failed: a missing font must
 * never keep the app on a blank screen (the system font is used instead).
 */
export function useAppFonts(): boolean {
  const [loaded, error] = useFonts({
    LabouraBoard: require('../../assets/fonts/LabouraBoard-ExtraBold.ttf'),
    LabouraSign: require('../../assets/fonts/LabouraSign-Bold.ttf'),
    LabouraTextMedium: require('../../assets/fonts/LabouraText-Medium.ttf'),
    LabouraTextSemiBold: require('../../assets/fonts/LabouraText-SemiBold.ttf'),
    LabouraTextBold: require('../../assets/fonts/LabouraText-Bold.ttf'),
  });
  return loaded || error !== null;
}
