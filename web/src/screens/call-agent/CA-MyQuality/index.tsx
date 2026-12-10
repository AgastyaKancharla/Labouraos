import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { TopBar } from '../../../components/TopBar';
import { useT } from '../../../i18n/I18nProvider';
import type { MessageKey } from '../../../i18n/en';
import { formatDateIST, formatDayMonthIST, formatTimeIST } from '../../../lib/format/date';
import { useScreenPath } from '../../../portals/PortalContext';
import { BAND_WORDS, useMyQuality, type AuditRow, type AuditStatus, type PeriodSummary } from '../_quality/api';

/**
 * My quality (audit feedback to agents, owner decision 9 Dec 2026): the reviews of the agent's own calls. Top: this
 * week and this month (an average per kind of review and overall), the last 8 weeks and the points he misses most.
 * Below: his reviews, newest first, each with who reviewed it, the score or FAIL, New / Read / Under review / Final,
 * and how many messages are new. Tapping a row opens CA-QualityReview. Own reviews only (GET /me/quality); there is
 * no other agent's score, no team average and no ranking here.
 */
const STATUS_TONE: Record<AuditStatus, string> = { new: 'tag tb', read: 'tag tn', under_review: 'tag ta', final: 'tag tg' };

function Period({ title, p }: { title: string; p: PeriodSummary }) {
  const t = useT();
  return (
    <section className="card" aria-label={title} data-testid={`period-${title}`}>
      <div className="lbl">{title}</div>
      {p.count === 0 ? (
        <p className="sub">{t('mq.noReviews')}</p>
      ) : (
        <>
          <div className="lb-mq-big">{p.average ?? '—'}</div>
          <p className="sub">
            {p.count === 1 ? t('mq.reviewsOne') : t('mq.reviews', { count: p.count })}
            {p.criticalFails > 0 ? ` · ${t('mq.failsCount', { count: p.criticalFails })}` : ''} · {t('mq.passMark', { value: p.passMark })}
          </p>
          {p.byType.map((b) => (
            <div key={b.auditType} className="lb-mq-line" data-testid="period-type">
              <span>{b.label}</span>
              <b>{b.average ?? '—'}</b>
              <span className="sub">{b.count === 1 ? t('mq.reviewsOne') : t('mq.reviews', { count: b.count })}</span>
            </div>
          ))}
        </>
      )}
    </section>
  );
}

function Row({ a }: { a: AuditRow }) {
  const t = useT();
  const to = useScreenPath();
  return (
    <Link className="lb-mq-row" to={to('CA-QualityReview', { id: a.id })} data-testid={`audit-row-${a.id}`}>
      <div className="lb-mq-row-main">
        <div className="nm">
          {a.callAt ? `${formatDateIST(a.callAt)} ${formatTimeIST(a.callAt)}` : a.callCode}
          {a.direction ? ` · ${a.direction === 'inbound' ? t('mq.in') : t('mq.out')}` : ''}
          {a.with ? ` · ${t('mq.with', { name: a.with })}` : ''}
        </div>
        <div className="sub">
          {[a.auditLabel, a.by?.name, a.isRecheck ? t('mq.recheck') : null].filter(Boolean).join(' · ')}
        </div>
        {a.needsAcknowledge && <div className="sub" data-testid="needs-read">{t('mq.needsRead')}</div>}
      </div>
      <div className="lb-mq-row-side">
        {a.unreadMessages > 0 && <span className="tag tt" data-testid="row-unread">{a.unreadMessages === 1 ? t('mq.newMessagesOne') : t('mq.newMessages', { count: a.unreadMessages })}</span>}
        <span className={STATUS_TONE[a.status]}>{t(`mq.status.${a.status}` as MessageKey)}</span>
        <span className={`lb-mq-score ${a.criticalFail ? 'lb-mq-score--fail' : ''}`} title={BAND_WORDS[a.band]}>
          {a.criticalFail ? t('mq.fail') : a.score}
        </span>
      </div>
    </Link>
  );
}

export default function MyQuality() {
  const t = useT();
  const [month, setMonth] = useState('');
  const [page, setPage] = useState(1);
  const q = useMyQuality(month, page);
  const d = q.data;
  return (
    <div className="lb-page lb-ca lb-mq">
      <TopBar title={t('screen.CA-MyQuality')} subtitle={t('mq.intro')} />
      {q.error && <ErrorState error={q.error} onRetry={() => void q.refetch()} />}
      {!d && !q.error && <SkeletonCard height={260} />}
      {d && (
        <>
          <section className="card" aria-label={t('mq.lastSummary')} data-testid="last-summary">
            <div className="lbl">{t('mq.lastSummary')}</div>
            <p>{d.summary.lastWeek.count > 0 ? d.summary.lastWeek.text : t('mq.noneLastWeek')}</p>
            <p>{d.summary.lastMonth.count > 0 ? d.summary.lastMonth.text : t('mq.noneLastMonth')}</p>
          </section>

          <div className="lb-mq-tiles">
            <Period title={t('mq.week')} p={d.summary.week} />
            <Period title={t('mq.month')} p={d.summary.month} />
          </div>

          <div className="lb-mq-tiles">
            <section className="card" aria-label={t('mq.lastWeeks')} data-testid="last-weeks">
              <div className="lbl">{t('mq.lastWeeks')}</div>
              <div className="lb-mq-weeks" role="list">
                {d.summary.lastWeeks.map((w) => (
                  <div key={w.weekStart} className="lb-mq-week" role="listitem" title={`${t('mq.weekOf', { date: formatDayMonthIST(`${w.weekStart}T00:00:00+05:30`) })}: ${w.average ?? '—'}`}>
                    <span className="sub">{w.average ?? '—'}</span>
                    <span className={`lb-mq-bar ${w.average === null ? 'lb-mq-bar--empty' : ''}`} style={{ height: `${w.average === null ? 3 : Math.max(3, Math.round((w.average / 100) * 52))}px` }} />
                  </div>
                ))}
              </div>
            </section>
            {d.summary.mostMissed.length > 0 && (
              <section className="card" aria-label={t('mq.workOn')} data-testid="most-missed">
                <div className="lbl">{t('mq.workOn')}</div>
                {d.summary.mostMissed.map((m) => (
                  <div key={m.key} className="lb-mq-line">
                    <b>{m.key}</b>
                    <span>{m.label}</span>
                    <span className="sub">{t('mq.missedOf', { missed: m.missed, of: m.of })}</span>
                  </div>
                ))}
              </section>
            )}
          </div>

          <div className="lb-cl-search">
            <label className="lbl" htmlFor="mq-month">{t('mq.monthLabel')}</label>
            <input
              id="mq-month"
              className="lb-cl-input"
              type="month"
              value={month}
              onChange={(e) => {
                setMonth(e.target.value);
                setPage(1);
              }}
            />
          </div>

          <section className="card lb-mq-rows" aria-label={t('mq.list')}>
            {d.audits.length === 0 ? <p className="sub">{d.total === 0 && !month ? t('mq.none') : t('mq.noneMonth')}</p> : d.audits.map((a) => <Row key={a.id} a={a} />)}
            {(page > 1 || d.page * d.pageSize < d.total) && (
              <div className="lb-mq-pager">
                <button type="button" className="btn bs lb-btn" disabled={page <= 1} onClick={() => setPage(page - 1)}>{t('mq.newer')}</button>
                <span className="sub">{t('mq.pageOf', { page })}</span>
                <button type="button" className="btn bs lb-btn" disabled={d.page * d.pageSize >= d.total} onClick={() => setPage(page + 1)}>{t('mq.older')}</button>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
