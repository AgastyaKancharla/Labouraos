import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ObjectStore, StoredObject, SupabaseObjectStore } from './object-store';

export const FILE_BACKUP_STORES = 'FILE_BACKUP_STORES';

export interface FileBackupStores {
  source: ObjectStore;
  target: ObjectStore;
}

/** Most files copied in one run; the rest wait for the next night. */
export const MAX_COPIES_PER_RUN = 400;
/** A run stops starting new copies after this long. */
export const MAX_RUN_MS = 8 * 60 * 1000;
/** A run never removes more than this share of the copy's files (but always up to 20): a broken list must not empty the copy. */
export const MAX_DELETE_SHARE = 0.1;
export const MIN_DELETES_ALLOWED = 20;

export interface BucketResult {
  bucket: string;
  copied: number;
  deleted: number;
  failed: number;
  /** Files still to copy after this run. */
  pending: number;
  /** Removals held back because there were too many at once. */
  deleteSkipped: number;
}

export interface FileBackupResult {
  /** 1 when a backup place is set, else 0 (nothing was done). */
  configured: number;
  buckets: number;
  copied: number;
  deleted: number;
  failed: number;
  pending: number;
  deleteSkipped: number;
  perBucket: BucketResult[];
}

/** The settings that name the backup place (both empty = the copy is off). */
export const BACKUP_URL_SETTING = 'BACKUP_SUPABASE_URL';
export const BACKUP_KEY_SETTING = 'BACKUP_SUPABASE_SERVICE_ROLE_KEY';

/** The buckets whose files are copied. A bucket that does not exist (yet) is skipped. Staff papers (HR) live in the agreements bucket under staff-docs/, so they are covered. */
export function backupBuckets(env: NodeJS.ProcessEnv = process.env): string[] {
  return [
    env.CANDIDATE_PHOTOS_BUCKET || 'candidate-photos',
    env.BUSINESS_PHOTOS_BUCKET || 'business-photos',
    env.AGREEMENTS_BUCKET || 'agreements',
    env.RECORDINGS_BUCKET || 'recordings',
  ];
}

/** The two stores from the settings, or null when no backup place is set (BACKUP_SUPABASE_URL and BACKUP_SUPABASE_SERVICE_ROLE_KEY). */
export function storesFromEnv(env: NodeJS.ProcessEnv = process.env): FileBackupStores | null {
  const url = env.SUPABASE_URL?.trim();
  const key = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const backupUrl = env[BACKUP_URL_SETTING]?.trim();
  const backupKey = env[BACKUP_KEY_SETTING]?.trim();
  if (!url || !key || !backupUrl || !backupKey) return null;
  // Copying a project onto itself would do nothing useful and could delete files.
  if (url.replace(/\/$/, '') === backupUrl.replace(/\/$/, '')) return null;
  return { source: new SupabaseObjectStore(url, key), target: new SupabaseObjectStore(backupUrl, backupKey) };
}

/**
 * Nightly copy of every uploaded file (selfies, shop photos, signed agreements, call recordings,
 * staff documents) to a second Supabase project (audit R9). Database backups do not include files.
 * A file deleted at the source (a retention clean-up, a "delete my data" request) is removed from
 * the copy on the next run, so the copy never keeps what the company must not keep.
 */
@Injectable()
export class FileBackupService {
  private readonly logger = new Logger(FileBackupService.name);

  constructor(@Optional() @Inject(FILE_BACKUP_STORES) private readonly stores?: FileBackupStores | null) {}

  configured(): boolean {
    return (this.stores ?? storesFromEnv()) !== null;
  }

  async run(clock: () => number = Date.now): Promise<FileBackupResult> {
    const stores = this.stores ?? storesFromEnv();
    const empty: FileBackupResult = { configured: 0, buckets: 0, copied: 0, deleted: 0, failed: 0, pending: 0, deleteSkipped: 0, perBucket: [] };
    if (!stores) return empty;
    const startedAt = clock();
    let copiesLeft = MAX_COPIES_PER_RUN;
    const result: FileBackupResult = { ...empty, configured: 1 };
    for (const bucket of backupBuckets()) {
      const one = await this.oneBucket(stores, bucket, () => copiesLeft, () => clock() - startedAt < MAX_RUN_MS, (n) => { copiesLeft -= n; });
      result.perBucket.push(one);
      result.buckets += 1;
      result.copied += one.copied;
      result.deleted += one.deleted;
      result.failed += one.failed;
      result.pending += one.pending;
      result.deleteSkipped += one.deleteSkipped;
    }
    this.logger.log(`File backup: ${result.copied} copied, ${result.deleted} removed, ${result.failed} failed, ${result.pending} waiting`);
    if (result.failed > 0) throw new Error(`File backup: ${result.failed} files could not be copied or listed (the rest were copied)`);
    return result;
  }

  private async oneBucket(
    stores: FileBackupStores,
    bucket: string,
    copiesLeft: () => number,
    timeLeft: () => boolean,
    spent: (n: number) => void,
  ): Promise<BucketResult> {
    const out: BucketResult = { bucket, copied: 0, deleted: 0, failed: 0, pending: 0, deleteSkipped: 0 };
    let source: StoredObject[];
    let target: StoredObject[];
    try {
      source = await stores.source.listAll(bucket);
      if (source.length === 0 && !(await this.hasAnyTarget(stores, bucket))) return out;
      await stores.target.ensureBucket(bucket);
      target = await stores.target.listAll(bucket);
    } catch (error) {
      this.logger.warn(`File backup could not list ${bucket}: ${(error as Error).message}`);
      out.failed += 1;
      return out;
    }
    const have = new Map(target.map((o) => [o.path, o.size]));
    const wanted = new Set(source.map((o) => o.path));
    const todo = source.filter((o) => have.get(o.path) !== o.size).sort((a, b) => a.path.localeCompare(b.path));
    for (const file of todo) {
      if (copiesLeft() <= 0 || !timeLeft()) {
        out.pending += 1;
        continue;
      }
      try {
        const { body, contentType } = await stores.source.get(bucket, file.path);
        await stores.target.put(bucket, file.path, body, contentType);
        out.copied += 1;
        spent(1);
      } catch (error) {
        this.logger.warn(`File backup could not copy a file in ${bucket}: ${(error as Error).message}`);
        out.failed += 1;
      }
    }
    // Mirror removals, with a brake: a source list that came back short must not empty the copy.
    const gone = target.filter((o) => !wanted.has(o.path)).map((o) => o.path);
    const allowed = Math.max(MIN_DELETES_ALLOWED, Math.floor(target.length * MAX_DELETE_SHARE));
    if (gone.length > allowed) {
      out.deleteSkipped = gone.length;
      this.logger.warn(`File backup held back ${gone.length} removals in ${bucket} (more than ${allowed} at once)`);
    } else if (gone.length > 0) {
      try {
        await stores.target.remove(bucket, gone);
        out.deleted = gone.length;
      } catch (error) {
        this.logger.warn(`File backup could not remove files in ${bucket}: ${(error as Error).message}`);
        out.failed += 1;
      }
    }
    return out;
  }

  /** An empty source bucket still needs cleaning in the copy if the copy has files (everything deleted at the source). */
  private async hasAnyTarget(stores: FileBackupStores, bucket: string): Promise<boolean> {
    try {
      return (await stores.target.listAll(bucket)).length > 0;
    } catch {
      return false;
    }
  }
}
