import { htmlToText } from '@/lib/html';
import { legalBlocks } from './legalBlocks';

const HTML =
  '<section class="lb-legal__short"><h2>In short</h2><ul><li><strong>Free</strong> to look.</li></ul></section>' +
  '<section><h3>Part A</h3><p>You pay once.<br>Only once.</p><table><tr><th>Company</th><td>Laboura &amp; Co</td></tr></table><ol><li><p>One rule.</p></li></ol>Loose words</section>';

const words = (text: string) => text.split(/\s+/).filter((w) => w !== '' && w !== '•' && w !== '·');

describe('the legal text in pieces', () => {
  it('keeps every word, in the same order', () => {
    const blocks = legalBlocks(HTML);
    const joined = blocks.map((b) => (b.kind === 'row' ? b.text.replace(': ', ' ') : b.text)).join('\n');
    expect(words(joined)).toEqual(words(htmlToText(HTML)));
  });

  it('knows headings, bullets and rows', () => {
    expect(legalBlocks(HTML).slice(0, 3)).toEqual([
      { kind: 'h', text: 'In short' },
      { kind: 'li', text: 'Free to look.' },
      { kind: 'h', text: 'Part A' },
    ]);
    expect(legalBlocks(HTML)).toContainEqual({ kind: 'row', text: 'Company: Laboura & Co' });
  });
});
