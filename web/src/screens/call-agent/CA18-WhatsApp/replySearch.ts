import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../../lib/api/client';
import type { Thread, ThreadMessage } from './api';

/**
 * Reply to a message (quote) and search inside a chat (WhatsApp inbox phase 2, owner, 18 Dec 2026).
 * The server checks who may search or quote; the screen only asks.
 */

/** Fewer letters than this are not searched. */
export const SEARCH_MIN_LENGTH = 2;
export const SEARCH_DEBOUNCE_MS = 300;
/** How long a message found by search (or a quote) stays highlighted. */
export const FLASH_MS = 2000;
/** The quote bar shows this much of the quoted message. */
const QUOTE_BAR_LENGTH = 80;

/** One message found by GET /whatsapp/conversations/:id/search. */
export interface ChatSearchResult {
  id: string;
  direction: 'in' | 'out';
  kind: string;
  at: string;
  snippet: string;
}

export interface ChatSearchAnswer {
  rows: ChatSearchResult[];
  /** True when more than 50 messages matched (only the newest 50 come). */
  more: boolean;
}

/** The value, once it has stopped changing for `ms`. */
export function useDebounced(value: string, ms: number): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return settled;
}

/** Messages of this chat matching `q` (already trimmed and debounced); nothing is asked below 2 letters. */
export function useChatSearch(conversationId: string, q: string) {
  const enabled = Array.from(q).length >= SEARCH_MIN_LENGTH;
  return useQuery({
    queryKey: ['whatsapp', 'chat-search', conversationId, q] as const,
    queryFn: () => api.get<ChatSearchAnswer>(`/whatsapp/conversations/${encodeURIComponent(conversationId)}/search`, { query: { q } }),
    enabled,
    staleTime: 10_000,
  });
}

/** The page of the thread with `messageId` in the middle (hasMore before, hasMoreAfter after). */
export function fetchAround(conversationId: string, messageId: string) {
  return api.get<Thread>(`/whatsapp/conversations/${encodeURIComponent(conversationId)}`, { query: { around: messageId } });
}

/** A snippet cut into plain and matching parts (case-insensitive), for <mark>. */
export function highlightParts(text: string, term: string): Array<{ text: string; match: boolean }> {
  const needle = term.trim().toLocaleLowerCase();
  if (!needle) return [{ text, match: false }];
  const lower = text.toLocaleLowerCase();
  // Only when lower-casing kept the length (true for English and Indian scripts), so positions line up.
  if (lower.length !== text.length) return [{ text, match: false }];
  const parts: Array<{ text: string; match: boolean }> = [];
  let from = 0;
  for (let at = lower.indexOf(needle); at >= 0; at = lower.indexOf(needle, at + needle.length)) {
    if (at > from) parts.push({ text: text.slice(from, at), match: false });
    parts.push({ text: text.slice(at, at + needle.length), match: true });
    from = at + needle.length;
  }
  if (from < text.length) parts.push({ text: text.slice(from), match: false });
  return parts.length ? parts : [{ text, match: false }];
}

/** The quoted message's words for the quote bar: one line, at most 80 characters. */
export function quoteBarText(m: Pick<ThreadMessage, 'text' | 'media' | 'location'>, mediaWords: string): string {
  const one = m.text.replace(/\s+/g, ' ').trim() || (m.media ? mediaWords : '');
  const chars = Array.from(one);
  return chars.length > QUOTE_BAR_LENGTH ? `${chars.slice(0, QUOTE_BAR_LENGTH).join('').trimEnd()}…` : one;
}
