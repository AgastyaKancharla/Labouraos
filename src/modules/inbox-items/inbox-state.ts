import { CONTACT_OUTCOMES, ContactOutcomeCode, OutcomeGroup } from '../contact-outcome/contact-outcomes';
import { nextRetryAt } from '../call/call-retry-time';

/**
 * Overnight build, 21 Dec 2026: "what do we owe this person" for ONE phone number, as a pure function of facts read
 * from today's tables (WhatsApp chat, missed calls, calls, outcomes). No database and no clock in here: the projector
 * loads the facts, the caller passes `now`. Rules are the owner-approved ones in inbox-scale-plan.md (5.3 and the
 * OWNER DECISIONS).
 */
export const INBOX_STATES = ['new', 'waiting_us', 'tried', 'waiting_them', 'call_back', 'done'] as const;
export type InboxState = (typeof INBOX_STATES)[number];
export type InboxKind = 'job' | 'staff' | 'unsure';

export const AUTO_DONE_TRIES = 3;
export const AUTO_DONE_SILENCE_MS = 48 * 60 * 60 * 1000;
export const AGING_OFFICE_MINUTES = 4 * 60;
export const AGING_BONUS = 10;
export const NO_REPLY_DONE_REASON = 'no_reply';

export interface InboxChatFacts {
  assignedStaffId: string | null;
  assignedAt: Date | null;
  assignmentReason: string | null;
  /** The first message not yet answered by a person; null once an agent replied. */
  waitingSince: Date | null;
  lastInboundAt: Date | null;
  lastOutboundAt: Date | null;
  lastMessageAt: Date | null;
  botStep: string | null;
  /** botAnswers.kind (job / staff / unsure) when the bot asked. */
  botKind: string | null;
  /** botAnswers.ended, e.g. 'call_me'. */
  botEnded: string | null;
}

export interface InboxCallbackFacts {
  createdAt: Date;
  /** Not completed. */
  open: boolean;
  assignedToStaffId: string | null;
  assignedAt: Date | null;
  assignmentReason: string | null;
}

export interface InboxCallFacts {
  /** startedAt, else createdAt. */
  at: Date;
  direction: 'inbound' | 'outbound';
  answered: boolean;
  staffId: string | null;
}

export interface InboxOutcomeFacts {
  code: ContactOutcomeCode;
  /** createdAt, or correctedAt when it was corrected later. */
  at: Date;
  followUpAt: Date | null;
}

export interface InboxFacts {
  /** The matched record, when there is one. */
  record: { type: 'job_seeker' | 'business' | 'referral'; id: string; paid: boolean } | null;
  chat: (InboxChatFacts & { id: string }) | null;
  /** Missed calls of the last 14 days (every status) for this number. */
  callbacks: InboxCallbackFacts[];
  /** Calls of the last 14 days with this number (either direction). */
  calls: InboxCallFacts[];
  /** Messages a person sent (sentByStaffId set) in the last 14 days: when, and who. */
  humanMessages: Array<{ at: Date; staffId: string }>;
  /** A person ever wrote to this number, or ever spoke to them on a call, or an outcome was saved. */
  humanContactEver: boolean;
  /** A person ever sent a WhatsApp message to this number (any age). */
  humanOutboundEver: boolean;
  /** The newest outcome for this number or record (any age). */
  outcome: InboxOutcomeFacts | null;
}

export interface InboxItemFields {
  subjectType: string | null;
  subjectId: string | null;
  conversationId: string | null;
  kind: InboxKind;
  state: InboxState;
  doneReason: string | null;
  needsReply: boolean;
  needsCall: boolean;
  waitingSince: Date | null;
  dueAt: Date | null;
  priority: number;
  ownerStaffId: string | null;
  ownerSince: Date | null;
  ownerReason: string | null;
  ownerConflict: boolean;
  lastHandledByStaffId: string | null;
  missedRings: number;
  callTries: number;
  answeredOnWhatsAppAt: Date | null;
  lastInboundAt: Date | null;
  lastOutboundAt: Date | null;
  lastEventAt: Date | null;
  lastEventKind: string | null;
}

const ms = (d: Date | null | undefined) => (d ? d.getTime() : -Infinity);
const latest = (...dates: Array<Date | null | undefined>): Date | null => {
  let best: Date | null = null;
  for (const d of dates) if (d && (!best || d.getTime() > best.getTime())) best = d;
  return best;
};
const earliest = (...dates: Array<Date | null | undefined>): Date | null => {
  let best: Date | null = null;
  for (const d of dates) if (d && (!best || d.getTime() < best.getTime())) best = d;
  return best;
};

function groupOf(code: ContactOutcomeCode): OutcomeGroup | null {
  return CONTACT_OUTCOMES.find((o) => o.code === code)?.group ?? null;
}

export function inboxKind(facts: InboxFacts): InboxKind {
  if (facts.record?.type === 'job_seeker') return 'job';
  if (facts.record?.type === 'business') return 'staff';
  const botKind = facts.chat?.botKind;
  return botKind === 'job' || botKind === 'staff' ? botKind : 'unsure';
}

/** The band of the hand-out (owner decision 2). */
export function inboxPriority(facts: InboxFacts, missedRings: number): number {
  const kind = inboxKind(facts);
  if (facts.record?.paid) return 100;
  if (facts.record?.type === 'business' || kind === 'staff') return 90;
  if (missedRings >= 3 || facts.chat?.botEnded === 'call_me' || facts.chat?.botStep === 'call_me') return 80;
  if (facts.record) return 70;
  if (facts.chat?.botStep === 'done') return 60;
  return 50;
}

/** What we owe this person today. `now` is passed in (injectable clock). */
export function deriveInboxItem(facts: InboxFacts, now: Date): InboxItemFields {
  const chat = facts.chat;
  const openCallbacks = facts.callbacks.filter((c) => c.open).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const needsReply = Boolean(chat?.waitingSince);
  const needsCall = openCallbacks.length > 0;
  const missedRings = facts.callbacks.length;

  const oldestOpen = openCallbacks[0] ?? null;
  const newestOpen = openCallbacks[openCallbacks.length - 1] ?? null;
  const humanSorted = [...facts.humanMessages].sort((a, b) => a.at.getTime() - b.at.getTime());
  const lastHuman = humanSorted[humanSorted.length - 1] ?? null;

  // Owner decision 3: a staff WhatsApp message after the oldest open missed call = "answered on WhatsApp" (shown, never a call back).
  const answeredOnWhatsAppAt = needsCall && oldestOpen ? humanSorted.find((m) => m.at.getTime() > oldestOpen.createdAt.getTime())?.at ?? null : null;

  const waitingSince = needsReply || needsCall ? earliest(needsReply ? chat?.waitingSince : null, needsCall ? oldestOpen?.createdAt : null) : null;

  // Inbound = a chat message from them, a missed call, or an incoming call.
  const lastInboundAt = latest(chat?.lastInboundAt, ...facts.callbacks.map((c) => c.createdAt), ...facts.calls.filter((c) => c.direction === 'inbound').map((c) => c.at));

  const outboundCalls = facts.calls.filter((c) => c.direction === 'outbound' && c.staffId).sort((a, b) => a.at.getTime() - b.at.getTime());
  const triesSinceInbound = outboundCalls.filter((c) => !c.answered && c.at.getTime() > ms(lastInboundAt));
  const callTries = triesSinceInbound.length;
  const lastCallSinceInbound = outboundCalls.filter((c) => c.at.getTime() > ms(lastInboundAt)).pop() ?? null;
  const lastTryUnanswered = Boolean(lastCallSinceInbound && !lastCallSinceInbound.answered);

  // Owner: the chat's agent, else the newest open missed call's agent.
  const chatOwner = chat?.assignedStaffId ?? null;
  const callOwner = newestOpen?.assignedToStaffId ?? null;
  const ownerStaffId = chatOwner ?? callOwner;
  const ownerConflict = Boolean(chatOwner && callOwner && chatOwner !== callOwner);
  const ownerSince = chatOwner ? chat?.assignedAt ?? null : callOwner ? newestOpen?.assignedAt ?? null : null;
  const ownerReason = chatOwner ? chat?.assignmentReason ?? null : callOwner ? newestOpen?.assignmentReason ?? null : null;

  // State.
  let state: InboxState;
  let doneReason: string | null = null;
  let dueAt: Date | null = null;
  const outcome = facts.outcome && facts.outcome.at.getTime() > ms(lastInboundAt) ? facts.outcome : null;
  const group = outcome ? groupOf(outcome.code) : null;
  const owed = needsReply || needsCall;
  if (outcome && group && (group === 'won' || group === 'closed' || group === 'dead')) {
    state = 'done';
    doneReason = outcome.code;
  } else if (outcome && outcome.code === 'call_back' && outcome.followUpAt) {
    state = 'call_back';
    dueAt = outcome.followUpAt;
  } else if (outcome && group === 'later') {
    // future (and a call_back that somehow has no time): they are waited for.
    state = 'waiting_them';
  } else if (owed) {
    if (callTries >= 1 && lastTryUnanswered && !needsReply && lastCallSinceInbound) {
      state = 'tried';
      dueAt = nextRetryAt(lastCallSinceInbound.at);
    } else {
      state = facts.humanContactEver ? 'waiting_us' : 'new';
    }
  } else {
    state = facts.humanOutboundEver ? 'waiting_them' : 'new';
  }

  // Owner decision 9: three tries and 48 hours of silence = "Done, no reply" (display only; the chat is never closed).
  if ((state === 'new' || state === 'waiting_us' || state === 'tried') && callTries >= AUTO_DONE_TRIES && now.getTime() - ms(lastInboundAt) >= AUTO_DONE_SILENCE_MS) {
    state = 'done';
    doneReason = NO_REPLY_DONE_REASON;
    dueAt = null;
  }

  const lastEvent = lastEventOf(facts, lastInboundAt);

  return {
    subjectType: facts.record?.type ?? null,
    subjectId: facts.record?.id ?? null,
    conversationId: chat?.id ?? null,
    kind: inboxKind(facts),
    state,
    doneReason,
    needsReply,
    needsCall,
    waitingSince,
    dueAt,
    priority: inboxPriority(facts, missedRings),
    ownerStaffId,
    ownerSince,
    ownerReason,
    ownerConflict,
    lastHandledByStaffId: lastHuman?.staffId ?? null,
    missedRings,
    callTries,
    answeredOnWhatsAppAt,
    lastInboundAt,
    lastOutboundAt: chat?.lastOutboundAt ?? null,
    lastEventAt: lastEvent.at,
    lastEventKind: lastEvent.kind,
  };
}

function lastEventOf(facts: InboxFacts, lastInboundAt: Date | null): { at: Date | null; kind: string | null } {
  const candidates: Array<{ at: Date | null | undefined; kind: string }> = [
    { at: facts.chat?.lastMessageAt ?? facts.chat?.lastInboundAt, kind: 'message' },
    { at: latest(...facts.callbacks.map((c) => c.createdAt)), kind: 'missed_call' },
    { at: latest(...facts.calls.map((c) => c.at)), kind: 'call' },
    { at: facts.outcome?.at, kind: 'outcome' },
    { at: lastInboundAt, kind: 'inbound' },
  ];
  let best: { at: Date | null; kind: string | null } = { at: null, kind: null };
  for (const c of candidates) if (c.at && (!best.at || c.at.getTime() > best.at.getTime())) best = { at: c.at, kind: c.kind };
  return best;
}

/**
 * The band plus 10 when the person has waited over 4 working hours (nobody starves). `officeMinutes` is injected
 * (the existing officeMinutesBetween with a shift and the off days); the stored `priority` is the base band.
 */
export function effectivePriority(item: { priority: number; waitingSince: Date | null; state: string }, now: Date, officeMinutes: (from: Date, to: Date) => number): number {
  if (!item.waitingSince || item.state === 'done' || item.state === 'waiting_them') return item.priority;
  return officeMinutes(item.waitingSince, now) > AGING_OFFICE_MINUTES ? item.priority + AGING_BONUS : item.priority;
}
