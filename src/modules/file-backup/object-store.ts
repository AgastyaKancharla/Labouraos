/** One stored file, as listed. */
export interface StoredObject {
  path: string;
  size: number;
}

/** What the backup copy needs from a file store (a Supabase Storage project; tests use a fake). */
export interface ObjectStore {
  /** Every file in the bucket, folders walked. A bucket that does not exist lists as nothing. */
  listAll(bucket: string): Promise<StoredObject[]>;
  ensureBucket(bucket: string): Promise<void>;
  get(bucket: string, path: string): Promise<{ body: Buffer; contentType: string }>;
  put(bucket: string, path: string, body: Buffer, contentType: string): Promise<void>;
  remove(bucket: string, paths: string[]): Promise<void>;
}

const PAGE = 100;

interface ListedEntry {
  name: string;
  id: string | null;
  metadata?: { size?: number; mimetype?: string } | null;
}

/** Supabase Storage over its REST API. The service role key stays on the server. */
export class SupabaseObjectStore implements ObjectStore {
  private readonly baseUrl: string;

  constructor(
    url: string,
    private readonly serviceKey: string,
    private readonly http: typeof fetch = fetch,
  ) {
    this.baseUrl = url.replace(/\/$/, '');
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    return { Authorization: `Bearer ${this.serviceKey}`, apikey: this.serviceKey, ...extra };
  }

  private objectUrl(bucket: string, path: string): string {
    return `${this.baseUrl}/storage/v1/object/${bucket}/${path.split('/').map(encodeURIComponent).join('/')}`;
  }

  async listAll(bucket: string): Promise<StoredObject[]> {
    const out: StoredObject[] = [];
    const walk = async (prefix: string): Promise<boolean> => {
      for (let offset = 0; ; offset += PAGE) {
        const response = await this.http(`${this.baseUrl}/storage/v1/object/list/${bucket}`, {
          method: 'POST',
          headers: this.headers({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ prefix, limit: PAGE, offset, sortBy: { column: 'name', order: 'asc' } }),
        });
        if (response.status === 404 || response.status === 400) {
          // "Bucket not found": nothing stored there yet.
          if (prefix === '' && offset === 0) return false;
        }
        if (!response.ok) throw new Error(`Listing ${bucket} failed with status ${response.status}`);
        const entries = (await response.json()) as ListedEntry[];
        for (const entry of entries) {
          const full = prefix ? `${prefix}/${entry.name}` : entry.name;
          if (entry.id === null) await walk(full);
          else out.push({ path: full, size: Number(entry.metadata?.size ?? 0) });
        }
        if (entries.length < PAGE) return true;
      }
    };
    await walk('');
    return out;
  }

  async ensureBucket(bucket: string): Promise<void> {
    const response = await this.http(`${this.baseUrl}/storage/v1/bucket`, {
      method: 'POST',
      headers: this.headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ id: bucket, name: bucket, public: false }),
    });
    // 409 / 400 "already exists" is fine.
    if (!response.ok && response.status !== 409 && response.status !== 400) {
      throw new Error(`Creating bucket ${bucket} failed with status ${response.status}`);
    }
  }

  async get(bucket: string, path: string): Promise<{ body: Buffer; contentType: string }> {
    const response = await this.http(this.objectUrl(bucket, path), { headers: this.headers() });
    if (!response.ok) throw new Error(`Reading ${bucket} file failed with status ${response.status}`);
    return { body: Buffer.from(await response.arrayBuffer()), contentType: response.headers.get('content-type') ?? 'application/octet-stream' };
  }

  async put(bucket: string, path: string, body: Buffer, contentType: string): Promise<void> {
    const response = await this.http(this.objectUrl(bucket, path), {
      method: 'POST',
      headers: this.headers({ 'Content-Type': contentType, 'x-upsert': 'true' }),
      body: new Uint8Array(body),
    });
    if (!response.ok) throw new Error(`Writing ${bucket} file failed with status ${response.status}`);
  }

  async remove(bucket: string, paths: string[]): Promise<void> {
    if (paths.length === 0) return;
    const response = await this.http(`${this.baseUrl}/storage/v1/object/${bucket}`, {
      method: 'DELETE',
      headers: this.headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ prefixes: paths }),
    });
    if (!response.ok) throw new Error(`Deleting from ${bucket} failed with status ${response.status}`);
  }
}
