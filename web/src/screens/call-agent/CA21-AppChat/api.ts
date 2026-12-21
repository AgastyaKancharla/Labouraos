import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../../lib/api/client';

/**
 * App chats console API (docs/plans/app-chat-2026-12-21.md, "Console API"): `/app-chat/...`, roles call_agent,
 * team_lead, manager, ceo, scoped on the server like the WhatsApp inbox. The server was built at the same time
 * as this screen, so every field is read defensively: a missing field shows nothing rather than breaking the page.
 * The customer's phone number is never part of these answers, and the screen never shows one.
 */

export type AppChatTab = 'waiting' | 'mine' | 'all';
export const APP_CHAT_TABS: readonly AppChatTab[] = ['waiting', 'mine', 'all'];

export type AppChatStatus = 'bot' | 'waiting' | 'with_agent' | 'closed';
export type ProfileKind = 'job_seeker' | 'business' | 'referral';
export type Sender = 'customer' | 'bot' | 'agent' | 'system';

/** Polling, like the WhatsApp inbox (owner: every 5 s while the screen is open). */
export const APP_CHAT_POLL_MS = 5_000;
export const REPLY_MAX = 1000;

export interface AgentRef {
  id: string | null;
  name: string;
  code: string | null;
}

/** One row of the list, normalised. */
export interface AppChatRow {
  id: string;
  profileKind: ProfileKind | null;
  profileId: string | null;
  profileCode: string | null;
  /** The customer's first name (the server sends the first name only). */
  displayName: string | null;
  language: string;
  status: AppChatStatus;
  handoffTopic: string | null;
  handoffAt: string | null;
  waitingSince: string | null;
  assignedTo: AgentRef | null;
  lastMessage: string | null;
  lastMessageAt: string | null;
  unreadCount: number;
}

export interface ChatButton {
  id: string;
  labelKey: string | null;
  /** An English label, when the server sends one. */
  label: string | null;
  kind: string | null;
}

/** One message, normalised. Bot and system messages are read from `englishText` (agents read English). */
export interface AppChatMessage {
  id: string;
  sender: Sender;
  /** Typed text (customer or agent). */
  body: string | null;
  /** Bot or system text in English. */
  englishText: string | null;
  textKey: string | null;
  buttons: ChatButton[];
  /** For a customer message: the bot button they tapped. */
  tappedButtonId: string | null;
  /** An English label for the tapped button, when the server sends one. */
  tappedLabel: string | null;
  staffId: string | null;
  /** The agent's name on an agent message, when the server sends it. */
  staffName: string | null;
  createdAt: string;
}

export interface AppChatDetail extends AppChatRow {
  closedAt: string | null;
  messages: AppChatMessage[];
  /** Optional permission hints from the server; the screen works them out by role when they are missing. */
  canTake: boolean | null;
  canReply: boolean | null;
  canClose: boolean | null;
  canAssign: boolean | null;
}

type Raw = Record<string, unknown>;

const isObj = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : typeof v === 'number' ? String(v) : null);
const bool = (v: unknown): boolean | null => (typeof v === 'boolean' ? v : null);

const STATUSES: readonly AppChatStatus[] = ['bot', 'waiting', 'with_agent', 'closed'];
const KINDS: readonly ProfileKind[] = ['job_seeker', 'business', 'referral'];
const SENDERS: readonly Sender[] = ['customer', 'bot', 'agent', 'system'];

function kindOf(v: unknown, code: string | null): ProfileKind | null {
  const s = str(v);
  if (s && (KINDS as readonly string[]).includes(s)) return s as ProfileKind;
  if (s === 'jobSeeker' || s === 'job-seeker') return 'job_seeker';
  if (s === 'partner' || s === 'referral_partner') return 'referral';
  // The ID code says the kind when the kind is missing: JS-, BZ-, RF-.
  if (code?.startsWith('JS-')) return 'job_seeker';
  if (code?.startsWith('BZ-')) return 'business';
  if (code?.startsWith('RF-')) return 'referral';
  return null;
}

function agentOf(raw: Raw): AgentRef | null {
  for (const key of ['assignedTo', 'assignedAgent', 'agent', 'assignedStaff']) {
    const v = raw[key];
    if (isObj(v)) {
      const name = str(v.name) ?? str(v.firstName) ?? str(v.displayName);
      const agentId = str(v.id) ?? str(raw.assignedStaffId);
      if (name || agentId) return { id: agentId, name: name ?? '', code: str(v.code) ?? str(v.staffCode) };
    }
    if (typeof v === 'string' && v.trim()) return { id: str(raw.assignedStaffId), name: v, code: null };
  }
  const name = str(raw.assignedAgentName) ?? str(raw.assignedStaffName) ?? str(raw.agentName) ?? str(raw.agentFirstName);
  if (name) return { id: str(raw.assignedStaffId), name, code: str(raw.assignedStaffCode) };
  const id = str(raw.assignedStaffId);
  return id ? { id, name: '', code: null } : null;
}

function previewOf(raw: Raw): { text: string | null; at: string | null } {
  const last = raw.lastMessage;
  if (typeof last === 'string') return { text: last, at: str(raw.lastMessageAt) };
  if (isObj(last)) {
    return {
      text: str(last.text) ?? str(last.body) ?? str(last.englishText) ?? str(last.preview),
      at: str(last.at) ?? str(last.createdAt) ?? str(raw.lastMessageAt),
    };
  }
  return { text: str(raw.lastMessagePreview) ?? str(raw.preview), at: str(raw.lastMessageAt) };
}

export function normaliseRow(input: unknown): AppChatRow | null {
  if (!isObj(input)) return null;
  const raw = isObj(input.conversation) ? { ...input, ...input.conversation } : input;
  const id = str(raw.id);
  if (!id) return null;
  const profileCode = str(raw.profileCode) ?? str(raw.code);
  const status = str(raw.status);
  const preview = previewOf(raw);
  const unread = raw.unreadCount ?? raw.unread;
  return {
    id,
    profileKind: kindOf(raw.profileKind, profileCode),
    profileId: str(raw.profileId),
    profileCode,
    displayName: str(raw.displayName) ?? str(raw.firstName) ?? str(raw.name),
    language: (str(raw.language) ?? 'en').toLowerCase(),
    status: status && (STATUSES as readonly string[]).includes(status) ? (status as AppChatStatus) : 'waiting',
    handoffTopic: str(raw.handoffTopic) ?? str(raw.topic),
    handoffAt: str(raw.handoffAt),
    waitingSince: str(raw.waitingSince),
    assignedTo: agentOf(raw),
    lastMessage: preview.text,
    lastMessageAt: preview.at,
    unreadCount: typeof unread === 'number' && unread > 0 ? unread : 0,
  };
}

function buttonsOf(v: unknown): ChatButton[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((b): ChatButton[] => {
    if (!isObj(b)) return [];
    const id = str(b.id);
    if (!id) return [];
    return [{ id, labelKey: str(b.labelKey), label: str(b.label) ?? str(b.englishLabel) ?? str(b.englishText), kind: str(b.kind) }];
  });
}

export function normaliseMessage(input: unknown): AppChatMessage | null {
  if (!isObj(input)) return null;
  const id = str(input.id);
  if (!id) return null;
  const sender = str(input.sender);
  const staff = isObj(input.staff) ? input.staff : isObj(input.agent) ? input.agent : null;
  return {
    id,
    sender: sender && (SENDERS as readonly string[]).includes(sender) ? (sender as Sender) : 'system',
    body: str(input.body) ?? str(input.text),
    englishText: str(input.englishText),
    textKey: str(input.textKey),
    buttons: buttonsOf(input.buttons),
    tappedButtonId: str(input.tappedButtonId),
    tappedLabel: str(input.tappedButtonLabel) ?? str(input.tappedLabel),
    staffId: str(input.staffId) ?? (staff ? str(staff.id) : null),
    staffName: str(input.staffName) ?? str(input.agentName) ?? str(input.agentFirstName) ?? (staff ? str(staff.name) ?? str(staff.firstName) : null),
    createdAt: str(input.createdAt) ?? str(input.at) ?? new Date(0).toISOString(),
  };
}

/** The list answer may be an array or `{ rows }` / `{ conversations }`. */
export function normaliseList(input: unknown): AppChatRow[] {
  const list = Array.isArray(input) ? input : isObj(input) ? (input.rows ?? input.conversations ?? input.items ?? []) : [];
  return Array.isArray(list) ? list.map(normaliseRow).filter((r): r is AppChatRow => r !== null) : [];
}

/** One chat: `{ conversation, messages }` or the conversation with its `messages`. */
export function normaliseDetail(input: unknown): AppChatDetail | null {
  if (!isObj(input)) return null;
  const conv = isObj(input.conversation) ? input.conversation : input;
  const row = normaliseRow(conv);
  if (!row) return null;
  const rawMessages = Array.isArray(input.messages) ? input.messages : Array.isArray(conv.messages) ? conv.messages : [];
  const messages = rawMessages
    .map(normaliseMessage)
    .filter((m): m is AppChatMessage => m !== null)
    // Oldest first, whatever order the server used.
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  const hint = (key: string) => bool(input[key]) ?? bool(conv[key]);
  return {
    ...row,
    closedAt: str(conv.closedAt),
    messages,
    canTake: hint('canTake'),
    canReply: hint('canReply'),
    canClose: hint('canClose'),
    canAssign: hint('canAssign'),
  };
}

export const appChatKeys = {
  all: ['app-chat'] as const,
  list: (tab: AppChatTab) => ['app-chat', 'conversations', tab] as const,
  detail: (id: string) => ['app-chat', 'conversation', id] as const,
};

export function useAppChatList(tab: AppChatTab) {
  return useQuery({
    queryKey: appChatKeys.list(tab),
    queryFn: async () => normaliseList(await api.get<unknown>('/app-chat/conversations', { query: { status: tab } })),
    refetchInterval: APP_CHAT_POLL_MS,
  });
}

export function useAppChat(id: string | null) {
  return useQuery({
    queryKey: appChatKeys.detail(id ?? ''),
    queryFn: async () => {
      const detail = normaliseDetail(await api.get<unknown>(`/app-chat/conversations/${encodeURIComponent(id!)}`));
      if (!detail) throw new Error('The chat could not be read.');
      return detail;
    },
    enabled: Boolean(id),
    refetchInterval: APP_CHAT_POLL_MS,
  });
}

/** Every write refreshes the lists, the open chat and the nav badge. */
export function useAppChatAction<TBody = Record<string, never>>(id: string, action: 'take' | 'assign' | 'reply' | 'close') {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body?: TBody) => api.post<unknown>(`/app-chat/conversations/${encodeURIComponent(id)}/${action}`, body ?? {}),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: appChatKeys.all });
      void client.invalidateQueries({ queryKey: ['nav-badge', 'app-chat-unread'] });
    },
  });
}
