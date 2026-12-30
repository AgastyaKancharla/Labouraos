import { deflateRawSync } from 'zlib';
import { docxText, readCvAnswer, readableCv } from './sales-bot-cv.rules';

/** A zip file with one part, as Word writes it (packed). */
function zip(name: string, content: string): Buffer {
  const packed = deflateRawSync(Buffer.from(content));
  const file = Buffer.from(name);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(packed.length, 18); local.writeUInt16LE(file.length, 26);
  const entry = Buffer.alloc(46);
  entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(8, 10); entry.writeUInt32LE(packed.length, 20); entry.writeUInt16LE(file.length, 28);
  const start = local.length + file.length + packed.length;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 10); end.writeUInt32LE(start, 16);
  return Buffer.concat([local, file, packed, entry, file, end]);
}

describe('Reading a CV', () => {
  it('knows a PDF, a photo and a Word file by their first bytes; anything else is not sent', () => {
    expect(readableCv({ data: Buffer.from('%PDF-1.7 x') })).toMatchObject({ kind: 'pdf', mediaType: 'application/pdf' });
    expect(readableCv({ data: Buffer.from([0xff, 0xd8, 0xff, 0xe0]) })).toMatchObject({ kind: 'image', mediaType: 'image/jpeg' });
    expect(readableCv({ data: zip('word/document.xml', '<w:p><w:t>Asha &amp; Co</w:t></w:p><w:p><w:t>Tally</w:t></w:p>') })).toEqual({ kind: 'text', text: 'Asha & Co\nTally' });
    for (const data of [Buffer.from(''), Buffer.from('hello'), zip('xl/workbook.xml', '<x/>'), Buffer.from([0x50, 0x4b, 0x03, 0x04, 1, 2])]) expect(readableCv({ data })).toBeNull();
    expect(readableCv({ data: Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(5 * 1024 * 1024)]) })).toBeNull();
  });

  it('a file that unpacks to something huge is refused', () => {
    expect(docxText(zip('word/document.xml', 'a'.repeat(6 * 1024 * 1024)))).toBeNull();
  });

  it('keeps only what registering needs, and no phone or e-mail', () => {
    const read = readCvAnswer({ isCv: true, name: 'Asha', work: 'accounts', yearsExperience: '2.5', area: 'Hebbal', dateOfBirth: '1998-02-30', salaryRupees: '90000', summary: 'Tally, call 98765 43210, a@b.in' });
    expect(read?.details).toEqual({ name: 'Asha', work: 'accounts', yearsExperience: 2, area: 'Hebbal' });
    expect(read?.words).not.toMatch(/98765|@/);
    for (const raw of [null, {}, { isCv: false, name: 'Asha' }, { isCv: true, name: '', summary: '' }]) expect(readCvAnswer(raw)).toBeNull();
  });
});
