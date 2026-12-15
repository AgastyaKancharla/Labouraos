import { approxWidth, escapePdf, pdfText, wrap } from '../finance/ca-pack/invoice-pdf';
import { LETTERHEAD_LOGO_JPEG } from './letterhead-logo';

/**
 * A letter as a PDF 1.4 with the standard Helvetica fonts: the same hand-written writer the CA pack uses for
 * invoices (no outside library, no paid service), extended to several pages. The input is the rendered template
 * text (placeholders already filled in); the same text gives the same bytes, so the file can be made again.
 *
 * Every page is printed on the company's standard letterhead (lawyer, 14 Dec 2026: "print in Company standard
 * Letterhead Form"): the Laboura logo and name at the top, and the CIN, registered office, office and contact
 * details at the foot. Templates written before the letterhead had their own "# LABOURA PRIVATE LIMITED" line and an
 * address under it as their first paragraph; that block is left out of the PDF, since the letterhead now carries
 * the company's details (and that old address was wrong).
 *
 * Markup: "# " a title line, "## " bold heading, "**bold**" words, "|" table rows ("|*" a header row), a blank
 * line between paragraphs. A line that starts with a clause number ("1.", "4.2", "(a)") hangs under its number.
 * Standard PDF fonts have no Kannada: English letters only.
 */
const PAGE_W = 595;
const PAGE_H = 842;
const LEFT = 62;
const RIGHT = PAGE_W - 62;
const TOP = PAGE_H - 108;
const BOTTOM = 96;
const SIZE = 10.5;
const LEAD = 14.5;
const SAFETY = 0.94;
const HANG = 26;
const NAVY = '0.012 0.169 0.451';
const ROYAL = '0 0.333 0.753';
const SOFT = '0.286 0.345 0.541';

/** The company's details printed at the foot of every page. Change them here when the company's details change. */
export const LETTERHEAD_FOOTER = [
  'Laboura Private Limited   |   CIN: U78100KA2026PTC232414',
  'Registered office: No. 17, 18, Kh. No. 307, Prashanthnagar, Bengaluru - 560111',
  'Office: Shop No. 39, 4th Floor, FFK Tower, Tilak Nagar, Jayanagar, Bengaluru - 560041',
  'Phone: +91 74839 19241   |   Email: hello@laboura.com   |   Website: www.laboura.in',
] as const;

interface Word {
  text: string;
  bold: boolean;
}

/** Splits a line into words, switching bold on and off at each "**". */
function words(line: string): Word[] {
  const out: Word[] = [];
  let bold = false;
  line.split('**').forEach((part, i) => {
    if (i > 0) bold = !bold;
    for (const w of part.split(/\s+/).filter(Boolean)) out.push({ text: w, bold });
  });
  return out;
}

function layout(items: Word[], maxWidth: number, size: number): Word[][] {
  const lines: Word[][] = [];
  let line: Word[] = [];
  let width = 0;
  const space = (278 * size) / 1000;
  for (const w of items) {
    const wWidth = approxWidth(pdfText(w.text), size, w.bold);
    if (line.length && width + space + wWidth > maxWidth * SAFETY) {
      lines.push(line);
      line = [];
      width = 0;
    }
    width += (line.length ? space : 0) + wWidth;
    line.push(w);
  }
  if (line.length) lines.push(line);
  return lines;
}

class Pages {
  readonly pages: string[][] = [[]];
  y = TOP;
  private get page(): string[] {
    return this.pages[this.pages.length - 1];
  }
  ensure(height: number): void {
    if (this.y - height < BOTTOM) this.newPage();
  }
  newPage(): void {
    if (this.y === TOP && this.page.length === 0) return;
    this.pages.push([]);
    this.y = TOP;
  }
  text(s: string, x: number, size: number, bold: boolean, colour?: string): void {
    const fill = colour ? `${colour} rg ` : '';
    this.page.push(`${fill}BT /${bold ? 'F2' : 'F1'} ${size} Tf ${x.toFixed(2)} ${this.y.toFixed(2)} Td (${escapePdf(pdfText(s))}) Tj ET${colour ? ' 0 g' : ''}`);
  }
  rule(x1: number, x2: number): void {
    this.page.push(`0.75 G 0.5 w ${x1.toFixed(2)} ${this.y.toFixed(2)} m ${x2.toFixed(2)} ${this.y.toFixed(2)} l S 0 G`);
  }
  /** One wrapped line of mixed bold and plain words: each run of one style is a single text string. */
  styledLine(line: Word[], x: number, size: number): void {
    let cx = x;
    const space = (278 * size) / 1000;
    let i = 0;
    while (i < line.length) {
      const bold = line[i].bold;
      const run: string[] = [];
      while (i < line.length && line[i].bold === bold) run.push(line[i++].text);
      const joined = run.join(' ');
      this.text(joined, cx, size, bold);
      cx += approxWidth(pdfText(joined), size, bold) + space;
    }
  }
}

/** A paragraph on its own that starts a new page (used before a schedule). */
export const PAGE_BREAK = '[[page break]]';

/** A clause number at the start of a line: "1.", "4.2", "(a)", "(iv)". */
const CLAUSE_LABEL = /^(\d{1,2}\.\d{1,2}|\d{1,2}\.|\([a-z0-9]{1,4}\))\s+(.*)$/;

/** Drops a leading "# ..." letterhead paragraph written into older templates (the page letterhead replaces it). */
function withoutOldLetterhead(text: string): string {
  const trimmed = text.replace(/^\s+/, '');
  if (!/^# LABOURA PRIVATE LIMITED\b/i.test(trimmed)) return text;
  const end = trimmed.search(/\n{2,}/);
  return end === -1 ? '' : trimmed.slice(end).replace(/^\n+/, '');
}

/** The letterhead and the page foot, drawn on every page. */
function frame(pageNo: number, count: number, title: string): string[] {
  const out: string[] = [];
  const logoH = 36;
  const logoW = (LETTERHEAD_LOGO_JPEG.width / LETTERHEAD_LOGO_JPEG.height) * logoH;
  const logoY = PAGE_H - 40 - logoH;
  out.push(`q ${logoW.toFixed(2)} 0 0 ${logoH} ${LEFT} ${logoY} cm /Logo Do Q`);
  const name = 'Laboura Private Limited';
  const site = 'www.laboura.in';
  out.push(`${NAVY} rg BT /F2 11 Tf ${(RIGHT - approxWidth(name, 11, true)).toFixed(2)} ${logoY + 20} Td (${escapePdf(name)}) Tj ET`);
  out.push(`${SOFT} rg BT /F1 8 Tf ${(RIGHT - approxWidth(site, 8, false)).toFixed(2)} ${logoY + 8} Td (${escapePdf(site)}) Tj ET 0 g`);
  out.push(`${ROYAL} RG 1.2 w ${LEFT} ${logoY - 10} m ${RIGHT} ${logoY - 10} l S 0 G`);
  // Foot: a rule, the company's details, and the letter number with the page.
  const footTop = 74;
  out.push(`${ROYAL} RG 0.6 w ${LEFT} ${footTop} m ${RIGHT} ${footTop} l S 0 G`);
  LETTERHEAD_FOOTER.forEach((line, i) => {
    out.push(`${i === 0 ? NAVY : SOFT} rg BT /${i === 0 ? 'F2' : 'F1'} 7.5 Tf ${LEFT} ${footTop - 11 - i * 10} Td (${escapePdf(pdfText(line))}) Tj ET 0 g`);
  });
  const pageText = pdfText(`${title}  -  page ${pageNo} of ${count}`);
  out.push(`${SOFT} rg BT /F1 7.5 Tf ${(RIGHT - approxWidth(pageText, 7.5, false)).toFixed(2)} ${footTop - 11} Td (${escapePdf(pageText)}) Tj ET 0 g`);
  return out;
}

export function renderLetterPdf(renderedText: string, title: string): Buffer {
  const p = new Pages();
  const paragraphs = withoutOldLetterhead(renderedText).split(/\n{2,}/);
  for (const block of paragraphs) {
    const rows = block.split('\n');
    if (rows.length === 1 && rows[0].trim() === PAGE_BREAK) {
      p.newPage();
      continue;
    }
    // A short block (a signature, an acceptance, a few lines of address) is never split across two pages.
    const blockHeight = rows.reduce((h, r) => h + (r.trim() ? Math.max(1, layout(words(r.replace(CLAUSE_LABEL, '$2')), RIGHT - LEFT - HANG, SIZE).length) * LEAD : 0), 0);
    if (rows.length > 1 && blockHeight < 160) p.ensure(blockHeight);
    for (const raw of rows) {
      const line = raw.trimEnd();
      if (!line.trim()) continue;
      if (line.startsWith('# ')) {
        p.ensure(30);
        const t = line.slice(2);
        p.text(t, (PAGE_W - approxWidth(pdfText(t), 13, true)) / 2, 13, true, NAVY);
        p.y -= 22;
        continue;
      }
      if (line.startsWith('## ')) {
        p.y -= 4;
        p.ensure(36);
        p.text(line.slice(3), LEFT, 11, true, NAVY);
        p.y -= 16;
        continue;
      }
      if (line.startsWith('|')) {
        const header = line.startsWith('|*');
        const cells = line.slice(header ? 2 : 1).replace(/\|\s*$/, '').split('|').map((c) => c.trim());
        const widths = cells.length === 3 ? [0.5, 0.25, 0.25] : cells.length === 2 ? [0.66, 0.34] : cells.map(() => 1 / cells.length);
        const total = RIGHT - LEFT;
        const wrapped = cells.map((c, i) => wrap(pdfText(c), SIZE - 0.5, widths[i] * total - 10, header));
        const rowLines = Math.max(...wrapped.map((w) => w.length));
        const height = (rowLines - 1) * (LEAD - 1) + 6;
        p.ensure(height + LEAD);
        let x = LEFT;
        wrapped.forEach((lines, i) => {
          let yy = p.y;
          for (const l of lines) {
            const saved = p.y;
            p.y = yy;
            p.text(l, x + 4, SIZE - 0.5, header, header ? NAVY : undefined);
            p.y = saved;
            yy -= LEAD - 1;
          }
          x += widths[i] * total;
        });
        // The divider sits under the row's last line, and the next row starts a full line below it.
        p.y -= height;
        p.rule(LEFT, RIGHT);
        p.y -= LEAD - 2;
        continue;
      }
      const labelled = CLAUSE_LABEL.exec(line);
      if (labelled) {
        const lines = layout(words(labelled[2]), RIGHT - LEFT - HANG, SIZE);
        p.ensure(LEAD * Math.min(lines.length, 2));
        p.text(labelled[1], LEFT, SIZE, false);
        for (const l of lines) {
          p.ensure(LEAD);
          p.styledLine(l, LEFT + HANG, SIZE);
          p.y -= LEAD;
        }
        continue;
      }
      const lines = layout(words(line), RIGHT - LEFT, SIZE);
      for (const l of lines) {
        p.ensure(LEAD);
        p.styledLine(l, LEFT, SIZE);
        p.y -= LEAD;
      }
    }
    p.y -= 5;
  }

  const count = p.pages.length;
  p.pages.forEach((stream, i) => stream.unshift(...frame(i + 1, count, title)));

  // Objects: 1 catalog, 2 pages, 3 and 4 fonts, 5 info, 6 the letterhead logo, then a page and its content stream per page.
  const logo = Buffer.from(LETTERHEAD_LOGO_JPEG.base64, 'base64');
  const kids = p.pages.map((_, i) => `${7 + i * 2} 0 R`).join(' ');
  const objects: Buffer[] = [
    Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'),
    Buffer.from(`<< /Type /Pages /Kids [${kids}] /Count ${count} >>`),
    Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'),
    Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'),
    Buffer.from(`<< /Title (${escapePdf(pdfText(title))}) /Producer (Laboura) >>`),
    Buffer.concat([
      Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${LETTERHEAD_LOGO_JPEG.width} /Height ${LETTERHEAD_LOGO_JPEG.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${logo.length} >>\nstream\n`),
      logo,
      Buffer.from('\nendstream'),
    ]),
  ];
  p.pages.forEach((stream, i) => {
    const content = Buffer.from(stream.join('\n'), 'latin1');
    objects.push(Buffer.from(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Contents ${8 + i * 2} 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject << /Logo 6 0 R >> >> >>`));
    objects.push(Buffer.concat([Buffer.from(`<< /Length ${content.length} >>\nstream\n`), content, Buffer.from('\nendstream')]));
  });
  const parts: Buffer[] = [Buffer.from('%PDF-1.4\n')];
  const offsets: number[] = [];
  let pos = parts[0].length;
  objects.forEach((body, i) => {
    offsets.push(pos);
    const chunk = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), body, Buffer.from('\nendobj\n')]);
    parts.push(chunk);
    pos += chunk.length;
  });
  const xref = [`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`, ...offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`)].join('');
  parts.push(Buffer.from(`${xref}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${pos}\n%%EOF\n`));
  return Buffer.concat(parts);
}
