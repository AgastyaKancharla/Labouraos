import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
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
  lastMessage: { text: string; direction: 'in' | 'out'; at: string } | null;
  lastInboundAt: string | null;
  waitingSince: string | null;
  waitingWorkMinutes: number;
  windowOpen: boolean;
  windowEndsAt: string | null;
  assignedTo: { id: string; code: string; name: string } | null;
  autoReplied: boolean;
}

export interface ThreadMessage {
  id: string;
  direction: 'in' | 'out';
  kind: 'text' | 'template' | 'auto' | 'bot' | 'other';
  text: string;
  /** Item 37 (3 Dec 2026): an incoming voice note, photo, video or document the agent can open. */
  media?: { type: 'audio' | 'image' | 'video' | 'document' | 'sticker' } | null;
  templateName: string | null;
  status: string;
  at: string;
  by: string | null;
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
}

export interface Thread {
  id: string;
  name: string | null;
  profileName: string | null;
  phone: string;
  person: { type: 'job_seeker' | 'business' | 'referral'; id: string; code: string; name: string } | null;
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
  templates: Array<{ name: string; label: string; text: string }>;
  outcomes: string[];
  messages: ThreadMessage[];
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

export const waKeys = {
  list: (status: string) => ['whatsapp', 'conversations', status] as const,
  thread: (id: string) => ['whatsapp', 'thread', id] as const,
  leads: () => ['whatsapp', 'referral-leads'] as const,
};

export function useConversations(status: 'open' | 'closed') {
  return useQuery({
    queryKey: waKeys.list(status),
    queryFn: () => api.get<{ rows: ConversationRow[] }>('/whatsapp/conversations', { query: { status } }),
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
