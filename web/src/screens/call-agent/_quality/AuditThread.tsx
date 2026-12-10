import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { useT } from '../../../i18n/I18nProvider';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { formatDateIST, formatTimeIST } from '../../../lib/format/date';
import { qualityKeys, type Thread } from './api';

const MAX = 500;

/**
 * The short chat on one audit (owner decision, 9 Dec 2026): the reviewer's note first, then the messages. The agent
 * can reply while it is open (7 days after the review, longer while a review of the score is open); after that it is
 * read-only with "closed on <date>". 500 characters at most, no phone numbers, no edit or delete (the server decides;
 * the screen only shows its words).
 */
export function AuditThread({ auditId, thread, note, noteBy, postPath, invalidateKey }: { auditId: string; thread: Thread; note: string | null; noteBy: string | null; postPath?: string; invalidateKey?: readonly unknown[] }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const send = useMutation({
    mutationFn: () => api.post(postPath ?? `/me/quality/${encodeURIComponent(auditId)}/messages`, { text: text.trim() }),
    onSuccess: () => {
      setText('');
      setError(null);
      void queryClient.invalidateQueries({ queryKey: invalidateKey ?? qualityKeys.detail(auditId) });
      void queryClient.invalidateQueries({ queryKey: ['me-quality'] });
    },
    onError: (e) => {
      setError(e instanceof ApiError ? e.message : t('mqr.chatError'));
      // A closed chat: read the audit again so the box goes away.
      if (e instanceof ApiError && e.status === 409) void queryClient.invalidateQueries({ queryKey: invalidateKey ?? qualityKeys.detail(auditId) });
    },
  });
  const when = (iso: string) => `${formatDateIST(iso)} ${formatTimeIST(iso)}`;
  return (
    <section className="card lb-mq-chat" aria-label={t('mqr.chat')} data-testid="audit-thread">
      <h2 className="h2">{t('mqr.chat')}</h2>
      {note && (
        <div className="lb-mq-msg lb-mq-msg--note" data-testid="thread-note">
          <div className="lb-mq-msg-who">{t('mqr.chatFirst')}{noteBy ? ` · ${noteBy}` : ''}</div>
          <div>{note}</div>
        </div>
      )}
      {thread.messages.length === 0 && <p className="sub">{t('mqr.chatEmpty')}</p>}
      {thread.messages.map((m, i) => (
        <div key={m.id} className={`lb-mq-msg ${m.mine ? 'lb-mq-msg--mine' : ''}`} data-testid="thread-message">
          <div className="lb-mq-msg-who">
            {m.mine ? t('mqr.chatYou') : (m.by.name ?? m.by.role)} · {when(m.at)}
            {!m.mine && i >= thread.messages.length - thread.unread ? ` · ${t('mqr.chatNew')}` : ''}
          </div>
          <div>{m.text}</div>
        </div>
      ))}
      {thread.heldOpenByReview && <p className="sub">{t('mqr.chatHeldOpen')}</p>}
      {thread.canPost ? (
        <form
          className="lb-mq-reply"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) send.mutate();
          }}
        >
          <textarea value={text} maxLength={MAX} placeholder={t('mqr.chatPlaceholder')} aria-label={t('mqr.chatPlaceholder')} onChange={(e) => setText(e.target.value)} />
          <span className="sub">{t('mqr.chatNote')} {t('mqr.chatCount', { count: text.length })}</span>
          {!thread.heldOpenByReview && <span className="sub">{t('mqr.chatOpenUntil', { date: formatDateIST(thread.openUntil) })}</span>}
          {error && <p className="sub" role="alert" style={{ color: 'var(--bad, #b3261e)' }}>{error}</p>}
          <div>
            <Button variant="primary" type="submit" disabled={!text.trim()} loading={send.isPending}>{t('mqr.chatSend')}</Button>
          </div>
        </form>
      ) : (
        <p className="sub" data-testid="thread-closed">{t('mqr.chatClosed', { date: formatDateIST(thread.openUntil) })}</p>
      )}
    </section>
  );
}
