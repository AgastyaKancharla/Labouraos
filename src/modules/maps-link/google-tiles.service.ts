import { Inject, Injectable, Logger, Optional } from '@nestjs/common';

/** The fetch this service uses (tests replace it). */
export const TILES_HTTP = Symbol('TILES_HTTP');
export type TilesFetch = (url: string, init: { method: 'GET' | 'POST'; signal: AbortSignal; headers: Record<string, string>; body?: string }) => Promise<{
  status: number;
  headers: { get(name: string): string | null };
  json(): Promise<unknown>;
  arrayBuffer(): Promise<ArrayBuffer>;
}>;

const TILES = 'https://tile.googleapis.com';
const TIMEOUT_MS = 6000;
/** Google said no (the Map Tiles API is not switched on for this key, no billing): asked again after this long. */
const RETRY_MS = 10 * 60_000;
const RENEW_BEFORE_MS = 24 * 60 * 60_000;
export const MIN_TILE_ZOOM = 4;
export const MAX_TILE_ZOOM = 19;
/** Map pictures in a day, everybody together (GOOGLE_TILES_DAILY_CAP); about 90,000 a month. Over it the app gets the OpenStreetMap map. */
export const DEFAULT_TILES_DAILY_CAP = 3000;

interface Session { token: string; until: number; credit: string }

/**
 * Google's own map for the Laboura app (owner, 27 Dec 2026: "we are using Google Maps"). Google allows a shop found with its
 * search to be shown only on a Google map, so the app needs one. The key stays here: the app asks this server for a picture
 * and this server asks Google. With no key, an API that is not switched on, or the day's limit reached, `current()` is null
 * and the app gets the OpenStreetMap map as before.
 */
@Injectable()
export class GoogleTilesService {
  private readonly logger = new Logger(GoogleTilesService.name);
  private session: Session | null = null;
  private opening: Promise<Session | null> | null = null;
  private notBefore = 0;
  private today = { day: '', count: 0 };

  constructor(@Optional() @Inject(TILES_HTTP) private readonly http?: TilesFetch) {}

  protected now(): number {
    return Date.now();
  }

  /** The credit that must stand on the map, or null when Google's map cannot be used now. */
  async current(): Promise<{ credit: string } | null> {
    if (this.capReached()) return null;
    const open = await this.open();
    return open ? { credit: open.credit } : null;
  }

  /** One picture of the map; null when there is none to give. */
  async tile(z: number, x: number, y: number): Promise<{ type: string; cache: string; body: Buffer } | null> {
    const across = 2 ** z;
    if (![z, x, y].every(Number.isInteger) || z < MIN_TILE_ZOOM || z > MAX_TILE_ZOOM || x < 0 || y < 0 || x >= across || y >= across) return null;
    if (this.capReached()) return null;
    const open = await this.open();
    if (!open) return null;
    this.today.count += 1;
    const res = await this.ask(`${TILES}/v1/2dtiles/${z}/${x}/${y}?session=${encodeURIComponent(open.token)}&key=${encodeURIComponent(this.key())}`, 'GET');
    if (!res) return null;
    if (res.status !== 200) {
      // The session ended early or the key was changed: a new one is opened next time.
      if (res.status === 400 || res.status === 401 || res.status === 403) this.session = null;
      this.logger.warn(`Google map picture answered ${res.status}`);
      return null;
    }
    const type = res.headers.get('content-type') ?? 'image/png';
    if (!type.startsWith('image/')) return null;
    return { type, cache: res.headers.get('cache-control') ?? 'private, max-age=3600', body: Buffer.from(await res.arrayBuffer()) };
  }

  private key(): string {
    return process.env.GOOGLE_PLACES_API_KEY?.trim() ?? '';
  }

  private capReached(): boolean {
    const day = new Date(this.now()).toISOString().slice(0, 10);
    if (this.today.day !== day) this.today = { day, count: 0 };
    const set = Number(process.env.GOOGLE_TILES_DAILY_CAP);
    return this.today.count >= (Number.isInteger(set) && set >= 0 && process.env.GOOGLE_TILES_DAILY_CAP?.trim() ? set : DEFAULT_TILES_DAILY_CAP);
  }

  private async open(): Promise<Session | null> {
    if (!this.key()) return null;
    if (this.session && this.session.until - RENEW_BEFORE_MS > this.now()) return this.session;
    if (this.now() < this.notBefore) return null;
    // Many phones at once: one session is opened, everybody waits for it.
    this.opening ??= this.start().finally(() => {
      this.opening = null;
    });
    return this.opening;
  }

  private async start(): Promise<Session | null> {
    const key = encodeURIComponent(this.key());
    const res = await this.ask(`${TILES}/v1/createSession?key=${key}`, 'POST', JSON.stringify({ mapType: 'roadmap', language: 'en-IN', region: 'IN' }));
    const body = res?.status === 200 ? ((await res.json().catch(() => null)) as { session?: unknown; expiry?: unknown } | null) : null;
    const token = typeof body?.session === 'string' ? body.session : '';
    const until = Number(body?.expiry) * 1000;
    if (!token || !Number.isFinite(until)) {
      this.notBefore = this.now() + RETRY_MS;
      this.session = null;
      this.logger.warn(`Google map not available (${res ? `answered ${res.status}` : 'not reached'}); the OpenStreetMap map is used`);
      return null;
    }
    // Google names whose map data is shown; the words must stand on the map.
    const view = await this.ask(`${TILES}/tile/v1/viewport?session=${encodeURIComponent(token)}&key=${key}&zoom=12&north=13.2&south=12.7&east=77.9&west=77.3`, 'GET');
    const said = view?.status === 200 ? ((await view.json().catch(() => null)) as { copyright?: unknown } | null)?.copyright : null;
    this.session = { token, until, credit: typeof said === 'string' && said.trim() ? said.trim().slice(0, 120) : `Map data ©${new Date(this.now()).getUTCFullYear()} Google` };
    return this.session;
  }

  /** The key is in the address, so the address is never logged. */
  private async ask(url: string, method: 'GET' | 'POST', body?: string) {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), TIMEOUT_MS);
    try {
      const fetcher = this.http ?? ((to, init) => fetch(to, init) as unknown as ReturnType<TilesFetch>);
      return await fetcher(url, { method, signal: stop.signal, headers: body ? { 'Content-Type': 'application/json' } : {}, ...(body ? { body } : {}) });
    } catch (error) {
      this.logger.warn(`Google map not reached: ${(error as Error)?.name ?? 'error'}`);
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
}
