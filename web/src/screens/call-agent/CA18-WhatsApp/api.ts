import { useCallback } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { api } from '../../../lib/api/client';
import { draftKey, newFormKey, openOnNextVisit, readDraft, writeDraft } from '../_registration/useDraft';

/** One WhatsApp conversation in the list (GET /whatsapp/conversations). Phones come masked. */
export interface ConversationRow {
  id: string;
  name: string | null;
  subjectType: 'job_seeker' | 'business' | 'referral' | null;
  subjectId: string | null;
  subjectCode: string | null;
  isNew: boolean;
  phone: string;
  status: 'open' | 'closed';
  outcome: string | null;
  /** Contact outcomes (owner, 21 Dec 2026): a label only, the chat is never closed for him. */
  noReply48h?: boolean;
  /** Inbox v2 (18 Dec 2026): the new fields are optional so the screen also works with an older server. */
  displayName?: string;
  initials?: string;
  unreadCount?: number;
  lastMessageAt?: string | null;
  lastMessage: { text: string; direction: 'in' | 'out'; at: string; status?: string; kind?: string; mediaType?: string | null } | null;
  ad?: { sourceId: string; headline: string | null } | null;
  /** Details bot v2 (owner, 18 Dec 2026): when they asked for a call ("Wants a call"); cleared when an agent calls or closes. */
  urgentAt?: string | null;
  lastInboundAt: string | null;
  waitingSince: string | null;
  waitingWorkMinutes: number;
  windowOpen: boolean;
  windowEndsAt: string | null;
  assignedTo: { id: string; code: string; name: string } | null;
  autoReplied: boolean;
  /** 18 Dec 2026: Paid / Vacancy / Future (QuickReplies.tsx CHAT_LABELS); optional for an older server. */
  labels?: string[];
}

export interface ThreadMessage {
  id: string;
  direction: 'in' | 'out';
  kind: 'text' | 'template' | 'auto' | 'bot' | 'other';
  text: string;
  /** Item 37 (3 Dec 2026): an incoming voice note, photo, video or document the agent can open. */
  media?: { type: 'audio' | 'image' | 'video' | 'document' | 'sticker'; /** A document an agent sent (18 Dec 2026). */ fileName?: string } | null;
  templateName: string | null;
  status: string;
  at: string;
  by: string | null;
  /** `direction` (18 Dec 2026): who wrote the quoted message (null when it is not in this chat any more). */
  replyTo?: { id: string | null; text: string; direction?: 'in' | 'out' | null } | null;
  /** 18 Dec 2026: it reached WhatsApp, so a reply can quote it (missing from an older server: treated as yes). */
  canQuote?: boolean;
  /** The emoji the person reacted with, shown under this message. */
  reaction?: string | null;
  location?: { latitude: number; longitude: number; name: string | null; address: string | null } | null;
  forwarded?: boolean;
  /** Plain words on a failed outgoing message. */
  errorText?: string | null;
}

/** 16 Dec 2026: what the WhatsApp details bot asked a new person (null when it asked nothing). */
export interface BotDetails {
  lookingFor: 'job' | 'staff' | 'unsure' | null;
  name: string | null;
  /** The work (looking for a job) or the business name (looking for staff). */
  workOrBusiness: string | null;
  staffNeeded: string | null;
  area: string | null;
  /** False while the bot is still asking its questions. */
  finished: boolean;
  /** Details bot v2 (owner, 18 Dec 2026): optional, so the screen also works with an older server. */
  age?: string | null;
  stayArea?: string | null;
  workArea?: string | null;
  startWhen?: 'soon' | 'this_week' | 'later' | null;
  /** Their own words when "when can you start" was none of the three. */
  startText?: string | null;
  fromAd?: boolean;
  /** Why the bot ended early. */
  ended?: 'under_age' | 'call_me' | null;
}

export interface ChatVacancy {
  id: string;
  code: string;
  tradeSkill: string;
  headcount: number;
  salaryMinPaise: number | null;
  salaryMaxPaise: number | null;
  salaryPeriod: string | null;
  status: string;
}

export interface Thread {
  id: string;
  name: string | null;
  profileName: string | null;
  phone: string;
  person: { type: 'job_seeker' | 'business' | 'referral'; id: string; code: string; name: string } | null;
  /** 22 Dec 2026: a business's vacancies that are not closed or filled, newest first; null for anyone else (or an older server). */
  vacancies?: ChatVacancy[] | null;
  status: 'open' | 'closed';
  outcome: string | null;
  outcomeNote: string | null;
  waitingSince: string | null;
  waitingWorkMinutes: number;
  windowOpen: boolean;
  windowEndsAt: string | null;
  assignedTo: { id: string; code: string; name: string } | null;
  canAct: boolean;
  canTake: boolean;
  links: { registration: boolean; agreement: boolean; referral_terms: boolean };
  botDetails?: BotDetails | null;
  /** Details bot v2 (owner, 18 Dec 2026): when they asked for a call ("Wants a call"). */
  urgentAt?: string | null;
  templates: Array<{ name: string; label: string; text: string }>;
  outcomes: string[];
  /** Contact outcomes (21 Dec 2026): the one outcome list, the pre-ticked suggestion and the 48-hour label. */
  suggestedOutcome?: string | null;
  noReply48h?: boolean;
  /** Outcome asked once (21 Dec 2026): the outcome already saved for this person since he last wrote; null = still owed. */
  outcomeDone?: { id: string; outcome: string; label: string; at: string; channel: string; canChange: boolean } | null;
  messages: ThreadMessage[];
  displayName?: string;
  initials?: string;
  unreadCount?: number;
  ad?: { sourceId: string; headline: string | null } | null;
  lastReadAt?: string | null;
  /** True when older messages exist before the first one in `messages`. */
  hasMore?: boolean;
  /** 18 Dec 2026: true when newer messages exist after the last one (a page opened around a message). */
  hasMoreAfter?: boolean;
  /** 18 Dec 2026: the chat's labels, and whether this person may change them (open or closed chat). */
  labels?: string[];
  canLabel?: boolean;
}

export interface ReferralLeadRow {
  id: string;
  name: string;
  phone: string;
  /** unknown: an app lead sent with only name and mobile. */
  lookingFor: 'job' | 'staff' | 'unknown';
  area: string | null;
  note: string | null;
  source: 'link' | 'app';
  status: 'open' | 'closed';
  outcome: string | null;
  createdAt: string;
  partner: { id: string; code: string; name: string } | null;
  assignedTo: { id: string; code: string; name: string } | null;
  alreadyRegistered: { type: string; id: string; code: string } | null;
}

export type LinkKind = 'registration' | 'agreement' | 'referral_terms';

/** What the registration form can be started with; the number stays on the server (prefillRef). */
export interface RegistrationPrefill {
  name: string;
  /** The business name the person gave the details bot (staff wanted); empty otherwise. */
  businessName?: string;
  heardFrom: string;
  maskedPhone: string;
  prefillRef: string;
  referredBy?: { id: string; code: string; name: string } | null;
  lookingFor?: string;
}

/** Calls a number the agent does not see (a new WhatsApp contact or a partner's lead): the calling system rings the agent first. */
export function useCallById(path: (id: string) => string) {
  return useMutation({
    mutationFn: (id: string) => api.post<{ callRecordId: string; callCode: string }>(path(id), {}),
  });
}

export function useRegistrationPrefill(path: (id: string) => string) {
  return useMutation({
    mutationFn: (id: string) => api.post<RegistrationPrefill>(path(id), {}),
  });
}

export type ListFilter = 'all' | 'unread' | 'waiting' | 'mine' | 'unassigned' | 'job' | 'staff' | 'replied' | 'not_replied' | 'no_reply_48h';

export const waKeys = {
  list: (status: string, filter: ListFilter = 'all', q = '', label = '') => ['whatsapp', 'conversations', status, filter, q, label] as const,
  thread: (id: string) => ['whatsapp', 'thread', id] as const,
  leads: () => ['whatsapp', 'referral-leads'] as const,
};

export interface ConversationPage {
  rows: ConversationRow[];
  nextCursor?: string | null;
}

export const LIST_PAGE_SIZE = 50;

/** The list, newest activity first, 50 at a time (`nextCursor`); the server does the filtering and searching. */
export function useConversations(status: 'open' | 'closed', filter: ListFilter = 'all', q = '', label = '') {
  return useInfiniteQuery({
    queryKey: waKeys.list(status, filter, q, label),
    initialPageParam: '',
    queryFn: ({ pageParam }) =>
      api.get<ConversationPage>('/whatsapp/conversations', {
        query: { status, filter: filter === 'all' ? undefined : filter, q: q || undefined, label: label || undefined, cursor: pageParam || undefined, limit: LIST_PAGE_SIZE },
      }),
    getNextPageParam: (last) => last.nextCursor || undefined,
    refetchInterval: 15_000,
  });
}

export function useThread(id: string | null) {
  return useQuery({
    queryKey: waKeys.thread(id ?? ''),
    queryFn: () => api.get<Thread>(`/whatsapp/conversations/${encodeURIComponent(id!)}`),
    enabled: Boolean(id),
    refetchInterval: 10_000,
  });
}

/** An older page of a thread: the 50 messages before `before`. */
export function fetchOlderMessages(id: string, before: string) {
  return api.get<Thread>(`/whatsapp/conversations/${encodeURIComponent(id)}`, { query: { before, limit: LIST_PAGE_SIZE } });
}

/**
 * Tells the server the chat was opened (the agent's own: blue ticks to the person; a senior's: none) and clears the
 * badge in every cached list at once. Does not refetch the thread (that would loop with the live event).
 */
export function useMarkRead(id: string) {
  const client = useQueryClient();
  return useCallback(() => {
    client.setQueriesData<InfiniteData<ConversationPage>>({ queryKey: ['whatsapp', 'conversations'] }, (old) =>
      old && Array.isArray(old.pages)
        ? { ...old, pages: old.pages.map((p) => ({ ...p, rows: p.rows.map((r) => (r.id === id ? { ...r, unreadCount: 0 } : r)) })) }
        : old,
    );
    void api
      .post<{ unreadCount: number }>(`/whatsapp/conversations/${encodeURIComponent(id)}/read`, {})
      .then(() => Promise.all([client.invalidateQueries({ queryKey: ['whatsapp', 'unread'] }), client.invalidateQueries({ queryKey: ['nav-badge', 'whatsapp-waiting'] })]))
      .catch(() => undefined);
  }, [client, id]);
}

/** Re-sends a failed message (POST /whatsapp/messages/:id/retry). */
export function useRetryMessage() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (messageId: string) => api.post(`/whatsapp/messages/${encodeURIComponent(messageId)}/retry`, {}),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['whatsapp'] });
    },
  });
}

/** "typing…" to the person; the server sends it at most once per 20 s, and so do we. */
export function sendTyping(id: string) {
  void api.post(`/whatsapp/conversations/${encodeURIComponent(id)}/typing`, {}).catch(() => undefined);
}

/** The agents a senior can hand a chat to (GET /whatsapp/overview: his tree, or everyone for the CEO). */
export interface OverviewAgent {
  id: string;
  code: string;
  name: string;
  onShift: boolean;
  open: number;
  waiting: number;
}

export function useWhatsAppOverview(enabled: boolean) {
  return useQuery({
    queryKey: ['whatsapp', 'overview'] as const,
    queryFn: () => api.get<{ waiting: number; agents: OverviewAgent[] }>('/whatsapp/overview'),
    enabled,
    refetchInterval: 30_000,
  });
}

export function useReferralLeads() {
  return useQuery({
    queryKey: waKeys.leads(),
    queryFn: () => api.get<{ rows: ReferralLeadRow[] }>('/referral-leads'),
    refetchInterval: 30_000,
  });
}

/** Every write on a conversation refreshes its thread and both lists. */
export function useConversationAction<TBody, TResult = unknown>(id: string | null, action: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: TBody) => api.post<TResult>(`/whatsapp/conversations/${encodeURIComponent(id ?? '')}/${action}`, body ?? {}),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['whatsapp'] });
      // An answer clears the chat's unread number: the menu's number follows at once.
      void client.invalidateQueries({ queryKey: ['nav-badge', 'whatsapp-waiting'] });
    },
  });
}

export function useLeadAction<TBody>(action: 'outcome' | 'take' | 'assign') {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body?: TBody }) => api.post(`/referral-leads/${encodeURIComponent(id)}/${action}`, body ?? {}),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: waKeys.leads() });
    },
  });
}

const SEND_LINK_PATH: Record<LinkKind, string> = {
  registration: 'registration',
  agreement: 'agreement',
  referral_terms: 'referral-terms',
};

/** "Send on WhatsApp" next to Resend: WhatsApp first, SMS when WhatsApp fails. */
export function useSendOnWhatsApp(kind: LinkKind) {
  return useMutation({
    mutationFn: (id: string) => api.post<{ sentBy: 'whatsapp' | 'sms' | null }>(`/whatsapp/send-link/${SEND_LINK_PATH[kind]}/${encodeURIComponent(id)}`, {}),
  });
}

/**
 * Starts a registration form already filled with what we know (name, how they
 * heard about Laboura, the referral partner). Owner, 17 Dec 2026: an unfinished
 * draft is never overwritten — it stays waiting with its Resume button, and the
 * prefill opens as a new form beside it. Always true (kept for the callers).
 */
export function seedRegistrationDraft(form: 'job-seeker' | 'business' | 'referral', staffId: string | undefined, values: Record<string, unknown>): boolean {
  const main = draftKey(form, staffId);
  if (readDraft(main)) {
    writeDraft(newFormKey(main), values);
    openOnNextVisit(form, staffId, 'new');
  } else {
    writeDraft(main, values);
    // Its first save only creates the draft: one waiting on the server (another browser) is never replaced (review on #461).
    openOnNextVisit(form, staffId, 'seed');
  }
  return true;
}
