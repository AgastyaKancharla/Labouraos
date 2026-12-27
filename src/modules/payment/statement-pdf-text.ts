import { spawn } from 'child_process';
import { existsSync } from 'fs';
import { dirname, join } from 'path';

/**
 * Reads the text of a bank statement PDF on our own server (28 Dec 2026, B08): no outside service, nothing leaves the server.
 * The reader is pdf.js (the `pdfjs-dist` package, already used by the web app for Aadhaar QR files). It is ESM only and can be slow
 * or memory hungry on a broken file, so it runs in a short-lived child process with a time limit and a memory limit; the PDF goes in
 * through the child's input and the text items come back as JSON. The PDF and its password are never written to disk or logged.
 */
export interface PdfItem {
  /** The text of one run. */
  s: string;
  /** Left edge and baseline (PDF points, y counts from the bottom of the page) and the width of the run. */
  x: number;
  y: number;
  w: number;
}

export type PdfReadFailure = 'password_needed' | 'wrong_password' | 'unreadable' | 'too_slow' | 'not_installed';

export class PdfReadError extends Error {
  constructor(
    readonly code: PdfReadFailure,
    message: string,
  ) {
    super(message);
  }
}

export const MAX_PDF_BYTES = 5 * 1024 * 1024;
const MAX_PDF_PAGES = 40;
const TIME_LIMIT_MS = 30_000;
const MAX_OUTPUT_BYTES = 20 * 1024 * 1024;

/** Where pdf.js is installed: the server's own node_modules, or (a developer machine) the web app's. */
function pdfjsFolder(): string | null {
  for (const base of [process.cwd(), join(process.cwd(), 'web'), join(__dirname, '..', '..', '..'), join(__dirname, '..', '..', '..', 'web')]) {
    try {
      const pkg = require.resolve('pdfjs-dist/package.json', { paths: [base] });
      return dirname(pkg);
    } catch {
      /* try the next place */
    }
  }
  return null;
}

// The child runs this as an ES module (pdf.js is ESM only). Input: the PDF on stdin; PDFJS_URL, PDFJS_FONTS and PDF_PASSWORD in its
// own environment. Output: one JSON line, either { ok: true, pages: [[{ s, x, y, w }]] } or { ok: false, code }.
const CHILD_SCRIPT = `
import { readFileSync } from 'node:fs';
const out = (o) => { process.stdout.write(JSON.stringify(o)); };
try {
  const lib = await import(process.env.PDFJS_URL);
  const data = new Uint8Array(readFileSync(0));
  const task = lib.getDocument({ data, password: process.env.PDF_PASSWORD || undefined, verbosity: 0, isEvalSupported: false, useSystemFonts: false, disableFontFace: true, standardFontDataUrl: process.env.PDFJS_FONTS || undefined });
  const doc = await task.promise;
  if (doc.numPages > ${MAX_PDF_PAGES}) { out({ ok: false, code: 'too_many_pages' }); process.exit(0); }
  const pages = [];
  for (let i = 1; i <= doc.numPages; i += 1) {
    const page = await doc.getPage(i);
    const text = await page.getTextContent();
    pages.push(text.items.filter((it) => typeof it.str === 'string' && it.str.trim() !== '').map((it) => ({ s: it.str, x: Math.round(it.transform[4] * 10) / 10, y: Math.round(it.transform[5] * 10) / 10, w: Math.round(it.width * 10) / 10 })));
  }
  out({ ok: true, pages });
} catch (e) {
  const name = e && e.name ? String(e.name) : '';
  if (name === 'PasswordException') out({ ok: false, code: e.code === 2 ? 'wrong_password' : 'password_needed' });
  else out({ ok: false, code: 'unreadable' });
}
`;

export function readPdfItems(pdf: Buffer, password?: string): Promise<PdfItem[][]> {
  if (pdf.length === 0 || pdf.length > MAX_PDF_BYTES) {
    return Promise.reject(new PdfReadError('unreadable', 'That PDF is empty or bigger than 5 MB. Download the statement again from the bank.'));
  }
  const folder = pdfjsFolder();
  if (!folder) return Promise.reject(new PdfReadError('not_installed', 'PDF reading is not available on this server. Upload the CSV instead.'));
  const build = existsSync(join(folder, 'legacy', 'build', 'pdf.mjs')) ? join(folder, 'legacy', 'build', 'pdf.mjs') : join(folder, 'build', 'pdf.mjs');
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--max-old-space-size=384', '--input-type=module', '-e', CHILD_SCRIPT], {
      env: {
        PATH: process.env.PATH ?? '',
        PDFJS_URL: `file://${build.replace(/\\/g, '/')}`,
        PDFJS_FONTS: `${join(folder, 'standard_fonts').replace(/\\/g, '/')}/`,
        PDF_PASSWORD: password ?? '',
      },
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    const chunks: Buffer[] = [];
    let size = 0;
    let settled = false;
    const done = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      done(() => reject(new PdfReadError('too_slow', 'Reading the PDF took too long. Upload the CSV instead, or download the statement again.')));
    }, TIME_LIMIT_MS);
    child.stdout.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_OUTPUT_BYTES) {
        child.kill('SIGKILL');
        done(() => reject(new PdfReadError('unreadable', 'That PDF has too much text to be a bank statement.')));
        return;
      }
      chunks.push(c);
    });
    child.on('error', () => done(() => reject(new PdfReadError('unreadable', 'The PDF could not be read. Upload the CSV instead.'))));
    child.on('close', () => {
      done(() => {
        let parsed: { ok: boolean; code?: string; pages?: PdfItem[][] };
        try {
          parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        } catch {
          reject(new PdfReadError('unreadable', 'The file is not a PDF I can read. Download the statement again from the bank, or upload the CSV.'));
          return;
        }
        if (parsed.ok && parsed.pages) resolve(parsed.pages);
        else if (parsed.code === 'password_needed') reject(new PdfReadError('password_needed', 'This PDF is locked with a password. Type the password in the box and choose the file again.'));
        else if (parsed.code === 'wrong_password') reject(new PdfReadError('wrong_password', 'That password does not open this PDF. Check it and choose the file again.'));
        else if (parsed.code === 'too_many_pages') reject(new PdfReadError('unreadable', 'That PDF has too many pages for one statement. Upload it in parts (a week or two at a time).'));
        else reject(new PdfReadError('unreadable', 'The file is not a PDF I can read. Download the statement again from the bank, or upload the CSV.'));
      });
    });
    child.stdin.on('error', () => undefined);
    child.stdin.end(pdf);
  });
}
