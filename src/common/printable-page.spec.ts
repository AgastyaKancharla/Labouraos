import { createHash } from 'node:crypto';
import { PRINTABLE_PAGE_CSP, printableCopyPage, withPrintButton } from './printable-page';

/** Items 12–13 (3 Dec 2026): signed copies open as pages with "Print or save as PDF". */
describe('printable copy pages', () => {
  it('allows only the one print script, by its hash', () => {
    const page = printableCopyPage({ title: 'Copy', acceptedLine: 'Signed <today>', innerHtml: '<article>Terms</article>' });
    const script = /<script>([^<]*)<\/script>/.exec(page)![1]!;
    expect(PRINTABLE_PAGE_CSP).toContain(`'sha256-${createHash('sha256').update(script).digest('base64')}'`);
    expect(PRINTABLE_PAGE_CSP).toContain("default-src 'none'");
    expect(page).toContain('Print or save as PDF');
    expect(page).toContain('<article>Terms</article>');
    expect(page).toContain('Signed &lt;today&gt;');
  });

  it('adds the button after <body> without changing the stored copy', () => {
    const stored = '<!doctype html><html><body class="x"><h1>Agreement</h1></body></html>';
    const served = withPrintButton(stored);
    expect(served.startsWith('<!doctype html><html><body class="x">')).toBe(true);
    expect(served).toContain('Print or save as PDF');
    expect(served.replace(/<style>.*?<\/script>/s, '')).toBe(stored);
  });
});
