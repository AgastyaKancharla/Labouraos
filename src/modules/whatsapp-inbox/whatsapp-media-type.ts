import { looksLikeWebm } from './webm-to-ogg';

/**
 * What an agent may send on WhatsApp (owner, 18 Dec 2026), told by the file's first bytes (its "magic
 * number"), never by the name or the type the browser claims, with Meta Cloud API's size limits:
 * photos JPEG / PNG up to 5 MB; documents PDF and Word / Excel / PowerPoint up to 16 MB; audio Ogg/Opus
 * (voice notes), MP3, AAC, M4A and AMR up to 16 MB; video MP4 / 3GP up to 16 MB. A WebM/Opus recording
 * (Chrome's voice note) is accepted to be remuxed into Ogg/Opus (webm-to-ogg.ts).
 */

export type OutgoingMediaKind = 'image' | 'audio' | 'document' | 'video';

const MB = 1024 * 1024;

/** Meta's limits for what an agent sends (bytes). */
export const OUTGOING_MEDIA_LIMITS: Record<OutgoingMediaKind, number> = {
  image: 5 * MB,
  audio: 16 * MB,
  document: 16 * MB,
  video: 16 * MB,
};

/** The largest upload the route takes at all (the biggest of the limits above). */
export const MAX_OUTGOING_MEDIA_BYTES = 16 * MB;

/** A caption is at most this long (Meta: 1024; the text reply's own limit is 1000). */
export const MAX_CAPTION_LENGTH = 1000;

export interface SniffedMedia {
  kind: OutgoingMediaKind;
  contentType: string;
  extension: string;
  /** Chrome's WebM/Opus recording: to be remuxed into Ogg/Opus before it is kept or sent. */
  needsRemux?: boolean;
}

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const PPTX = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

/** Old Office files (one OLE box for all three): which one is told by the name or the claimed type. */
const LEGACY_OFFICE: Array<{ ext: string; contentType: string }> = [
  { ext: 'doc', contentType: 'application/msword' },
  { ext: 'xls', contentType: 'application/vnd.ms-excel' },
  { ext: 'ppt', contentType: 'application/vnd.ms-powerpoint' },
];

/** The extension of a file name, lower case ('' when none). */
export function extensionOf(name: string | null | undefined): string {
  const m = /\.([a-z0-9]{1,8})$/i.exec(String(name ?? '').trim());
  return m ? m[1]!.toLowerCase() : '';
}

function ascii(b: Buffer, from: number, to: number): string {
  return b.subarray(from, to).toString('latin1');
}

/** The handler types ("vide", "soun") of an MP4 file's tracks. */
function mp4Handlers(b: Buffer): Set<string> {
  const out = new Set<string>();
  const tag = Buffer.from('hdlr', 'latin1');
  let at = b.indexOf(tag);
  // hdlr: version/flags (4), pre_defined (4), handler_type (4) after the tag.
  while (at !== -1 && out.size < 4) {
    if (at + 16 <= b.length) out.add(ascii(b, at + 12, at + 16));
    at = b.indexOf(tag, at + 4);
  }
  return out;
}

/**
 * The kind and type of a file an agent wants to send, from its bytes. Null when WhatsApp does not take it
 * (or the bytes are not what the name says, for the old Office files).
 */
export function sniffOutgoingMedia(data: Buffer, claimed: { mimetype?: string | null; originalname?: string | null } = {}): SniffedMedia | null {
  const b = data;
  if (!b || b.length < 4) return null;

  // Photos
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { kind: 'image', contentType: 'image/jpeg', extension: 'jpg' };
  if (b.length >= 8 && b[0] === 0x89 && ascii(b, 1, 4) === 'PNG' && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) {
    return { kind: 'image', contentType: 'image/png', extension: 'png' };
  }

  // Documents
  if (ascii(b, 0, 5) === '%PDF-') return { kind: 'document', contentType: 'application/pdf', extension: 'pdf' };
  if (b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04) {
    // Word / Excel / PowerPoint (2007 and later) are ZIP files with their own part names.
    if (b.indexOf('[Content_Types].xml', 0, 'latin1') === -1) return null;
    if (b.indexOf('word/document.xml', 0, 'latin1') !== -1) return { kind: 'document', contentType: DOCX, extension: 'docx' };
    if (b.indexOf('xl/workbook.xml', 0, 'latin1') !== -1) return { kind: 'document', contentType: XLSX, extension: 'xlsx' };
    if (b.indexOf('ppt/presentation.xml', 0, 'latin1') !== -1) return { kind: 'document', contentType: PPTX, extension: 'pptx' };
    return null;
  }
  if (b.length >= 8 && b.readUInt32BE(0) === 0xd0cf11e0 && b.readUInt32BE(4) === 0xa1b11ae1) {
    const ext = extensionOf(claimed.originalname);
    const mime = String(claimed.mimetype ?? '').toLowerCase();
    const office = LEGACY_OFFICE.find((o) => o.ext === ext) ?? LEGACY_OFFICE.find((o) => o.contentType === mime);
    return office ? { kind: 'document', contentType: office.contentType, extension: office.ext } : null;
  }

  // Audio
  if (ascii(b, 0, 4) === 'OggS') {
    // WhatsApp takes Ogg with Opus only (the first page holds the OpusHead).
    const head = b.indexOf('OpusHead', 0, 'latin1');
    return head !== -1 && head < 64 ? { kind: 'audio', contentType: 'audio/ogg', extension: 'ogg' } : null;
  }
  if (looksLikeWebm(b)) {
    // Chrome's voice note. Only Opus sound in WebM is taken (a WebM video is not).
    // The track list sits before the first Cluster; the sound data after it is never searched.
    const firstCluster = b.indexOf(Buffer.from([0x1f, 0x43, 0xb6, 0x75]));
    const head = b.subarray(0, firstCluster === -1 ? Math.min(b.length, 64 * 1024) : firstCluster);
    return head.indexOf('A_OPUS', 0, 'latin1') !== -1 && !/V_(VP8|VP9|AV1|MPEG)/.test(head.toString('latin1'))
      ? { kind: 'audio', contentType: 'audio/webm', extension: 'webm', needsRemux: true }
      : null;
  }
  if (ascii(b, 0, 6) === '#!AMR\n') return { kind: 'audio', contentType: 'audio/amr', extension: 'amr' };
  if (ascii(b, 0, 3) === 'ID3') return { kind: 'audio', contentType: 'audio/mpeg', extension: 'mp3' };
  if (b[0] === 0xff && (b[1]! & 0xe0) === 0xe0) {
    const layer = (b[1]! >> 1) & 0x03;
    // ADTS (AAC) has layer 00; MPEG audio layers I-III (MP3) have 01-11.
    if (layer === 0 && (b[1]! & 0xf6) === 0xf0) return { kind: 'audio', contentType: 'audio/aac', extension: 'aac' };
    if (layer !== 0 && ((b[1]! >> 3) & 0x03) !== 0x01) return { kind: 'audio', contentType: 'audio/mpeg', extension: 'mp3' };
    return null;
  }

  // MP4 family: audio (M4A) or video (MP4, 3GP), by the brand and the tracks it holds.
  if (b.length >= 12 && ascii(b, 4, 8) === 'ftyp') {
    const brand = ascii(b, 8, 12);
    if (brand === 'M4A ' || brand === 'M4B ') return { kind: 'audio', contentType: 'audio/mp4', extension: 'm4a' };
    if (brand.startsWith('3gp') || brand.startsWith('3g2')) return { kind: 'video', contentType: 'video/3gpp', extension: '3gp' };
    // QuickTime (.mov) and pictures in an MP4 box (HEIC, AVIF) are not taken by WhatsApp.
    if (brand === 'qt  ' || /^(heic|heix|hevc|mif1|msf1|avif)$/.test(brand)) return null;
    const handlers = mp4Handlers(b);
    if (handlers.has('vide')) return { kind: 'video', contentType: 'video/mp4', extension: 'mp4' };
    if (handlers.has('soun')) return { kind: 'audio', contentType: 'audio/mp4', extension: 'm4a' };
    return null;
  }
  return null;
}

/** "Photos can be at most 5 MB." and the like, for a file over its kind's limit. */
export function tooBigText(kind: OutgoingMediaKind): string {
  const mb = OUTGOING_MEDIA_LIMITS[kind] / MB;
  const what: Record<OutgoingMediaKind, string> = { image: 'Photos', audio: 'Voice notes and audio files', document: 'Documents', video: 'Videos' };
  return `${what[kind]} can be at most ${mb} MB on WhatsApp.`;
}

/** The plain words for a file WhatsApp does not take. */
export const UNSUPPORTED_FILE_TEXT =
  'WhatsApp cannot take this file. Send a photo (JPG or PNG), a PDF, Word, Excel or PowerPoint file, audio (MP3, AAC, M4A, AMR or a voice note) or an MP4 video.';

/**
 * A document's name as the person will see it: no folders, no control characters, at most 100 characters,
 * ending with the extension of what the file really is.
 */
export function cleanFileName(name: string | null | undefined, extension: string): string {
  const base = String(name ?? '')
    .split(/[\\/]/)
    .pop()!
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f"<>|:*?]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const stem = base.replace(/\.[a-z0-9]{1,8}$/i, '').trim().slice(0, 90) || 'document';
  return `${stem}.${extension}`;
}
