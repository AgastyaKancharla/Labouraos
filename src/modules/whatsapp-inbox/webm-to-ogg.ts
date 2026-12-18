import { randomBytes } from 'node:crypto';

/**
 * Voice notes from the browser (owner, 18 Dec 2026): Chrome's MediaRecorder records
 * `audio/webm;codecs=opus`, which WhatsApp (Meta) refuses; a voice note must be `audio/ogg` with Opus.
 * The sound inside is already Opus, so it is moved from the WebM (Matroska) box into an Ogg box
 * WITHOUT re-encoding (no ffmpeg, no package): the Opus packets are read from the WebM SimpleBlocks
 * (and Blocks), the Opus header from the track's CodecPrivate (OpusHead), and written as Ogg pages
 * (OpusHead page, OpusTags page, audio pages) with the granule positions RFC 7845 asks for.
 *
 * Handles what MediaRecorder writes: a Segment and Clusters of unknown size, SimpleBlocks without
 * lacing, one audio track. Also known sizes, Block groups, Xiph / EBML / fixed lacing and a missing
 * CodecPrivate (the header is then built from the track's channels, rate and CodecDelay).
 */

export class WebmRemuxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WebmRemuxError';
  }
}

// ---- EBML element ids (Matroska / WebM) ----
const ID = {
  EBML: 0x1a45dfa3,
  DocType: 0x4282,
  Segment: 0x18538067,
  SeekHead: 0x114d9b74,
  Info: 0x1549a966,
  TimecodeScale: 0x2ad7b1,
  Tracks: 0x1654ae6b,
  TrackEntry: 0xae,
  TrackNumber: 0xd7,
  TrackType: 0x83,
  CodecID: 0x86,
  CodecPrivate: 0x63a2,
  CodecDelay: 0x56aa,
  Audio: 0xe1,
  SamplingFrequency: 0xb5,
  Channels: 0x9f,
  Cluster: 0x1f43b675,
  Timecode: 0xe7,
  SimpleBlock: 0xa3,
  BlockGroup: 0xa0,
  Block: 0xa1,
  DiscardPadding: 0x75a2,
  Cues: 0x1c53bb6b,
  Tags: 0x1254c367,
  Chapters: 0x1043a770,
  Attachments: 0x1941a469,
  Void: 0xec,
  CRC32: 0xbf,
} as const;

/** Elements whose content is more elements (read into, never skipped). */
const MASTERS = new Set<number>([ID.EBML, ID.Segment, ID.Info, ID.Tracks, ID.TrackEntry, ID.Audio, ID.Cluster, ID.BlockGroup]);

/** What may sit directly inside a master of unknown size (anything else closes it). */
const CHILDREN: Partial<Record<number, ReadonlySet<number>>> = {
  [ID.Segment]: new Set([ID.SeekHead, ID.Info, ID.Tracks, ID.Cluster, ID.Cues, ID.Tags, ID.Chapters, ID.Attachments]),
  // Timecode, SimpleBlock, BlockGroup, Position (A7), PrevSize (AB), SilentTracks (5854), EncryptedBlock (AF).
  [ID.Cluster]: new Set([ID.Timecode, ID.SimpleBlock, ID.BlockGroup, 0xa7, 0xab, 0x5854, 0xaf]),
};
const GLOBAL_CHILDREN = new Set<number>([ID.Void, ID.CRC32]);

const UNKNOWN = -1;

/** An EBML variable-length integer at `pos`: its value (marker bit removed unless `keepMarker`) and length. */
function readVint(buf: Buffer, pos: number, keepMarker: boolean): { value: number; length: number; unknown: boolean } | null {
  if (pos >= buf.length) return null;
  const first = buf[pos]!;
  if (first === 0) throw new WebmRemuxError('Bad EBML number (more than 8 bytes long)');
  let length = 1;
  while (!(first & (0x80 >> (length - 1)))) length += 1;
  if (pos + length > buf.length) return null;
  let value = keepMarker ? first : first & (0xff >> length);
  let allOnes = (first & (0xff >> length)) === 0xff >> length;
  for (let i = 1; i < length; i += 1) {
    const b = buf[pos + i]!;
    // Up to 2^53: plenty for a voice note (sizes of more than 8 PB never occur here).
    value = value * 256 + b;
    if (b !== 0xff) allOnes = false;
  }
  return { value, length, unknown: !keepMarker && allOnes };
}

function readUint(data: Buffer): number {
  let v = 0;
  for (const b of data) v = v * 256 + b;
  return v;
}

function readFloat(data: Buffer): number {
  if (data.length === 4) return data.readFloatBE(0);
  if (data.length === 8) return data.readDoubleBE(0);
  return 0;
}

interface TrackInfo {
  number: number | null;
  type: number | null;
  codecId: string | null;
  codecPrivate: Buffer | null;
  codecDelayNs: number;
  channels: number;
  sampleRate: number;
}

interface RawBlock {
  track: number;
  frames: Buffer[];
  /** Nanoseconds to drop from the end (Matroska DiscardPadding, Block groups only). */
  discardNs: number;
}

/** The Opus packets of the first Opus track and its header, read from a WebM file. */
export interface WebmOpusStream {
  opusHead: Buffer;
  packets: Buffer[];
  /** Samples (48 kHz) to cut from the end, from a DiscardPadding on the last block. */
  endTrimSamples: number;
}

/** Splits a (Simple)Block's payload into its frames. */
function blockFrames(data: Buffer): { track: number; frames: Buffer[] } {
  const track = readVint(data, 0, false);
  if (!track || data.length < track.length + 3) throw new WebmRemuxError('A sound block is cut short');
  let pos = track.length + 2; // the 16-bit relative timecode
  const flags = data[pos]!;
  pos += 1;
  const lacing = (flags >> 1) & 0x03;
  if (lacing === 0) return { track: track.value, frames: [data.subarray(pos)] };
  if (pos >= data.length) throw new WebmRemuxError('A laced block is cut short');
  const count = data[pos]! + 1;
  pos += 1;
  const sizes: number[] = [];
  if (lacing === 1) {
    // Xiph lacing: each size is a run of 255s and a last byte below 255.
    for (let i = 0; i < count - 1; i += 1) {
      let size = 0;
      for (;;) {
        if (pos >= data.length) throw new WebmRemuxError('A laced block is cut short');
        const b = data[pos]!;
        pos += 1;
        size += b;
        if (b !== 0xff) break;
      }
      sizes.push(size);
    }
  } else if (lacing === 3) {
    // EBML lacing: the first size, then signed differences.
    const firstSize = readVint(data, pos, false);
    if (!firstSize) throw new WebmRemuxError('A laced block is cut short');
    pos += firstSize.length;
    sizes.push(firstSize.value);
    for (let i = 1; i < count - 1; i += 1) {
      const diff = readVint(data, pos, false);
      if (!diff) throw new WebmRemuxError('A laced block is cut short');
      pos += diff.length;
      const bias = 2 ** (7 * diff.length - 1) - 1;
      sizes.push(sizes[i - 1]! + (diff.value - bias));
    }
  } else {
    // Fixed lacing: equal sizes.
    const rest = data.length - pos;
    if (rest % count !== 0) throw new WebmRemuxError('A fixed-laced block has uneven frames');
    for (let i = 0; i < count - 1; i += 1) sizes.push(rest / count);
  }
  const frames: Buffer[] = [];
  for (const size of sizes) {
    if (size < 0 || pos + size > data.length) throw new WebmRemuxError('A laced block is cut short');
    frames.push(data.subarray(pos, pos + size));
    pos += size;
  }
  frames.push(data.subarray(pos));
  return { track: track.value, frames };
}

/** True when the file starts like a WebM / Matroska file (EBML header). */
export function looksLikeWebm(buf: Buffer): boolean {
  return buf.length >= 4 && buf.readUInt32BE(0) === ID.EBML;
}

/** Reads the first Opus track of a WebM file. Throws WebmRemuxError when it is not WebM with Opus sound. */
export function readWebmOpus(buf: Buffer): WebmOpusStream {
  if (!looksLikeWebm(buf)) throw new WebmRemuxError('Not a WebM file');
  const stack: Array<{ id: number; end: number }> = [];
  const tracks: TrackInfo[] = [];
  const blocks: RawBlock[] = [];
  let docType: string | null = null;
  let pendingGroup: RawBlock | null = null;
  let pos = 0;

  const closeGroup = () => {
    if (pendingGroup) blocks.push(pendingGroup);
    pendingGroup = null;
  };

  while (pos < buf.length) {
    while (stack.length && stack[stack.length - 1]!.end !== UNKNOWN && pos >= stack[stack.length - 1]!.end) {
      if (stack.pop()!.id === ID.BlockGroup) closeGroup();
    }
    const id = readVint(buf, pos, true);
    if (!id) break;
    const size = readVint(buf, pos + id.length, false);
    if (!size) break; // the recording stopped mid-header: what came before is kept
    const dataStart = pos + id.length + size.length;
    // A master of unknown size ends where an element that cannot be its child starts.
    while (stack.length && stack[stack.length - 1]!.end === UNKNOWN) {
      const top = stack[stack.length - 1]!;
      const allowed = CHILDREN[top.id];
      if (!allowed || allowed.has(id.value) || GLOBAL_CHILDREN.has(id.value)) break;
      if (stack.pop()!.id === ID.BlockGroup) closeGroup();
    }
    const parent = stack.length ? stack[stack.length - 1]!.id : null;

    if (MASTERS.has(id.value)) {
      if (id.value === ID.TrackEntry) tracks.push({ number: null, type: null, codecId: null, codecPrivate: null, codecDelayNs: 0, channels: 1, sampleRate: 48000 });
      if (id.value === ID.BlockGroup) {
        closeGroup();
        pendingGroup = { track: -1, frames: [], discardNs: 0 };
      }
      stack.push({ id: id.value, end: size.unknown ? UNKNOWN : dataStart + size.value });
      pos = dataStart;
      continue;
    }
    if (size.unknown) throw new WebmRemuxError('An element of unknown size that is not a container');
    const end = dataStart + size.value;
    if (end > buf.length) {
      // A cut-off last element (the recorder stopped mid-write): drop it, keep the rest.
      break;
    }
    const data = buf.subarray(dataStart, end);
    const track = tracks.length ? tracks[tracks.length - 1]! : null;

    if (parent === ID.EBML && id.value === ID.DocType) docType = data.toString('latin1').replace(/\0+$/, '');
    else if (parent === ID.TrackEntry && track) {
      if (id.value === ID.TrackNumber) track.number = readUint(data);
      else if (id.value === ID.TrackType) track.type = readUint(data);
      else if (id.value === ID.CodecID) track.codecId = data.toString('latin1').replace(/\0+$/, '');
      else if (id.value === ID.CodecPrivate) track.codecPrivate = Buffer.from(data);
      else if (id.value === ID.CodecDelay) track.codecDelayNs = readUint(data);
    } else if (parent === ID.Audio && track) {
      if (id.value === ID.Channels) track.channels = readUint(data);
      else if (id.value === ID.SamplingFrequency) track.sampleRate = Math.round(readFloat(data)) || 48000;
    } else if (parent === ID.Cluster && id.value === ID.SimpleBlock) {
      const block = blockFrames(data);
      blocks.push({ track: block.track, frames: block.frames, discardNs: 0 });
    } else if (parent === ID.BlockGroup && pendingGroup) {
      if (id.value === ID.Block) {
        const block = blockFrames(data);
        pendingGroup.track = block.track;
        pendingGroup.frames = block.frames;
      } else if (id.value === ID.DiscardPadding) {
        // A signed integer; only a positive padding trims.
        const v = data.length ? data.readIntBE(0, Math.min(data.length, 6)) : 0;
        pendingGroup.discardNs = v > 0 ? v : 0;
      }
    }
    pos = end;
  }
  closeGroup();

  if (docType !== null && docType !== 'webm' && docType !== 'matroska') throw new WebmRemuxError(`Not a WebM file (${docType})`);
  const opus = tracks.find((t) => t.codecId === 'A_OPUS' && (t.type === null || t.type === 2) && t.number !== null);
  if (!opus) throw new WebmRemuxError('No Opus sound in the recording');
  const packets: Buffer[] = [];
  let lastDiscardNs = 0;
  for (const b of blocks) {
    if (b.track !== opus.number) continue;
    for (const f of b.frames) if (f.length > 0) packets.push(Buffer.from(f));
    lastDiscardNs = b.discardNs;
  }
  if (packets.length === 0) throw new WebmRemuxError('The recording has no sound');
  const opusHead = opus.codecPrivate && opus.codecPrivate.length >= 19 && opus.codecPrivate.subarray(0, 8).toString('latin1') === 'OpusHead'
    ? opus.codecPrivate
    : buildOpusHead(opus.channels, Math.round((opus.codecDelayNs * 48000) / 1e9), opus.sampleRate);
  if (opusHead[9]! < 1) throw new WebmRemuxError('The Opus header has no channels');
  return { opusHead, packets, endTrimSamples: Math.round((lastDiscardNs * 48000) / 1e9) };
}

/** A minimal OpusHead (RFC 7845 5.1): version 1, mapping family 0 (mono or stereo). */
export function buildOpusHead(channels: number, preSkip: number, inputSampleRate: number): Buffer {
  if (channels < 1 || channels > 2) throw new WebmRemuxError('Only mono or stereo voice notes can be prepared');
  const head = Buffer.alloc(19);
  head.write('OpusHead', 0, 'latin1');
  head[8] = 1;
  head[9] = channels;
  head.writeUInt16LE(Math.max(0, Math.min(preSkip, 0xffff)), 10);
  head.writeUInt32LE(inputSampleRate >>> 0, 12);
  head.writeInt16LE(0, 16);
  head[18] = 0;
  return head;
}

/** The Opus header's pre-skip (samples at 48 kHz). */
export function preSkipOf(opusHead: Buffer): number {
  return opusHead.length >= 12 ? opusHead.readUInt16LE(10) : 0;
}

/** Samples (48 kHz) one Opus packet carries, from its TOC byte (RFC 6716 3.1). 0 for a malformed packet. */
export function opusPacketSamples(packet: Buffer): number {
  if (packet.length < 1) return 0;
  const toc = packet[0]!;
  const config = toc >> 3;
  let frameSamples: number;
  if (config < 12) frameSamples = [480, 960, 1920, 2880][config % 4]!; // SILK 10, 20, 40, 60 ms
  else if (config < 16) frameSamples = [480, 960][config % 2]!; // Hybrid 10, 20 ms
  else frameSamples = [120, 240, 480, 960][config % 4]!; // CELT 2.5, 5, 10, 20 ms
  const code = toc & 0x03;
  let frames: number;
  if (code === 0) frames = 1;
  else if (code === 1 || code === 2) frames = 2;
  else {
    if (packet.length < 2) return 0;
    frames = packet[1]! & 0x3f;
  }
  return frames * frameSamples;
}

// ---- Ogg pages (RFC 3533) ----

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let r = i << 24;
    for (let j = 0; j < 8; j += 1) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1;
    table[i] = r >>> 0;
  }
  return table;
})();

/** Ogg's CRC-32 (polynomial 0x04C11DB7, not reflected, starting at 0). */
export function oggCrc(data: Buffer): number {
  let crc = 0;
  for (const b of data) crc = ((crc << 8) ^ CRC_TABLE[((crc >>> 24) ^ b) & 0xff]!) >>> 0;
  return crc >>> 0;
}

const HEADER_CONTINUED = 0x01;
const HEADER_BOS = 0x02;
const HEADER_EOS = 0x04;

/** The largest packet one page can hold whole (255 lacing values of 255 bytes, less one). */
const MAX_PACKET_IN_PAGE = 255 * 255 - 1;
/** Pages of audio hold at most about one second, as libopus does. */
const PAGE_SAMPLES = 48000;

function lacingOf(length: number): number[] {
  const out: number[] = [];
  let left = length;
  while (left >= 255) {
    out.push(255);
    left -= 255;
  }
  out.push(left);
  return out;
}

function oggPage(packets: Buffer[], granule: bigint, serial: number, sequence: number, flags: number): Buffer {
  const lacing = packets.flatMap((p) => lacingOf(p.length));
  if (lacing.length > 255) throw new WebmRemuxError('Too many packets on one page');
  const header = Buffer.alloc(27 + lacing.length);
  header.write('OggS', 0, 'latin1');
  header[4] = 0;
  header[5] = flags;
  header.writeBigInt64LE(granule, 6);
  header.writeUInt32LE(serial >>> 0, 14);
  header.writeUInt32LE(sequence >>> 0, 18);
  header.writeUInt32LE(0, 22);
  header[26] = lacing.length;
  lacing.forEach((v, i) => (header[27 + i] = v));
  const page = Buffer.concat([header, ...packets]);
  page.writeUInt32LE(oggCrc(page), 22);
  return page;
}

/** The OpusTags header (RFC 7845 5.2): vendor "Laboura", no comments. */
export function opusTags(vendor = 'Laboura'): Buffer {
  const v = Buffer.from(vendor, 'utf8');
  const out = Buffer.alloc(8 + 4 + v.length + 4);
  out.write('OpusTags', 0, 'latin1');
  out.writeUInt32LE(v.length, 8);
  v.copy(out, 12);
  out.writeUInt32LE(0, 12 + v.length);
  return out;
}

/** Writes an Ogg Opus file from an Opus header and its packets. */
export function writeOggOpus(stream: WebmOpusStream, options: { serial?: number } = {}): Buffer {
  const serial = options.serial ?? randomBytes(4).readUInt32LE(0);
  for (const p of stream.packets) {
    if (p.length > MAX_PACKET_IN_PAGE) throw new WebmRemuxError('A sound packet is too large');
    if (opusPacketSamples(p) === 0) throw new WebmRemuxError('A sound packet is not Opus');
  }
  const pages: Buffer[] = [];
  let sequence = 0;
  pages.push(oggPage([stream.opusHead], 0n, serial, sequence++, HEADER_BOS));
  pages.push(oggPage([opusTags()], 0n, serial, sequence++, 0));

  const total = stream.packets.reduce((sum, p) => sum + opusPacketSamples(p), 0);
  // End trimming: the last page's granule may stop short of the last packet's end (never before the pre-skip).
  const finalGranule = Math.max(total - stream.endTrimSamples, Math.min(total, preSkipOf(stream.opusHead)));
  let granule = 0;
  let page: Buffer[] = [];
  let segments = 0;
  let pageSamples = 0;
  stream.packets.forEach((packet, i) => {
    const need = lacingOf(packet.length).length;
    if (page.length && (segments + need > 255 || pageSamples >= PAGE_SAMPLES)) {
      pages.push(oggPage(page, BigInt(granule), serial, sequence++, 0));
      page = [];
      segments = 0;
      pageSamples = 0;
    }
    const samples = opusPacketSamples(packet);
    page.push(packet);
    segments += need;
    pageSamples += samples;
    granule += samples;
    if (i === stream.packets.length - 1) pages.push(oggPage(page, BigInt(finalGranule), serial, sequence++, HEADER_EOS));
  });
  return Buffer.concat(pages);
}

/** WebM with Opus sound (Chrome's voice note) to Ogg Opus (what WhatsApp takes), without re-encoding. */
export function webmOpusToOgg(webm: Buffer, options: { serial?: number } = {}): Buffer {
  return writeOggOpus(readWebmOpus(webm), options);
}

/** The flags above, for tests that read pages back. */
export const OGG_FLAGS = { continued: HEADER_CONTINUED, bos: HEADER_BOS, eos: HEADER_EOS } as const;
