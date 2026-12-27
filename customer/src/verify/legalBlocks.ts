import { htmlToText } from '@/lib/html';

export interface LegalBlock {
  kind: 'h' | 'p' | 'li' | 'row';
  text: string;
}

const kindOf = (tag: string): LegalBlock['kind'] => (tag === 'li' ? 'li' : tag === 'tr' ? 'row' : tag === 'p' ? 'p' : 'h');

/**
 * The server's legal HTML as a list of pieces to draw: headings, paragraphs, bullets and table rows ("Label: value").
 * The text is cut only where a tag starts or ends, so no word is left out and none changes place.
 */
export function legalBlocks(html: string): LegalBlock[] {
  const marked = html
    .replace(/<(h[1-6]|p|li|tr)\b[^>]*>/g, (_, tag: string) => `\u0001${kindOf(tag)}\u0002`)
    .replace(/<\/(h[1-6]|p|li|tr|ul|ol|table|section|div|header|article|blockquote)>/g, '\u0001p\u0002');
  return marked.split('\u0001').flatMap((piece): LegalBlock[] => {
    const cut = piece.indexOf('\u0002');
    const kind = cut < 0 ? 'p' : (piece.slice(0, cut) as LegalBlock['kind']);
    const inner = cut < 0 ? piece : piece.slice(cut + 1);
    const text =
      kind === 'row'
        ? inner.split(/<\/t[dh]>/).map(htmlToText).filter(Boolean).join(': ')
        : htmlToText(inner);
    return text ? [{ kind, text }] : [];
  });
}
