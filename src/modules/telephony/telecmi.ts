import { timingSafeEqual } from 'crypto';
import { Logger } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { CallStatusEvent } from '../call/call-status.event';
import { RealTelephonyProvider } from './real-telephony.provider';
import {
  InboundCallEvent,
  InboundCallResult,
  OutboundCallParams,
  OutboundCallResult,
  TelephonyCapacity,
  TelephonyProvider,
} from './telephony.interface';

/**
 * TeleCMI (21 Nov fixes, the calling company chosen by the owner), built from
 * TeleCMI's public docs (doc.telecmi.com/chub-india, read 21 Nov 2026):
 * - click to call: `POST https://piopiy.telecmi.com/v1/adminConnect` with
 *   `{ agent_id, token, to, custom }`; TeleCMI rings the agent first, then
 *   the person; the answer carries `request_id`;
 * - call reports (CDR) to our webhook as JSON: `type: "cdr"`, `direction`
 *   inbound / outbound, `status` answered / missed, `cmiuuid`, `from` / `to`,
 *   `user` (the TeleCMI agent), `time` (epoch ms), `answeredsec`, `record`,
 *   `filename`;
 * - recordings: `GET https://piopiy.telecmi.com/v1/play?appid&token&file`.
 *
 * Checked again 4 Dec 2026 (docs/testing/telecmi-research-4dec.md): the
 * documented call reports do NOT carry `custom` or `request_id`, so an outgoing
 * report is matched by our call record id if TeleCMI does echo `custom`, else by
 * TeleCMI's call id, else by the agent (`user` → TELECMI_AGENTS → the staff
 * member with that calling phone) + the number called (`to`) + the time.
 *
 * TeleCMI documents no webhook signature, so the webhook URL carries a key of
 * our own (`?key=`, TELECMI_WEBHOOK_KEY, at least 32 characters) and the
 * `appid` must be ours (TELECMI_APP_ID). Selected by TELEPHONY_PROVIDER_MODE=telecmi.
 *
 * Settings (environment):
 * - TELECMI_APP_ID, TELECMI_SECRET (the app secret, sent as `token`);
 * - TELECMI_AGENTS: JSON from an agent's calling phone (10 digits) to their
 *   TeleCMI agent id, e.g. {"9812300001":"101_1111112"};
 * - TELECMI_WEBHOOK_KEY.
 */
export const TELECMI_CLICK_TO_CALL_URL = 'https://piopiy.telecmi.com/v1/adminConnect';
/**
 * 7 Dec: an account on TeleCMI's newer "chub" platform (dashboard at connle.telecmi.com/chub_app) uses another
 * click-to-call address and other field names (doc.telecmi.com/chub/docs/click-to-call-admin): POST with
 * `user_id`, `secret`, `to` (with 91), `extra_params`, and `webrtc: true` for an agent taking the call in the browser, or `followme: true` + `webrtc: false` to ring the
 * agent's own mobile first (field agents). Chosen by TELECMI_PLATFORM=chub; unset keeps the India address above.
 */
export const TELECMI_CHUB_CLICK_TO_CALL_URL = 'https://rest.telecmi.com/v2/webrtc/click2call';
/** Recording download (doc.telecmi.com/chub-india/docs/play-record): GET with appid, token (app secret) and file. */
export const TELECMI_PLAY_URL = 'https://piopiy.telecmi.com/v1/play';
export const TELECMI_VENDOR = 'telecmi';
/** chub platform: one user's details, including the browser-phone password (doc.telecmi.com/chub/docs/agent-agent-info). */
export const TELECMI_CHUB_USER_GET_URL = 'https://rest.telecmi.com/v2/user/get';
/** chub platform: an agent's status, which decides whether a team call rings him (doc.telecmi.com/chub/docs/agent-status-update). */
export const TELECMI_CHUB_USER_STATUS_URL = 'https://rest.telecmi.com/v2/user/status';
export type TeleCmiUserStatus = 'online' | 'offline' | 'break';
/** TeleCMI's regional phone server the browser phone signs in to (India); TELECMI_SBC overrides. */
export const TELECMI_DEFAULT_SBC = 'sbcind.telecmi.com';

/** What the browser phone needs to sign in as one agent. Handed only to that agent's own signed-in session. */
export interface TeleCmiBrowserLogin {
  userId: string;
  password: string;
  sbc: string;
}

/**
 * 7 Dec: office staff take calls in the browser (TeleCMI's WebRTC "piopiy" phone). The phone signs in with the agent's
 * TeleCMI user id and password; the password is fetched here from TeleCMI with the app secret at the moment it is needed,
 * so it is never stored by us. Null when TeleCMI does not answer with a password.
 */
export async function fetchTeleCmiBrowserLogin(
  agentId: string,
  options: { appId?: string; secret?: string; sbc?: string; fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): Promise<TeleCmiBrowserLogin | null> {
  const appId = options.appId ?? process.env.TELECMI_APP_ID;
  const secret = options.secret ?? process.env.TELECMI_SECRET;
  if (!appId || !secret || !agentId) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 8000);
  try {
    const res = await (options.fetchImpl ?? fetch)(TELECMI_CHUB_USER_GET_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ appid: Number(appId), secret, id: agentId }),
      signal: controller.signal,
    });
    const body = (await res.json().catch(() => ({}))) as { code?: number; agent?: { agent_id?: string; password?: string } };
    const password = body.agent?.password;
    if (!res.ok || (body.code !== undefined && body.code !== 200) || typeof password !== 'string' || !password) return null;
    return { userId: body.agent?.agent_id || agentId, password, sbc: options.sbc ?? process.env.TELECMI_SBC ?? TELECMI_DEFAULT_SBC };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
/**
 * A TeleCMI recording is passed around (job queue, logs) as `telecmi-file:<filename>`,
 * never as the download address: that address carries the app secret in its query,
 * so it is built only at download time (teleCmiRecordingDownloadUrl).
 */
export const TELECMI_RECORDING_REF_PREFIX = 'telecmi-file:';

function tenDigits(phone: unknown): string {
  return String(phone ?? '').replace(/\D/g, '').slice(-10);
}

/**
 * Agents the CEO set on screen (10 Dec 2026), kept in memory by TeleCmiAgentsService (loaded at start, refreshed every
 * half minute and after every change, in the web and the worker process alike). They win over the same phone in the
 * TELECMI_AGENTS server setting, which stays as the fallback.
 */
let screenAgents = new Map<string, string>();
export function setTeleCmiScreenAgents(agents: Map<string, string>): void {
  screenAgents = new Map(agents);
}

/** Calling phone (10 digits) → TeleCMI agent id. With no argument: the screen's agents over the server setting. */
export function teleCmiAgentMap(raw?: string): Map<string, string> {
  const out = new Map<string, string>();
  const text = raw ?? process.env.TELECMI_AGENTS;
  if (text) {
    try {
      const parsed = JSON.parse(text) as Record<string, unknown>;
      for (const [phone, agent] of Object.entries(parsed)) {
        if (typeof agent === 'string' && tenDigits(phone).length === 10) out.set(tenDigits(phone), agent);
      }
    } catch {
      // A broken setting means no agent can call; the error says so at the first call.
    }
  }
  if (raw === undefined) for (const [phone, agent] of screenAgents) out.set(phone, agent);
  return out;
}

/** The TeleCMI agent id → the calling phone it is set for in TELECMI_AGENTS (10 digits), or null. */
export function teleCmiAgentPhone(agentId: string | null | undefined, agents: Map<string, string> = teleCmiAgentMap()): string | null {
  if (!agentId) return null;
  for (const [phone, agent] of agents) if (agent === agentId) return phone;
  return null;
}

/** A recording file name as TeleCMI sends it (`1570...._1111113.mp3`): letters, digits, `._-`, .mp3 or .wav. */
export function safeTeleCmiFilename(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const name = value.trim();
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,200}\.(mp3|wav)$/i.test(name) && !name.includes('..') ? name : null;
}

/**
 * `telecmi-file:<filename>` → the download address with the app id and secret
 * (TELECMI_APP_ID, TELECMI_SECRET). Null for anything else or when either is missing.
 */
export function teleCmiRecordingDownloadUrl(
  ref: string,
  appId: string | undefined = process.env.TELECMI_APP_ID,
  secret: string | undefined = process.env.TELECMI_SECRET,
): string | null {
  if (!ref.startsWith(TELECMI_RECORDING_REF_PREFIX)) return null;
  const file = safeTeleCmiFilename(ref.slice(TELECMI_RECORDING_REF_PREFIX.length));
  if (!file || !appId || !secret) return null;
  const url = new URL(TELECMI_PLAY_URL);
  url.searchParams.set('appid', appId);
  url.searchParams.set('token', secret);
  url.searchParams.set('file', file);
  return url.toString();
}

export interface TeleCmiOptions {
  appId?: string;
  secret?: string;
  agents?: Map<string, string>;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  /** 'chub' for the newer platform's click-to-call; anything else keeps the India address. */
  platform?: string;
}

export class TeleCmiTelephonyProvider implements TelephonyProvider {
  private readonly logger = new Logger(TeleCmiTelephonyProvider.name);
  /** Missed calls are kept exactly as with the other vendor (idempotent CallbackTask). */
  private readonly inbound: RealTelephonyProvider;
  private readonly secret: string;
  /** Fixed agents for a test; otherwise read at each call, so a change on screen is used at once. */
  private readonly fixedAgents: Map<string, string> | undefined;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly chub: boolean;

  constructor(prisma: PrismaService, audit: AuditService, options: TeleCmiOptions = {}) {
    this.inbound = new RealTelephonyProvider(prisma, audit, { vendor: TELECMI_VENDOR });
    this.secret = options.secret ?? process.env.TELECMI_SECRET ?? '';
    this.fixedAgents = options.agents;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 10_000;
    this.chub = (options.platform ?? process.env.TELECMI_PLATFORM ?? '').toLowerCase() === 'chub';
  }

  handleInboundCall(event: InboundCallEvent): Promise<InboundCallResult> {
    return this.inbound.handleInboundCall(event);
  }

  async initiateOutboundCall(params: OutboundCallParams): Promise<OutboundCallResult> {
    const failed = (error: string): OutboundCallResult => ({ callId: '', status: 'failed', recordingEnabled: false, consentAnnounced: false, error });
    const agentId = (this.fixedAgents ?? teleCmiAgentMap()).get(tenDigits(params.agentPhone));
    if (!agentId) return failed('No TeleCMI agent is set for this calling phone (CEO > Calling agents)');
    if (!this.secret) return failed('TELECMI_SECRET is not set');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const callRecordId = params.metadata?.callRecordId ?? '';
      const res = await this.fetchImpl(this.chub ? TELECMI_CHUB_CLICK_TO_CALL_URL : TELECMI_CLICK_TO_CALL_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          this.chub
            ? {
                user_id: agentId,
                secret: this.secret,
                to: Number(`91${tenDigits(params.customerPhone)}`),
                extra_params: { custom: callRecordId },
                // 7 Dec (owner): office agents take the call in the browser (webrtc), nothing rings on their phone; only field
                // agents have their own mobile rung first (follow-me) and then the person.
                webrtc: params.ringMode !== 'mobile',
                followme: params.ringMode === 'mobile',
              }
            : {
                agent_id: agentId,
                token: this.secret,
                to: tenDigits(params.customerPhone),
                // Echoed back so the call report finds our call (to confirm with TeleCMI: see DEPLOY.md).
                custom: callRecordId,
              },
        ),
        signal: controller.signal,
      });
      const body = (await res.json().catch(() => ({}))) as { code?: number; msg?: string; request_id?: string };
      if (!res.ok || (body.code !== undefined && body.code !== 200) || !body.request_id) {
        this.logger.warn(`TeleCMI click to call refused: ${res.status} ${body.msg ?? ''}`);
        return failed(`TeleCMI refused the call (${res.status}${body.msg ? `: ${body.msg}` : ''})`);
      }
      // 7 Dec: TeleCMI's click-to-call has no announcement setting, so nothing is played to the person yet.
      return { callId: body.request_id, status: 'initiated', recordingEnabled: params.recordCall ?? true, consentAnnounced: false };
    } catch (err) {
      this.logger.warn(`TeleCMI click to call failed: ${(err as Error).message}`);
      return failed('TeleCMI could not be reached');
    } finally {
      clearTimeout(timer);
    }
  }

  getCapacity(): TelephonyCapacity {
    const channels = parseInt(process.env.TELEPHONY_CHANNELS || '60', 10);
    return { concurrentChannels: channels, maxAgentsSupported: channels, vendor: TELECMI_VENDOR };
  }

  supportsThreeWayCalls(): boolean {
    return false;
  }
}

// ------------------------------------------------------------------ webhook

/** The webhook key in the URL matches TELECMI_WEBHOOK_KEY (constant-time); no key set = refused. */
export function teleCmiKeyMatches(key: string | undefined, expected: string | undefined = process.env.TELECMI_WEBHOOK_KEY): boolean {
  if (!expected || expected.length < 32 || typeof key !== 'string') return false;
  const a = Buffer.from(key);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export type TeleCmiReport =
  | { kind: 'missed_inbound'; callId: string; callerPhone: string; at: Date; conversationId?: string }
  | {
      kind: 'status';
      /** TeleCMI's id linking the live ring events of this call, when the report carries it. */
      conversationId?: string;
      event: CallStatusEvent;
      callRecordId: string | null;
      agentId: string | null;
      /** The other side's number: `to` on an outgoing call, `from` on an incoming one (never logged). */
      otherPhone: string | null;
    }
  | {
      /**
       * 26 Dec 2026: a live "call notification" event while a call is ringing (never a call report). `leg: 'caller'` is the
       * caller's own event (TeleCMI: `waiting`, with `from`); `leg: 'agent'` is TeleCMI's call to one agent (`user`, linked to
       * the caller's event by `conversationId`). The number is used in memory only (never saved, never logged).
       */
      kind: 'ringing';
      leg: 'caller' | 'agent';
      callId: string | null;
      conversationId: string | null;
      /** The caller's number: only on the caller's own event. */
      callerPhone: string | null;
      /** The TeleCMI agent named by the event, or null when it names none. */
      agentId: string | null;
    }
  | { kind: 'ignored'; reason: string };

function str(v: unknown): string | null {
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  if (typeof v === 'string' && v.trim()) return v.trim();
  return null;
}

/** A report more than this far from now (either way) is refused: no replayed or forged old reports. */
export const TELECMI_REPORT_MAX_SKEW_MS = 24 * 60 * 60 * 1000;

/** 10 to 13 digits (a national number with or without 0 / 91): anything else is junk. */
export function plausiblePhone(value: string): boolean {
  const digits = value.replace(/\D/g, '');
  return /^[+\d\s()-]+$/.test(value) && digits.length >= 10 && digits.length <= 13;
}

/** A live ring event older than this is not shown to anyone (an agent never gets a pop-up for a call that is long over). */
export const TELECMI_RING_MAX_AGE_MS = 5 * 60 * 1000;

/** What a live event's status word says when a call has just arrived or is ringing an agent (TeleCMI documents `waiting`; the others are tolerated). */
const RING_WORDS = new Set(['waiting', 'ringing', 'ring', 'started', 'start', 'incoming', 'init', 'initiated', 'calling', 'new']);
const CALLER_FIELDS = ['from', 'caller', 'cli', 'ani', 'number', 'caller_number', 'from_number'];
const AGENT_FIELDS = ['user', 'agent_id', 'agent', 'agentid', 'user_id'];
const CALL_ID_FIELDS = ['cmiuuid', 'uuid', 'call_id', 'callid'];

function firstText(payload: Record<string, unknown>, fields: string[]): string | null {
  for (const field of fields) {
    const value = str(payload[field]);
    if (value) return value;
  }
  return null;
}

/**
 * Marks of a call WE placed (doc.telecmi.com/chub/docs/live-outgoing-out-started: `request_id`, `callerid`,
 * `extra_params.click2call`; its CDR also `click_to_call`). An incoming call's events carry none of them.
 */
function isOurOwnCall(payload: Record<string, unknown>): boolean {
  const extra = payload.extra_params;
  const clickToCall = payload.click_to_call ?? (typeof extra === 'string' ? extra.includes('click2call') : (extra as Record<string, unknown> | null | undefined)?.click2call);
  return Boolean(str(payload.request_id) || str(payload.callerid) || (clickToCall && clickToCall !== 'false'));
}

/** The caller's number on a live event, or null. */
function liveCallerPhone(payload: Record<string, unknown>): string | null {
  return CALLER_FIELDS.map((f) => str(payload[f])).find((v): v is string => Boolean(v) && plausiblePhone(v as string)) ?? null;
}

/**
 * A live event (the dashboard's "Call Notification" webhook; anything that is not an end-of-call report) → a `ringing` event
 * when it says a call has arrived or is ringing an agent, else `ignored: not a call report`. TeleCMI's documents
 * (doc.telecmi.com/chub/docs/live-incoming-waiting and live-outgoing-started, read 28 Dec 2026):
 * - the caller, leg A: `type: event`, `direction: inbound`, `status: waiting`, `from`, `to`, no `leg`;
 * - each agent rung on an incoming call, leg B: `leg: "b"`, `status: started`, `direction: "outbound"` (!), `team`, `user`
 *   (`<extension>_<app id>`), the same `conversation_uuid`.
 * Other likely field names are still accepted and an unknown payload never throws.
 */
function mapLiveEvent(payload: Record<string, unknown>, appId: string | undefined, now: Date): TeleCmiReport {
  const notARing: TeleCmiReport = { kind: 'ignored', reason: 'not a call report' };
  const type = str(payload.type)?.toLowerCase() ?? null;
  const word = (firstText(payload, ['status', 'event', 'state', 'call_status', 'call_state']) ?? (type && type !== 'event' ? type : null))?.toLowerCase() ?? null;
  if (!word || !RING_WORDS.has(word)) return notARing;
  const direction = str(payload.direction)?.toLowerCase() ?? null;
  const outbound = direction === 'outbound' || direction === 'outgoing' || direction === 'out';
  const agentId = firstText(payload, AGENT_FIELDS);
  const conversationId = str(payload.conversation_uuid) ?? str(payload.conversationid);
  const legLetter = str(payload.leg)?.toLowerCase() ?? null;
  const ours = isOurOwnCall(payload);
  // A team (ring group) ringing one of its agents for an incoming call.
  const teamLeg = legLetter === 'b' && Boolean(agentId && str(payload.team)) && !ours;
  // Any other outgoing event with a `leg`, of no agent, or of our own click to call is a call placed by us, never a ring.
  if (outbound && !teamLeg && (legLetter || !agentId || ours)) return notARing;
  const leg: 'caller' | 'agent' = outbound || teamLeg ? 'agent' : 'caller';
  if (leg === 'agent' && !conversationId) return { kind: 'ignored', reason: 'agent ring without a conversation id' };
  let callerPhone: string | null = null;
  if (leg === 'caller') {
    callerPhone = liveCallerPhone(payload);
    if (!callerPhone) return { kind: 'ignored', reason: 'ring with no valid number' };
  }
  const app = str(payload.appid) ?? str(payload.app_id);
  if (!appId) return { kind: 'ignored', reason: 'app id not set' };
  if (app !== appId) return { kind: 'ignored', reason: 'another app' };
  const rawTime = Number(payload.time);
  if (Number.isFinite(rawTime) && rawTime > 0) {
    const timeMs = rawTime < 1e11 ? rawTime * 1000 : rawTime;
    if (Math.abs(timeMs - now.getTime()) > TELECMI_RING_MAX_AGE_MS) return { kind: 'ignored', reason: 'ring event out of range' };
  }
  return { kind: 'ringing', leg, callId: firstText(payload, CALL_ID_FIELDS) ?? conversationId, conversationId, callerPhone, agentId };
}

/**
 * One TeleCMI call report → what Laboura does with it. A live event is used only when it says a call is ringing
 * (26 Dec 2026, so the call bar can show the number); every other live event is ignored (the CDR at the end of each call is
 * enough for the lists).
 */
export function mapTeleCmiReport(
  payload: Record<string, unknown>,
  appId: string | undefined = process.env.TELECMI_APP_ID,
  now: Date = new Date(),
): TeleCmiReport {
  if (str(payload.type) !== 'cdr') return mapLiveEvent(payload, appId, now);
  const app = str(payload.appid) ?? str(payload.app_id);
  // Our app id is required: without it set, or for another app, nothing is accepted.
  if (!appId) return { kind: 'ignored', reason: 'app id not set' };
  if (app !== appId) return { kind: 'ignored', reason: 'another app' };
  const callId = str(payload.cmiuuid);
  if (!callId) return { kind: 'ignored', reason: 'no call id' };
  const conversationId = str(payload.conversation_uuid) ?? str(payload.conversationid);
  const conversation = conversationId ? { conversationId } : {};
  const direction = str(payload.direction);
  const status = str(payload.status);
  // Epoch milliseconds in TeleCMI's samples; epoch seconds accepted too (a value below 10^11 is seconds).
  const rawTime = Number(payload.time);
  const timeMs = Number.isFinite(rawTime) && rawTime > 0 && rawTime < 1e11 ? rawTime * 1000 : rawTime;
  if (!Number.isFinite(timeMs) || timeMs <= 0) return { kind: 'ignored', reason: 'no report time' };
  const at = new Date(timeMs);
  if (Math.abs(at.getTime() - now.getTime()) > TELECMI_REPORT_MAX_SKEW_MS) return { kind: 'ignored', reason: 'report time out of range' };
  // 7 Dec (test calls): TeleCMI sends one report per leg. `leg: "a"` is the first leg of an outgoing call, the
  // calling agent's own phone or browser; `leg: "b"` is the person we called. The agent's leg says "answered" the
  // moment the agent's browser connects, so it must never decide whether the PERSON answered (TeleCMI's own call
  // log said "No Answer" for calls we had saved as answered). Only the person's leg decides answered / talk time.
  const leg = str(payload.leg)?.toLowerCase() ?? null;
  const agentLeg = direction === 'outbound' && leg === 'a';
  if (agentLeg && status === 'answered') return { kind: 'ignored', reason: 'agent leg (the person\'s leg decides)' };
  const answered = status === 'answered';
  const seconds = Number(payload.answeredsec);
  const duration = Number.isFinite(seconds) && seconds >= 0 ? Math.trunc(seconds) : answered ? null : 0;
  if (direction === 'inbound' && status === 'missed') {
    const from = str(payload.from);
    if (!from || !plausiblePhone(from)) return { kind: 'ignored', reason: 'missed call with no valid number' };
    return { kind: 'missed_inbound', callId: `telecmi:${callId}`, callerPhone: from, at, ...conversation };
  }
  if (direction !== 'inbound' && direction !== 'outbound') return { kind: 'ignored', reason: 'unknown direction' };
  if (status !== 'answered' && status !== 'missed') return { kind: 'ignored', reason: `status ${status ?? 'missing'}` };
  const custom = str(payload.custom) ?? str((payload.extra_params as Record<string, unknown> | undefined)?.callRecordId);
  const other = str(direction === 'outbound' ? payload.to : payload.from);
  // TeleCMI sends `record: "true"` and the file name; the file is fetched later through the play API.
  // 8 Dec: the flag may arrive as the text "true" or as a JSON true; `str` drops booleans, which lost every real recording.
  const recordOn = payload.record === true || str(payload.record) === 'true';
  const file = answered && recordOn ? safeTeleCmiFilename(payload.filename) : null;
  return {
    kind: 'status',
    ...conversation,
    callRecordId: direction === 'outbound' ? custom : null,
    agentId: str(payload.user),
    otherPhone: other && plausiblePhone(other) ? other : null,
    event: {
      provider: TELECMI_VENDOR,
      // Outbound: the click-to-call request id if TeleCMI echoes it, else the call's own id.
      providerCallId: direction === 'outbound' ? (str(payload.request_id) ?? callId) : `telecmi:${callId}`,
      status: answered ? 'completed' : 'no_answer',
      answered,
      startedAt: at,
      answeredAt: answered ? at : null,
      endedAt: duration !== null ? new Date(at.getTime() + duration * 1000) : at,
      durationSec: duration,
      recordingUrl: file ? `${TELECMI_RECORDING_REF_PREFIX}${file}` : null,
      direction,
    },
  };
}

/**
 * 17 Dec 2026: a call to the company number rings only the agents TeleCMI holds as "online" (Live feed, User feed), and
 * signing the browser phone in does not change that status, so incoming calls were going unanswered as "missed". The
 * agent's own console sets it: online while the phone is ready and he is Active, break on a break, offline otherwise.
 * True when TeleCMI took the change.
 */
export async function setTeleCmiUserStatus(
  agentId: string,
  status: TeleCmiUserStatus,
  options: { appId?: string; secret?: string; fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): Promise<boolean> {
  const appId = options.appId ?? process.env.TELECMI_APP_ID;
  const secret = options.secret ?? process.env.TELECMI_SECRET;
  if (!appId || !secret || !agentId) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 8000);
  try {
    const res = await (options.fetchImpl ?? fetch)(TELECMI_CHUB_USER_STATUS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ appid: Number(appId), secret, id: agentId, status }),
      signal: controller.signal,
    });
    const body = (await res.json().catch(() => ({}))) as { code?: number };
    return res.ok && (body.code === undefined || body.code === 200);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

// ------------------------------------------------------------------ live-event shapes (diagnostic)

/** What one live event looked like, with no phone number, call id, name or payload value that could hold one. */
export interface TeleCmiLiveShape {
  keys: string[];
  type: string | null;
  statusWord: string | null;
  direction: string | null;
  leg: string | null;
  hasTeam: boolean;
  callerPresent: boolean;
  agentField: string | null;
  agentId: string | null;
  appIdMatch: boolean;
}

/** Letters only, so a value with digits (a number, an id) is never kept. */
function word(v: unknown): string | null {
  return typeof v === 'string' && /^[A-Za-z][A-Za-z _-]{0,29}$/.test(v.trim()) ? v.trim().toLowerCase() : null;
}

export function teleCmiLiveShape(payload: Record<string, unknown>, appId: string | undefined = process.env.TELECMI_APP_ID): TeleCmiLiveShape {
  const agentField = AGENT_FIELDS.find((f) => str(payload[f])) ?? null;
  const agent = agentField ? str(payload[agentField]) : null;
  return {
    keys: Object.keys(payload)
      .filter((k) => /^[A-Za-z_][A-Za-z0-9_]{0,39}$/.test(k) && !/\d{5}/.test(k))
      .slice(0, 40),
    type: word(payload.type),
    statusWord: ['status', 'event', 'state', 'call_status', 'call_state'].map((f) => word(payload[f])).find(Boolean) ?? null,
    direction: word(payload.direction),
    leg: word(payload.leg),
    hasTeam: Boolean(str(payload.team)),
    callerPresent: Boolean(liveCallerPhone(payload)),
    agentField,
    // Only TeleCMI's agent id form (`5007_33339475`, or a short extension): too short either side to be a phone number.
    agentId: agent && /^\d{1,6}(_\d{4,9})?$/.test(agent) ? agent : null,
    appIdMatch: Boolean(appId) && (str(payload.appid) ?? str(payload.app_id)) === appId,
  };
}
