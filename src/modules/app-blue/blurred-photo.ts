import { decode as decodeJpeg, encode as encodeJpeg } from 'jpeg-js';

/**
 * The picture a business sees before it pays (switch app_blurred_photos). Only GRID × GRID colours of the photo survive, smoothed
 * out again to a small square: there is nothing in the file to sharpen, so it can never be turned back into a face. Plain
 * JavaScript, with the JPEG library the Aadhaar check already uses.
 */
export const BLURRED_SIZE = 160;
const GRID = 9;
/** A bigger picture would hold up everyone else while it is read. */
export const MAX_PIXELS = 12_000_000;

/** Width and height from a JPEG's own header, without reading the picture. Null: not a JPEG we can read. */
export function jpegSize(bytes: Buffer): { width: number; height: number } | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let p = 2;
  while (p + 9 < bytes.length) {
    if (bytes[p] !== 0xff) return null;
    const marker = bytes[p + 1]!;
    if (marker === 0xff) { p += 1; continue; }
    // SOF0 to SOF15, without DHT (C4), JPG (C8) and DAC (CC).
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      const height = bytes.readUInt16BE(p + 5);
      const width = bytes.readUInt16BE(p + 7);
      return width && height ? { width, height } : null;
    }
    if (marker === 0xda || marker === 0xd9) return null;
    p += 2 + bytes.readUInt16BE(p + 2);
  }
  return null;
}

/** The blurred square, or null when the photo cannot be read. */
export function blurPhoto(photo: Buffer): Buffer | null {
  const size = jpegSize(photo);
  if (!size || size.width < GRID || size.height < GRID || size.width * size.height > MAX_PIXELS) return null;
  try {
    const { data, width, height } = decodeJpeg(photo, { useTArray: true, formatAsRGBA: true, maxResolutionInMP: MAX_PIXELS / 1_000_000, maxMemoryUsageInMB: 256 });
    const side = Math.min(width, height);
    const left = Math.floor((width - side) / 2);
    const top = Math.floor((height - side) / 2);
    const grid = new Float64Array(GRID * GRID * 3);
    const counts = new Float64Array(GRID * GRID);
    for (let y = 0; y < side; y += 1) {
      const gy = Math.min(GRID - 1, Math.floor((y * GRID) / side));
      for (let x = 0; x < side; x += 1) {
        const cell = gy * GRID + Math.min(GRID - 1, Math.floor((x * GRID) / side));
        const at = ((top + y) * width + left + x) * 4;
        grid[cell * 3]! += data[at]!;
        grid[cell * 3 + 1]! += data[at + 1]!;
        grid[cell * 3 + 2]! += data[at + 2]!;
        counts[cell]! += 1;
      }
    }
    for (let cell = 0; cell < counts.length; cell += 1) for (let c = 0; c < 3; c += 1) grid[cell * 3 + c]! /= counts[cell]!;

    const out = Buffer.alloc(BLURRED_SIZE * BLURRED_SIZE * 4, 255);
    const place = (i: number) => {
      const at = Math.min(GRID - 1, Math.max(0, ((i + 0.5) * GRID) / BLURRED_SIZE - 0.5));
      const from = Math.min(GRID - 2, Math.floor(at));
      const t = at - from;
      // Smooth steps, so no squares show.
      return { from, t: t * t * (3 - 2 * t) };
    };
    const value = (gx: number, gy: number, c: number) => grid[(gy * GRID + gx) * 3 + c]!;
    for (let y = 0; y < BLURRED_SIZE; y += 1) {
      const v = place(y);
      for (let x = 0; x < BLURRED_SIZE; x += 1) {
        const h = place(x);
        for (let c = 0; c < 3; c += 1) {
          const upper = value(h.from, v.from, c) * (1 - h.t) + value(h.from + 1, v.from, c) * h.t;
          const lower = value(h.from, v.from + 1, c) * (1 - h.t) + value(h.from + 1, v.from + 1, c) * h.t;
          out[(y * BLURRED_SIZE + x) * 4 + c] = Math.round(upper * (1 - v.t) + lower * v.t);
        }
      }
    }
    return Buffer.from(encodeJpeg({ data: out, width: BLURRED_SIZE, height: BLURRED_SIZE }, 70).data);
  } catch {
    return null;
  }
}

/** What a phone writes into a photo besides the picture: place, time, phone model. Only which way is up stays. */
export function withoutPhotoDetails(photo: Buffer): Buffer {
  const parts: Buffer[] = [photo.subarray(0, 2)];
  let p = 2;
  let turned: number | null = null;
  while (p + 4 <= photo.length && photo[p] === 0xff) {
    const marker = photo[p + 1]!;
    if (marker === 0xda) break;
    const end = p + 2 + photo.readUInt16BE(p + 2);
    // Every APP block but JFIF (E0) and Adobe's colour mark (EE), and comments.
    const details = (marker >= 0xe1 && marker <= 0xef && marker !== 0xee) || marker === 0xfe;
    if (marker === 0xe1) turned = turned ?? orientationOf(photo.subarray(p + 4, end));
    if (!details) parts.push(photo.subarray(p, end));
    p = end;
  }
  parts.push(photo.subarray(p));
  if (turned && turned > 1 && turned <= 8) parts.splice(1, 0, orientationBlock(turned));
  return Buffer.concat(parts);
}

const ORIENTATION = 0x0112;

function orientationOf(exif: Buffer): number | null {
  if (exif.length < 14 || exif.toString('latin1', 0, 6) !== 'Exif\0\0') return null;
  const tiff = exif.subarray(6);
  const little = tiff.toString('latin1', 0, 2) === 'II';
  const u16 = (at: number) => (at + 2 <= tiff.length ? (little ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at)) : 0);
  const u32 = (at: number) => (at + 4 <= tiff.length ? (little ? tiff.readUInt32LE(at) : tiff.readUInt32BE(at)) : 0);
  const first = u32(4);
  for (let i = 0; i < Math.min(u16(first), 64); i += 1) {
    const at = first + 2 + i * 12;
    if (u16(at) === ORIENTATION) return u16(at + 8);
  }
  return null;
}

/** An EXIF block with that one entry. */
function orientationBlock(value: number): Buffer {
  const block = Buffer.alloc(4 + 6 + 26);
  block.writeUInt16BE(0xffe1, 0);
  block.writeUInt16BE(block.length - 2, 2);
  block.write('Exif\0\0', 4, 'latin1');
  const tiff = 10;
  block.write('MM', tiff, 'latin1');
  block.writeUInt16BE(42, tiff + 2);
  block.writeUInt32BE(8, tiff + 4);
  block.writeUInt16BE(1, tiff + 8);
  block.writeUInt16BE(ORIENTATION, tiff + 10);
  block.writeUInt16BE(3, tiff + 12);
  block.writeUInt32BE(1, tiff + 14);
  block.writeUInt16BE(value, tiff + 18);
  return block;
}
