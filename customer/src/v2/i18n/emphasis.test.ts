import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { EMPHASIS, strongParts } from './emphasis';

/** Every row of the language lines, read as they are written. */
const LINES = new Map<string, [string, string]>();
for (const file of readdirSync(join(__dirname, 'lines'))) {
  if (file === 'line.ts' || file === 'index.ts') continue;
  const lists = Object.values(jest.requireActual<Record<string, unknown>>(`./lines/${file.replace('.ts', '')}`)).filter(Array.isArray) as [string, string, string][][];
  for (const [en, hi, kn] of lists.flat()) LINES.set(en, [hi, kn]);
}

describe('the strong words of a sentence', () => {
  it('stand in the sentence itself, in each language', () => {
    expect(readFileSync(join(__dirname, 'emphasis.ts'), 'utf8')).toContain('EMPHASIS');
    const wrong = EMPHASIS.flatMap(([sentence, en, hi, kn]) => {
      const line = LINES.get(sentence);
      return [sentence.includes(en) ? '' : `en: ${sentence}`, line?.[0].includes(hi) ? '' : `hi: ${sentence}`, line?.[1].includes(kn) ? '' : `kn: ${sentence}`];
    }).filter(Boolean);
    expect(wrong).toEqual([]);
  });

  it('are cut out of the sentence, and nothing is lost', () => {
    const s = 'Not sure about a payment? Call us before you pay.';
    expect(strongParts(s, s)?.join('')).toBe(s);
    expect(strongParts('Continue', 'Continue')).toBeNull();
  });
});
