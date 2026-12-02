import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useI18n, useT } from '../../../i18n/I18nProvider';
import { vacancyConfirmApi } from '../shared/api';
import { dateTimeLabel, dayLabel, rupeeRange, shiftText } from '../shared/format';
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
  const details = useQuery({ queryKey: ['vacancy-confirm', token], queryFn: () => vacancyConfirmApi.details(token), enabled: Boolean(token), retry: false });
  const [requestId, setRequestId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [confirmed, setConfirmed] = useState(false);
  // 1 Dec (owner): below the legal minimum, the owner ticks that he understands before confirming.
  const [acceptBelow, setAcceptBelow] = useState(false);
  const [triedWithoutTick, setTriedWithoutTick] = useState(false);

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
    if (!requestId || typed.length !== 6) return;
    setBusy(true);
    setError(null);
    try {
      await vacancyConfirmApi.confirm(token, requestId, typed, d.belowLegalMinimum ? acceptBelow : undefined);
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
      <WrongDetails token={token} />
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
      <ActionError error={error} />
      <Muted>{t('pub.vac.expires', { when: dateTimeLabel(d.expiresAt, language) })}</Muted>
    </>
  );
}

/**
 * 3 Dec 2026 (deep check item 19): "Details are wrong". The owner says in a line what is wrong
 * and his agent gets a flag to call him; nothing is confirmed or changed.
 */
function WrongDetails({ token }: { token: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<unknown>(null);
  if (sent) return <Ok emoji="📞">{t('pub.vc.wrongSent')}</Ok>;
  if (!open) {
    return (
      <button type="button" className="btn bs" onClick={() => setOpen(true)} data-testid="vacancy-wrong-open">
        {t('pub.vc.wrong')}
      </button>
    );
  }
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await vacancyConfirmApi.reportWrong(token, note.trim());
      setSent(true);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="fld">
      <label htmlFor="vacancy-wrong-note">{t('pub.vc.wrongTitle')}</label>
      <textarea id="vacancy-wrong-note" rows={3} maxLength={500} placeholder={t('pub.vc.wrongPlaceholder')} value={note} onChange={(e) => setNote(e.target.value)} />
      <button type="button" className="btn bp" disabled={busy || note.trim().length < 3} onClick={() => void send()}>
        {t('pub.vc.wrongSend')}
      </button>
      <ActionError error={error} />
    </div>
  );
}
