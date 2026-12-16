import { sessionStore } from '../../../auth/session';
import { ApiError, apiErrorFromBody } from '../../../lib/api/errors';

/**
 * Sends a form with a file (the bill) to the API with the staff token. The
 * shared client speaks JSON only; uploads go through here.
 */
export async function postForm<T>(path: string, form: FormData): Promise<T> {
  const token = sessionStore.token();
  let response: Response;
  try {
    response = await fetch(path, {
      method: 'POST',
      body: form,
      headers: { Accept: 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiError({ status: 0, messages: ['Could not reach Laboura. Check the internet connection and try again.'], isNetworkError: true });
  }
  const text = await response.text();
  let parsed: unknown = undefined;
  try {
    parsed = text ? JSON.parse(text) : undefined;
  } catch {
    parsed = text;
  }
  if (!response.ok) throw apiErrorFromBody(response.status, parsed);
  return parsed as T;
}

/** Fetches a file the API serves only with the staff token; throws the API's own error otherwise. */
async function fetchWithToken(path: string): Promise<Blob> {
  const token = sessionStore.token();
  const response = await fetch(path, { headers: token ? { Authorization: `Bearer ${token}` } : {}, credentials: 'same-origin' });
  if (!response.ok) {
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      body = undefined;
    }
    throw apiErrorFromBody(response.status, body);
  }
  return response.blob();
}

/** Opens a file the API serves only with the staff token (a bill) in a new tab. */
export async function openWithToken(path: string): Promise<void> {
  const url = URL.createObjectURL(await fetchWithToken(path));
  window.open(url, '_blank', 'noopener');
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Saves a file the API serves only with the staff token to the computer's Downloads, under this name (owner, 16 Dec 2026: letters to print). */
export async function downloadWithToken(path: string, fileName: string): Promise<void> {
  const url = URL.createObjectURL(await fetchWithToken(path));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
