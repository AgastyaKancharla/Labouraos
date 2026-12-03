import { JpxImage } from 'jpeg2000';
import { encode as encodeJpeg } from 'jpeg-js';

/**
 * The photo inside the Aadhaar Secure QR is JPEG 2000 (a JP2 file or a bare
 * codestream). Browsers can't show it, so it is turned into an ordinary JPEG
 * before it goes to private photo storage for the Team Lead's check.
 *
 * Decoder: `jpeg2000` — Mozilla pdf.js's JPX decoder packaged on its own, in
 * plain JavaScript (no native build, no WebAssembly file to ship), so it runs
 * the same on Render, in the worker and in the tests. Encoder: `jpeg-js`
 * (plain JavaScript too). The QR photo is tiny (about 60 × 80 pixels), so
 * speed doesn't matter.
 */

/** Anything bigger than this is not an Aadhaar QR photo. */
const MAX_SIDE = 1024;

const JP2_SIGNATURE = Buffer.from([0x00, 0x00, 0x00, 0x0c, 0x6a, 0x50, 0x20, 0x20]);
/** SOC followed by SIZ: the start of every JPEG 2000 codestream. */
const J2K_START = Buffer.from([0xff, 0x4f, 0xff, 0x51]);
const SOT = 0xff90;
const SOD = 0xff93;
const EOC = 0xffd9;

/** pdf.js's JpxImage; `failOnCorruptedImage` exists on it but is not in the package's typings. */
type Decoder = JpxImage & { failOnCorruptedImage?: boolean };

export function jpeg2000ToJpeg(photo: Buffer, quality = 90): Buffer | null {
  if (!photo.length) return null;
  const start = jpeg2000Start(photo);
  if (start < 0) return null;
  try {
    const image = new JpxImage();
    image.parse(withTilePartLengths(photo.subarray(start)) as unknown as Uint8Array);
    const { width, height, componentsCount } = image;
    if (!width || !height || width > MAX_SIDE || height > MAX_SIDE || !image.tiles?.length) return null;
    const rgba = Buffer.alloc(width * height * 4, 255);
    for (const tile of image.tiles) {
      const items = tile.items;
      for (let y = 0; y < tile.height; y += 1) {
        for (let x = 0; x < tile.width; x += 1) {
          const tx = tile.left + x;
          const ty = tile.top + y;
          if (tx >= width || ty >= height) continue;
          const src = (y * tile.width + x) * componentsCount;
          const dst = (ty * width + tx) * 4;
          if (componentsCount >= 3) {
            rgba[dst] = items[src]!;
            rgba[dst + 1] = items[src + 1]!;
            rgba[dst + 2] = items[src + 2]!;
          } else {
            rgba[dst] = rgba[dst + 1] = rgba[dst + 2] = items[src]!;
          }
        }
      }
    }
    return Buffer.from(encodeJpeg({ data: rgba, width, height }, quality).data);
  } catch {
    return null;
  }
}

/**
 * 4 Dec 2026 (test round): a real e-Aadhaar passed UIDAI's signature but the photo cut out by
 * field counting was empty (0 bytes). Where the JPEG 2000 photo actually sits in the signed bytes,
 * found by its markers instead of by counting fields: from the JP2 signature box (or the SOC + SIZ
 * markers of a bare codestream) to the codestream's EOC marker (FF D9 can't occur inside JPEG 2000
 * coded data), or to `end` when there is no EOC. Null when there is no JPEG 2000 marker at all.
 */
export function locateJpeg2000(bytes: Buffer, from = 0, end = bytes.length): { start: number; end: number } | null {
  const region = bytes.subarray(from, end);
  const at = jpeg2000Start(region);
  if (at < 0) return null;
  const start = from + at;
  const soc = bytes.indexOf(J2K_START, start);
  const eoc = soc >= 0 && soc < end ? bytes.indexOf(Buffer.from([0xff, 0xd9]), soc + 4) : -1;
  return { start, end: eoc >= 0 && eoc + 2 <= end ? eoc + 2 : end };
}

/** Where the JP2 file (signature box) or the raw codestream (SOC + SIZ markers) starts. */
function jpeg2000Start(bytes: Buffer): number {
  const jp2 = bytes.indexOf(JP2_SIGNATURE);
  const j2k = bytes.indexOf(J2K_START);
  if (jp2 >= 0 && (j2k < 0 || jp2 < j2k)) return jp2;
  return j2k;
}

/**
 * JPEG 2000 Part 1 (ISO/IEC 15444-1, A.4.2): a tile-part length (Psot) of 0 means "this, the last
 * tile-part, runs to the end of the codestream". pdf.js's decoder takes the 0 literally, walks
 * backwards and never stops, which would freeze the whole server. On a copy, the 0 is replaced
 * by the real length (up to the EOC marker, or the end of the bytes when there is none).
 * Anything else is returned unchanged.
 */
function withTilePartLengths(bytes: Buffer): Buffer {
  const soc = bytes.indexOf(J2K_START);
  if (soc < 0) return bytes;
  let copy: Buffer | null = null;
  let p = soc + 2;
  for (let guard = 0; guard < 4096 && p + 4 <= bytes.length; guard += 1) {
    const code = bytes.readUInt16BE(p);
    if (code === EOC) break;
    if (code === SOT) {
      if (p + 10 > bytes.length) break;
      const psot = bytes.readUInt32BE(p + 6);
      if (psot !== 0) {
        p += psot;
        continue;
      }
      const eoc = bytes.lastIndexOf(Buffer.from([0xff, 0xd9]));
      const end = eoc > p ? eoc : bytes.length;
      copy = Buffer.from(bytes);
      copy.writeUInt32BE(end - p, p + 6);
      break;
    }
    if ((code & 0xff00) !== 0xff00) break;
    // A main-header marker segment: its length follows the marker code.
    p += 2 + bytes.readUInt16BE(p + 2);
  }
  return copy ?? bytes;
}

interface CodestreamHeader {
  /** The main header's marker codes in order (e.g. "ff51"), up to the first tile-part. */
  markers: string[];
  siz?: { width: number; height: number; components: number; tileWidth: number; tileHeight: number; bitDepths: number[]; subsampled: boolean };
  cod?: { progression: number; layers: number; levels: number; codeBlockStyle: number; reversible: boolean };
  tileParts: number;
  psotZero: boolean;
}

/** The codestream's main header, as numbers and marker codes only (never pixels or text). */
function readCodestreamHeader(bytes: Buffer, soc: number): CodestreamHeader {
  const out: CodestreamHeader = { markers: [], tileParts: 0, psotZero: false };
  let p = soc + 2;
  for (let guard = 0; guard < 4096 && p + 4 <= bytes.length; guard += 1) {
    const code = bytes.readUInt16BE(p);
    if ((code & 0xff00) !== 0xff00 || code === EOC) break;
    if (code === SOT) {
      if (p + 10 > bytes.length) break;
      out.tileParts += 1;
      const psot = bytes.readUInt32BE(p + 6);
      if (!psot) {
        out.psotZero = true;
        break;
      }
      p += psot;
      continue;
    }
    if (code === SOD) break;
    const length = bytes.readUInt16BE(p + 2);
    if (out.markers.length < 24) out.markers.push(code.toString(16));
    const body = p + 4;
    if (code === 0xff51 && body + 36 <= bytes.length) {
      const components = bytes.readUInt16BE(body + 34);
      const bitDepths: number[] = [];
      let subsampled = false;
      for (let c = 0; c < Math.min(components, 4) && body + 39 + c * 3 <= bytes.length; c += 1) {
        bitDepths.push((bytes[body + 36 + c * 3]! & 0x7f) + 1);
        if (bytes[body + 37 + c * 3] !== 1 || bytes[body + 38 + c * 3] !== 1) subsampled = true;
      }
      out.siz = {
        width: bytes.readUInt32BE(body + 2) - bytes.readUInt32BE(body + 10),
        height: bytes.readUInt32BE(body + 6) - bytes.readUInt32BE(body + 14),
        components,
        tileWidth: bytes.readUInt32BE(body + 18),
        tileHeight: bytes.readUInt32BE(body + 22),
        bitDepths,
        subsampled,
      };
    }
    if (code === 0xff52 && body + 10 <= bytes.length) {
      out.cod = {
        progression: bytes[body + 1]!,
        layers: bytes.readUInt16BE(body + 2),
        levels: bytes[body + 5]!,
        codeBlockStyle: bytes[body + 8]!,
        reversible: bytes[body + 9] === 1,
      };
    }
    p += 2 + length;
  }
  return out;
}

/**
 * 3 Dec 2026 (test round): why a QR photo could not be turned into a JPEG — no personal data, only
 * sizes, where the JPEG 2000 markers sit, the codestream's header (marker codes, image size, coding
 * options) and the decoder's error. On the test site no Aadhaar photo had ever been kept, so the
 * Team Lead never got the QR photo to compare with the selfie.
 *
 * The decoder recovers quietly from many faults and then fails later with an unrelated message,
 * so the photo is also parsed once in strict mode (`strictError`): that names the first real fault
 * (e.g. "Unknown codestream code: ff5e" for a region of interest, "Out of packets" for the
 * arithmetic-coder bypass mode the decoder doesn't support).
 */
export function jpeg2000Diagnosis(photo: Buffer): Record<string, unknown> {
  const jp2At = photo.indexOf(JP2_SIGNATURE);
  const j2kAt = photo.indexOf(J2K_START);
  // A plain JPEG (FF D8 FF) instead of JPEG 2000 would show here.
  const jpegAt = photo.indexOf(Buffer.from([0xff, 0xd8, 0xff]));
  const start = jpeg2000Start(photo);
  const out: Record<string, unknown> = { bytes: photo.length, jp2At, j2kAt, jpegAt, endsWithEoc: photo.length >= 2 && photo.readUInt16BE(photo.length - 2) === EOC };
  if (start < 0) return { ...out, stage: 'no_jpeg2000_marker' };
  if (j2kAt >= 0) out.header = readCodestreamHeader(photo, j2kAt);
  const bytes = withTilePartLengths(photo.subarray(start)) as unknown as Uint8Array;
  try {
    const strict: Decoder = new JpxImage();
    strict.failOnCorruptedImage = true;
    strict.parse(bytes);
  } catch (error) {
    out.strictError = errorText(error);
  }
  try {
    const image = new JpxImage();
    image.parse(bytes);
    return {
      ...out,
      stage: 'parsed',
      width: image.width ?? null,
      height: image.height ?? null,
      components: image.componentsCount ?? null,
      tiles: image.tiles?.length ?? 0,
    };
  } catch (error) {
    return { ...out, stage: 'decode_failed', error: errorText(error) };
  }
}

function errorText(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).slice(0, 200);
}
