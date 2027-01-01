import { readFileSync } from 'fs';
import { join } from 'path';
import { LINES } from '../i18n/lines';
import { setV2Language } from '../i18n';
import { alertText } from './alertText';

describe('alerts in the app\'s language', () => {
  afterEach(() => setV2Language('en'));

  it('every alert the server can write has a Hindi and a Kannada line', () => {
    const source = readFileSync(join(__dirname, '../../../../src/modules/customer-notification/customer-notification.wording.ts'), 'utf8').split('LOCK_SCREEN_WORDING')[0]!;
    const sent = [...source.matchAll(/en: \{ title: '((?:[^'\\]|\\.)*)', body: '((?:[^'\\]|\\.)*)' \}/g)].flatMap((m) => [m[1]!, m[2]!]).map((text) => text.replace(/\\'/g, "'"));
    expect(sent.length).toBeGreaterThan(60);
    const known = new Set(LINES.map(([en]) => en));
    expect(sent.filter((text) => !known.has(text))).toEqual([]);
  });

  it('puts the value the server sent back into the sentence', () => {
    expect(alertText('Vacancy VC-00007 is confirmed. We will look for candidates.')).toBe('Vacancy VC-00007 is confirmed. We will look for candidates.');
    setV2Language('hi');
    expect(alertText('Vacancy VC-00007 is confirmed. We will look for candidates.')).toBe('वैकेंसी VC-00007 पक्की हो गई है। हम लोग ढूंढेंगे।');
    expect(alertText('Suma from Laboura will visit you on Mon 28 Dec, 11 AM.')).toBe('Laboura से Suma आपसे Mon 28 Dec, 11 AM को मिलने आएंगे।');
    expect(alertText('Your shop is confirmed')).toBe('आपकी दुकान की जांच हो गई');
    expect(alertText('Something new the app does not know')).toBe('Something new the app does not know');
  });
});
