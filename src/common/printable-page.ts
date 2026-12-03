import { createHash } from 'node:crypto';

/**
 * Items 12–13 (3 Dec 2026): signed copies open as a page with "Print or save as PDF" (the phone's
 * own print dialog saves a PDF), not as a web-page file to download. One small script, allowed by
 * its hash in the Content-Security-Policy; nothing else runs and nothing loads from elsewhere.
 */
const PRINT_SCRIPT = "document.getElementById('lb-print').addEventListener('click',function(){window.print()});";
const PRINT_SCRIPT_HASH = createHash('sha256').update(PRINT_SCRIPT).digest('base64');

export const PRINTABLE_PAGE_CSP = `default-src 'none'; style-src 'unsafe-inline'; img-src data:; script-src 'sha256-${PRINT_SCRIPT_HASH}'`;

const PRINT_STYLE = '.lb-print-bar{max-width:760px;margin:16px auto;padding:0 16px}#lb-print{min-height:44px;padding:10px 18px;border-radius:10px;border:0;background:#0055C0;color:#fff;font:700 15px system-ui,sans-serif;cursor:pointer}@media print{.lb-print-bar{display:none}}';

export function printButtonHtml(): string {
  return `<style>${PRINT_STYLE}</style><div class="lb-print-bar"><button id="lb-print" type="button">Print or save as PDF</button></div><script>${PRINT_SCRIPT}</script>`;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
}

/** A stored full HTML document with the print button added at serve time (the stored copy is unchanged). */
export function withPrintButton(fullHtml: string): string {
  const button = printButtonHtml();
  const at = fullHtml.search(/<body[^>]*>/i);
  if (at < 0) return button + fullHtml;
  const end = fullHtml.indexOf('>', at) + 1;
  return fullHtml.slice(0, end) + button + fullHtml.slice(end);
}

/** A copy page around stored legal text (an <article> fragment kept exactly as accepted). */
export function printableCopyPage(input: { title: string; acceptedLine: string; innerHtml: string }): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escapeHtml(input.title)}</title><style>
body{margin:0;background:#fff;color:#0B1E4A;font:15px/1.6 system-ui,sans-serif}
main{max-width:760px;margin:0 auto;padding:16px}
.lb-copy-head{border-bottom:1px solid #DCE4F3;margin-bottom:16px;padding-bottom:10px;color:#49588A;font-size:14px}
h1{font-size:20px;line-height:1.3}h2{font-size:16px}
</style></head><body>${printButtonHtml()}<main><div class="lb-copy-head">${escapeHtml(input.acceptedLine)}</div>${input.innerHtml}</main></body></html>`;
}
