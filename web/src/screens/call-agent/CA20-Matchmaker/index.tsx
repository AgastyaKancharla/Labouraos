import { useState } from 'react';
import { CopyLinkButton } from '../_lib/CopyLinkButton';
import { BusinessPayLinks } from '../../shared/PayLinks/BusinessPayLinks';
import { PayLinksToggle } from '../../shared/PayLinks/PayLinkRow';
import { Link } from 'react-router-dom';
import { Button } from '../../../components/Button';
import { ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { SendLinkButtons } from '../../../components/SendLinkButtons';
import { useToast } from '../../../components/Toast';
import { ToneTile } from '../../../components/ToneTile';
import { TopBar } from '../../../components/TopBar';
import { useT } from '../../../i18n/I18nProvider';
import type { MessageKey } from '../../../i18n/en';
import { isApiError } from '../../../lib/api/errors';
import { api } from '../../../lib/api/client';
import { formatTimeIST } from '../../../lib/format/date';
import { useNow } from '../../../lib/useNow';
import { useScreenPath } from '../../../portals/PortalContext';
import { whenShort } from '../_lib/format';
import { matchmakerKeys, useMatchmaker, type ChaseTask, type FeeUnpaidRow, type WaitingResultRow } from './api';
import { MarkDialog } from './MarkDialog';
import { ResultDialog } from './ResultDialog';
import { useQueryClient } from '@tanstack/react-query';

/**
 * Matchmaker — the three lists a matchmaker works (owner decision 12 Dec 2026): interviews today, interviews waiting for
 * a result (oldest first, with how the candidate answered), and selections whose fee is not paid (never cancelled, they
 * stay here with their age). Phones are the last 4 digits and there is no rupee figure on this screen. Data:
 * GET /call-work/matchmaker. "Record result" opens the result dialog; "Mark chasing" keeps a note and the next call time.
 */
export default function Matchmaker() {
  const t = useT();
  const to = useScreenPath();
  const now = useNow(60_000);
  const list = useMatchmaker();
  const [recording, setRecording] = useState<WaitingResultRow | null>(null);
  const [marking, setMarking] = useState<ChaseTask | null>(null);
  const data = list.data;
  const forbidden = isApiError(list.error) && list.error.status === 403;

  const chaseLines = (task: ChaseTask | null) => (
    <>
      {task?.nextCallAt && <div className="sub">{t('mm.row.next', { time: whenShort(task.nextCallAt, now, t) })}</div>}
      {task?.note && <div className="sub">{t('mm.row.note', { note: task.note })}</div>}
    </>
  );
  const ago = (hours: number, days: number, hoursKey: MessageKey, daysKey: MessageKey) => (days >= 1 ? t(daysKey, { days }) : t(hoursKey, { hours }));

  return (
    <div className="lb-page lb-ca">
      <TopBar icon="requests" iconTone="orange" title={t('screen.CA20-Matchmaker')} />
      {forbidden && <div className="warn" role="status">{t('mm.noLane')}</div>}
      {list.error && !forbidden && <ErrorState error={list.error} onRetry={() => void list.refetch()} />}
      {!data && !list.error && <SkeletonCard height={240} />}
      {data && (
        <>
          <section className="card" aria-labelledby="mm-today" data-testid="mm-today">
            <h2 className="h2 lb-h-tile" id="mm-today"><ToneTile icon="workList" tone="royal" size="sm" />{t('mm.today.title')} <span className="tag tn">{data.interviewsToday.length}</span></h2>
            {data.interviewsToday.length === 0 && <p className="sub">{t('mm.today.empty')}</p>}
            {data.interviewsToday.map((r) => (
              <div className="row" key={r.interviewId}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <Link className="nm" to={to('CA04-Profile', { id: r.businessCode })}>{r.businessName}</Link>
                  <div className="sub">{t('mm.row.candidate', { name: r.candidateName })} · {r.jobTitle}</div>
                  <div className="sub">{formatTimeIST(r.slotStartsAt)} – {formatTimeIST(r.slotEndsAt)} · {t('mm.row.phone', { phone: r.ownerPhoneMasked })}</div>
                </div>
                <span className="tag tb">{t(`mm.today.state.${r.state}` as MessageKey)}</span>
              </div>
            ))}
          </section>

          <section className="card" aria-labelledby="mm-waiting" data-testid="mm-waiting">
            <h2 className="h2 lb-h-tile" id="mm-waiting"><ToneTile icon="requests" tone="orange" size="sm" />{t('mm.waiting.title')} <span className="tag ta">{data.waitingForResult.length}</span></h2>
            {data.waitingForResult.length === 0 && <p className="sub">{t('mm.waiting.empty')}</p>}
            {data.waitingForResult.map((r) => (
              <div className="row" key={r.interviewId} data-testid="mm-waiting-row">
                <div style={{ minWidth: 0, flex: 1 }}>
                  <Link className="nm" to={to('CA04-Profile', { id: r.businessCode })}>{r.businessName}</Link>
                  <div className="sub">{t('mm.row.candidate', { name: r.candidateName })} · {r.jobTitle}</div>
                  <div className="sub">
                    {ago(r.hoursSinceSlot, r.ageDays, 'mm.waiting.age', 'mm.waiting.ageDays')} · {t('mm.row.phone', { phone: r.ownerPhoneMasked })}
                  </div>
                  <div className="sub">
                    {t(`mm.answer.${r.candidateAnswer}` as MessageKey)} · {r.resultLinkSentAt ? t('mm.waiting.linkSent', { time: whenShort(r.resultLinkSentAt, now, t) }) : t('mm.waiting.linkNotSent')}
                  </div>
                  {chaseLines(r.task)}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-end' }}>
                  <span className={`tag ${r.chaseDue ? 'tr' : 'tn'}`}>{r.chaseDue ? t('mm.waiting.chaseDue') : t('mm.waiting.chaseFrom', { time: whenShort(r.chaseFrom, now, t) })}</span>
                  <Button size="compact" onClick={() => setRecording(r)}>{t('mm.row.record')}</Button>
                  {r.task && <Button size="compact" variant="secondary" onClick={() => setMarking(r.task)}>{t('mm.row.mark')}</Button>}
                </div>
              </div>
            ))}
          </section>

          <section className="card" aria-labelledby="mm-fee" data-testid="mm-fee">
            <h2 className="h2 lb-h-tile" id="mm-fee"><ToneTile icon="payments" tone="gold" size="sm" />{t('mm.fee.title')} <span className="tag ta">{data.feeUnpaid.length}</span></h2>
            {data.feeUnpaid.length === 0 && <p className="sub">{t('mm.fee.empty')}</p>}
            {data.feeUnpaid.map((r) => (
              <FeeRow key={r.placementId} r={r} ago={ago} lines={chaseLines(r.task)} onMark={setMarking} />
            ))}
          </section>
        </>
      )}
      <ResultDialog row={recording} onClose={() => setRecording(null)} />
      <MarkDialog task={marking} onClose={() => setMarking(null)} />
    </div>
  );
}

function FeeRow({ r, ago, lines, onMark }: {
  r: FeeUnpaidRow;
  ago: (hours: number, days: number, hoursKey: MessageKey, daysKey: MessageKey) => string;
  lines: React.ReactNode;
  onMark: (task: ChaseTask | null) => void;
}) {
  const t = useT();
  const to = useScreenPath();
  const now = useNow(60_000);
  const toast = useToast();
  const qc = useQueryClient();
  return (
    <div className="row" data-testid="mm-fee-row">
      <div style={{ minWidth: 0, flex: 1 }}>
        <Link className="nm" to={to('CA04-Profile', { id: r.businessCode })}>{r.businessName}</Link>
        <div className="sub">{t('mm.row.candidate', { name: r.candidateName })}</div>
        <div className="sub">{ago(r.hoursSinceSelected, r.ageDays, 'mm.fee.age', 'mm.fee.ageDays')} · {t('mm.row.phone', { phone: r.ownerPhoneMasked })}</div>
        <div className="sub">{r.linkLastSentAt ? t('mm.fee.linkSent', { time: whenShort(r.linkLastSentAt, now, t) }) : t('mm.fee.linkNone')}</div>
        {lines}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-end' }}>
        <span className={`tag ${r.pastWindow ? 'tr' : 'tn'}`}>{r.pastWindow ? t('mm.fee.pastWindow') : t('mm.fee.inWindow')}</span>
        <PayLinksToggle label={t('mm.fee.resend')} testId={`mm-open-${r.placementCode}`}>
          <BusinessPayLinks
            businessId={r.businessCode}
            only={['atSelection']}
            placementId={r.placementId}
            onSent={() => { toast.success(t('mm.fee.resent')); void qc.invalidateQueries({ queryKey: matchmakerKeys.lists }); }}
            fallback={
              <>
              <SendLinkButtons
                label={t('mm.fee.resend')}
                testId={`mm-resend-${r.placementCode}`}
                run={(channel) => api.post(`/placements/${encodeURIComponent(r.placementId)}/resend-payment`, { channel })}
                onSent={() => { toast.success(t('mm.fee.resent')); void qc.invalidateQueries({ queryKey: matchmakerKeys.lists }); }}
              />
              <CopyLinkButton quiet copyPath={`/placements/${encodeURIComponent(r.placementId)}/resend-payment/copy`} testId={`mm-copy-${r.placementCode}`} />
              </>
            }
          />
        </PayLinksToggle>
        {r.task && <Button size="compact" variant="secondary" onClick={() => onMark(r.task)}>{t('mm.row.mark')}</Button>}
      </div>
    </div>
  );
}
