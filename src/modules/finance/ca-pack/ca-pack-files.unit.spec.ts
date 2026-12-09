import { Writable } from 'stream';
import { inflateRawSync } from 'zlib';
import { CaInvoice, pdfRupees, pdfText, renderInvoicePdf } from './invoice-pdf';
import { crc32, safeZipName, ZipStreamWriter } from './zip-writer';

function sink() {
  const chunks: Buffer[] = [];
  const out = new Writable({ write: (c: Buffer, _e, cb) => { chunks.push(c); cb(); } });
  return { out, bytes: () => Buffer.concat(chunks) };
}

const invoice: CaInvoice = {
  invoiceNumber: 'INV-00042', at: new Date('2026-12-05T06:00:00Z'), kind: 'placement_fee', kindLabel: 'Placement fee', reference: 'PL-00007',
  supplier: { legalName: 'Laboura Private Limited', gstin: 'GSTIN_PENDING_REGISTRATION', address: 'Bengaluru' },
  business: { code: 'BZ-00001', name: 'Cafe (A) \\ B', gstin: null, address: null, city: 'Bengaluru' },
  placementLine: null, description: 'Placement fee ₹ 15%', sac: '9985', taxablePaise: 225000, gstPercent: 0, cgstPaise: 0, sgstPaise: 0, igstPaise: 0, totalPaise: 225000,
};

describe('CA pack files', () => {
  it('crc32 matches the known check value', () => {
    expect(crc32(Buffer.from('123456789'))).toBe(0xcbf43926);
  });

  it('the ZIP has a directory the readers accept, unique names, and compresses larger files', async () => {
    const { out, bytes } = sink();
    const zip = new ZipStreamWriter(out, new Date('2026-12-05T00:00:00Z'));
    expect(await zip.addFile('a.pdf', Buffer.from('x'.repeat(500)))).toBe('a.pdf');
    expect(await zip.addFile('A.pdf', Buffer.from('tiny'))).toBe('A (2).pdf');
    expect(await zip.addFile('../evil/..\\x.csv', Buffer.from('y'))).not.toMatch(/[\\/]/);
    await zip.finish();
    const buf = bytes();
    expect(zip.fileCount).toBe(3);
    expect(buf.readUInt32LE(0)).toBe(0x04034b50);
    const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    expect(buf.readUInt16LE(end + 10)).toBe(3);
    const first = buf.readUInt16LE(8);
    expect(first).toBe(8);
    expect(inflateRawSync(buf.subarray(30 + 5, 30 + 5 + buf.readUInt32LE(18))).toString()).toBe('x'.repeat(500));
    await expect(zip.addFile('late', Buffer.from('z'))).rejects.toThrow();
  });

  it('safeZipName leaves no folder, dot-start or control character', () => {
    expect(safeZipName('../a/b:c.pdf')).toBe('-a-b-c.pdf');
    expect(safeZipName('')).toBe('file');
  });

  it('the invoice PDF is a valid one-page PDF with the number, "Invoice" before GST registration and no rupee glyph', () => {
    const pdf = renderInvoicePdf(invoice);
    const text = pdf.toString('latin1');
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text).toContain('(Invoice) Tj');
    expect(text).not.toContain('Tax invoice');
    expect(text).toContain('INV-00042');
    expect(text).toContain('Cafe \\(A\\) \\\\ B');
    expect(text).not.toContain('CGST');
    // The xref points at each object.
    const startxref = Number(/startxref\n(\d+)/.exec(text)![1]);
    expect(text.slice(startxref, startxref + 4)).toBe('xref');
    const offsets = [...text.slice(startxref).matchAll(/(\d{10}) 00000 n/g)].map((m) => Number(m[1]));
    offsets.forEach((o, i) => expect(text.slice(o, o + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`));
  });

  it('once a GSTIN is set it is a Tax invoice with CGST and SGST', () => {
    const text = renderInvoicePdf({ ...invoice, supplier: { ...invoice.supplier, gstin: '29ABCDE1234F1Z5' }, gstPercent: 18, cgstPaise: 20250, sgstPaise: 20250, totalPaise: 265500 }).toString('latin1');
    expect(text).toContain('(Tax invoice) Tj');
    expect(text).toContain('CGST 9%');
    expect(text).toContain('Rs 2,655.00');
  });

  it('text helpers', () => {
    expect(pdfRupees(123456)).toBe('Rs 1,234.56');
    expect(pdfText('₹499 – ok “q” ऐ')).toBe('Rs 499 - ok "q" ?');
  });
});
