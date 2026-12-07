import { Linking, Share } from 'react-native';

/** A WhatsApp message with no number: the partner picks the person in WhatsApp (the app never has their number). */
export function whatsappUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

/** Opens WhatsApp with the text; the phone's share sheet when WhatsApp cannot be opened. */
export async function shareOnWhatsApp(text: string): Promise<void> {
  try {
    await Linking.openURL(whatsappUrl(text));
  } catch {
    await Share.share({ message: text }).catch(() => undefined);
  }
}
