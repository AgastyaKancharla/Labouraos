import { createHash } from 'node:crypto';

/**
 * 3 Dec 2026 (deep check item 13): copies people keep (receipt, invoice, signed agreement,
 * signed terms) open as a page with a "Save as PDF" button. On a phone the button opens the
 * print screen, where "Save as PDF" makes the PDF; the bar itself never prints. The one
 * script is fixed text allowed by its hash, so the page still runs nothing else.
 */
const PRINT_SCRIPT = "document.getElementById('lb-print').addEventListener('click',function(){window.print()});";
const PRINT_SCRIPT_HASH = createHash('sha256').update(PRINT_SCRIPT).digest('base64');

/** The Content-Security-Policy for a printable copy: inline styles, and only the print button's script. */
export const PRINTABLE_CSP = `default-src 'none'; style-src 'unsafe-inline'; img-src data:; script-src 'sha256-${PRINT_SCRIPT_HASH}'`;

const BAR = '<div class="lb-print-bar" style="position:sticky;top:0;background:#0b2a5b;color:#fff;padding:10px 14px;font:15px system-ui,sans-serif;display:flex;gap:12px;align-items:center;justify-content:space-between;z-index:9">'
  + '<span>Keep a copy: tap <b>Save as PDF</b>, then pick “Save as PDF” as the printer.</span>'
  + '<button id="lb-print" type="button" style="background:#ff8a00;color:#fff;border:0;border-radius:8px;padding:8px 14px;font:600 15px system-ui,sans-serif">Save as PDF</button></div>'
  + '<style>@media print{.lb-print-bar{display:none!important}}</style>';

/** Adds the Save-as-PDF bar to a full HTML document (after <body>), or wraps a fragment in one. */
export function printablePage(html: string, title = 'Laboura'): string {
  const script = `<script>${PRINT_SCRIPT}</script>`;
  const bodyOpen = /<body[^>]*>/i.exec(html);
  if (bodyOpen) {
    const at = bodyOpen.index + bodyOpen[0].length;
    const withBar = html.slice(0, at) + BAR + html.slice(at);
    const close = withBar.toLowerCase().lastIndexOf('</body>');
    return close >= 0 ? withBar.slice(0, close) + script + withBar.slice(close) : withBar + script;
  }
  const safeTitle = title.replace(/[&<>"']/g, '');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${safeTitle}</title>`
    + '<style>body{font:15px/1.5 system-ui,sans-serif;margin:0;color:#1d2433}main{max-width:760px;margin:0 auto;padding:16px}</style></head>'
    + `<body>${BAR}<main>${html}</main>${script}</body></html>`;
}
