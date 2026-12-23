import './call-requests.css';
import { Link } from 'react-router-dom';
import { Button } from '../../../components/Button';
import { EmptyState, ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { TopBar } from '../../../components/TopBar';
import { useToast } from '../../../components/Toast';
import { useT, type Translate } from '../../../i18n/I18nProvider';
import { isApiError } from '../../../lib/api/errors';
import { formatDateTimeIST, formatTimeIST, istDateKey } from '../../../lib/format/date';
import { useNow } from '../../../lib/useNow';
import { usePortal, useScreenPath } from '../../../portals/PortalContext';
import { personRef } from '../_lib/format';
import { useCallActions } from '../_lib/useCallActions';
import { useCallRequestCall, useCallRequests, type CallRequestRow } from './api';
import '../_lib/console.css';

/** "12 min", "3 h 5 min", "2 d 4 h": how long the person has waited since the chat handler asked. */
export function waitingText(requestedAt: string, now: Date, t: Translate): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - new Date(requestedAt).getTime()) / 60_000));
  if (minutes < 60) return t('cr.waitingMin', { n: minutes });
  if (minutes < 1440) return t('cr.waitingHour', { h: Math.floor(minutes / 60), m: minutes % 60 });
  return t('cr.waitingDay', { d: Math.floor(minutes / 1440), h: Math.floor((minutes % 1440) / 60) });
}

/**
 * Call requests (owner, 22 Dec 2026): people a chat handler asked the call team to ring ("Ask call team to ring" in the chat),
 * newest first, until someone reaches them. Each card has everything to make the call without opening anything else: who,
 * where they are (registered / paid), the last chat line, who asked, how long they have waited and how often we have rung.
 * The list is the same on a phone (cards stacked). No rupee amounts.
 */
export default function CallRequests() {
  const t = useT();
  const toast = useToast();
  const to = useScreenPath();
  const now = useNow(60_000);
  const portal = usePortal();
  const list = useCallRequests();
  const dial = useCallRequestCall();
  const { call, placing } = useCallActions();
  const rows = list.data?.rows ?? [];
  const canChat = portal.screens.some((s) => s.id === 'CA18-WhatsApp');

  const at = (iso: string) => (istDateKey(iso) === istDateKey(now) ? formatTimeIST(iso) : formatDateTimeIST(iso));

  const startCall = (row: CallRequestRow) =>
    dial.mutate(row.id, {
      onSuccess: (res) => {
        // A person on a record is called through the record (consent and the other checks stay there); any other number is already ringing.
        if (res.known) call({ subjectType: res.subjectType, subjectId: res.subjectId, purpose: 'general' });
        else toast.success(t('cr.calling'));
      },
      onError: (e) => toast.error(isApiError(e) ? e.message : t('cr.callFailed')),
    });

  return (
    <div className="lb-page lb-ca">
      <TopBar icon="requests" iconTone="orange" title={t('screen.CA-CallRequests')} />
      <p className="cr-sub">{t('cr.subtitle')}</p>
      {list.error && <ErrorState error={list.error} onRetry={() => void list.refetch()} />}
      {!list.data && !list.error && <SkeletonCard height={240} />}
      {list.data && rows.length === 0 && <EmptyState emoji="✅" title={t('cr.empty')} />}
      {rows.length > 0 && (
        <ul className="cr-list" data-testid="call-requests">
          {rows.map((r) => (
            <li key={r.id} className="card cr-card" data-testid="call-request-row">
              <div className="cr-head">
                <div className="cr-who">
                  <strong className="cr-name">{r.name}</strong>
                  <span className="cr-meta">{[r.code, r.maskedPhone].filter(Boolean).join(' · ')}</span>
                </div>
                <span className={`tag ${r.subjectType ? 'tc' : 'tn'}`}>{r.stage}</span>
              </div>
              {r.lastChatLine && !r.note.includes(r.lastChatLine) && (
                <p className="cr-line">
                  <span className="cr-label">{t('cr.lastChat')}</span> “{r.lastChatLine}”
                </p>
              )}
              <p className="cr-note">
                <span className="cr-label">{t('cr.note')}</span> {r.note}
              </p>
              <div className="cr-facts">
                <span className="tag ta">{t('cr.waiting', { time: waitingText(r.requestedAt, now, t) })}</span>
                <span className={`tag ${r.rings > 0 ? 'tb' : 'tn'}`}>{r.rings > 0 ? t('cr.rings', { n: r.rings }) : t('cr.rings0')}</span>
                <span className="cr-meta">{t('cr.askedBy', { name: r.askedBy.name })}</span>
                {r.lastContactAt && <span className="cr-meta">{t('cr.lastContact', { time: at(r.lastContactAt) })}</span>}
              </div>
              <div className="cr-actions">
                <Button variant="primary" className="lb-ca-small" loading={dial.isPending && dial.variables === r.id} disabled={placing} onClick={() => startCall(r)}>
                  📞 {t('cr.call')}
                </Button>
                {r.code ? (
                  <Link className="btn bs lb-btn" to={to(r.subjectType === 'business' ? 'PP-Business' : r.subjectType === 'job_seeker' ? 'PP-Person' : 'CA04-Profile', { id: personRef({ code: r.code, subjectId: r.subjectId ?? '' }) })}>
                    {t('cr.open')}
                  </Link>
                ) : (
                  canChat && (
                    <Link className="btn bs lb-btn" to={`${to('CA18-WhatsApp')}?c=${encodeURIComponent(r.conversationId)}`}>
                      {t('cr.openChat')}
                    </Link>
                  )
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
