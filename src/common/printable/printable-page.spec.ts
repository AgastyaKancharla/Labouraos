import { createHash } from 'node:crypto';
import { printablePage, PRINTABLE_CSP } from './printable-page';

describe('printablePage (3 Dec, item 13)', () => {
  it('adds the Save as PDF bar after <body> and the one allowed script before </body>', () => {
    const page = printablePage('<!doctype html><html><head></head><body><main>Receipt</main></body></html>');
    expect(page).toMatch(/<body><div class="lb-print-bar"/);
    expect(page).toMatch(/Save as PDF<\/button>/);
    expect(page).toMatch(/<script>.*window\.print\(\).*<\/script><\/body>/);
    const script = /<script>(.*)<\/script>/.exec(page)![1]!;
    expect(PRINTABLE_CSP).toContain(`'sha256-${createHash('sha256').update(script).digest('base64')}'`);
  });

  it('wraps a fragment in a whole page', () => {
    expect(printablePage('<p>Terms</p>', 'Your terms')).toMatch(/<title>Your terms<\/title>.*<main><p>Terms<\/p><\/main>/s);
  });
});
