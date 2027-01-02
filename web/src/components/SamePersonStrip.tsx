import './same-person-strip.css';
import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '../lib/api/client';
import { formatDateTimeIST, formatTimeIST, istDateKey } from '../lib/format/date';
import { useNow } from '../lib/useNow';
import { usePortal, useScreenPath } from '../portals/PortalContext';
import { StatusPill } from './Badge';
import type { StatusTone } from './Badge';

/** GET /contact-summary: one person across chat, missed calls and calls. No phone number and no money in it. */
export interface ContactSummary {
  person: { type: 'job_seeker' | 'business' | 'referral'; id: string; code: string; name: string } | null;
  owner: { id: string; name: string } | null;
  chat: {
    id: string;
    status: string;
    owner: { id: string; name: string } | null;
    lastMessageAt: string | null;
    lastMessageFrom: 'them' | 'agent' | 'auto' | null;
    lastAgentReplyAt: string | null;
    lastAgentReplyBy: { id: string; name: string } | null;
    waitingSince: string | null;
  } | null;
  missedCalls: {
    total: number;
    waiting: number;
    latestAt: string | null;
    holder: { id: string; name: string } | null;
    calledBack: boolean;
    calledBackAt: string | null;
    answeredOnWhatsApp: boolean;
    answeredOnWhatsAppAt: string | null;
    latestId: string | null;
  };
  calls: {
    total: number;
    outbound: number;
    answered: number;
    latestAt: string | null;
    latestDirection: 'inbound' | 'outbound' | null;
    latestAnswered: boolean | null;
    latestOutcome: string | null;
    latestBy: { id: string; name: string } | null;
  };
  days: number;
}

export type SummaryRef = { conversationId: string } | { callbackTaskId: string } | { callRecordId: string } | { phone: string };

export function useContactSummary(ref: SummaryRef, enabled = true) {
  return useQuery({
    queryKey: ['contact-summary', ref],
    queryFn: () => api.get<ContactSummary>('/contact-summary', { query: ref }),
    enabled,
    staleTime: 20_000,
    refetchInterval: enabled ? 60_000 : false,
  });
}

const OUTCOME_WORDS: Record<string, string> = {
  call_back: 'call back later',
  not_interested: 'not interested',
  registered: 'registered',
  interested: 'interested',
  wrong_number: 'wrong number',
  future: 'later',
};
const outcomeText = (o: string) => OUTCOME_WORDS[o] ?? o.replace(/_/g, ' ');

export interface StripPart {
  key: 'missed' | 'chat' | 'calls' | 'owner';
  text: string;
  tone: StatusTone;
}

/** The strip's words, one part per channel. Pure, so the wording is tested without a screen. */
export function stripParts(s: ContactSummary, now: Date, hide: { chat?: boolean } = {}): StripPart[] {
  const at = (iso: string) => (istDateKey(iso) === istDateKey(now) ? formatTimeIST(iso) : formatDateTimeIST(iso));
  const parts: StripPart[] = [];
  const m = s.missedCalls;
  if (m.total > 0) {
    const rang = `Rang ${m.total} ${m.total === 1 ? 'time' : 'times'}${m.latestAt ? ` · last ${at(m.latestAt)}` : ''}`;
    if (m.calledBack) parts.push({ key: 'missed', text: `${rang} · called back${m.calledBackAt ? ` ${at(m.calledBackAt)}` : ''}`, tone: 'good' });
    // Owner decision 3 (21 Dec 2026): answered on WhatsApp is shown, and is NOT a call back.
    else if (m.answeredOnWhatsApp) parts.push({ key: 'missed', text: `${rang} · answered on WhatsApp${m.answeredOnWhatsAppAt ? ` ${at(m.answeredOnWhatsAppAt)}` : ''} · not called`, tone: 'warn' });
    else parts.push({ key: 'missed', text: `${rang} · not called back`, tone: 'danger' });
  }
  if (!hide.chat) {
    const c = s.chat;
    if (!c) parts.push({ key: 'chat', text: 'No chat', tone: 'muted' });
    else if (c.waitingSince || c.lastMessageFrom === 'them') parts.push({ key: 'chat', text: `Chat: waiting for our reply${c.lastMessageAt ? ` · wrote ${at(c.lastMessageAt)}` : ''}`, tone: 'warn' });
    else if (c.lastAgentReplyAt) parts.push({ key: 'chat', text: `Chat: answered${c.lastAgentReplyBy ? ` by ${c.lastAgentReplyBy.name}` : ''} ${at(c.lastAgentReplyAt)}`, tone: 'good' });
    else parts.push({ key: 'chat', text: 'Chat: only automatic messages so far', tone: 'info' });
  }
  const k = s.calls;
  if (k.total > 0) {
    const last = k.latestAt ? ` · last ${at(k.latestAt)}${k.latestAnswered === false ? ' no answer' : ''}${k.latestOutcome ? ` · ${outcomeText(k.latestOutcome)}` : ''}` : '';
    parts.push({ key: 'calls', text: `${k.total} ${k.total === 1 ? 'call' : 'calls'} (${k.answered} answered)${last}`, tone: k.answered > 0 ? 'info' : 'muted' });
  } else {
    parts.push({ key: 'calls', text: `No calls in ${s.days} days`, tone: 'muted' });
  }
  const owner = s.owner ?? s.missedCalls.holder;
  parts.push({ key: 'owner', text: owner ? `With ${owner.name}` : 'Nobody has it', tone: owner ? 'blue' : 'muted' });
  return parts;
}

/** The compact strip: pills for each channel. */
export function SamePersonStrip({ summary, hide }: { summary: ContactSummary; hide?: { chat?: boolean } }) {
  const now = useNow(60_000);
  const parts = stripParts(summary, now, hide);
  return (
    <span className="sps" data-testid="same-person-strip" role="group" aria-label="Same person: chat, missed calls and calls">
      {parts.map((p) => (
        <StatusPill key={p.key} tone={p.tone}>
          {p.text}
        </StatusPill>
      ))}
    </span>
  );
}

/** True once the element has been on screen (rows load their strip only when seen; where the browser cannot tell, never). */
export function useSeen<T extends HTMLElement>(eager: boolean) {
  const ref = useRef<T | null>(null);
  const [seen, setSeen] = useState(eager);
  useEffect(() => {
    if (seen || typeof IntersectionObserver === 'undefined' || !ref.current) return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        setSeen(true);
        io.disconnect();
      }
    });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [seen]);
  return { ref, seen };
}

/**
 * The strip on a call or missed-call row, with an "Open chat" button when the person has a chat the viewer may see.
 * `eager` loads at once (tests); otherwise only when the row is scrolled into view.
 */
export function RowStrip({ source, eager = false }: { source: { callbackTaskId: string } | { callRecordId: string }; eager?: boolean }) {
  const { ref, seen } = useSeen<HTMLDivElement>(eager);
  const q = useContactSummary(source, seen);
  const to = useScreenPath();
  const canChat = usePortal().screens.some((screen) => screen.id === 'CA18-WhatsApp');
  const s = q.data;
  const chatId = s?.chat?.id ?? null;
  return (
    <div className="sps-row" ref={ref}>
      {s && <SamePersonStrip summary={s} />}
      {s && chatId && canChat && (
        <Link className="btn bs lb-btn sps-open" to={`${to('CA18-WhatsApp')}?c=${encodeURIComponent(chatId)}`}>
          Open chat
        </Link>
      )}
    </div>
  );
}
