import { useSyncExternalStore } from 'react';
import { api } from '../lib/api/client';

/**
 * What the calling system says became of a call (owner, 28 Dec 2026): an unanswered call is logged by itself and the agent
 * stays where they are; only an answered call needs the outcome box. The browser phone cannot tell the two apart (the
 * agent's own leg is "answered" either way), so this asks GET /call-work/calls/:id until the result is final. Call agent
 * console only. Plain module state, in memory only: no query client, so the phone bar works without one.
 */
export type WhatsAppSent = 'now' | 'earlier' | null;
export interface NoAnswerResult {
  state: 'no_answer';
  /** When the call ended (ISO). */
  at: string;
  /** Only when a WhatsApp really went out: with this call, or earlier today (one a day). */
  whatsapp: WhatsAppSent;
}
export type CallResult = { state: 'waiting' } | { state: 'answered' } | NoAnswerResult;

export const RESULT_POLL_MS = 2000;
/** The WhatsApp is written just after the result: look again this many times, this far apart. */
const WHATSAPP_RECHECKS = 2;
const WHATSAPP_RECHECK_MS = 2500;
const GIVE_UP_MS = 15 * 60_000;
const SENT = ['sent', 'delivered', 'read'];

interface Answer {
  final?: boolean;
  answered?: boolean;
  subjectType?: string | null;
  subjectId?: string | null;
  startedAt?: string | null;
  endedAt?: string | null;
  noAnswer?: { endedAt?: string; whatsapp?: { status: string; at: string } | null } | null;
}

let byCall: Record<string, CallResult> = {};
/** The last unanswered call per person, for the line on their card or row. */
let bySubject: Record<string, NoAnswerResult> = {};
let generation = 0;
const listeners = new Set<() => void>();
const finalListeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function whatsappOf(c: Answer): WhatsAppSent {
  const w = c.noAnswer?.whatsapp;
  if (!w || !SENT.includes(w.status)) return null;
  const from = Date.parse(c.startedAt ?? c.endedAt ?? c.noAnswer?.endedAt ?? '');
  return Number.isFinite(from) && Date.parse(w.at) < from - 5000 ? 'earlier' : 'now';
}

async function ask(callId: string, mine: number, since: number, rechecks: number): Promise<void> {
  const c = await api.get<Answer>(`/call-work/calls/${encodeURIComponent(callId)}`).catch(() => null);
  if (mine !== generation) return;
  const again = (ms: number, left: number) => window.setTimeout(() => void ask(callId, mine, since, left), ms);
  if (!c || c.final !== true) {
    if (byCall[callId]?.state === 'waiting' && Date.now() - since < GIVE_UP_MS) again(RESULT_POLL_MS, rechecks);
    else if (byCall[callId]?.state === 'waiting') delete byCall[callId];
    return;
  }
  const first = byCall[callId]?.state === 'waiting';
  const result: CallResult = c.answered
    ? { state: 'answered' }
    : { state: 'no_answer', at: c.noAnswer?.endedAt ?? c.endedAt ?? new Date().toISOString(), whatsapp: whatsappOf(c) };
  byCall = { ...byCall, [callId]: result };
  if (c.subjectId) {
    const rest = { ...bySubject };
    if (result.state === 'no_answer') rest[c.subjectId] = result;
    else delete rest[c.subjectId];
    bySubject = rest;
  }
  emit();
  if (first) finalListeners.forEach((l) => l());
  if (result.state === 'no_answer' && !result.whatsapp && c.subjectType === 'job_seeker' && rechecks > 0) again(WHATSAPP_RECHECK_MS, rechecks - 1);
}

/** Starts asking what became of this call. Asking twice for the same call does nothing. */
export function followCallResult(callId: string): void {
  if (byCall[callId]) return;
  byCall = { ...byCall, [callId]: { state: 'waiting' } };
  emit();
  void ask(callId, generation, Date.now(), WHATSAPP_RECHECKS);
}

/** Called once for each call whose result has just arrived: the lists on screen are fetched again. */
export function onCallResult(listener: () => void): () => void {
  finalListeners.add(listener);
  return () => {
    finalListeners.delete(listener);
  };
}

export function forgetCallResults(): void {
  generation += 1;
  byCall = {};
  bySubject = {};
  emit();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function useCallResult(callId: string | null): CallResult | null {
  return useSyncExternalStore(subscribe, () => (callId ? (byCall[callId] ?? null) : null));
}

export function useNoAnswer(subjectId: string): NoAnswerResult | null {
  return useSyncExternalStore(subscribe, () => bySubject[subjectId] ?? null);
}
