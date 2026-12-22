import { queryOptions } from '@tanstack/react-query';
import { api } from '../../../lib/api/client';
import { screenPath, type PortalDef } from '../../../portals';

export type PersonKind = 'job_seeker' | 'business' | 'referral' | 'new';

export interface PersonRow {
  ref: string;
  kind: PersonKind;
  name: string | null;
  code: string | null;
  phone: string | null;
  calls: number;
  missed: number;
  hasChat: boolean;
  lastAt: string | null;
  handlers: string[];
}

export interface CallRow {
  id: string;
  kind: 'in' | 'out' | 'missed';
  at: string;
  answered: boolean;
  durationSec: number | null;
  staff: { id: string; name: string } | null;
  name: string | null;
  code: string | null;
  personKind: PersonKind;
  phone: string | null;
  ref: string;
  outcome: string | null;
  canPlay: boolean;
  rings: number;
}

export interface CallsAnswer {
  from: string;
  to: string;
  summary: { calls: number; answered: number; talkSec: number; missed: number } | null;
  agents: Array<{ id: string; name: string }> | null;
  rows: CallRow[];
  hasMore: boolean;
  olderBefore: string | null;
}

export type HistoryEvent =
  | { kind: 'message'; id: string; at: string; direction: 'in' | 'out'; by: 'customer' | 'person' | 'bot' | 'auto'; staffName: string | null; text: string; media: string | null; failed: boolean }
  | { kind: 'missed'; id: string; at: string; rings: number; firstAt: string; status: string; staffName: string | null; calledBackAt: string | null }
  | { kind: 'call'; id: string; at: string; direction: 'in' | 'out'; answered: boolean; durationSec: number | null; staffName: string | null; canPlay: boolean; noRecording: string | null; ownPhone: boolean }
  | { kind: 'outcome'; id: string; at: string; label: string; staffName: string | null; note: string | null }
  | { kind: 'sent'; id: string; at: string; channel: string; template: string; status: string; times: number }
  | { kind: 'link'; id: string; at: string; purpose: string; staffName: string | null; opened: boolean; done: boolean }
  | { kind: 'payment'; id: string; at: string; type: string; state: 'received' | 'waiting' | 'failed' }
  | { kind: 'interview'; id: string; at: string; with: string; status: string; slotAt: string; staffName: string | null }
  | { kind: 'registered'; id: string; at: string; staffName: string | null; code: string | null };

export interface PersonAnswer {
  person: {
    ref: string;
    kind: PersonKind;
    id: string | null;
    code: string | null;
    name: string | null;
    status: string | null;
    phone: string | null;
    otherPhones: Array<{ phone: string }>;
    registeredAt: string | null;
    registeredBy: string | null;
    chat: { id: string | null; with: string | null; readable: boolean } | null;
  };
  summary: { calls: number; answered: number; talkSec: number; longestSec: number | null; missed: number; lastAt: string | null } | null;
  events: HistoryEvent[];
  hasMore: boolean;
  olderBefore: string | null;
}

export interface CallFilters {
  from: string;
  to: string;
  staffId?: string;
  direction?: string;
  answered?: string;
  length?: string;
}

export const callsPage = (filters: CallFilters, before: string | null) => api.get<CallsAnswer>('/contact-history/calls', { query: { ...filters, before: before ?? undefined } });
export const personPage = (ref: string, before: string | null) => api.get<PersonAnswer>(`/contact-history/person/${encodeURIComponent(ref)}`, { query: { before: before ?? undefined } });
export const peopleQuery = (q: string) =>
  queryOptions({
    queryKey: ['contact-history', 'people', q],
    queryFn: ({ signal }) => api.get<{ query: string; people: PersonRow[] }>('/contact-history/people', { query: { q }, signal }),
    staleTime: 15_000,
  });

export const KIND_LABEL: Record<PersonKind, string> = { job_seeker: 'Job seeker', business: 'Business', referral: 'Referral partner', new: 'Not registered' };

/** "4 min 2 s", as people say it. */
export function length(sec: number | null | undefined): string {
  const s = Math.max(0, Math.round(sec ?? 0));
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}`;
  return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
}

/** The record's own page in this portal (CEO, Manager and Team Lead: the profile; a call agent: his console's profile). */
export function recordPath(portal: PortalDef, kind: PersonKind, code: string | null): string | null {
  if (kind === 'new' || !code) return null;
  const own = { job_seeker: 'C-JobSeeker', business: 'C-Business', referral: 'C-Partner' }[kind];
  const id = [own, 'CA04-Profile'].find((s) => portal.screens.some((x) => x.id === s));
  return id ? screenPath(portal, id, { id: code }) : null;
}
