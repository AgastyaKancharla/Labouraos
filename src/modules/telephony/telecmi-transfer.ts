import { Logger } from '@nestjs/common';
import { fetchTeleCmiBrowserLogin } from './telecmi';

/**
 * Three-way calls and hand-overs through TeleCMI's Call Transfer API (28 Dec 2026; doc.telecmi.com/chub/docs/transfer-overview,
 * transfer-start, transfer-control). It replaces the browser phone's own transfer / merge / cancel (a socket and key
 * tones), which failed without a word; TeleCMI says never to mix the two on one call.
 *
 * TeleCMI acts with the AGENT's token, so only a call that agent is on can be touched. The token and the password it is
 * made from stay on the server. The answer is read from `code` in the body, whatever the HTTP status.
 */
export const TELECMI_USER_LOGIN_URL = 'https://rest.telecmi.com/v2/user/login';
export const TELECMI_TRANSFER_URL = 'https://rest.telecmi.com/v2/user/transfer';
export const TELECMI_TRANSFER_CONTROL_URL = 'https://rest.telecmi.com/v2/user/transfer/control';
/** TeleCMI's token lasts 30 days; ours is asked for again well before. */
const TOKEN_KEEP_MS = 12 * 60 * 60_000;
const TIMEOUT_MS = 8000;

export type TransferAction = 'merge' | 'cancel';
export interface TransferAnswer {
  ok: boolean;
  /** TeleCMI's code, or null when it did not answer. */
  code: number | null;
  /** Why not, in TeleCMI's words with numbers and ids hidden; null when it went through. */
  reason: string | null;
  /** The second person may be ringing although this is not a plain yes (TeleCMI was slow, or one is already going on). */
  maybeCalling?: boolean;
}

const logger = new Logger('TeleCmiTransfer');
const tokens = new Map<string, { token: string; until: number }>();
export function forgetTeleCmiTokens(): void {
  tokens.clear();
}

/** The call's id as the browser phone knows it. */
export function isTransferCallId(value: unknown): value is string {
  return typeof value === 'string' && /^[\x21-\x7E]{6,200}$/.test(value);
}

/** Who may be called: an Indian mobile with 91 in front, or a colleague's extension. */
export function isTransferTarget(value: unknown): value is string {
  return typeof value === 'string' && /^(91[6-9]\d{9}|\d{2,6})$/.test(value);
}

/** TeleCMI's words without phone numbers or call ids. */
function safeReason(value: unknown): string {
  const text = typeof value === 'string' ? value : '';
  return text.replace(/[0-9a-f]{8}-[0-9a-f-]{20,}/gi, '…').replace(/\d(?:[\d\s-]{3,})\d/g, '…').replace(/\s+/g, ' ').trim().slice(0, 120);
}

async function post(url: string, body: unknown, token?: string): Promise<Record<string, unknown> & { code: number | null }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { 'x-access-token': token } : {}) },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown> | null;
    const code = Number(data?.code);
    return { ...(data ?? {}), code: data?.code !== undefined && Number.isFinite(code) ? code : res.ok ? null : res.status };
  } catch {
    return { code: null };
  } finally {
    clearTimeout(timer);
  }
}

/** The agent's token, else why not. */
async function agentToken(agentId: string): Promise<{ token: string } | { reason: string }> {
  const kept = tokens.get(agentId);
  if (kept && kept.until > Date.now()) return { token: kept.token };
  const login = await fetchTeleCmiBrowserLogin(agentId);
  if (!login) return { reason: 'TeleCMI did not give this agent\'s sign-in' };
  const answer = await post(TELECMI_USER_LOGIN_URL, { id: login.userId, password: login.password });
  if (answer.code === null || answer.code >= 500) return { reason: 'TeleCMI did not answer' };
  if (answer.code !== 200 || typeof answer.token !== 'string' || !answer.token) return { reason: 'TeleCMI did not let this agent sign in' };
  tokens.set(agentId, { token: answer.token, until: Date.now() + TOKEN_KEEP_MS });
  return { token: answer.token };
}

async function asAgent(agentId: string, what: string, url: string, body: unknown): Promise<TransferAnswer> {
  for (let attempt = 0; ; attempt += 1) {
    const signIn = await agentToken(agentId);
    if ('reason' in signIn) {
      logger.warn(`${what}: ${signIn.reason}`);
      return { ok: false, code: null, reason: signIn.reason };
    }
    const answer = await post(url, body, signIn.token);
    // An old token (the TeleCMI user was changed or made again): once more with a new one. Neither answer dialled anyone.
    const oldToken = answer.code === 407 || (answer.code === 404 && /not found for agent/i.test(String(answer.msg ?? '')));
    if (oldToken && attempt === 0) {
      tokens.delete(agentId);
      continue;
    }
    const ok = answer.code !== null && answer.code >= 200 && answer.code < 300;
    const reason = ok ? null : safeReason(answer.msg ?? answer.message) || 'TeleCMI did not answer';
    // The code and the hidden reason only: never a number, a call id or a token.
    logger.log(`${what}: code ${answer.code ?? 'none'}${reason ? ` (${reason})` : ''}`);
    const maybeCalling = !ok && (answer.code === null || /already in progress/i.test(String(answer.msg ?? '')));
    return { ok, code: answer.code, reason, ...(maybeCalling ? { maybeCalling } : {}) };
  }
}

/** Puts the person on hold and calls `to`. "ok" means TeleCMI is dialling, not that anyone answered. */
export function startTeleCmiTransfer(agentId: string, callId: string, to: string): Promise<TransferAnswer> {
  return asAgent(agentId, 'Transfer start', TELECMI_TRANSFER_URL, { cmiuuid: callId, to, type: 'attended' });
}

/** `merge` = all three talk; `cancel` = the second person is dropped and the first comes back. */
export function controlTeleCmiTransfer(agentId: string, callId: string, action: TransferAction): Promise<TransferAnswer> {
  return asAgent(agentId, `Transfer ${action}`, TELECMI_TRANSFER_CONTROL_URL, { cmiuuid: callId, action });
}
