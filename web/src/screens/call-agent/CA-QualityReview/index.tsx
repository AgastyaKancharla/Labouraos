import { Link, useParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { useToast } from '../../../components/Toast';
import { TopBar } from '../../../components/TopBar';
import { useT } from '../../../i18n/I18nProvider';
import type { MessageKey } from '../../../i18n/en';
import { api } from '../../../lib/api/client';
import { isApiError } from '../../../lib/api/errors';
import { formatDateIST, formatTimeIST } from '../../../lib/format/date';
import { useScreenPath } from '../../../portals/PortalContext';
import { ms } from '../../ceo/_kit/format';
import { humanize } from '../../ceo/_kit/kit';
import { AskReview } from '../_quality/AskReview';
import { AuditThread } from '../_quality/AuditThread';
import { BAND_WORDS, qualityKeys, useAuditDetail, type Answer } from '../_quality/api';
import { RecordingPlayer } from '../_quality/RecordingPlayer';

/**
 * One review of the agent's own call (CA-QualityReview, /call-agent/quality/:id; audit feedback, 9 Dec 2026). Read only:
 * the score and band, who reviewed it, the call with ▶ (the recording is fetched only when he presses play), the form
 * with every answer and its points, the critical items, the reviewer's comments, the coaching step, his Team Lead's
 * coaching notes, the score history, "I have read this" and the chat. Opening it marks it seen (the server does that).
 * It never shows another agent's data: a review that is not his is 404.
 */
const COACHING: Record<string, string> = { none: 'Nothing more', one_to_one: 'Talk 1:1', listen_together: 'Listen to a good call together', training: 'Training', verbal_reminder: 'Verbal reminder' };
const ANSWER_KEY: Record<Answer, MessageKey> = { yes: 'mqr.yes', partly: 'mqr.partly', no: 'mqr.no', na: 'mqr.na' };

export default function QualityReview() {
  const t = useT();
  const to = useScreenPath();
  const toast = useToast();
  const queryClient = useQueryClient();
  const { id = '' } = useParams<{ id: string }>();
  const detail = useAuditDetail(id);
  const d = detail.data;
  const read = useMutation({
    mutationFn: () => api.post(`/me/quality/${encodeURIComponent(id)}/acknowledge`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: qualityKeys.detail(id) });
      void queryClient.invalidateQueries({ queryKey: ['me-quality'] });
    },
    onError: () => toast.error(t('mqr.readError')),
  });
  const back = { to: to('CA-MyQuality'), label: t('mqr.back') };
  if (detail.error) {
    return (
      <div className="lb-page lb-ca lb-mq">
        <TopBar title={t('screen.CA-QualityReview')} back={back} />
        {isApiError(detail.error) && detail.error.isNotFound ? <p className="sub" role="alert">{t('mqr.notFound')}</p> : <ErrorState error={detail.error} onRetry={() => void detail.refetch()} />}
      </div>
    );
  }
  if (!d) {
    return (
      <div className="lb-page lb-ca lb-mq">
        <TopBar title={t('screen.CA-QualityReview')} back={back} />
        <SkeletonCard height={320} />
      </div>
    );
  }
  const { audit, call, form } = d;
  const when = (iso: string) => `${formatDateIST(iso)} ${formatTimeIST(iso)}`;
  const questionsByGroup = form.groups.map((g) => ({ ...g, questions: form.questions.filter((q) => q.group === g.key) }));
  return (
    <div className="lb-page lb-ca lb-mq">
      <TopBar title={t('screen.CA-QualityReview')} back={back} />

      <section className="card" aria-label={t('screen.CA-QualityReview')}>
        <div className="lb-mq-line">
          <span className={`lb-mq-big ${audit.criticalFail ? 'lb-mq-score--fail' : ''}`} data-testid="review-score">{audit.criticalFail ? t('mq.fail') : t('mqr.score', { score: audit.score })}</span>
          <span className="tag tn">{BAND_WORDS[audit.band]}</span>
          <span className="tag tn">{t(`mq.status.${audit.status}` as MessageKey)}</span>
        </div>
        {audit.criticalFail && <p className="sub">{t('mqr.failBecause')}</p>}
        <p className="sub">{t('mqr.by', { name: audit.by?.name ?? '—', label: audit.auditLabel ?? '—', date: formatDateIST(audit.createdAt) })}</p>
        <p className="sub">
          {t('mqr.call', { code: call.code, date: when(call.at), direction: call.direction === 'inbound' ? t('mq.in') : t('mq.out'), duration: ms(call.durationSec) })}
          {call.with ? ` · ${t('mq.with', { name: call.with })}` : ''}
          {call.phone ? ` · ${call.phone}` : call.phoneLast4 ? ` · ••${call.phoneLast4}` : ''}
        </p>
        {call.note && <p className="sub" data-testid="my-note">{t('mqr.myNote')}: {call.note}</p>}
        {call.canPlay ? <RecordingPlayer callId={audit.callId} /> : <p className="sub">{call.noRecordingReason ?? ''}</p>}
        {audit.needsAcknowledge ? (
          <div>
            <p className="warn" role="status">{t('mqr.readRequired')}</p>
            <Button variant="primary" onClick={() => read.mutate()} loading={read.isPending}>{t('mqr.read')}</Button>
          </div>
        ) : audit.acknowledgedAt ? (
          <p className="sub" data-testid="read-done">{t('mqr.readDone', { date: when(audit.acknowledgedAt) })}</p>
        ) : (
          <div>
            <Button onClick={() => read.mutate()} loading={read.isPending}>{t('mqr.read')}</Button>
          </div>
        )}
      </section>

      {!audit.review && <AskReview auditId={audit.id} windowOpen={audit.reviewWindowOpen} openUntil={audit.reviewOpenUntil} />}
      {audit.review && (
        <section className="card" aria-label={t('mqr.review.title')} data-testid="review-state">
          <div className="lbl">{t('mqr.review.title')}</div>
          {audit.review.reason && <p className="sub">{t('mqr.review.yourReason', { reason: audit.review.reason })}</p>}
          <p>{['open', 'with_manager'].includes(audit.review.status) ? t('mqr.review.open') : t('mqr.review.final')}</p>
          {audit.review.auditorReason && <p className="sub">{audit.review.auditorReason}</p>}
          {audit.review.managerReason && <p className="sub">{audit.review.managerReason}</p>}
        </section>
      )}

      {audit.criticalFails.length > 0 && (
        <section className="card" aria-label={t('mqr.critical')} data-testid="critical-items">
          <div className="lbl">{t('mqr.critical')}</div>
          {audit.criticalFails.map((c) => (
            <div key={c.key} className="lb-mq-crit">
              <b>{c.key}</b> {c.label}
              {c.note && <div className="sub">{c.note}</div>}
            </div>
          ))}
        </section>
      )}

      <section className="card" aria-label={t('mqr.differently')}>
        {audit.whatWentWell && (
          <>
            <div className="lbl">{t('mqr.well')}</div>
            <p>{audit.whatWentWell}</p>
          </>
        )}
        {audit.whatToDoDifferently && (
          <>
            <div className="lbl">{t('mqr.differently')}</div>
            <p>{audit.whatToDoDifferently}</p>
          </>
        )}
        <div className="lb-mq-line">
          <span className="lbl">{t('mqr.coachingAction')}</span>
          <span>{COACHING[audit.coachingAction] ?? humanize(audit.coachingAction)}</span>
          {audit.followUpOn && <span className="sub">{t('mqr.followUp', { date: formatDateIST(audit.followUpOn) })}</span>}
        </div>
        {audit.coachingNotes.length > 0 && (
          <div data-testid="coaching-notes">
            <div className="lbl">{t('mqr.coachingNotes')}</div>
            {audit.coachingNotes.map((n) => (
              <p key={n.id} className="sub">{n.text}{n.by ? ` · ${n.by}` : ''} · {formatDateIST(n.at)}</p>
            ))}
          </div>
        )}
        {audit.revisions.length > 1 && (
          <div data-testid="score-history">
            <div className="lbl">{t('mqr.history')}</div>
            {audit.revisions.map((r) => (
              <p key={r.revision} className="sub">{t('mqr.revision', { revision: r.revision, score: r.score })} · {formatDateIST(r.at)}</p>
            ))}
          </div>
        )}
      </section>

      <section className="card" aria-label={t('mqr.answers')}>
        {!audit.answers && <p className="sub">{t('mqr.old')}</p>}
        {audit.answers && audit.groups && (
          <>
            <div className="lbl">{t('mqr.byGroup')}</div>
            {audit.groups.map((g) => (
              <div key={g.key} className="lb-mq-line" data-testid="group-total">
                <b>{g.label}</b>
                <span>{g.earned} / {g.possible}</span>
              </div>
            ))}
            <div className="lbl" style={{ marginTop: 12 }}>{t('mqr.answers')}</div>
            {questionsByGroup.map((g) => (
              <div key={g.key} role="group" aria-label={g.label}>
                <h3 className="h3">{g.label}</h3>
                {g.questions.map((q) => {
                  const answer = audit.answers?.[q.key];
                  return (
                    <div key={q.key} className="lb-mq-q" data-testid={`answer-${q.key}`}>
                      <span className="lb-mq-q-text">{q.key} · {q.label} <em className="sub">({q.points})</em></span>
                      <b>{answer ? t(ANSWER_KEY[answer]) : '—'}</b>
                    </div>
                  );
                })}
              </div>
            ))}
          </>
        )}
      </section>

      <AuditThread auditId={audit.id} thread={d.thread} note={audit.whatToDoDifferently} noteBy={audit.by?.name ?? null} />
      <p className="sub"><Link to={to('CA-MyQuality')}>{t('mqr.back')}</Link></p>
    </div>
  );
}
