import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useToast } from '../../../components/Toast';
import { useT } from '../../../i18n/I18nProvider';
import type { MessageKey } from '../../../i18n/en';
import { api } from '../../../lib/api/client';
import { isApiError } from '../../../lib/api/errors';
import './quick-replies.css';

/**
 * Quick replies and chat labels (owner, 18 Dec 2026).
 *
 * Quick replies: saved answers above the composer, one tap each, or "/" and the shortcut typed in the composer.
 * Picking one only puts its words into the composer: the agent checks them and presses Send. Shown only
 * inside the 24-hour window (outside it the template picker shows, as before). The CEO and the Manager manage
 * them on the "Quick replies" screen (C-QuickReplies).
 *
 * Labels: Paid, Vacancy, Future on a chat: small coloured tags on the list rows, filter chips above the list,
 * toggles in the chat header. The server keeps the same fixed set (whatsapp-labels.ts, WHATSAPP_LABELS).
 */

export interface QuickReply {
  id: string;
  shortcut: string;
  title: string;
  text: string;
  sortOrder: number;
  active: boolean;
  updatedAt: string;
}

export const CHAT_LABELS = ['paid', 'vacancy', 'future'] as const;
export type ChatLabel = (typeof CHAT_LABELS)[number];

export const quickReplyKeys = {
  active: () => ['whatsapp', 'quick-replies', 'active'] as const,
  all: () => ['whatsapp-quick-replies', 'all'] as const,
};

/** The switched-on quick replies (GET /whatsapp/quick-replies). Failing quietly: the composer works without them. */
export function useQuickReplies(enabled: boolean) {
  return useQuery({
    queryKey: quickReplyKeys.active(),
    queryFn: () => api.get<{ rows: QuickReply[] }>('/whatsapp/quick-replies'),
    enabled,
    staleTime: 60_000,
    select: (data) => data.rows,
  });
}

/** "/vid" (the whole composer is a slash and the start of a shortcut): the quick replies it may mean, else null. */
export function slashMatches(replies: readonly QuickReply[], text: string): QuickReply[] | null {
  const typed = /^\/([a-z0-9-]*)$/i.exec(text.trimEnd());
  if (!typed) return null;
  const q = typed[1]!.toLowerCase();
  return replies.filter((r) => r.shortcut.startsWith(q));
}

/** What the composer holds after a pick: the words alone, or added under what the agent already typed. */
export function composerAfterPick(current: string, reply: QuickReply, max: number): string {
  const typed = current.trim();
  // Nothing typed yet, or only the "/shortcut" being looked up: the words replace it.
  const replace = !typed || /^\/\S*$/.test(typed);
  return (replace ? reply.text : `${current.trimEnd()}\n${reply.text}`).slice(0, max);
}

/**
 * The row above the composer: one button per quick reply, or, while "/" + a shortcut is typed, the ones it may
 * mean (Enter in the composer takes the first). A pick never sends anything.
 */
export function QuickReplyBar({ replies, matches, onPick }: { replies: readonly QuickReply[]; matches: QuickReply[] | null; onPick: (reply: QuickReply) => void }) {
  const t = useT();
  if (replies.length === 0) return null;
  if (matches) {
    return (
      <div className="wa-quick-suggest" role="listbox" aria-label={t('waq.suggestions')}>
        {matches.length === 0 && <p className="sub">{t('waq.noMatch')}</p>}
        {matches.map((r, i) => (
          <button
            key={r.id}
            type="button"
            role="option"
            aria-selected={i === 0}
            className={`wa-quick-option${i === 0 ? ' first' : ''}`}
            // Keeps the composer focused, so the agent can go on typing after the pick.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onPick(r)}
          >
            <span className="wa-quick-short">/{r.shortcut}</span> <span className="wa-quick-title">{r.title}</span>
            <span className="wa-quick-text">{r.text}</span>
          </button>
        ))}
        {matches.length > 0 && <p className="sub wa-quick-hint">{t('waq.enterHint')}</p>}
      </div>
    );
  }
  return (
    <div className="wa-quick-bar" role="group" aria-label={t('waq.bar')}>
      {replies.map((r) => (
        <button key={r.id} type="button" className="wa-quick-btn" title={r.text} onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(r)}>
          {r.title}
        </button>
      ))}
    </div>
  );
}

/** Small coloured tags on a list row (next to the ad and waiting tags). */
export function LabelTags({ labels }: { labels?: readonly string[] | null }) {
  const t = useT();
  const shown = CHAT_LABELS.filter((l) => labels?.includes(l));
  return (
    <>
      {shown.map((l) => (
        <span key={l} className={`tag wa-label ${l}`}>{t(`waq.label.${l}` as MessageKey)}</span>
      ))}
    </>
  );
}

/** The filter chips Paid / Vacancy / Future above the list; a second tap on the chosen one clears it. */
export function LabelFilterChips({ value, onChange }: { value: ChatLabel | null; onChange: (next: ChatLabel | null) => void }) {
  const t = useT();
  return (
    <div className="wa-chips wa-label-chips" role="group" aria-label={t('waq.labelFilter')}>
      {CHAT_LABELS.map((l) => (
        <button key={l} type="button" aria-pressed={value === l} className={`wa-chip wa-label-chip ${l}${value === l ? ' on' : ''}`} onClick={() => onChange(value === l ? null : l)}>
          {t(`waq.label.${l}` as MessageKey)}
        </button>
      ))}
    </div>
  );
}

/** The label toggles in the chat header (POST /whatsapp/conversations/:id/labels). Read-only tags without canLabel. */
export function LabelToggles({ conversationId, labels, canLabel }: { conversationId: string; labels?: readonly string[] | null; canLabel?: boolean }) {
  const t = useT();
  const toast = useToast();
  const client = useQueryClient();
  const set = useMutation({
    mutationFn: (body: { label: ChatLabel; on: boolean }) => api.post<{ labels: string[] }>(`/whatsapp/conversations/${encodeURIComponent(conversationId)}/labels`, body),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['whatsapp'] });
    },
    onError: (e: unknown) => toast.error(isApiError(e) ? e.message : t('error.server')),
  });
  if (!canLabel) return <span className="wa-label-row"><LabelTags labels={labels} /></span>;
  return (
    <span className="wa-label-row" role="group" aria-label={t('waq.labels')}>
      {CHAT_LABELS.map((l) => {
        const on = Boolean(labels?.includes(l));
        return (
          <button
            key={l}
            type="button"
            aria-pressed={on}
            disabled={set.isPending}
            className={`wa-label-toggle ${l}${on ? ' on' : ''}`}
            onClick={() => set.mutate({ label: l, on: !on })}
          >
            {on ? '✓ ' : '+ '}
            {t(`waq.label.${l}` as MessageKey)}
          </button>
        );
      })}
    </span>
  );
}
