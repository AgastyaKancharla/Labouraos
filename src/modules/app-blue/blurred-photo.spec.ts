import { decode, encode } from 'jpeg-js';
import { BLURRED_SIZE, blurPhoto, jpegSize, withoutPhotoDetails } from './blurred-photo';

/** A photo with sharp stripes two pixels wide on a red and blue half: the stripes stand for what makes a face. */
function photo(width = 400, height = 600): Buffer {
  const data = Buffer.alloc(width * height * 4, 255);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = (y * width + x) * 4;
      const stripe = Math.floor(x / 2) % 2 === 0 ? 60 : 0;
      data[at] = y < height / 2 ? 190 + stripe : stripe;
      data[at + 1] = stripe;
      data[at + 2] = y < height / 2 ? stripe : 190 + stripe;
    }
  }
  return Buffer.from(encode({ data, width, height }, 90).data);
}
const segment = (marker: number, body: Buffer) => {
  const head = Buffer.from([0xff, marker, 0, 0]);
  head.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([head, body]);
};
/** An EXIF block as a phone writes it: turned, and text that stands for the place it was taken. */
function exif(orientation: number): Buffer {
  const tiff = Buffer.alloc(26);
  tiff.write('II', 0, 'latin1');
  tiff.writeUInt16LE(42, 2);
  tiff.writeUInt32LE(8, 4);
  tiff.writeUInt16LE(1, 8);
  tiff.writeUInt16LE(0x0112, 10);
  tiff.writeUInt16LE(3, 12);
  tiff.writeUInt32LE(1, 14);
  tiff.writeUInt16LE(orientation, 18);
  return segment(0xe1, Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff, Buffer.from('GPS 12.93,77.58', 'latin1')]));
}

describe('The blurred photo a business sees before it pays', () => {
  it('is a small square in the same colours, with every detail gone', () => {
    const blurred = blurPhoto(photo())!;
    const out = decode(blurred, { useTArray: true });
    expect([out.width, out.height]).toEqual([BLURRED_SIZE, BLURRED_SIZE]);
    expect(blurred.length).toBeLessThan(12_000);
    const at = (x: number, y: number) => [0, 1, 2].map((c) => out.data[(y * BLURRED_SIZE + x) * 4 + c]!);
    const [topRed, , topBlue] = at(80, 10);
    const [bottomRed, , bottomBlue] = at(80, 150);
    expect(topRed).toBeGreaterThan(topBlue! + 80);
    expect(bottomBlue).toBeGreaterThan(bottomRed! + 80);
    // The stripes were 60 apart: next to each other nothing differs any more.
    for (let x = 20; x < 140; x += 1) expect(Math.abs(at(x, 20)[1]! - at(x + 1, 20)[1]!)).toBeLessThan(8);
  });

  it('reads the size from the header and refuses what is not a JPEG, is broken or is too big', () => {
    expect(jpegSize(photo(120, 80))).toEqual({ width: 120, height: 80 });
    expect(blurPhoto(Buffer.from('not a picture at all'))).toBeNull();
    expect(blurPhoto(photo(200, 200).subarray(0, 60))).toBeNull();
    const huge = photo(64, 64);
    const sof = huge.indexOf(Buffer.from([0xff, 0xc0]));
    huge.writeUInt16BE(9000, sof + 5);
    huge.writeUInt16BE(9000, sof + 7);
    expect(blurPhoto(huge)).toBeNull();
  });

  it('keeps which way is up and drops the place, the time and the phone', () => {
    const plain = photo(64, 64);
    const taken = Buffer.concat([plain.subarray(0, 2), exif(6), segment(0xfe, Buffer.from('My Phone 9')), plain.subarray(2)]);
    const clean = withoutPhotoDetails(taken);
    expect(clean.includes('GPS')).toBe(false);
    expect(clean.includes('My Phone')).toBe(false);
    expect(jpegSize(clean)).toEqual({ width: 64, height: 64 });
    expect(withoutPhotoDetails(clean).equals(clean)).toBe(true);
    expect(clean.readUInt16BE(clean.indexOf('Exif') + 6 + 18)).toBe(6);
    expect(withoutPhotoDetails(plain).includes('Exif')).toBe(false);
    expect(blurPhoto(clean)).not.toBeNull();
  });
});
