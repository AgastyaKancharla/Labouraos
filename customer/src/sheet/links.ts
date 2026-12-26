import { Linking } from 'react-native';
import { openSecureSheet } from './openSheet';

/**
 * A receipt or invoice address from the server: Laboura's own page in the secure sheet, any other https page in the
 * phone's browser. Anything else (another scheme, not an address) is not opened.
 */
export async function openReceiptPage(url: string): Promise<void> {
  if (!/^https:\/\//i.test(url)) return;
  try {
    await openSecureSheet(url);
  } catch {
    await Linking.openURL(url).catch(() => undefined);
  }
}

/** Only a UPI payment link is ever handed to the phone as one. */
export function isUpiUri(uri: string): boolean {
  return /^upi:\/\//i.test(uri);
}
