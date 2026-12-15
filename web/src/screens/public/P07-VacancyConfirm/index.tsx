import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useI18n } from '../../../i18n/I18nProvider';
import { vacancyConfirmApi } from '../shared/api';
import { dateTimeLabel, dayLabel, rupeeRange, shiftText } from '../shared/format';
import { gatePollInterval, isGateClosed, PageGateWall } from '../shared/pageGate';
import { ActionError, Choice, LinkProblem, Loading, Muted, Ok, OtpBlock, PageTitle, Row, Warn } from '../shared/ui';

/**
 * P07-VacancyConfirm (rev 192 fix S3; no design file, built like P04-Agreement).
 * The owner (or the branch's contact person) opens the SMS link on their own
 * phone — no login, the token is the link — checks the vacancy the agent wrote
 * down (job, how many people, salary, shift, start date, business) and confirms
 * it with the code sent to the number the link went to. Only then can Laboura
 * show candidates for it. A used, expired or replaced link explains itself; a
 * vacancy already confirmed (by code on the visit or call) says so.
 */
export default function VacancyConfirm() {
  const { t, language } = useI18n();
  const token = useParams<{ token: string }>().token ?? '';
  const details = useQuery({
    queryKey: ['vacancy-confirm', token],
    queryFn: () => vacancyConfirmApi.details(token),
    enabled: Boolean(token),
    retry: false,
    // NO_CODE_PROOF: while the page waits for the owner's WhatsApp Hi it asks again every 5 seconds.
    refetchInterval: (query) => gatePollInterval(query.state.data),
  });
  const [requestId, setRequestId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [confirmed, setConfirmed] = useState(false);
  // 1 Dec (owner): below the legal minimum, the owner ticks that he understands before confirming.
  const [acceptBelow, setAcceptBelow] = useState(false);
  const [triedWithoutTick, setTriedWithoutTick] = useState(false);
  // Item 19 (3 Dec 2026): "Details are wrong" → an optional note → the agent is told.
  const [wrongOpen, setWrongOpen] = useState(false);
  const [wrongNote, setWrongNote] = useState('');
  const [wrongSent, setWrongSent] = useState<{ agentTold: boolean } | null>(null);
  const [wrongBusy, setWrongBusy] = useState(false);
  const [wrongError, setWrongError] = useState<unknown>(null);

  if (confirmed && details.data) {
    const d = details.data;
    return (
      <>
        <Ok emoji="✅">{t('pub.vac.confirmed')}</Ok>
        <Muted>{t(d.headcountCount === 1 ? 'pub.vac.confirmedTextOne' : 'pub.vac.confirmedText', { count: d.headcountCount, job: d.roleTitle || d.trade })}</Muted>
      </>
    );
  }
  if (details.isLoading) return <Loading />;
  if (details.error || !details.data) return <LinkProblem error={details.error} onRetry={() => void details.refetch()} />;
  const d = details.data;
  // NO_CODE_PROOF (13 Dec 2026): no Hi yet, or too many browsers: nothing about the vacancy shows.
  if (isGateClosed(d) && d.pageGate) {
    return <PageGateWall gate={d.pageGate} maskedPhone={d.maskedPhone} onCheck={() => void details.refetch()} checking={details.isFetching} />;
  }
  const withoutCode = d.pageGate?.state === 'open';
  const job = d.roleTitle ? `${d.roleTitle} · ${d.trade}` : d.trade;

  if (d.status !== 'awaiting_confirmation') {
    return (
      <>
        <PageTitle emoji="📋">{t('pub.vac.title', { business: d.business })}</PageTitle>
        {d.status === 'open' ? <Ok>{t('pub.vac.already')}</Ok> : <Warn>{t('pub.vac.closed')}</Warn>}
      </>
    );
  }

  // Rev 193: one button. "Send code to confirm" sends the code; typing it confirms in the same step.
  const confirm = async (typed: string) => {
    if (!withoutCode && (!requestId || typed.length !== 6)) return;
    setBusy(true);
    setError(null);
    try {
      if (withoutCode) await vacancyConfirmApi.confirmWithoutCode(token, d.belowLegalMinimum ? acceptBelow : undefined);
      else await vacancyConfirmApi.confirm(token, requestId ?? '', typed, d.belowLegalMinimum ? acceptBelow : undefined);
      setConfirmed(true);
    } catch (e) {
      setError(e);
      setCode('');
      // Confirmed meanwhile (code on the visit) or changed: the page shows where it stands now.
      void details.refetch();
    } finally {
      setBusy(false);
    }
  };

  const salary = rupeeRange(d.salaryMinPaise, d.salaryMaxPaise);
  const per = d.salaryPeriod === 'daily' ? t('pub.offer.perDay') : t('pub.offer.perMonth');

  return (
    <>
      <PageTitle emoji="📋">{t('pub.vac.title', { business: d.business })}</PageTitle>
      <Muted>{t('pub.vac.intro')}</Muted>
      <div className="card">
        <Row label={t('pub.offer.business')}>{d.business}</Row>
        <Row label={t('pub.vac.role')}>{job}</Row>
        <Row label={t('pub.vac.people')}>{d.headcountCount}</Row>
        {salary && (
          <Row label={t('pub.vac.salary')}>
            {salary} {per}
          </Row>
        )}
        {d.shift && <Row label={t('pub.offer.shift')}>{shiftText(d.shift, t)}</Row>}
        {d.startDate && <Row label={t('pub.vac.start')}>{dayLabel(d.startDate, language)}</Row>}
      </div>
      {d.belowLegalMinimum ? (
        <>
          {d.legalMinimumPaise ? <Warn emoji="⚠️">{t('pub.vac.belowMinimum', { amount: rupeeRange(d.legalMinimumPaise, null) })}</Warn> : null}
          <Choice checked={acceptBelow} onChange={setAcceptBelow} title={t('pub.vac.acceptBelow')} missing={triedWithoutTick} />
        </>
      ) : null}
      <Muted>{t('pub.vac.wrong')}</Muted>
      {wrongSent ? (
        <Ok emoji="📞">{t(wrongSent.agentTold ? 'pub.vac.wrongSent' : 'pub.vac.wrongNoAgent')}</Ok>
      ) : wrongOpen ? (
        <div className="card">
          <div className="fld">
            <label htmlFor="vac-wrong-note">{t('pub.vac.wrongNote')}</label>
            <textarea id="vac-wrong-note" rows={3} maxLength={300} value={wrongNote} onChange={(e) => setWrongNote(e.target.value)} />
          </div>
          <button
            type="button"
            className="btn bs full"
            disabled={wrongBusy}
            onClick={() => {
              setWrongBusy(true);
              setWrongError(null);
              vacancyConfirmApi
                .detailsWrong(token, wrongNote)
                .then((r) => setWrongSent({ agentTold: r.agentTold }))
                .catch((e: unknown) => setWrongError(e))
                .finally(() => setWrongBusy(false));
            }}
          >
            {t('pub.vac.wrongSend')}
          </button>
          <ActionError error={wrongError} />
        </div>
      ) : (
        <button type="button" className="btn bs full" onClick={() => setWrongOpen(true)}>
          {t('pub.vac.wrongButton')}
        </button>
      )}
      {withoutCode ? (
        <div className="fld">
          <button
            type="button"
            className="btn bp full"
            disabled={busy}
            aria-busy={busy || undefined}
            onClick={() => {
              if (d.belowLegalMinimum && !acceptBelow) {
                setTriedWithoutTick(true);
                return;
              }
              void confirm('');
            }}
          >
            {busy ? t('pub.vac.confirming') : t('pub.vac.confirmNow')}
          </button>
          {triedWithoutTick && d.belowLegalMinimum && !acceptBelow ? (
            <span className="lb-pub-blocked" role="alert" data-testid="send-blocked">
              {t('pub.vac.acceptBelowFirst')}
            </span>
          ) : (
            <span className="sub">{t('pub.vac.confirmNote')}</span>
          )}
        </div>
      ) : (
        <OtpBlock
          maskedPhone={d.maskedPhone}
          send={(channel) => vacancyConfirmApi.sendOtp(token, channel)}
          requestId={requestId}
          onRequestId={setRequestId}
          code={code}
          onCode={setCode}
          invalid={Boolean(error)}
          sendLabel={t('pub.vac.sendToConfirm')}
          checkBeforeSend={() => (d.belowLegalMinimum && !acceptBelow ? t('pub.vac.acceptBelowFirst') : null)}
          onBlocked={() => setTriedWithoutTick(true)}
          hint={t('pub.vac.codeConfirms')}
          onComplete={(typed) => void confirm(typed)}
          submitting={busy}
          submittingLabel={t('pub.vac.confirming')}
        />
      )}
      <ActionError error={error} />
      <Muted>{t('pub.vac.expires', { when: dateTimeLabel(d.expiresAt, language) })}</Muted>
    </>
  );
}
