import { HttpStatus, Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { lookup as dnsLookup } from 'dns/promises';
import { codedError } from '../../common/http/coded-error';
import {
  addressFromNominatim,
  addressFromPhoton,
  addressGaps,
  fillAddressGaps,
  addressQueries,
  extractPin,
  googlePlaceIdOf,
  placeFromGoogle,
  splitShareText,
  isAllowedMapsUrl,
  isPrivateAddress,
  isShortMapsUrl,
  looksLikeLink,
  MapsPin,
  parseCoordinates,
  parseMapsUrl,
  placeFromNominatimSearch,
  placeNameOf,
  ReverseAddress,
  withScheme,
} from './maps-link';

/** The fetch the service uses (tests replace it; nothing else may be fetched). */
export const MAPS_HTTP = Symbol('MAPS_HTTP');
export type MapsFetch = (url: string, init: { method: 'GET' | 'POST'; redirect: 'manual'; signal: AbortSignal; headers: Record<string, string>; body?: string }) => Promise<{
  status: number;
  headers: { get(name: string): string | null };
  json(): Promise<unknown>;
  body?: { cancel?: () => Promise<void> } | null;
}>;
/** Host name → addresses (tests replace it). */
export const MAPS_DNS = Symbol('MAPS_DNS');
export type MapsDns = (host: string) => Promise<string[]>;

/** The real network: Node's fetch, and the system resolver. */
export const defaultMapsFetch: MapsFetch = (url, init) => fetch(url, init) as unknown as ReturnType<MapsFetch>;
export const defaultMapsDns: MapsDns = async (host) => (await dnsLookup(host, { all: true })).map((r) => r.address);

/** Rule for every outside call: at most 5 redirects, 5 seconds in all. */
export const MAX_REDIRECTS = 5;
export const TIMEOUT_MS = 5000;
/** Nominatim usage policy: at most one request a second (we keep a little more), with a User-Agent naming the app. */
export const NOMINATIM_GAP_MS = 1100;
// Nominatim's usage policy asks for an app name with a way to reach its owner.
export const USER_AGENT = 'Laboura/1.0 (+https://laboura.com; hello@laboura.com) Laboura Field: business address from a map pin';
/** Per field agent: links read a minute and a day (in memory, per process). */
export const LINKS_PER_MINUTE = 10;
export const LINKS_PER_DAY = 100;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Addresses and opened links are kept this many days (Nominatim asks callers to cache). */
const CACHE_DAYS = 30;
const CACHE_TTL_MS = CACHE_DAYS * DAY_MS;
const CACHE_MAX = 5000;

/** "Where am I" lookups (22 Nov: the area in words for every GPS fix): per agent, a minute and a day. */
export const WHERE_PER_MINUTE = 30;
export const WHERE_PER_DAY = 600;
/** A typed address is tried as at most this many shorter queries (22 Nov), within this time. */
export const MAX_ADDRESS_QUERIES = 5;
export const SEARCH_BUDGET_MS = 12_000;
/** Google Places (New), used only when GOOGLE_PLACES_API_KEY is set (server side; the key never reaches a browser). */
export const GOOGLE_PLACES_SEARCH_URL = 'https://places.googleapis.com/v1/places:searchText';
export const GOOGLE_PLACES_DETAILS_URL = 'https://places.googleapis.com/v1/places/';
export const GOOGLE_PLACES_NEARBY_URL = 'https://places.googleapis.com/v1/places:searchNearby';
const GOOGLE_FIELDS = 'id,displayName,formattedAddress,location,addressComponents';
/** "Find on Google" (20 Dec 2026, owner approved): Places API (New) Autocomplete, then Place Details at the Essentials level only. */
export const GOOGLE_PLACES_AUTOCOMPLETE_URL = 'https://places.googleapis.com/v1/places:autocomplete';
/** Autocomplete (New) `includedPrimaryTypes` for an area search: at most 5 types from Table B (Google's docs). */
export const AREA_PRIMARY_TYPES = ['sublocality', 'neighborhood', 'locality'];
const PLACE_DETAILS_FIELDS = 'id,formattedAddress,location,addressComponents';
/** Per staff member: autocomplete 40 a minute and 600 a day; place details 10 a minute and 60 a day. */
export const AUTOCOMPLETE_PER_MINUTE = 40;
export const AUTOCOMPLETE_PER_DAY = 600;
export const DETAILS_PER_MINUTE = 10;
export const DETAILS_PER_DAY = 60;
export interface PlacesLimits { autocompletePerMinute: number; autocompletePerDay: number; detailsPerMinute: number; detailsPerDay: number }
const STAFF_PLACES_LIMITS: PlacesLimits = { autocompletePerMinute: AUTOCOMPLETE_PER_MINUTE, autocompletePerDay: AUTOCOMPLETE_PER_DAY, detailsPerMinute: DETAILS_PER_MINUTE, detailsPerDay: DETAILS_PER_DAY };
/** An owner in the Laboura app picks one shop, his own: far less than an agent who registers shops all day. */
export const OWNER_PLACES_LIMITS: PlacesLimits = { autocompletePerMinute: 30, autocompletePerDay: 90, detailsPerMinute: 4, detailsPerDay: 10 };
/** Every Google call of this kind in a day, all staff together (GOOGLE_PLACES_DAILY_CAP, default 3000). */
export const DEFAULT_PLACES_DAILY_CAP = 3000;
const DETAILS_CACHE_MS = 60 * 60 * 1000;
/** Shops around the area an owner gave come first (Google takes at most 50 km). */
const NEAR_RADIUS_METERS = 15_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PLACE_ID = /^[A-Za-z0-9_-]{10,300}$/;

/** A link that opens a search or a place page without coordinates: the page is never read, so ask for a pin. */
export const NO_PIN_MESSAGE = 'This link has no map pin. In Google Maps, long-press to drop a pin, then share that.';
/** A link whose place name OpenStreetMap could not find. */
export const NAME_NOT_FOUND_MESSAGE = 'Couldn’t find the place in this link on the map. In Google Maps, long-press to drop a pin and share that, or type the address.';
/** A typed address OpenStreetMap could not find. */
export const ADDRESS_NOT_FOUND_MESSAGE = 'Couldn’t find that address. Add the area and city (e.g. "24th Main, JP Nagar, Bengaluru"), paste a Google Maps link, or type the coordinates.';
/** OpenStreetMap could not be reached for a search. */
export const LOOKUP_UNAVAILABLE_MESSAGE = 'The map lookup is not answering right now. Try again in a minute, or paste a Google Maps link with a pin, or type the coordinates.';
/** The longest typed address looked up. */
export const MAX_ADDRESS_LENGTH = 300;
/**
 * Bengaluru's box for address searches (left, top, right, bottom): the search
 * looks inside it first, then anywhere in India (countrycodes=in).
 */
export const BENGALURU_VIEWBOX = '77.30,13.25,77.95,12.70';

export type LocateSource = 'coordinates' | 'link' | 'address';

/** "Set the map pin" (21 Nov, rev 204): where the text points, for the agent to confirm on the map. */
export interface LocatedPin {
  latitude: number;
  longitude: number;
  /** What the agent gave: typed coordinates, a Google Maps link, or a typed address. */
  source: LocateSource;
  placeName: string | null;
  /** The address line it matched (OpenStreetMap), shown under "Is this the right place?". */
  matched: string | null;
  address: ReverseAddress | null;
  shortLink: boolean;
}

/** POST /maps-link/where (22 Nov): a GPS fix in words, and the address there for the agent to correct. */
export interface WhereAmI {
  latitude: number;
  longitude: number;
  /** "Kothnur, JP Nagar 8th Phase"; null when the map has no name for the spot (or could not be reached). */
  area: string | null;
  address: ReverseAddress | null;
}

/** POST /maps-link/places/autocomplete: up to 5 suggestions; `enabled: false` while no key is set; `unavailable` when Google failed. */
export interface PlaceSuggestions {
  enabled: boolean;
  suggestions: { placeId: string; name: string; secondary: string }[];
  unavailable?: true;
}

/** POST /maps-link/places/details: the chosen place's address and pin for the business form. */
export interface PlaceChosen {
  placeId: string;
  formattedAddress: string | null;
  latitude: number;
  longitude: number;
  address: ReverseAddress;
  /** A link the business auto-check reads a pin from (Maps proof). */
  mapsLink: string;
}

/** A real place on Google Maps; `key` says which one. */
export interface ShopPlace { key: string; latitude: number; longitude: number; name: string | null; link: string }

export interface ResolvedMapsLink {
  latitude: number;
  longitude: number;
  placeName: string | null;
  /** Null when OpenStreetMap had no address for the pin (the agent types it). */
  address: ReverseAddress | null;
  /** The link had to be opened (a short maps.app.goo.gl / goo.gl/maps link). */
  shortLink: boolean;
}

/**
 * "Paste Google Maps link" on the Field business form (17 Nov, item 5): the
 * pin from the link (a short link is followed, Google map hosts only, at most
 * 5 redirects, 5 s), and the address for it from OpenStreetMap's free
 * Nominatim reverse lookup (no paid Google API): one request a second at
 * most, results cached, a User-Agent naming Laboura. Rate-limited per agent.
 */
@Injectable()
export class MapsLinkService {
  private readonly logger = new Logger(MapsLinkService.name);
  private readonly addressCache = new Map<string, { at: number; value: ReverseAddress | null }>();
  private readonly linkCache = new Map<string, { at: number; value: { pin: MapsPin; last: URL } }>();
  private readonly searchCache = new Map<string, { at: number; value: { latitude: number; longitude: number; address: ReverseAddress | null } | null }>();
  private readonly perAgent = new Map<string, number[]>();
  private readonly perAgentWhere = new Map<string, number[]>();
  private readonly perStaffAutocomplete = new Map<string, number[]>();
  private readonly perStaffDetails = new Map<string, number[]>();
  private readonly detailsCache = new Map<string, { at: number; value: PlaceChosen }>();
  private placesToday: { day: string; count: number } = { day: '', count: 0 };
  private nominatimQueue: Promise<unknown> = Promise.resolve();
  private lastNominatimAt = 0;

  constructor(
    @Optional() @Inject(MAPS_HTTP) private readonly http?: MapsFetch,
    @Optional() @Inject(MAPS_DNS) private readonly dns?: MapsDns,
  ) {}

  /** The clock (tests move it). */
  protected now(): number {
    return Date.now();
  }

  protected sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private fetcher(): MapsFetch {
    return this.http ?? defaultMapsFetch;
  }

  private addresses(host: string): Promise<string[]> {
    return (this.dns ?? defaultMapsDns)(host);
  }

  /** GOOGLE_PLACES_API_KEY (optional): typed address search through Google Places, else OpenStreetMap. */
  private googleKey(): string | null {
    const key = (process.env.GOOGLE_PLACES_API_KEY ?? '').trim();
    return key || null;
  }

  private nominatimBase(): string {
    return (process.env.NOMINATIM_URL ?? 'https://nominatim.openstreetmap.org').replace(/\/+$/, '');
  }

  async resolve(staffId: string, text: unknown): Promise<ResolvedMapsLink> {
    this.claim(staffId);
    return this.fromLink(typeof text === 'string' ? withScheme(text) : '');
  }

  /**
   * "Set the map pin" everywhere a pin is set (21 Nov, rev 204): coordinates,
   * any Google Maps link (full or short; a link with only a place name is
   * looked up by that name), or a typed address looked up with OpenStreetMap
   * (Bengaluru first, then India). The agent confirms the result on the map.
   */
  async locate(staffId: string, text: unknown): Promise<LocatedPin> {
    this.claim(staffId);
    const raw = typeof text === 'string' ? text.trim() : '';
    if (!raw) throw codedError(HttpStatus.BAD_REQUEST, 'MAPS_TEXT_EMPTY', 'Type an address, paste a Google Maps link or type the coordinates');
    const coordinates = parseCoordinates(raw);
    if (coordinates) {
      const address = await this.reverse(coordinates.latitude, coordinates.longitude);
      return { ...coordinates, source: 'coordinates', placeName: null, matched: address?.displayName ?? null, address, shortLink: false };
    }
    if (looksLikeLink(raw)) {
      try {
        const found = await this.fromLink(withScheme(raw));
        return { ...found, source: 'link', matched: found.address?.displayName ?? found.placeName };
      } catch (error) {
        // 22 Nov: Google Maps "Share" text is the place's address and then the link. When the link
        // cannot be read (no pin, not reachable, name not found), the address in the text is looked up.
        const { rest } = splitShareText(raw);
        const code = (error as { response?: { code?: unknown } })?.response?.code;
        if (!rest || !/[a-z]{3}/i.test(rest) || code === 'MAPS_LINK_INVALID' || code === 'TOO_MANY') throw error;
        const { place } = await this.searchPlace(rest.slice(0, MAX_ADDRESS_LENGTH));
        if (!place) throw error;
        return { latitude: place.latitude, longitude: place.longitude, source: 'address', placeName: null, matched: place.address?.displayName ?? null, address: place.address, shortLink: false };
      }
    }
    if (raw.length > MAX_ADDRESS_LENGTH) throw codedError(HttpStatus.BAD_REQUEST, 'MAPS_ADDRESS_TOO_LONG', `Keep the address under ${MAX_ADDRESS_LENGTH} characters`);
    const { place, reached } = await this.searchPlace(raw);
    if (!place && !reached) throw codedError(HttpStatus.BAD_GATEWAY, 'MAPS_LOOKUP_UNAVAILABLE', LOOKUP_UNAVAILABLE_MESSAGE);
    if (!place) throw codedError(HttpStatus.UNPROCESSABLE_ENTITY, 'MAPS_ADDRESS_NOT_FOUND', ADDRESS_NOT_FOUND_MESSAGE);
    return {
      latitude: place.latitude,
      longitude: place.longitude,
      source: 'address',
      placeName: null,
      matched: place.address?.displayName ?? null,
      address: place.address,
      shortLink: false,
    };
  }

  /**
   * 25 Nov (rev 211, B2): the pin of a Google Maps link given as a business proof — read from
   * the link itself (a short link is followed, Google hosts only), with no address lookup.
   * Null when the link is not a Google Maps link or has no readable pin; never throws for
   * a link that cannot be read (the proof is then simply not valid and the Team Lead looks).
   */
  async pinForProof(who: string, text: unknown): Promise<{ latitude: number; longitude: number; placeName: string | null; link: string } | null> {
    const raw = typeof text === 'string' ? text.trim() : '';
    if (!raw) return null;
    const url = parseMapsUrl(withScheme(raw));
    if (!url) return null;
    let pin = extractPin(url);
    let name = placeNameOf(url);
    try {
      if (!pin && isShortMapsUrl(url)) {
        this.claim(who);
        const followed = await this.follow(url);
        pin = followed.pin;
        name = followed.last ? placeNameOf(followed.last) ?? name : name;
      }
    } catch (error) {
      this.logger.warn(`Maps link proof could not be read: ${(error as Error).message}`);
      return null;
    }
    if (!pin) return null;
    return { latitude: pin.latitude, longitude: pin.longitude, placeName: pin.placeName ?? name, link: url.toString() };
  }

  /** While true, an owner can type his shop's name and pick it; else he pastes the link Google Maps shares. */
  placeSearchOn(): boolean {
    return this.googleKey() !== null;
  }

  /**
   * The Google Maps place an owner says is his shop (Laboura app shop check). Only what Google itself answers counts: a place
   * picked in the search (Place Details), or the short link "Share" makes in Google Maps, followed to the place's own page.
   * A long link can be typed by hand and a dropped pin is no place, so both are null.
   */
  async shopPlace(who: string, input: { placeId?: unknown; sessionToken?: unknown; placeName?: unknown; mapsLink?: unknown }): Promise<ShopPlace | null> {
    const name = typeof input.placeName === 'string' ? input.placeName.replace(/\s+/g, ' ').trim().slice(0, 120) || null : null;
    if (input.placeId) {
      const place = await this.placeDetails(who, input.placeId, input.sessionToken, OWNER_PLACES_LIMITS);
      return { key: `place:${place.placeId}`, latitude: place.latitude, longitude: place.longitude, name, link: place.mapsLink };
    }
    const raw = typeof input.mapsLink === 'string' ? input.mapsLink.trim() : '';
    const url = raw ? parseMapsUrl(withScheme(raw)) : null;
    if (!url || !isShortMapsUrl(url)) return null;
    this.claim(who, this.perAgent, OWNER_PLACES_LIMITS.detailsPerMinute, OWNER_PLACES_LIMITS.detailsPerDay);
    const { pin, last } = await this.follow(url).catch(() => ({ pin: null, last: null }));
    const feature = last ? decodeURIComponent(last.pathname + last.search).match(/!1s(0x[0-9a-f]+:0x[0-9a-f]+)/i) ?? last.search.match(/[?&]ftid=(0x[0-9a-f]+:0x[0-9a-f]+)/i) : null;
    if (!pin || !feature) return null;
    return { key: `ftid:${feature[1]!.toLowerCase()}`, latitude: pin.latitude, longitude: pin.longitude, name: pin.placeName ?? (last ? placeNameOf(last) : null), link: url.toString() };
  }

  /** The pin a Google Maps link points at, and its address. */
  private async fromLink(text: string): Promise<ResolvedMapsLink> {
    const url = parseMapsUrl(text);
    if (!url) throw codedError(HttpStatus.BAD_REQUEST, 'MAPS_LINK_INVALID', 'Paste a Google Maps link (google.com/maps, google.co.in/maps, maps.google.com, maps.app.goo.gl or goo.gl/maps)');
    const shortLink = isShortMapsUrl(url);
    const placeId = googlePlaceIdOf(url);
    if (placeId && this.googleKey()) {
      const place = await this.googleDetails(placeId);
      if (place) return { latitude: place.latitude, longitude: place.longitude, placeName: placeNameOf(url), address: place.address, shortLink };
    }
    let pin = extractPin(url);
    let name = placeNameOf(url);
    // A short link (or a full one with neither pin nor name) is opened, hop by hop, to read where it leads.
    if (!pin && (shortLink || !name)) {
      const followed = await this.follow(url);
      pin = followed.pin;
      name = followed.last ? placeNameOf(followed.last) ?? name : name;
    }
    if (!pin && name) {
      // The final link has only a place name: look that name up (OpenStreetMap, Bengaluru first).
      const { place, reached } = await this.searchPlace(name);
      if (!place && !reached) throw codedError(HttpStatus.BAD_GATEWAY, 'MAPS_LOOKUP_UNAVAILABLE', LOOKUP_UNAVAILABLE_MESSAGE);
      if (!place) throw codedError(HttpStatus.UNPROCESSABLE_ENTITY, 'MAPS_LINK_NO_LOCATION', NAME_NOT_FOUND_MESSAGE);
      return { latitude: place.latitude, longitude: place.longitude, placeName: name, address: place.address, shortLink };
    }
    if (!pin) throw codedError(HttpStatus.UNPROCESSABLE_ENTITY, 'MAPS_LINK_NO_LOCATION', NO_PIN_MESSAGE);
    const address = await this.reverse(pin.latitude, pin.longitude);
    return { latitude: pin.latitude, longitude: pin.longitude, placeName: pin.placeName, address, shortLink };
  }

  /** At most LINKS_PER_MINUTE a minute and LINKS_PER_DAY a day per agent. */
  private claim(staffId: string, book = this.perAgent, perMinute = LINKS_PER_MINUTE, perDay = LINKS_PER_DAY): void {
    const now = this.now();
    const recent = (book.get(staffId) ?? []).filter((t) => now - t < DAY_MS);
    const lastMinute = recent.filter((t) => now - t < 60 * 1000).length;
    if (lastMinute >= perMinute || recent.length >= perDay) {
      book.set(staffId, recent);
      throw codedError(HttpStatus.TOO_MANY_REQUESTS, 'TOO_MANY', 'Too many links in a short time. Wait a minute and try again.', {
        retryAfterSeconds: recent.length >= perDay ? DAY_MS / 1000 : 60,
      });
    }
    recent.push(now);
    book.set(staffId, recent);
    if (book.size > 10_000) {
      for (const [id, times] of book) if (!times.some((t) => now - t < DAY_MS)) book.delete(id);
    }
  }

  /**
   * "Use where I am" and the area in words for every GPS fix (22 Nov): the
   * address at a GPS spot from OpenStreetMap's reverse lookup (cached, one
   * request a second for the whole server), with its own per-agent limit.
   */
  async where(staffId: string, latitude: unknown, longitude: unknown): Promise<WhereAmI> {
    const lat = Number(latitude);
    const lng = Number(longitude);
    if (latitude === null || latitude === undefined || latitude === '' || longitude === null || longitude === undefined || longitude === '' ||
      !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) {
      throw codedError(HttpStatus.BAD_REQUEST, 'MAPS_POINT_INVALID', 'Send the GPS latitude and longitude');
    }
    this.claim(staffId, this.perAgentWhere, WHERE_PER_MINUTE, WHERE_PER_DAY);
    let address = await this.reverse(lat, lng);
    // 26 Nov (owner: "Use where I am sometimes fills nothing"): OpenStreetMap often has no PIN code or area at the
    // exact spot, or does not answer. Fill only the gaps: a wider OpenStreetMap lookup (also a second try when the
    // first failed), then Google Places nearby when GOOGLE_PLACES_API_KEY is set. The pin stays the GPS fix and the
    // shop number is never taken from a neighbour.
    if (addressGaps(address)) address = fillAddressGaps(address, await this.reverse(lat, lng, 16));
    // 26 Nov: Photon (same OpenStreetMap data, another free server) when Nominatim leaves gaps or does not answer.
    if (addressGaps(address)) address = fillAddressGaps(address, await this.photon(lat, lng));
    if (addressGaps(address)) address = fillAddressGaps(address, await this.googleNearby(lat, lng));
    return { latitude: lat, longitude: lng, area: address?.locality ?? address?.area ?? null, address };
  }

  /** The whole server's daily count of Google Places calls for "Find on Google"; 429 at the cap. */
  private placesCap(): void {
    const day = new Date(this.now()).toISOString().slice(0, 10);
    if (this.placesToday.day !== day) this.placesToday = { day, count: 0 };
    const cap = Number(process.env.GOOGLE_PLACES_DAILY_CAP);
    const limit = Number.isInteger(cap) && cap > 0 ? cap : DEFAULT_PLACES_DAILY_CAP;
    if (this.placesToday.count >= limit) {
      throw codedError(HttpStatus.TOO_MANY_REQUESTS, 'PLACES_DAILY_CAP', 'The Google search is used up for today. Type the address instead.');
    }
    this.placesToday.count += 1;
  }

  /**
   * "Find on Google" (owner, 20 Dec 2026): business-name suggestions while an agent types, Places API (New)
   * Autocomplete. Never blocks a registration: no key → `enabled: false`; a Google failure → no suggestions.
   * The typed text is never logged.
   */
  async placesAutocomplete(staffId: string, text: unknown, sessionToken: unknown, kind?: unknown, limits: PlacesLimits = STAFF_PLACES_LIMITS, near: { latitude: number; longitude: number } | null = null): Promise<PlaceSuggestions> {
    if (kind !== undefined && kind !== null && kind !== 'business' && kind !== 'area') throw codedError(HttpStatus.BAD_REQUEST, 'PLACES_KIND_INVALID', 'kind is business or area');
    const input = typeof text === 'string' ? text.trim() : '';
    if (input.length < 3 || input.length > 120) throw codedError(HttpStatus.BAD_REQUEST, 'PLACES_TEXT_INVALID', 'Type 3 to 120 characters');
    if (typeof sessionToken !== 'string' || !UUID.test(sessionToken)) throw codedError(HttpStatus.BAD_REQUEST, 'PLACES_SESSION_INVALID', 'Send a session token (a UUID)');
    if (!this.googleKey()) return { enabled: false, suggestions: [] };
    this.claim(staffId, this.perStaffAutocomplete, limits.autocompletePerMinute, limits.autocompletePerDay);
    this.placesCap();
    const body = await this.google(GOOGLE_PLACES_AUTOCOMPLETE_URL, 'POST', null, JSON.stringify({
      input,
      sessionToken,
      includedRegionCodes: ['in'],
      languageCode: 'en',
      // Owner, 21 Dec 2026: the job seeker's area boxes ask for localities and neighbourhoods, not shops.
      ...(kind === 'area' ? { includedPrimaryTypes: AREA_PRIMARY_TYPES } : {}),
      // Near the place the person gave, wherever in India that is; else Bengaluru first.
      locationBias: near
        ? { circle: { center: near, radius: NEAR_RADIUS_METERS } }
        : { rectangle: { low: { latitude: 12.7, longitude: 77.3 }, high: { latitude: 13.25, longitude: 77.95 } } },
    }));
    if (body === undefined) return { enabled: true, suggestions: [], unavailable: true };
    const raw = (body as { suggestions?: unknown[] })?.suggestions;
    const suggestions: PlaceSuggestions['suggestions'] = [];
    for (const item of Array.isArray(raw) ? raw : []) {
      const p = (item as { placePrediction?: { placeId?: unknown; text?: { text?: unknown }; structuredFormat?: { mainText?: { text?: unknown }; secondaryText?: { text?: unknown } } } })?.placePrediction;
      if (!p || typeof p.placeId !== 'string' || !PLACE_ID.test(p.placeId)) continue;
      const main = p.structuredFormat?.mainText?.text ?? p.text?.text;
      if (typeof main !== 'string' || !main.trim()) continue;
      const secondary = p.structuredFormat?.secondaryText?.text;
      suggestions.push({ placeId: p.placeId, name: main.trim().slice(0, 120), secondary: typeof secondary === 'string' ? secondary.trim().slice(0, 200) : '' });
      if (suggestions.length === 5) break;
    }
    return { enabled: true, suggestions };
  }

  /** The chosen suggestion's address and pin (Essentials fields only; the name comes from the suggestion). */
  async placeDetails(staffId: string, placeId: unknown, sessionToken: unknown, limits: PlacesLimits = STAFF_PLACES_LIMITS): Promise<PlaceChosen> {
    if (typeof placeId !== 'string' || !PLACE_ID.test(placeId)) throw codedError(HttpStatus.BAD_REQUEST, 'PLACES_ID_INVALID', 'Send a place id');
    if (typeof sessionToken !== 'string' || !UUID.test(sessionToken)) throw codedError(HttpStatus.BAD_REQUEST, 'PLACES_SESSION_INVALID', 'Send a session token (a UUID)');
    if (!this.googleKey()) throw codedError(HttpStatus.SERVICE_UNAVAILABLE, 'PLACES_OFF', 'The Google search is switched off. Type the address instead.');
    const cached = this.detailsCache.get(placeId);
    if (cached && this.now() - cached.at < DETAILS_CACHE_MS) return cached.value;
    this.claim(staffId, this.perStaffDetails, limits.detailsPerMinute, limits.detailsPerDay);
    this.placesCap();
    const url = `${GOOGLE_PLACES_DETAILS_URL}${encodeURIComponent(placeId)}?sessionToken=${encodeURIComponent(sessionToken)}&languageCode=en&regionCode=IN`;
    const body = await this.google(url, 'GET', PLACE_DETAILS_FIELDS);
    const found = body === undefined ? null : placeFromGoogle(body);
    if (!found) throw codedError(HttpStatus.BAD_GATEWAY, 'PLACES_UNAVAILABLE', 'Google did not answer. Type the address instead.');
    const value: PlaceChosen = {
      placeId,
      formattedAddress: found.address.displayName,
      latitude: found.latitude,
      longitude: found.longitude,
      address: found.address,
      mapsLink: `https://www.google.com/maps/search/?api=1&query=${found.latitude},${found.longitude}&query_place_id=${encodeURIComponent(placeId)}`,
    };
    this.remember(this.detailsCache, placeId, value);
    return value;
  }

  /** Photon reverse lookup (free, no key); null when it does not answer in time. Cached like Nominatim. */
  private async photon(latitude: number, longitude: number): Promise<ReverseAddress | null> {
    const key = `${latitude.toFixed(5)},${longitude.toFixed(5)}@photon`;
    const cached = this.addressCache.get(key);
    if (cached && this.now() - cached.at < CACHE_TTL_MS) return cached.value;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const base = (process.env.PHOTON_URL ?? 'https://photon.komoot.io').replace(/\/+$/, '');
      const url = `${base}/reverse?lat=${encodeURIComponent(latitude.toFixed(6))}&lon=${encodeURIComponent(longitude.toFixed(6))}&lang=en&limit=1`;
      const res = await this.fetcher()(url, { method: 'GET', redirect: 'manual', signal: controller.signal, headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' } });
      if (res.status !== 200) {
        await res.body?.cancel?.().catch(() => undefined);
        this.logger.warn(`Photon answered ${res.status}`);
        return null;
      }
      const value = addressFromPhoton(await res.json());
      this.remember(this.addressCache, key, value);
      return value;
    } catch (error) {
      this.logger.warn(`Photon not reached: ${(error as Error)?.name ?? 'error'}`);
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  /** Google Places (New) Nearby Search: the closest place's address around a GPS fix; null when Google cannot be used. */
  private async googleNearby(latitude: number, longitude: number): Promise<ReverseAddress | null> {
    if (!this.googleKey()) return null;
    const body = await this.google(GOOGLE_PLACES_NEARBY_URL, 'POST', `places.${GOOGLE_FIELDS.split(',').join(',places.')}`, JSON.stringify({
      maxResultCount: 1,
      rankPreference: 'DISTANCE',
      languageCode: 'en',
      regionCode: 'IN',
      locationRestriction: { circle: { center: { latitude, longitude }, radius: 150 } },
    }));
    const places = (body as { places?: unknown[] } | undefined)?.places;
    if (!Array.isArray(places)) return null;
    for (const p of places) {
      const found = placeFromGoogle(p);
      if (found) return found.address;
    }
    return null;
  }

  /**
   * Opens a link that has no pin in it (a short link), following redirects by
   * hand so each hop is checked: Google map hosts only, https, a public
   * address, at most MAX_REDIRECTS, TIMEOUT_MS for the whole chain. The body
   * is never read.
   */
  private async follow(start: URL): Promise<{ pin: MapsPin | null; last: URL | null }> {
    const key = start.toString();
    const cached = this.linkCache.get(key);
    if (cached && this.now() - cached.at < CACHE_TTL_MS) return cached.value;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      let current = new URL(start.toString());
      for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
        if (!isAllowedMapsUrl(current)) throw codedError(HttpStatus.UNPROCESSABLE_ENTITY, 'MAPS_LINK_NO_LOCATION', 'The link leads outside Google Maps');
        current.protocol = 'https:';
        current.port = '';
        const found = extractPin(current);
        if (found) {
          const value = { pin: found, last: new URL(current.toString()) };
          this.remember(this.linkCache, key, value);
          return value;
        }
        if (hop === MAX_REDIRECTS) break;
        const ips = await this.addresses(current.hostname);
        if (ips.length === 0 || ips.some(isPrivateAddress)) throw codedError(HttpStatus.BAD_GATEWAY, 'MAPS_LINK_UNREACHABLE', 'The link could not be opened');
        const res = await this.fetcher()(current.toString(), {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          headers: { 'User-Agent': USER_AGENT, Accept: 'text/html' },
        });
        await res.body?.cancel?.().catch(() => undefined);
        const location = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
        if (!location) return { pin: null, last: current };
        current = new URL(location, current);
      }
      throw codedError(HttpStatus.UNPROCESSABLE_ENTITY, 'MAPS_LINK_NO_LOCATION', NO_PIN_MESSAGE);
    } catch (error) {
      if (error && typeof (error as { getStatus?: unknown }).getStatus === 'function') throw error;
      this.logger.warn(`Maps link not opened: ${(error as Error)?.name ?? 'error'}`);
      throw codedError(HttpStatus.BAD_GATEWAY, 'MAPS_LINK_UNREACHABLE', 'The link could not be opened');
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * OpenStreetMap Nominatim search for a typed address or a place name: inside
   * Bengaluru's box first, then anywhere in India; cached; one request a
   * second (shared with the reverse lookups); null when nothing is found or
   * Nominatim cannot be reached.
   */
  async search(text: string): Promise<{ latitude: number; longitude: number; address: ReverseAddress | null } | null> {
    return (await this.searchPlace(text)).place;
  }

  /** The same search for a background job: `reached` false = no map service answered, so try again later. */
  async findPlace(text: string): Promise<{ place: { latitude: number; longitude: number } | null; reached: boolean }> {
    const { place, reached } = await this.searchPlace(text);
    return { place: place && { latitude: place.latitude, longitude: place.longitude }, reached };
  }

  /**
   * The search, and whether a map service answered at all (so "not found" and
   * "could not look it up" differ). Google Places first when its key is set;
   * else (or when Google fails) OpenStreetMap, trying shorter and shorter
   * queries (22 Nov, owner field test: house numbers dropped, the locality and
   * Bengaluru kept) until one is found.
   */
  private async searchPlace(text: string): Promise<{ place: { latitude: number; longitude: number; address: ReverseAddress | null } | null; reached: boolean }> {
    const q = text.replace(/\s+/g, ' ').trim().slice(0, MAX_ADDRESS_LENGTH);
    if (!q) return { place: null, reached: true };
    const key = q.toLowerCase();
    const cached = this.searchCache.get(key);
    if (cached && this.now() - cached.at < CACHE_TTL_MS) return { place: cached.value, reached: true };
    let reached = false;
    let found: { latitude: number; longitude: number; address: ReverseAddress | null } | null = null;
    if (this.googleKey()) {
      const google = await this.googleSearch(q);
      if (google !== undefined) {
        reached = true;
        found = google;
      }
    }
    if (!found) {
      const started = this.now();
      const queries = addressQueries(q, MAX_ADDRESS_QUERIES);
      for (let i = 0; i < queries.length && !found; i += 1) {
        if (i > 0 && this.now() - started > SEARCH_BUDGET_MS) break;
        const base = `${this.nominatimBase()}/search?format=jsonv2&q=${encodeURIComponent(queries[i])}&countrycodes=in&addressdetails=1&limit=1&accept-language=en`;
        // The text as typed: Bengaluru's box first, then all India; the shorter queries already name Bengaluru.
        const urls = i === 0 ? [`${base}&viewbox=${BENGALURU_VIEWBOX}&bounded=1`, base] : [`${base}&viewbox=${BENGALURU_VIEWBOX}&bounded=1`];
        for (const url of urls) {
          const body = await this.nominatim(url);
          if (body === undefined) continue;
          reached = true;
          found = placeFromNominatimSearch(body);
          if (found) break;
        }
        if (!reached) break;
      }
    }
    // A miss is remembered too (not a failure to reach the map, which is tried again next time).
    if (reached) this.remember(this.searchCache, key, found);
    return { place: found, reached };
  }

  /** Google Places (New) Text Search, biased to Bengaluru; undefined when Google could not be used. */
  private async googleSearch(text: string): Promise<{ latitude: number; longitude: number; address: ReverseAddress | null } | null | undefined> {
    const body = await this.google(GOOGLE_PLACES_SEARCH_URL, 'POST', `places.${GOOGLE_FIELDS.split(',').join(',places.')}`, JSON.stringify({
      textQuery: text,
      regionCode: 'IN',
      languageCode: 'en',
      pageSize: 1,
      locationBias: { rectangle: { low: { latitude: 12.7, longitude: 77.3 }, high: { latitude: 13.25, longitude: 77.95 } } },
    }));
    if (body === undefined) return undefined;
    const places = (body as { places?: unknown[] })?.places;
    if (!Array.isArray(places)) return null;
    for (const p of places) {
      const found = placeFromGoogle(p);
      if (found) return found;
    }
    return null;
  }

  /** Google Places (New) Place Details for a place id in a Maps link; null when it cannot be used. */
  private async googleDetails(placeId: string): Promise<{ latitude: number; longitude: number; address: ReverseAddress } | null> {
    const body = await this.google(`${GOOGLE_PLACES_DETAILS_URL}${encodeURIComponent(placeId)}?languageCode=en&regionCode=IN`, 'GET', GOOGLE_FIELDS);
    return body === undefined ? null : placeFromGoogle(body);
  }

  /** One Google Places request with the key in a header (never in the URL or a log); undefined on any failure. */
  private async google(url: string, method: 'GET' | 'POST', fieldMask: string | null, body?: string): Promise<unknown> {
    const key = this.googleKey();
    if (!key) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const res = await this.fetcher()(url, {
        method,
        redirect: 'manual',
        signal: controller.signal,
        headers: { 'X-Goog-Api-Key': key, ...(fieldMask ? { 'X-Goog-FieldMask': fieldMask } : {}), 'Content-Type': 'application/json', Accept: 'application/json' },
        ...(body ? { body } : {}),
      });
      if (res.status !== 200) {
        await res.body?.cancel?.().catch(() => undefined);
        this.logger.warn(`Google Places answered ${res.status}`);
        return undefined;
      }
      return await res.json();
    } catch (error) {
      this.logger.warn(`Google Places not reached: ${(error as Error)?.name ?? 'error'}`);
      return undefined;
    } finally {
      clearTimeout(timer);
    }
  }

  /** One Nominatim request, one at a time with the gap; the parsed JSON, or undefined when it failed. */
  private nominatim(url: string): Promise<unknown> {
    const run = async (): Promise<unknown> => {
      const wait = this.lastNominatimAt + NOMINATIM_GAP_MS - this.now();
      if (wait > 0) await this.sleep(wait);
      this.lastNominatimAt = this.now();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
      try {
        const res = await this.fetcher()(url, {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
        });
        if (res.status !== 200) {
          await res.body?.cancel?.().catch(() => undefined);
          this.logger.warn(`Nominatim answered ${res.status}`);
          return undefined;
        }
        return await res.json();
      } catch (error) {
        this.logger.warn(`Nominatim not reached: ${(error as Error)?.name ?? 'error'}`);
        return undefined;
      } finally {
        clearTimeout(timer);
      }
    };
    const next = this.nominatimQueue.then(run, run);
    this.nominatimQueue = next.catch(() => undefined);
    return next;
  }

  /** OpenStreetMap Nominatim reverse lookup; cached; one request a second; null when it has nothing or fails. */
  async reverse(latitude: number, longitude: number, zoom: 18 | 16 = 18): Promise<ReverseAddress | null> {
    const key = zoom === 18 ? `${latitude.toFixed(5)},${longitude.toFixed(5)}` : `${latitude.toFixed(5)},${longitude.toFixed(5)}@${zoom}`;
    const cached = this.addressCache.get(key);
    if (cached && this.now() - cached.at < CACHE_TTL_MS) return cached.value;
    const run = async (): Promise<ReverseAddress | null> => {
      const again = this.addressCache.get(key);
      if (again && this.now() - again.at < CACHE_TTL_MS) return again.value;
      const wait = this.lastNominatimAt + NOMINATIM_GAP_MS - this.now();
      if (wait > 0) await this.sleep(wait);
      this.lastNominatimAt = this.now();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
      try {
        const url = `${this.nominatimBase()}/reverse?format=jsonv2&lat=${encodeURIComponent(latitude.toFixed(6))}&lon=${encodeURIComponent(longitude.toFixed(6))}&zoom=${zoom}&addressdetails=1&accept-language=en`;
        const res = await this.fetcher()(url, {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
        });
        if (res.status !== 200) {
          await res.body?.cancel?.().catch(() => undefined);
          this.logger.warn(`Nominatim answered ${res.status}`);
          return null;
        }
        const value = addressFromNominatim(await res.json());
        this.remember(this.addressCache, key, value);
        return value;
      } catch (error) {
        this.logger.warn(`Nominatim not reached: ${(error as Error)?.name ?? 'error'}`);
        return null;
      } finally {
        clearTimeout(timer);
      }
    };
    // One at a time, so the gap holds even when several agents paste at once.
    const next = this.nominatimQueue.then(run, run);
    this.nominatimQueue = next.catch(() => undefined);
    return next;
  }

  private remember<T>(cache: Map<string, { at: number; value: T }>, key: string, value: T): void {
    if (cache.size >= CACHE_MAX) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    cache.set(key, { at: this.now(), value });
  }
}
