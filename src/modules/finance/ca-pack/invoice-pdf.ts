import { hasCompanyGstin } from '../../placement/invoice-page';

/**
 * One issued invoice as the CA pack prints it. The same facts the business's own invoice page shows
 * (invoice-page.ts): supplier, customer, what it is for, the fee and the CGST/SGST split. No phone
 * number of anyone, ever.
 */
export interface CaInvoice {
  invoiceNumber: string;
  at: Date;
  kind: 'placement_fee' | 'first_hire' | 'first_hire_guarantee' | 'no_bypass' | 'other_payment';
  kindLabel: string;
  /** The placement, charge or payment code the invoice sits on. */
  reference: string;
  supplier: { legalName: string; gstin: string; address: string };
  business: { code: string; name: string; gstin: string | null; address: string | null; city: string | null };
  /** Placement fee invoices only: who was placed (shown after payment, rule D17). */
  placementLine: string | null;
  description: string;
  sac: string;
  taxablePaise: number;
  gstPercent: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalPaise: number;
}

/** Rupees for a PDF: the standard PDF fonts have no rupee sign, so "Rs". */
export function pdfRupees(paise: number): string {
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(paise);
  const whole = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}Rs ${whole}.${String(abs % 100).padStart(2, '0')}`;
}

const IST = 'Asia/Kolkata';
export function pdfDate(at: Date): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: IST, day: '2-digit', month: 'short', year: 'numeric' }).format(at);
}

/** Text a standard PDF font can show (WinAnsi / Latin-1): the rupee sign becomes "Rs", other strangers "?". */
export function pdfText(value: string): string {
  return value
    .replace(/₹\s*/g, 'Rs ')
    .replace(/[–—]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[·•]/g, '-')
    .replace(/[^\x20-\x7e¡-ÿ]/g, '?');
}

export function escapePdf(text: string): string {
  return text.replace(/[\\()]/g, (c) => `\\${c}`);
}

/** Helvetica widths (per 1000 em) for what numbers and amounts use; 556 for anything else is close enough for left-aligned text. */
export function approxWidth(text: string, size: number, bold: boolean): number {
  let total = 0;
  for (const ch of text) {
    if (/\d/.test(ch)) total += 556;
    else if (ch === ',' || ch === '.' || ch === ' ') total += 278;
    else if (ch === '-') total += 333;
    else if (ch === 'R') total += 722;
    else if (ch === 's') total += 500;
    else total += bold ? 600 : 530;
  }
  return (total * size) / 1000;
}

export function wrap(text: string, size: number, maxWidth: number, bold = false): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (line && approxWidth(next, size, bold) > maxWidth) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines.length ? lines : [''];
}

const PAGE_W = 595;
const PAGE_H = 842;
const LEFT = 48;
const RIGHT = PAGE_W - 48;

/** Builds the page's content stream. */
function pageContent(inv: CaInvoice): string {
  const out: string[] = [];
  let y = PAGE_H - 56;
  const text = (s: string, x: number, size = 10, bold = false) => {
    out.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${x.toFixed(2)} ${y.toFixed(2)} Td (${escapePdf(pdfText(s))}) Tj ET`);
  };
  const right = (s: string, size = 10, bold = false) => text(s, RIGHT - approxWidth(pdfText(s), size, bold), size, bold);
  const rule = () => {
    out.push(`0.7 G 0.5 w ${LEFT} ${y.toFixed(2)} m ${RIGHT} ${y.toFixed(2)} l S 0 G`);
  };
  const block = (title: string, lines: string[], x: number, width: number): number => {
    const start = y;
    text(title.toUpperCase(), x, 8, true);
    y -= 14;
    for (const l of lines) for (const w of wrap(l, 10, width)) {
      text(w, x, 10);
      y -= 13;
    }
    const used = start - y;
    y = start;
    return used;
  };

  const registered = hasCompanyGstin(inv.supplier.gstin);
  const taxed = registered || inv.cgstPaise + inv.sgstPaise + inv.igstPaise > 0;
  text(registered ? 'Tax invoice' : 'Invoice', LEFT, 20, true);
  y -= 20;
  text(`${inv.invoiceNumber} - ${pdfDate(inv.at)}`, LEFT, 11);
  y -= 26;

  const fromLines = [inv.supplier.legalName, inv.supplier.address, ...(registered ? [`GSTIN ${inv.supplier.gstin}`] : []), 'Karnataka (29)'];
  const toLines = [`${inv.business.name} (${inv.business.code})`, [inv.business.address, inv.business.city].filter(Boolean).join(', '), inv.business.gstin ? `GSTIN ${inv.business.gstin}` : 'No GSTIN'].filter(Boolean);
  const colW = (RIGHT - LEFT) / 2 - 12;
  const h1 = block('From', fromLines, LEFT, colW);
  const h2 = block('Billed to', toLines, LEFT + colW + 24, colW);
  y -= Math.max(h1, h2) + 8;

  if (inv.placementLine) {
    for (const w of wrap(inv.placementLine, 10, RIGHT - LEFT)) {
      text(w, LEFT, 10);
      y -= 13;
    }
    y -= 6;
  }

  rule();
  y -= 14;
  text('#', LEFT, 9, true);
  text('Description', LEFT + 24, 9, true);
  out.push(`BT /F2 9 Tf ${(RIGHT - 50).toFixed(2)} ${y.toFixed(2)} Td (Amount) Tj ET`);
  y -= 8;
  rule();
  y -= 16;
  text('1', LEFT, 10);
  const descLines = wrap(`${inv.description} (SAC ${inv.sac})`, 10, RIGHT - LEFT - 24 - 90);
  const firstLineY = y;
  for (const w of descLines) {
    text(w, LEFT + 24, 10);
    y -= 13;
  }
  const after = y;
  y = firstLineY;
  right(pdfRupees(inv.taxablePaise));
  y = after - 4;
  rule();
  y -= 16;
  if (taxed) {
    const taxRow = (label: string, paise: number) => {
      text(label, LEFT + 24, 10);
      right(pdfRupees(paise));
      y -= 15;
    };
    const half = Math.floor(inv.gstPercent / 2);
    taxRow(`CGST ${half}%`, inv.cgstPaise);
    taxRow(`SGST ${inv.gstPercent - half}%`, inv.sgstPaise);
    if (inv.igstPaise > 0) taxRow('IGST', inv.igstPaise);
  }
  text('Total', LEFT + 24, 11, true);
  right(pdfRupees(inv.totalPaise), 11, true);
  y -= 40;
  text(`Copy for the CA pack (${inv.kindLabel}). Reference ${inv.reference}.`, LEFT, 8);
  return out.join('\n');
}

/** A one-page PDF 1.4 of an invoice, with the standard Helvetica fonts (no outside library). */
export function renderInvoicePdf(inv: CaInvoice): Buffer {
  const content = Buffer.from(pageContent(inv), 'latin1');
  const objects: Buffer[] = [
    Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'),
    Buffer.from('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),
    Buffer.from(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>`),
    Buffer.concat([Buffer.from(`<< /Length ${content.length} >>\nstream\n`), content, Buffer.from('\nendstream')]),
    Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'),
    Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'),
    Buffer.from(`<< /Title (${escapePdf(pdfText(`Invoice ${inv.invoiceNumber}`))}) /Producer (Laboura) >>`),
  ];
  const parts: Buffer[] = [Buffer.from('%PDF-1.4\n')];
  const offsets: number[] = [];
  let pos = parts[0]!.length;
  objects.forEach((body, i) => {
    offsets.push(pos);
    const chunk = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), body, Buffer.from('\nendobj\n')]);
    parts.push(chunk);
    pos += chunk.length;
  });
  const xref = [`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`, ...offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`)].join('');
  parts.push(Buffer.from(`${xref}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 7 0 R >>\nstartxref\n${pos}\n%%EOF\n`));
  return Buffer.concat(parts);
}
