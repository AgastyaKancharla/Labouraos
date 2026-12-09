import { Writable } from 'stream';
import { deflateRawSync } from 'zlib';

/**
 * A small streaming ZIP writer for the CA pack (no outside library): every file is written to the
 * destination the moment it is added, so only one file is ever held in memory. Files are small
 * (one invoice PDF, one CSV), so each is compressed whole. ZIP64 is not needed: the pack caps
 * the number of files and each file is far below 4 GB.
 */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i += 1) crc = CRC_TABLE[(crc ^ data[i]!) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** MS-DOS date and time of a moment (the ZIP format's own clock, local to the writer: UTC here). */
function dosDateTime(at: Date): { date: number; time: number } {
  const year = Math.max(1980, at.getUTCFullYear());
  return {
    date: ((year - 1980) << 9) | ((at.getUTCMonth() + 1) << 5) | at.getUTCDate(),
    time: (at.getUTCHours() << 11) | (at.getUTCMinutes() << 5) | (at.getUTCSeconds() >> 1),
  };
}

/** A file name safe inside a ZIP: no folders, no control characters, no leading dots. */
export function safeZipName(name: string): string {
  const cleaned = Array.from(name, (ch) => (ch.charCodeAt(0) < 32 || '\\/:*?"<>|'.includes(ch) ? '-' : ch)).join('').replace(/^\.+/, '').trim();
  return (cleaned || 'file').slice(0, 120);
}

interface CentralEntry {
  name: Buffer;
  crc: number;
  compressedSize: number;
  size: number;
  method: number;
  offset: number;
  date: number;
  time: number;
}

export const ZIP_MAX_FILES = 60000;

export class ZipStreamWriter {
  private readonly entries: CentralEntry[] = [];
  private offset = 0;
  private finished = false;
  private readonly names = new Set<string>();

  constructor(
    private readonly out: Writable,
    private readonly now: Date = new Date(),
  ) {}

  get fileCount(): number {
    return this.entries.length;
  }

  /** A name not used yet in this ZIP: a second "A.pdf" becomes "A (2).pdf". */
  uniqueName(wanted: string): string {
    const base = safeZipName(wanted);
    if (!this.names.has(base.toLowerCase())) return base;
    const dot = base.lastIndexOf('.');
    const stem = dot > 0 ? base.slice(0, dot) : base;
    const ext = dot > 0 ? base.slice(dot) : '';
    for (let n = 2; ; n += 1) {
      const next = `${stem} (${n})${ext}`;
      if (!this.names.has(next.toLowerCase())) return next;
    }
  }

  /** Writes one file; resolves when the destination has taken it (so the caller never runs ahead of a slow download). */
  async addFile(wantedName: string, data: Buffer): Promise<string> {
    if (this.finished) throw new Error('The ZIP is already finished');
    if (this.entries.length >= ZIP_MAX_FILES) throw new Error('Too many files for one ZIP');
    const fileName = this.uniqueName(wantedName);
    this.names.add(fileName.toLowerCase());
    const name = Buffer.from(fileName, 'utf8');
    const crc = crc32(data);
    const deflated = data.length > 64 ? deflateRawSync(data) : data;
    const method = deflated === data ? 0 : 8;
    const { date, time } = dosDateTime(this.now);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(20, 4); // version needed
    header.writeUInt16LE(0x0800, 6); // UTF-8 names
    header.writeUInt16LE(method, 8);
    header.writeUInt16LE(time, 10);
    header.writeUInt16LE(date, 12);
    header.writeUInt32LE(crc, 14);
    header.writeUInt32LE(deflated.length, 18);
    header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(name.length, 26);
    header.writeUInt16LE(0, 28);
    this.entries.push({ name, crc, compressedSize: deflated.length, size: data.length, method, offset: this.offset, date, time });
    await this.write(Buffer.concat([header, name, deflated]));
    return fileName;
  }

  /** Writes the directory at the end and closes the destination. */
  async finish(): Promise<void> {
    if (this.finished) return;
    this.finished = true;
    const parts: Buffer[] = [];
    let size = 0;
    for (const e of this.entries) {
      const central = Buffer.alloc(46);
      central.writeUInt32LE(0x02014b50, 0);
      central.writeUInt16LE(20, 4); // made by
      central.writeUInt16LE(20, 6); // version needed
      central.writeUInt16LE(0x0800, 8);
      central.writeUInt16LE(e.method, 10);
      central.writeUInt16LE(e.time, 12);
      central.writeUInt16LE(e.date, 14);
      central.writeUInt32LE(e.crc, 16);
      central.writeUInt32LE(e.compressedSize, 20);
      central.writeUInt32LE(e.size, 24);
      central.writeUInt16LE(e.name.length, 28);
      central.writeUInt32LE(e.offset, 42);
      parts.push(central, e.name);
      size += central.length + e.name.length;
    }
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(this.entries.length, 8);
    end.writeUInt16LE(this.entries.length, 10);
    end.writeUInt32LE(size, 12);
    end.writeUInt32LE(this.offset, 16);
    parts.push(end);
    await this.write(Buffer.concat(parts), true);
    await new Promise<void>((resolve) => this.out.end(resolve));
  }

  private write(chunk: Buffer, directory = false): Promise<void> {
    if (!directory) this.offset += chunk.length;
    return new Promise<void>((resolve, reject) => {
      if (this.out.destroyed) return reject(new Error('The download was closed'));
      this.out.write(chunk, (error) => (error ? reject(error) : resolve()));
    });
  }
}
