import { BadRequestException } from '@nestjs/common';
import { aroundLimit, chatSearchTerm, likePattern, searchSnippet, SNIPPET_LENGTH } from './whatsapp-reply-search';

/** Search inside a chat (18 Dec 2026): the pure parts. */
describe('WhatsApp chat search helpers', () => {
  it('the typed words: trimmed, spaces folded, 2 to 100 characters (counted as letters, not bytes)', () => {
    expect(chatSearchTerm('  cook   job ')).toBe('cook job');
    expect(chatSearchTerm('ಕೆಲ')).toBe('ಕೆಲ');
    expect(() => chatSearchTerm('a')).toThrow(BadRequestException);
    expect(() => chatSearchTerm('   ')).toThrow(BadRequestException);
    expect(() => chatSearchTerm(undefined)).toThrow(BadRequestException);
    expect(() => chatSearchTerm(['ab'])).toThrow(BadRequestException);
    expect(() => chatSearchTerm('x'.repeat(101))).toThrow(BadRequestException);
    expect(chatSearchTerm('😀'.repeat(100))).toHaveLength(200);
  });

  it('% _ and \\ are matched as themselves', () => {
    expect(likePattern('100%')).toBe('%100\\%%');
    expect(likePattern('a_b\\c')).toBe('%a\\_b\\\\c%');
  });

  it('a snippet keeps a short message whole and shows the match of a long one, with … where it was cut', () => {
    expect(searchSnippet('Short text', null, 'text')).toBe('Short text');
    expect(searchSnippet('[image] my card', 'image', 'card')).toBe('📷 Photo my card');
    const long = `${'a'.repeat(200)} NEEDLE ${'b'.repeat(200)}`;
    const snip = searchSnippet(long, null, 'needle');
    expect(snip).toContain('NEEDLE');
    expect(snip.startsWith('…')).toBe(true);
    expect(snip.endsWith('…')).toBe(true);
    expect(Array.from(snip).length).toBeLessThanOrEqual(SNIPPET_LENGTH + 2);
    // Near the end: the window ends at the end of the text.
    const tail = searchSnippet(`${'a'.repeat(300)} end`, null, 'end');
    expect(tail.endsWith('end')).toBe(true);
    // Never splits an emoji.
    const emoji = searchSnippet(`${'😀'.repeat(150)}x`, null, 'x');
    expect(emoji).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
  });

  it('the page around a message is 50 by default, at most 100', () => {
    expect(aroundLimit(undefined)).toBe(50);
    expect(aroundLimit('abc')).toBe(50);
    expect(aroundLimit('0')).toBe(50);
    expect(aroundLimit('11')).toBe(11);
    expect(aroundLimit('500')).toBe(100);
  });
});
