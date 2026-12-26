import { fireEvent, screen } from '@testing-library/react-native';
import { readFileSync } from 'fs';
import { join } from 'path';
import { LegalBox } from '@/verify/LegalBox';
import { renderWithApp } from '@/test/render';
import { setV2Language } from './index';
import { permissionReading, summaryReading } from './reading';

const SUMMARY =
  '<section><h2>In short</h2><ul><li><strong>Our promise:</strong> if you go to your interviews and no business selects you within <strong>30 days</strong>, you can ask for <strong>the full ₹499 back</strong>, with nothing taken off.</li>' +
  '<li><strong>No bypass:</strong> if you hire anyone Laboura introduced within <strong>12 months</strong> without paying Laboura, you owe <strong>22.5% of that person&#39;s first month&#39;s salary, plus 18% GST</strong>.</li></ul></section>';

describe('what a person agrees to, read in their language', () => {
  afterEach(() => setV2Language('en'));

  it('reads the "In short" lines with the numbers the server sent; nothing in English, and nothing when one line is unknown', () => {
    expect(summaryReading(SUMMARY)).toBeNull();
    setV2Language('hi');
    expect(summaryReading(SUMMARY)).toEqual([expect.stringMatching(/^हमारा वादा: .*30 दिन.*₹499/), expect.stringMatching(/12 महीनों.*22\.5%.*, 18% GST अलग से।$/)]);
    expect(summaryReading(SUMMARY.replace('Our promise', 'A new promise'))).toBeNull();
    expect(summaryReading(null)).toBeNull();
  });

  it('every permission the server asks for has a reading', () => {
    const source = readFileSync(join(__dirname, '../../../../src/modules/consent/consent-notices.ts'), 'utf8');
    const text = (raw: string) => raw.replace(/\\'/g, "'");
    const asked = [...source.matchAll(/title: '((?:[^'\\]|\\.)*)',\s*description:\s*(?:'((?:[^'\\]|\\.)*)'|"([^"]*)")/g)].map((m) => ({ title: text(m[1]!), description: text(m[2] ?? m[3]!) }));
    expect(asked).toHaveLength(6);
    for (const language of ['hi', 'kn'] as const) {
      setV2Language(language);
      expect(asked.filter((c) => permissionReading(c) === null)).toEqual([]);
    }
  });

  it('shows the reading first, says that the English text is what is agreed to, and opens it', async () => {
    await renderWithApp(<LegalBox summaryHtml={SUMMARY} testID="legal" />, { language: 'kn' });
    expect(await screen.findByTestId('legal-reading')).toHaveTextContent(/ನಮ್ಮ ಭರವಸೆ[\s\S]*₹499[\s\S]*ನಿಮ್ಮ ಒಪ್ಪಿಗೆ ಇಂಗ್ಲಿಷ್ ಪಠ್ಯಕ್ಕೆ/);
    expect(screen.queryByTestId('legal-short')).toBeNull();
    await fireEvent.press(screen.getByTestId('legal-english'));
    expect(screen.getByTestId('legal-short')).toHaveTextContent(/Our promise: if you go to your interviews/);
  });
});
