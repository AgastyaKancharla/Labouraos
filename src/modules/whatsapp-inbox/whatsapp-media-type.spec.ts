import { OUTGOING_MEDIA_LIMITS, cleanFileName, extensionOf, sniffOutgoingMedia, tooBigText } from './whatsapp-media-type';

/** 18 Dec 2026: what an agent may send is told by the file's bytes, never its name or claimed type. */
describe('WhatsApp media an agent sends: type by content', () => {
  const bytes = (...parts: Array<string | number[]>) => Buffer.concat(parts.map((p) => (typeof p === 'string' ? Buffer.from(p, 'latin1') : Buffer.from(p))));
  const mp4 = (brand: string, handler: string) => bytes([0, 0, 0, 24], 'ftyp', brand, [0, 0, 0, 0], 'isom', [0, 0, 0, 40], 'moov', [0, 0, 0, 33], 'hdlr', [0, 0, 0, 0], [0, 0, 0, 0], handler, [0, 0, 0, 0]);

  it.each([
    ['JPEG photo', bytes([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]), 'image', 'image/jpeg'],
    ['PNG photo', bytes([0x89], 'PNG', [0x0d, 0x0a, 0x1a, 0x0a, 0, 0]), 'image', 'image/png'],
    ['PDF', bytes('%PDF-1.7\n...'), 'document', 'application/pdf'],
    ['Word (docx)', bytes([0x50, 0x4b, 0x03, 0x04], '....[Content_Types].xml....word/document.xml'), 'document', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    ['Excel (xlsx)', bytes([0x50, 0x4b, 0x03, 0x04], '....[Content_Types].xml....xl/workbook.xml'), 'document', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
    ['PowerPoint (pptx)', bytes([0x50, 0x4b, 0x03, 0x04], '....[Content_Types].xml....ppt/presentation.xml'), 'document', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'],
    ['Ogg Opus voice note', bytes('OggS', [0, 2], Array(22).fill(0), [1, 19], 'OpusHead', [1, 1]), 'audio', 'audio/ogg'],
    ['MP3 with ID3', bytes('ID3', [4, 0, 0]), 'audio', 'audio/mpeg'],
    ['MP3 frame', bytes([0xff, 0xfb, 0x90, 0x64]), 'audio', 'audio/mpeg'],
    ['AAC (ADTS)', bytes([0xff, 0xf1, 0x50, 0x80]), 'audio', 'audio/aac'],
    ['AMR', bytes('#!AMR\n', [0x3c]), 'audio', 'audio/amr'],
    ['M4A', mp4('M4A ', 'soun'), 'audio', 'audio/mp4'],
    ['MP4 sound only', mp4('isom', 'soun'), 'audio', 'audio/mp4'],
    ['MP4 video', mp4('isom', 'vide'), 'video', 'video/mp4'],
    ['3GP video', mp4('3gp5', 'vide'), 'video', 'video/3gpp'],
  ])('takes a %s', (_name, data, kind, contentType) => {
    expect(sniffOutgoingMedia(data)).toMatchObject({ kind, contentType });
  });

  it('takes Chrome\'s WebM/Opus voice note (to be remuxed) but no WebM video', () => {
    const webmHead = (codec: string) => bytes([0x1a, 0x45, 0xdf, 0xa3, 0x84], 'webm', [0x18, 0x53, 0x80, 0x67], [0x86, 0x86], codec, [0x1f, 0x43, 0xb6, 0x75], 'V_VP8 inside sound data');
    expect(sniffOutgoingMedia(webmHead('A_OPUS'))).toEqual({ kind: 'audio', contentType: 'audio/webm', extension: 'webm', needsRemux: true });
    expect(sniffOutgoingMedia(bytes([0x1a, 0x45, 0xdf, 0xa3], 'V_VP8 A_OPUS', [0x1f, 0x43, 0xb6, 0x75]))).toBeNull();
    expect(sniffOutgoingMedia(webmHead('A_VORBIS'))).toBeNull();
  });

  it('old Word / Excel / PowerPoint files (one box for all) are told apart by the name, and refused without one', () => {
    const ole = bytes([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1], Array(16).fill(0));
    expect(sniffOutgoingMedia(ole, { originalname: 'Rates.XLS' })).toMatchObject({ contentType: 'application/vnd.ms-excel', extension: 'xls' });
    expect(sniffOutgoingMedia(ole, { mimetype: 'application/msword', originalname: 'x' })).toMatchObject({ extension: 'doc' });
    expect(sniffOutgoingMedia(ole, { originalname: 'thing.msi' })).toBeNull();
  });

  it.each([
    ['a script renamed .jpg', bytes('#!/bin/sh\nrm -rf /'), { originalname: 'photo.jpg', mimetype: 'image/jpeg' }],
    ['an SVG', bytes('<svg xmlns="http://www.w3.org/2000/svg">'), { mimetype: 'image/svg+xml' }],
    ['a WebP photo', bytes('RIFF', [0, 0, 0, 0], 'WEBP'), { mimetype: 'image/webp' }],
    ['a GIF', bytes('GIF89a', [0, 0]), {}],
    ['a HEIC photo', bytes([0, 0, 0, 24], 'ftypheic', [0, 0, 0, 0]), {}],
    ['a QuickTime video', bytes([0, 0, 0, 20], 'ftypqt  ', [0, 0, 0, 0]), {}],
    ['a plain ZIP', bytes([0x50, 0x4b, 0x03, 0x04], 'not office'), { originalname: 'report.docx' }],
    ['an Ogg Vorbis file', bytes('OggS', [0, 2], Array(22).fill(0), [1, 30], [1], 'vorbis'), {}],
    ['an EXE', bytes('MZ', [0x90, 0, 3, 0]), { originalname: 'invoice.pdf', mimetype: 'application/pdf' }],
    ['an empty file', Buffer.alloc(0), {}],
  ])('refuses %s', (_name, data, claimed) => {
    expect(sniffOutgoingMedia(data, claimed)).toBeNull();
  });

  it('has Meta\'s size limits and says them in plain words', () => {
    expect(OUTGOING_MEDIA_LIMITS).toEqual({ image: 5 * 1024 * 1024, audio: 16 * 1024 * 1024, document: 16 * 1024 * 1024, video: 16 * 1024 * 1024 });
    expect(tooBigText('image')).toBe('Photos can be at most 5 MB on WhatsApp.');
    expect(tooBigText('document')).toBe('Documents can be at most 16 MB on WhatsApp.');
  });

  it('cleans a document name and gives it the real extension', () => {
    expect(cleanFileName('C:\\Users\\agent\\Offer letter.pdf', 'pdf')).toBe('Offer letter.pdf');
    expect(cleanFileName('../../etc/passwd', 'pdf')).toBe('passwd.pdf');
    expect(cleanFileName('rates"<script>.exe', 'xlsx')).toBe('rates script.xlsx');
    expect(cleanFileName('', 'pdf')).toBe('document.pdf');
    expect(cleanFileName(`${'a'.repeat(200)}.pdf`, 'pdf')).toHaveLength(94);
    expect(extensionOf('A.Docx')).toBe('docx');
    expect(extensionOf(undefined)).toBe('');
  });
});
