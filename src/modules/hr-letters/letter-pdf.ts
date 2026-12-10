import { approxWidth, escapePdf, pdfText, wrap } from '../finance/ca-pack/invoice-pdf';

/**
 * A letter as a PDF 1.4 with the standard Helvetica fonts: the same hand-written writer the CA pack uses for
 * invoices (no outside library, no paid service), extended to several pages. The input is the rendered template
 * text (placeholders already filled in); the same text gives the same bytes, so the file can be made again.
 *
 * Markup: "# " letterhead, "## " bold heading, "**bold**" words, "|" table rows ("|*" a header row), a blank
 * line between paragraphs. Standard PDF fonts have no Kannada: English letters only (the owner's Kannada copies
 * are a separate piece of work).
 */
const PAGE_W = 595;
const PAGE_H = 842;
const LEFT = 56;
const RIGHT = PAGE_W - 56;
const TOP = PAGE_H - 64;
const BOTTOM = 64;
const SIZE = 10.5;
const LEAD = 15;
const SAFETY = 0.94;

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
    if (this.y - height < BOTTOM) {
      this.pages.push([]);
      this.y = TOP;
    }
  }
  text(s: string, x: number, size: number, bold: boolean): void {
    this.page.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${x.toFixed(2)} ${this.y.toFixed(2)} Td (${escapePdf(pdfText(s))}) Tj ET`);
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

export function renderLetterPdf(renderedText: string, title: string): Buffer {
  const p = new Pages();
  const paragraphs = renderedText.split(/\n{2,}/);
  for (const block of paragraphs) {
    const rows = block.split('\n');
    for (const raw of rows) {
      const line = raw.trimEnd();
      if (!line.trim()) continue;
      if (line.startsWith('# ')) {
        p.ensure(30);
        p.text(line.slice(2), LEFT, 15, true);
        p.y -= 20;
        continue;
      }
      if (line.startsWith('## ')) {
        p.y -= 6;
        p.ensure(30);
        p.text(line.slice(3), LEFT, 12, true);
        p.y -= 18;
        continue;
      }
      if (line.startsWith('|')) {
        const header = line.startsWith('|*');
        const cells = line.slice(header ? 2 : 1).replace(/\|\s*$/, '').split('|').map((c) => c.trim());
        const widths = cells.length === 3 ? [0.5, 0.25, 0.25] : cells.map(() => 1 / cells.length);
        const total = RIGHT - LEFT;
        const wrapped = cells.map((c, i) => wrap(pdfText(c), SIZE - 0.5, widths[i] * total - 10 , header));
        const height = Math.max(...wrapped.map((w) => w.length)) * (LEAD - 1) + 6;
        p.ensure(height);
        let x = LEFT;
        wrapped.forEach((lines, i) => {
          let yy = p.y;
          for (const l of lines) {
            const saved = p.y;
            p.y = yy;
            p.text(l, x + 4, SIZE - 0.5, header);
            p.y = saved;
            yy -= LEAD - 1;
          }
          x += widths[i] * total;
        });
        p.y -= height - 2;
        p.rule(LEFT, RIGHT);
        p.y -= 4;
        continue;
      }
      const size = SIZE;
      const lines = layout(words(line), RIGHT - LEFT, size);
      for (const l of lines) {
        p.ensure(LEAD);
        p.styledLine(l, LEFT, size);
        p.y -= LEAD;
      }
    }
    p.y -= 6;
  }

  const count = p.pages.length;
  const refLine = pdfText(title);
  p.pages.forEach((stream, i) => {
    stream.push(`BT /F1 8 Tf ${LEFT} 36 Td (${escapePdf(`${refLine}  -  page ${i + 1} of ${count}`)}) Tj ET`);
  });

  // Objects: 1 catalog, 2 pages, 3 and 4 fonts, 5 info, then a page and its content stream per page.
  const kids = p.pages.map((_, i) => `${6 + i * 2} 0 R`).join(' ');
  const objects: Buffer[] = [
    Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'),
    Buffer.from(`<< /Type /Pages /Kids [${kids}] /Count ${count} >>`),
    Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'),
    Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'),
    Buffer.from(`<< /Title (${escapePdf(pdfText(title))}) /Producer (Laboura) >>`),
  ];
  p.pages.forEach((stream, i) => {
    const content = Buffer.from(stream.join('\n'), 'latin1');
    objects.push(Buffer.from(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Contents ${7 + i * 2} 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> >>`));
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
