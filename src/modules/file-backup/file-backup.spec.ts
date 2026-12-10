import { FileBackupService, MAX_COPIES_PER_RUN, backupBuckets, storesFromEnv } from './file-backup.service';
import { ObjectStore, StoredObject, SupabaseObjectStore } from './object-store';

class FakeStore implements ObjectStore {
  buckets = new Map<string, Map<string, Buffer>>();
  failGet = new Set<string>();
  failList = new Set<string>();
  removed: string[] = [];

  seed(bucket: string, files: Record<string, string>) {
    const map = this.buckets.get(bucket) ?? new Map<string, Buffer>();
    for (const [path, text] of Object.entries(files)) map.set(path, Buffer.from(text));
    this.buckets.set(bucket, map);
  }
  names(bucket: string): string[] {
    return [...(this.buckets.get(bucket)?.keys() ?? [])].sort();
  }
  async listAll(bucket: string): Promise<StoredObject[]> {
    if (this.failList.has(bucket)) throw new Error('list failed');
    return [...(this.buckets.get(bucket)?.entries() ?? [])].map(([path, body]) => ({ path, size: body.length }));
  }
  async ensureBucket(bucket: string) {
    if (!this.buckets.has(bucket)) this.buckets.set(bucket, new Map());
  }
  async get(bucket: string, path: string) {
    if (this.failGet.has(path)) throw new Error('read failed');
    const body = this.buckets.get(bucket)?.get(path);
    if (!body) throw new Error('missing');
    return { body, contentType: 'image/jpeg' };
  }
  async put(bucket: string, path: string, body: Buffer) {
    this.buckets.get(bucket)!.set(path, Buffer.from(body));
  }
  async remove(bucket: string, paths: string[]) {
    for (const p of paths) this.buckets.get(bucket)?.delete(p);
    this.removed.push(...paths);
  }
}

const setup = () => {
  const source = new FakeStore();
  const target = new FakeStore();
  return { source, target, service: new FileBackupService({ source, target }) };
};

describe('File backup', () => {
  it('does nothing, and says so, when no backup place is set', async () => {
    const service = new FileBackupService(null);
    const before = { ...process.env };
    delete process.env.BACKUP_SUPABASE_URL;
    try {
      expect(service.configured()).toBe(false);
      await expect(service.run()).resolves.toMatchObject({ configured: 0, copied: 0 });
    } finally {
      process.env = before;
    }
  });

  it('copies new and changed files, leaves unchanged ones, and removes what was deleted at the source', async () => {
    const { source, target, service } = setup();
    source.seed('candidate-photos', { 'a/1.jpg': 'one', 'a/2.jpg': 'two-new', 'b/3.jpg': 'three' });
    target.seed('candidate-photos', { 'a/1.jpg': 'one', 'a/2.jpg': 'two', 'old.jpg': 'deleted-at-source' });
    source.seed('recordings', { 'calls/x.audio': 'audio' });
    const result = await service.run();
    expect(result).toMatchObject({ configured: 1, copied: 3, deleted: 1, failed: 0, pending: 0 });
    expect(target.names('candidate-photos')).toEqual(['a/1.jpg', 'a/2.jpg', 'b/3.jpg']);
    expect((await target.get('candidate-photos', 'a/2.jpg')).body.toString()).toBe('two-new');
    expect(target.names('recordings')).toEqual(['calls/x.audio']);
    // Run again: nothing to do.
    expect(await service.run()).toMatchObject({ copied: 0, deleted: 0, failed: 0 });
  });

  it('a bucket with nothing in it, here or in the copy, is skipped', async () => {
    const { target, service } = setup();
    const result = await service.run();
    expect(result).toMatchObject({ configured: 1, copied: 0, deleted: 0, failed: 0 });
    expect(target.buckets.size).toBe(0);
  });

  it('a file that cannot be read is counted and the run still copies the rest, then reports a failure', async () => {
    const { source, target, service } = setup();
    source.seed('agreements', { 'ok.pdf': 'fine', 'bad.pdf': 'broken' });
    source.failGet.add('bad.pdf');
    await expect(service.run()).rejects.toThrow(/1 files could not be copied/);
    expect(target.names('agreements')).toEqual(['ok.pdf']);
  });

  it('a list that fails for one bucket never removes anything from its copy', async () => {
    const { source, target, service } = setup();
    target.seed('business-photos', { 'keep.jpg': 'x' });
    source.failList.add('business-photos');
    await expect(service.run()).rejects.toThrow();
    expect(target.names('business-photos')).toEqual(['keep.jpg']);
    expect(target.removed).toEqual([]);
  });

  it('holds back a mass removal (an empty or short source list must not empty the copy)', async () => {
    const { source, target, service } = setup();
    const files: Record<string, string> = {};
    for (let i = 0; i < 100; i++) files[`f${i}.jpg`] = `body${i}`;
    target.seed('recordings', files);
    source.seed('recordings', { 'f0.jpg': 'body0' });
    const result = await service.run();
    expect(result.deleteSkipped).toBe(99);
    expect(result.deleted).toBe(0);
    expect(target.names('recordings')).toHaveLength(100);
    // Everything deleted at the source and the copy is small: allowed up to 20.
    const small = setup();
    small.target.seed('recordings', { a: '1', b: '2' });
    expect((await small.service.run()).deleted).toBe(2);
  });

  it('stops after the copy limit and reports what is waiting for the next night', async () => {
    const { source, target, service } = setup();
    const files: Record<string, string> = {};
    for (let i = 0; i < MAX_COPIES_PER_RUN + 25; i++) files[`f${String(i).padStart(4, '0')}.jpg`] = `b${i}`;
    source.seed('recordings', files);
    const first = await service.run();
    expect(first.copied).toBe(MAX_COPIES_PER_RUN);
    expect(first.pending).toBe(25);
    const second = await service.run();
    expect(second.copied).toBe(25);
    expect(target.names('recordings')).toHaveLength(MAX_COPIES_PER_RUN + 25);
  });

  it('stops starting copies when the time is up', async () => {
    const { source, service } = setup();
    source.seed('recordings', { a: '1', b: '2' });
    let now = 0;
    const result = await service.run(() => (now += 9 * 60 * 1000));
    expect(result.copied).toBe(0);
    expect(result.pending).toBe(2);
  });

  it('uses the same bucket names as the uploads, with a staff documents bucket', () => {
    expect(backupBuckets({})).toEqual(['candidate-photos', 'business-photos', 'agreements', 'recordings', 'staff-documents']);
    expect(backupBuckets({ RECORDINGS_BUCKET: 'calls-2' } as NodeJS.ProcessEnv)).toContain('calls-2');
  });

  it('is configured only with both projects set and different', () => {
    const env = { SUPABASE_URL: 'https://a.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k1', BACKUP_SUPABASE_URL: 'https://b.supabase.co', BACKUP_SUPABASE_SERVICE_ROLE_KEY: 'k2' } as NodeJS.ProcessEnv;
    expect(storesFromEnv(env)).not.toBeNull();
    expect(storesFromEnv({ ...env, BACKUP_SUPABASE_URL: '' })).toBeNull();
    expect(storesFromEnv({ ...env, BACKUP_SUPABASE_URL: 'https://a.supabase.co/' })).toBeNull();
  });
});

describe('SupabaseObjectStore', () => {
  const json = (body: unknown, status = 200) => ({ ok: status < 300, status, json: async () => body, arrayBuffer: async () => new ArrayBuffer(0), headers: new Headers() }) as unknown as Response;

  it('walks folders and pages when listing', async () => {
    const calls: Array<{ prefix: string; offset: number }> = [];
    const page = (n: number, start: number) => Array.from({ length: n }, (_, i) => ({ name: `f${start + i}.jpg`, id: `id${start + i}`, metadata: { size: 3 } }));
    const http = (async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as { prefix: string; offset: number };
      calls.push({ prefix: body.prefix, offset: body.offset });
      if (body.prefix === '') return json([{ name: 'a', id: null }, ...(body.offset === 0 ? [] : [])]);
      if (body.offset === 0) return json(page(100, 0));
      return json(page(5, 100));
    }) as unknown as typeof fetch;
    const store = new SupabaseObjectStore('https://x.supabase.co/', 'key', http);
    const all = await store.listAll('recordings');
    expect(all).toHaveLength(105);
    expect(all[0]).toEqual({ path: 'a/f0.jpg', size: 3 });
    expect(calls.map((c) => `${c.prefix}:${c.offset}`)).toEqual([':0', 'a:0', 'a:100']);
  });

  it('a bucket that is not there lists as nothing; another error is raised', async () => {
    const missing = new SupabaseObjectStore('https://x.supabase.co', 'key', (async () => json({ message: 'Bucket not found' }, 404)) as unknown as typeof fetch);
    await expect(missing.listAll('staff-documents')).resolves.toEqual([]);
    const broken = new SupabaseObjectStore('https://x.supabase.co', 'key', (async () => json({}, 500)) as unknown as typeof fetch);
    await expect(broken.listAll('recordings')).rejects.toThrow(/status 500/);
  });
});
