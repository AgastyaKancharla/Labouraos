import {
  OGG_FLAGS,
  WebmRemuxError,
  buildOpusHead,
  looksLikeWebm,
  oggCrc,
  opusPacketSamples,
  readWebmOpus,
  webmOpusToOgg,
} from './webm-to-ogg';
import { OPUS_HEAD, chromeLikeWebm, ebmlHeader, el, elUnknown, packet, simpleBlock, sizeBytes, trackEntry, uint } from '../../test-support/webm-opus-fixture';

/**
 * Voice notes (owner, 18 Dec 2026): Chrome's WebM/Opus recording moved into Ogg/Opus without re-encoding.
 * The WebM files are built here byte by byte, like MediaRecorder writes them (unknown sizes, SimpleBlocks),
 * and the Ogg result is read back page by page with its own CRC check.
 */

// ---------------------------------------------------------------- Ogg reader (independent of the code under test)

function crcBitwise(data: Buffer): number {
  let crc = 0;
  for (const byte of data) {
    crc ^= byte << 24;
    for (let k = 0; k < 8; k += 1) crc = crc & 0x80000000 ? ((crc << 1) ^ 0x04c11db7) >>> 0 : (crc << 1) >>> 0;
  }
  return crc >>> 0;
}

interface Page {
  flags: number;
  granule: bigint;
  serial: number;
  sequence: number;
  lacing: number[];
  packets: Buffer[];
}

function readOgg(buf: Buffer): Page[] {
  const pages: Page[] = [];
  let pos = 0;
  while (pos < buf.length) {
    expect(buf.subarray(pos, pos + 4).toString('latin1')).toBe('OggS');
    expect(buf[pos + 4]).toBe(0);
    const count = buf[pos + 26]!;
    const lacing = [...buf.subarray(pos + 27, pos + 27 + count)];
    const dataLen = lacing.reduce((a, b) => a + b, 0);
    const pageLen = 27 + count + dataLen;
    const page = Buffer.from(buf.subarray(pos, pos + pageLen));
    const stored = page.readUInt32LE(22);
    page.writeUInt32LE(0, 22);
    expect(crcBitwise(page)).toBe(stored);
    const packets: Buffer[] = [];
    let at = pos + 27 + count;
    let current: Buffer[] = [];
    for (const v of lacing) {
      current.push(buf.subarray(at, at + v));
      at += v;
      if (v < 255) {
        packets.push(Buffer.concat(current));
        current = [];
      }
    }
    expect(current).toEqual([]); // no packet continues on the next page
    pages.push({ flags: buf[pos + 5]!, granule: buf.readBigInt64LE(pos + 6), serial: buf.readUInt32LE(pos + 14), sequence: buf.readUInt32LE(pos + 18), lacing, packets });
    pos += pageLen;
  }
  return pages;
}

// ---------------------------------------------------------------- tests

describe('WebM/Opus to Ogg/Opus remux (voice notes, 18 Dec 2026)', () => {
  it('turns a Chrome-like recording (unknown sizes, SimpleBlocks) into a valid Ogg Opus file with the same packets', () => {
    const packets = Array.from({ length: 10 }, (_, i) => packet(i, 30 + i));
    const webm = chromeLikeWebm(packets);
    expect(looksLikeWebm(webm)).toBe(true);
    const ogg = webmOpusToOgg(webm, { serial: 0x1234abcd });
    const pages = readOgg(ogg);

    expect(pages[0]!.flags).toBe(OGG_FLAGS.bos);
    expect(pages[0]!.granule).toBe(0n);
    expect(pages[0]!.packets).toEqual([OPUS_HEAD]);
    expect(pages[1]!.flags).toBe(0);
    expect(pages[1]!.granule).toBe(0n);
    expect(pages[1]!.packets).toHaveLength(1);
    const tags = pages[1]!.packets[0]!;
    expect(tags.subarray(0, 8).toString('latin1')).toBe('OpusTags');
    const vendorLength = tags.readUInt32LE(8);
    expect(tags.subarray(12, 12 + vendorLength).toString('utf8')).toBe('Laboura');
    expect(tags.readUInt32LE(12 + vendorLength)).toBe(0);

    const audio = pages.slice(2);
    expect(audio.flatMap((p) => p.packets)).toEqual(packets);
    expect(audio[audio.length - 1]!.flags & OGG_FLAGS.eos).toBe(OGG_FLAGS.eos);
    expect(audio[audio.length - 1]!.granule).toBe(BigInt(10 * 960));
    expect(pages.every((p) => p.serial === 0x1234abcd)).toBe(true);
    expect(pages.map((p) => p.sequence)).toEqual(pages.map((_, i) => i));
    expect(pages.filter((p) => p.flags & OGG_FLAGS.bos)).toHaveLength(1);
    expect(pages.filter((p) => p.flags & OGG_FLAGS.eos)).toHaveLength(1);
  });

  it('splits a long note into pages of about one second with the running sample count as granule', () => {
    // 2 minutes of 20 ms packets, the longest voice note the screen records.
    const packets = Array.from({ length: 6000 }, (_, i) => packet(i, 60));
    const pages = readOgg(webmOpusToOgg(chromeLikeWebm(packets, 50)));
    const audio = pages.slice(2);
    let samples = 0;
    for (const p of audio) {
      expect(p.lacing.length).toBeLessThanOrEqual(255);
      samples += p.packets.length * 960;
      expect(p.granule).toBe(BigInt(samples));
      expect(p.packets.length * 960).toBeLessThanOrEqual(48000);
    }
    expect(samples).toBe(6000 * 960);
    expect(audio.length).toBe(120);
  });

  it('a packet of exactly 255 bytes ends with a 0 lacing value; a big one spans several lacing values', () => {
    const packets = [packet(1, 255), packet(2, 600), packet(3, 1)];
    const pages = readOgg(webmOpusToOgg(chromeLikeWebm(packets)));
    expect(pages[2]!.lacing).toEqual([255, 0, 255, 255, 90, 1]);
    expect(pages[2]!.packets).toEqual(packets);
  });

  it('reads known sizes, Block groups and DiscardPadding (the last page granule is trimmed)', () => {
    const packets = [packet(1), packet(2), packet(3)];
    const blockGroup = (p: Buffer, discardNs?: number) => {
      const head = Buffer.alloc(3);
      head[2] = 0;
      return el(0xa0, el(0xa1, sizeBytes(1), head, p), ...(discardNs ? [el(0x75a2, Buffer.from([0x00, 0x5b, 0x8d, 0x80]))] : []));
    };
    const webm = Buffer.concat([
      ebmlHeader('webm'),
      el(
        0x18538067,
        el(0x114d9b74, el(0x4dbb, uint(0x53ab, 0x1549a966), uint(0x53ac, 100))), // SeekHead (skipped)
        el(0x1549a966, uint(0x2ad7b1, 1_000_000)),
        el(0x1654ae6b, trackEntry()),
        el(0x1f43b675, uint(0xe7, 0), simpleBlock(packets[0]!), blockGroup(packets[1]!)),
        el(0x1f43b675, uint(0xe7, 40), blockGroup(packets[2]!, 6_000_000)), // 6 ms = 288 samples
        el(0x1c53bb6b, el(0xbb, uint(0xb3, 0))), // Cues
      ),
    ]);
    const stream = readWebmOpus(webm);
    expect(stream.packets).toEqual(packets);
    expect(stream.endTrimSamples).toBe(288);
    const pages = readOgg(webmOpusToOgg(webm));
    expect(pages[pages.length - 1]!.granule).toBe(BigInt(3 * 960 - 288));
  });

  it('reads Xiph, EBML and fixed lacing', () => {
    const a = packet(1, 300);
    const b = packet(2, 20);
    const c = packet(3, 45);
    // Xiph: 3 frames, sizes of the first two (300 = 255 + 45, then 20).
    const xiph = simpleBlock(Buffer.concat([a, b, c]), 0, 1, 0x02, Buffer.from([2, 255, 45, 20]));
    // EBML: first size 300 as a 2-byte vint, then 20 - 300 = -280 as a signed 2-byte vint (bias 8191).
    const diff = -280 + 8191;
    const ebml = simpleBlock(Buffer.concat([a, b, c]), 0, 1, 0x06, Buffer.from([2, 0x40 | (300 >> 8), 300 & 0xff, 0x40 | (diff >> 8), diff & 0xff]));
    const d = packet(4, 32);
    const e = packet(5, 32);
    const fixed = simpleBlock(Buffer.concat([d, e]), 0, 1, 0x04, Buffer.from([1]));
    const webm = Buffer.concat([ebmlHeader(), elUnknown(0x18538067, el(0x1654ae6b, trackEntry()), elUnknown(0x1f43b675, uint(0xe7, 0), xiph, ebml, fixed))]);
    expect(readWebmOpus(webm).packets).toEqual([a, b, c, a, b, c, d, e]);
  });

  it('builds the Opus header from the track when CodecPrivate is missing (pre-skip from CodecDelay)', () => {
    const webm = Buffer.concat([
      ebmlHeader(),
      elUnknown(0x18538067, el(0x1654ae6b, trackEntry({ head: null, channels: 2, codecDelayNs: 6_500_000 })), elUnknown(0x1f43b675, uint(0xe7, 0), simpleBlock(packet(1)))),
    ]);
    const head = readWebmOpus(webm).opusHead;
    expect(head).toEqual(buildOpusHead(2, 312, 48000));
    expect(head.subarray(0, 8).toString('latin1')).toBe('OpusHead');
    expect(head[9]).toBe(2);
    expect(head.readUInt16LE(10)).toBe(312);
  });

  it('takes only the Opus track when there is also a video track', () => {
    const webm = Buffer.concat([
      ebmlHeader(),
      elUnknown(
        0x18538067,
        el(0x1654ae6b, trackEntry({ number: 1, codec: 'V_VP8', head: null, type: 1 }), trackEntry({ number: 2 })),
        elUnknown(0x1f43b675, uint(0xe7, 0), simpleBlock(Buffer.from([1, 2, 3]), 0, 1), simpleBlock(packet(7), 0, 2), simpleBlock(Buffer.from([4, 5]), 10, 1), simpleBlock(packet(8), 20, 2)),
      ),
    ]);
    expect(readWebmOpus(webm).packets).toEqual([packet(7), packet(8)]);
  });

  it('keeps what came before a block the recorder cut off', () => {
    const full = chromeLikeWebm([packet(1), packet(2), packet(3)]);
    const cut = full.subarray(0, full.length - 10);
    expect(readWebmOpus(cut).packets).toEqual([packet(1), packet(2)]);
  });

  it('refuses what is not WebM with Opus sound, in plain words', () => {
    expect(() => webmOpusToOgg(Buffer.from('OggS\0\x02 this is ogg already'))).toThrow(new WebmRemuxError('Not a WebM file'));
    expect(() => webmOpusToOgg(Buffer.concat([ebmlHeader('mkv-ish'), elUnknown(0x18538067, el(0x1654ae6b, trackEntry()))]))).toThrow(WebmRemuxError);
    const vorbis = Buffer.concat([ebmlHeader(), elUnknown(0x18538067, el(0x1654ae6b, trackEntry({ codec: 'A_VORBIS' })), elUnknown(0x1f43b675, uint(0xe7, 0), simpleBlock(packet(1))))]);
    expect(() => webmOpusToOgg(vorbis)).toThrow('No Opus sound in the recording');
    const empty = Buffer.concat([ebmlHeader(), elUnknown(0x18538067, el(0x1654ae6b, trackEntry()), elUnknown(0x1f43b675, uint(0xe7, 0)))]);
    expect(() => webmOpusToOgg(empty)).toThrow('The recording has no sound');
    const notOpus = chromeLikeWebm([Buffer.from([0x03])]); // code 3 without the frame count byte
    expect(() => webmOpusToOgg(notOpus)).toThrow('A sound packet is not Opus');
    expect(() => buildOpusHead(6, 312, 48000)).toThrow(WebmRemuxError);
    expect(looksLikeWebm(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe(false);
  });

  it('reads the samples of an Opus packet from its TOC byte (RFC 6716)', () => {
    expect(opusPacketSamples(Buffer.from([0x48]))).toBe(960); // SILK 20 ms, 1 frame
    expect(opusPacketSamples(Buffer.from([0x58]))).toBe(2880); // SILK 60 ms (config 11)
    expect(opusPacketSamples(Buffer.from([0x60]))).toBe(480); // Hybrid 10 ms (config 12)
    expect(opusPacketSamples(Buffer.from([0x80]))).toBe(120); // CELT 2.5 ms (config 16)
    expect(opusPacketSamples(Buffer.from([0xf8]))).toBe(960); // CELT 20 ms (config 31)
    expect(opusPacketSamples(Buffer.from([0xf9]))).toBe(1920); // two frames
    expect(opusPacketSamples(Buffer.from([0xfa]))).toBe(1920); // two frames of different sizes
    expect(opusPacketSamples(Buffer.from([0xfb, 0x03]))).toBe(2880); // code 3, three frames
    expect(opusPacketSamples(Buffer.from([0xfb]))).toBe(0);
    expect(opusPacketSamples(Buffer.alloc(0))).toBe(0);
  });

  it('uses the Ogg CRC (check value of "123456789")', () => {
    expect(oggCrc(Buffer.from('123456789'))).toBe(0x89a1897f);
    expect(oggCrc(Buffer.from('123456789'))).toBe(crcBitwise(Buffer.from('123456789')));
  });
});
