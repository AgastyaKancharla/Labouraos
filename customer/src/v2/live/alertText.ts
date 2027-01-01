import { asTyped, t2 } from '../i18n';
import { ALERT_LINES } from '../i18n/lines/alerts';
import { readerOf } from '../i18n/reading';

const read = readerOf(ALERT_LINES);

/** An alert as the server sent it (English), in the app's language; one the app does not know stays as it was sent. */
export function alertText(text: string): string {
  const known = read(text) ?? t2(text);
  return known === text ? asTyped(text) : known;
}
