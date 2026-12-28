import { reasonFromMessage, sessionStore } from '../../auth/session';
import { refreshSession } from '../../auth/refresh';
import { BACKGROUND_HEADER, isBackgroundNow } from './userActivity';
import { ApiError, apiErrorFromBody } from './errors';
import { announceTestMode } from './testMode';

/**
 * The one way screens talk to the Nest API. Same origin (the app is served
 * by the API at the site root, and Vite proxies in development), JSON in and out,
 * the staff JWT attached, errors thrown as ApiError.
 *
 * A 401 on an authenticated request first tries to renew the session with
 * its refresh token and repeats the request once (decided 21 Nov); if that is
 * not possible the session ends: the store is cleared and the app shows the
 * sign-in screen with the reason (idle, 2-hour limit, revoked…). Screens
 * never handle 401 themselves.
 */
export type QueryValue = string | number | boolean | null | undefined;

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  query?: Record<string, QueryValue | QueryValue[]>;
  signal?: AbortSignal;
  /** Send the staff token (default true). Login endpoints pass false. */
  auth?: boolean;
  /** Use this token instead of the session's (TOTP enrolment). */
  token?: string;
  /** Extra request headers (the public link pages send their page pass: `x-page-pass`). */
  headers?: Record<string, string>;
}

export function buildUrl(path: string, query?: RequestOptions['query']): string {
  if (!path.startsWith('/')) throw new Error(`API paths start with "/": ${path}`);
  const params = new URLSearchParams();
  if (query) {
    for (const [key, raw] of Object.entries(query)) {
      const values = Array.isArray(raw) ? raw : [raw];
      for (const v of values) if (v !== undefined && v !== null && v !== '') params.append(key, String(v));
    }
  }
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}, retried = false): Promise<T> {
  const { method = 'GET', body, query, signal, auth = true } = options;
  const headers: Record<string, string> = { Accept: 'application/json', ...(options.headers ?? {}) };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const token = options.token ?? (auth ? sessionStore.token() : null);
  if (token) headers.Authorization = `Bearer ${token}`;
  // A poll while nobody uses the page does not keep the session's idle clock alive (21 Nov).
  if (token && method === 'GET' && isBackgroundNow()) headers[BACKGROUND_HEADER] = '1';

  // TeleCMI rings the browser while the server is still answering this request, so announce before sending (not after).
  if (!retried) announceCallPlaced(method, path);
  let response: Response;
  try {
    response = await fetch(buildUrl(path, query), {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
      credentials: 'same-origin',
      // C2-17 (CEO check 5 Dec 2026): never answer a read from the browser's HTTP cache, so a page
      // read again after an action (pause, zone change…) shows the new state at once.
      cache: 'no-store',
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new ApiError({
      status: 0,
      messages: ['Could not reach Laboura. Check the internet connection and try again.'],
      isNetworkError: true,
    });
  }

  const text = await response.text();
  let parsed: unknown = undefined;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
  }

  if (!response.ok) {
    const error = apiErrorFromBody(response.status, parsed);
    if (response.status === 401 && token && auth && !options.token) {
      if (!retried) {
        const outcome = await refreshSession();
        const next = sessionStore.token();
        if (outcome === 'renewed' && next && next !== token) return apiRequest<T>(path, options, true);
        if (outcome === 'ended') throw error;
      }
      sessionStore.clear(reasonFromMessage(error.message), error.message);
    }
    throw error;
  }
  announceTestMode(parsed);
  announceCallCreated(method, path, parsed);
  announceOutcomeSaved(method, path, body);
  announceRecordRegistered(method, path, parsed);
  return parsed as T;
}

/** The browser phone (src/phone) answers the agent's side of a call this tab just asked for, and nothing else. Sent as the request starts: the ring can arrive before the reply does. */
export const CALL_PLACED_EVENT = 'laboura:call-placed';
/** Sent when the reply to a call request arrives: the call record's id, so the phone can say who the call is with. */
export const CALL_CREATED_EVENT = 'laboura:call-created';
const CALL_PLACING_PATHS = ['/calls', '/call-work/call-next', '/call-tab/dial'];
/**
 * Every other request that places a call (17 Dec 2026: "Call again" in the call history and on a missed call, the
 * WhatsApp Call and a partner's lead Call). Missing one here means the agent's own leg rings as "Someone is calling
 * you" and the customer's phone never rings until the agent presses Answer.
 */
const CALL_PLACING_PATTERNS = [
  /^\/call-tab\/recent\/[^/]+\/redial$/,
  /^\/call-tab\/missed\/[^/]+\/call$/,
  /^\/whatsapp\/conversations\/[^/]+\/call$/,
  /^\/referral-leads\/[^/]+\/call$/,
];
/** True for a request that asks the calling system to place a call for this tab's agent. */
export function placesCall(path: string): boolean {
  const clean = path.split('?')[0] ?? '';
  return CALL_PLACING_PATHS.includes(clean) || CALL_PLACING_PATTERNS.some((re) => re.test(clean));
}
function announceCallCreated(method: string, path: string, body: unknown): void {
  // Every call placed tells the phone its record id. Only the original three may open the Call tab (CallTabRedirect): a
  // WhatsApp, partner-lead or missed-call call keeps its own screen, where the agent registers the person.
  if (method !== 'POST' || typeof window === 'undefined' || !placesCall(path)) return;
  const keepScreen = !CALL_PLACING_PATHS.includes(path.split('?')[0] ?? '');
  const id = (body as { callRecordId?: unknown } | null)?.callRecordId;
  if (typeof id === 'string') window.dispatchEvent(new CustomEvent(CALL_CREATED_EVENT, { detail: { callRecordId: id, ...(keepScreen ? { keepScreen } : {}) } }));
}
/** Sent when an agent's outcome for a call is saved (the call's note screen, or the reply to an offer made on the call): the call's id. The phone bar's "Call ended · Save outcome" ends with it. */
export const CALL_OUTCOME_SAVED_EVENT = 'laboura:call-outcome-saved';
function announceOutcomeSaved(method: string, path: string, requestBody: unknown): void {
  if (method !== 'POST' || typeof window === 'undefined') return;
  const clean = path.split('?')[0] ?? '';
  let id = /^\/calls\/([^/]+)\/outcome$/.exec(clean)?.[1];
  if (id) id = decodeURIComponent(id);
  else if (/^\/interviews\/[^/]+\/call-reply$/.test(clean)) {
    const fromBody = (requestBody as { callRecordId?: unknown } | null | undefined)?.callRecordId;
    if (typeof fromBody === 'string') id = fromBody;
  }
  if (id) window.dispatchEvent(new CustomEvent(CALL_OUTCOME_SAVED_EVENT, { detail: { callRecordId: id } }));
}
/**
 * Sent when this tab registered a job seeker, a business or a referral partner (10 Dec 2026): a call to a number nobody
 * knew is linked to the person (src/phone/PhoneProvider.tsx). Carries the record's id and code only.
 */
export const RECORD_REGISTERED_EVENT = 'laboura:record-registered';
const REGISTER_PATHS: Record<string, 'job_seeker' | 'business' | 'referral'> = { '/job-seekers': 'job_seeker', '/businesses': 'business', '/referrals': 'referral' };
function announceRecordRegistered(method: string, path: string, body: unknown): void {
  if (method !== 'POST' || typeof window === 'undefined') return;
  const subjectType = REGISTER_PATHS[path.split('?')[0] ?? ''];
  const created = body as { id?: unknown; code?: unknown } | null;
  if (!subjectType || typeof created?.id !== 'string' || typeof created.code !== 'string') return;
  window.dispatchEvent(new CustomEvent(RECORD_REGISTERED_EVENT, { detail: { subjectType, id: created.id, code: created.code } }));
}
function announceCallPlaced(method: string, path: string): void {
  if (method !== 'POST' || typeof window === 'undefined') return;
  if (placesCall(path)) window.dispatchEvent(new CustomEvent(CALL_PLACED_EVENT));
}

/**
 * Item 37 (3 Dec 2026): a file from the API (a WhatsApp voice note or photo for the inbox), with the
 * staff JWT like every other request. A 401 renews the session once, as apiRequest does.
 */
export async function apiBlob(path: string, retried = false): Promise<Blob> {
  const token = sessionStore.token();
  const response = await fetch(buildUrl(path), { headers: token ? { Authorization: `Bearer ${token}` } : {}, credentials: 'same-origin' });
  if (response.ok) return response.blob();
  const text = await response.text();
  let parsed: unknown = text;
  try {
    parsed = text ? JSON.parse(text) : undefined;
  } catch {
    // keep the text
  }
  if (response.status === 401 && token && !retried && (await refreshSession()) === 'renewed') return apiBlob(path, true);
  throw apiErrorFromBody(response.status, parsed);
}

export const api = {
  get: <T>(path: string, options?: Omit<RequestOptions, 'method' | 'body'>) =>
    apiRequest<T>(path, { ...options, method: 'GET' }),
  post: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, 'method' | 'body'>) =>
    apiRequest<T>(path, { ...options, method: 'POST', body: body ?? {} }),
  put: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, 'method' | 'body'>) =>
    apiRequest<T>(path, { ...options, method: 'PUT', body: body ?? {} }),
  patch: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, 'method' | 'body'>) =>
    apiRequest<T>(path, { ...options, method: 'PATCH', body: body ?? {} }),
  delete: <T>(path: string, options?: Omit<RequestOptions, 'method' | 'body'>) =>
    apiRequest<T>(path, { ...options, method: 'DELETE' }),
};
