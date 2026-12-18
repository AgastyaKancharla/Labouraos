/**
 * WebM files built byte by byte, like Chrome's MediaRecorder writes a voice note (owner, 18 Dec 2026):
 * an EBML header, a Segment and Clusters of unknown size, an Opus track with its OpusHead and SimpleBlocks.
 * For the remux unit tests (webm-to-ogg.spec.ts) and the media send e2e.
 */

export function idBytes(id: number): Buffer {
  const bytes: number[] = [];
  let v = id;
  while (v > 0) {
    bytes.unshift(v & 0xff);
    v = Math.floor(v / 256);
  }
  return Buffer.from(bytes);
}

export function sizeBytes(n: number): Buffer {
  for (let len = 1; len <= 8; len += 1) {
    if (n < 2 ** (7 * len) - 1) {
      const out = Buffer.alloc(len);
      let v = n;
      for (let i = len - 1; i >= 0; i -= 1) {
        out[i] = v & 0xff;
        v = Math.floor(v / 256);
      }
      out[0]! |= 0x80 >> (len - 1);
      return out;
    }
  }
  throw new Error('too big');
}

export const UNKNOWN_SIZE = Buffer.from([0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]);

export const el = (id: number, ...payload: Buffer[]) => {
  const body = Buffer.concat(payload);
  return Buffer.concat([idBytes(id), sizeBytes(body.length), body]);
};
export const elUnknown = (id: number, ...children: Buffer[]) => Buffer.concat([idBytes(id), UNKNOWN_SIZE, ...children]);
export const uint = (id: number, v: number) => {
  const bytes: number[] = [];
  let x = v;
  do {
    bytes.unshift(x & 0xff);
    x = Math.floor(x / 256);
  } while (x > 0);
  return el(id, Buffer.from(bytes));
};
export const str = (id: number, s: string) => el(id, Buffer.from(s, 'latin1'));
export const float = (id: number, v: number) => {
  const b = Buffer.alloc(4);
  b.writeFloatBE(v, 0);
  return el(id, b);
};

export const OPUS_HEAD = Buffer.from([...Buffer.from('OpusHead', 'latin1'), 1, 1, 0x38, 0x01, 0x80, 0xbb, 0, 0, 0, 0, 0]); // mono, pre-skip 312, 48 kHz

export function ebmlHeader(docType = 'webm') {
  return el(0x1a45dfa3, uint(0x4286, 1), uint(0x42f7, 1), uint(0x42f2, 4), uint(0x42f3, 8), str(0x4282, docType), uint(0x4287, 4), uint(0x4285, 2));
}

export function trackEntry(opts: { number?: number; codec?: string; head?: Buffer | null; channels?: number; codecDelayNs?: number; type?: number } = {}) {
  return el(
    0xae,
    uint(0xd7, opts.number ?? 1),
    uint(0x73c5, 12345), // TrackUID
    uint(0x83, opts.type ?? 2),
    str(0x86, opts.codec ?? 'A_OPUS'),
    ...(opts.head === null ? [] : [el(0x63a2, opts.head ?? OPUS_HEAD)]),
    ...(opts.codecDelayNs !== undefined ? [uint(0x56aa, opts.codecDelayNs)] : []),
    el(0xe1, float(0xb5, 48000), uint(0x9f, opts.channels ?? 1)),
  );
}

/** A SimpleBlock (track 1 unless given): 16-bit relative time, keyframe flag, the frame. */
export function simpleBlock(frame: Buffer, rel = 0, track = 1, lacingFlags = 0, lacing: Buffer = Buffer.alloc(0)) {
  const head = Buffer.alloc(3);
  head.writeInt16BE(rel, 0);
  head[2] = 0x80 | lacingFlags;
  return el(0xa3, sizeBytes(track), head, lacing, frame);
}

/** A made-up Opus packet: TOC 0x48 (SILK, 20 ms, one frame = 960 samples) and some bytes. */
export function packet(i: number, length = 40, toc = 0x48): Buffer {
  const out = Buffer.alloc(length);
  out[0] = toc;
  for (let j = 1; j < length; j += 1) out[j] = (i * 31 + j * 7) & 0xff;
  return out;
}

/** Like Chrome's MediaRecorder: Segment and Clusters of unknown size, a Void, SimpleBlocks, no Cues. */
export function chromeLikeWebm(packets: Buffer[], perCluster = 3) {
  const clusters: Buffer[] = [];
  for (let i = 0; i < packets.length; i += perCluster) {
    const group = packets.slice(i, i + perCluster);
    clusters.push(elUnknown(0x1f43b675, uint(0xe7, i * 20), ...group.map((p, j) => simpleBlock(p, j * 20))));
  }
  return Buffer.concat([
    ebmlHeader(),
    elUnknown(
      0x18538067,
      el(0x1549a966, uint(0x2ad7b1, 1_000_000), str(0x4d80, 'Chrome'), str(0x5741, 'Chrome')),
      el(0xec, Buffer.alloc(5)), // Void
      el(0x1654ae6b, trackEntry()),
      ...clusters,
    ),
  ]);
}

