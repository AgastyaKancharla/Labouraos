import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import { formatINR } from '../../../lib/format/money';
import type { MessageKey } from '../../../i18n/en';
import { journeyApi, type JourneyState, type JourneyStepKey, type JourneyVacancy } from '../shared/api';
import { dateTimeLabel, dayLabel, rupeeRange, shiftText } from '../shared/format';
import { PageGateWall } from '../shared/pageGate';
import { FirstHirePlanSummary } from '../shared/FirstHirePlanSummary';
import { ActionError, Choice, LinkProblem, Loading, Muted, Ok, OtpBlock, PageTitle, Row, UpiQr, Warn } from '../shared/ui';
import { UpiAppButtons } from '../shared/UpiApps';
import { SmallBusinessSteps } from './SmallBusinessSteps';

/**
 * One link for the whole business onboarding (owner decision, 16 Dec 2026). After the agreement is signed
 * this page carries the rest: the owner's ID and proofs (a small business only), confirming the vacancies
 * waiting for him, and the first-hire payment. The server works out the step every time, so a reopened
 * link continues where he stopped and nothing already done is asked again.
 */
const STEP_LABEL: Record<JourneyStepKey, MessageKey> = {
  sign: 'pub.journey.sign',
  proofs: 'pub.journey.proofs',
  vacancies: 'pub.journey.vacancies',
  pay: 'pub.journey.payStep',
};

/**
 * "Step 2 of 4 · Check your jobs" with the bar, and the step names under it (owner, 18 Dec 2026: people with little
 * schooling must see at once where they are and what is left). Done steps carry a tick; the current one is bold.
 */
export function JourneyProgress({
  index, total, sub, steps,
}: {
  index: number;
  total: number;
  sub?: { n: number; total: number } | null;
  steps?: JourneyState['steps'];
}) {
  const t = useI18n().t;
  const n = Math.min(index, total);
  const currentKey = steps?.[n - 1]?.key;
  const label = sub ? t('pub.sb.sub', { n: sub.n, total: sub.total }) : currentKey ? t(STEP_LABEL[currentKey]) : null;
  return (
    <div className="lb-steps" data-testid="journey-progress">
      <div className="lb-steps__bar" role="progressbar" aria-label={t('pub.journey.progress')} aria-valuemin={1} aria-valuemax={total} aria-valuenow={n}>
        {Array.from({ length: total }, (_, i) => (
          <span key={i} className={i + 1 < index ? 'lb-steps__seg-4 done' : i + 1 === index ? 'lb-steps__seg-1 on' : ''} />
        ))}
      </div>
      <span className="sub" data-testid="journey-step-label">
        <strong>{t('pub.journey.step', { n, total })}</strong>
        {label ? ` · ${label}` : ''}
      </span>
      {steps && steps.length > 1 && (
        <ol className="lb-journey-steps" data-testid="journey-step-names">
          {steps.map((step, i) => (
            <li key={step.key} className={i + 1 === n && index <= total ? 'on' : step.done || i + 1 < index ? 'done' : ''} aria-current={i + 1 === n && index <= total ? 'step' : undefined}>
              {step.done || i + 1 < index ? '✓ ' : `${i + 1}. `}
              {t(STEP_LABEL[step.key])}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

const STEP_TITLE: Record<JourneyStepKey | 'done', MessageKey> = {
  sign: 'pub.journey.sign',
  proofs: 'pub.journey.proofs',
  vacancies: 'pub.journey.vacancies',
  pay: 'pub.journey.payStep',
  done: 'pub.journey.done.title',
};
const STEP_EMOJI: Record<JourneyStepKey | 'done', string> = { sign: '📝', proofs: '🪪', vacancies: '📋', pay: '💳', done: '✅' };

export function JourneyFlow({ token, state, refetch }: { token: string; state: JourneyState; refetch: () => void }) {
  const { t, language } = useI18n();
  const done = state.current === 'done';
  // "ID and proofs (1 of 3)": set by the proofs step while it is on screen.
  const [sub, setSub] = useState<{ n: number; total: number } | null>(null);
  return (
    <>
      {/* Owner, 18 Dec 2026: the step comes first, then one short title for this step only. */}
      <JourneyProgress index={state.index} total={state.total} sub={state.current === 'proofs' ? sub : null} steps={state.steps} />
      <PageTitle emoji={STEP_EMOJI[state.current]}>{t(STEP_TITLE[state.current])}</PageTitle>
      <span className="sub" data-testid="journey-business">{state.businessName}</span>
      {state.signedAt && (
        <div className="lb-pub-signed" data-testid="journey-signed">
          <span>✅ {t('pub.agree.signed', { name: state.signedName ?? '' })}</span>
          {done && <span className="sub"> · {dateTimeLabel(state.signedAt, language)}</span>}
          {' · '}
          <a href={`/consent/${encodeURIComponent(token)}/signed/copy`} target="_blank" rel="noopener noreferrer">{t('pub.agree.download')}</a>
        </div>
      )}
      {state.current === 'proofs' && <SmallBusinessSteps token={token} ownerName={state.signedName ?? state.ownerName ?? ''} onChanged={refetch} onSubStep={setSub} />}
      {state.current === 'vacancies' && <VacanciesStep token={token} state={state} refetch={refetch} />}
      {state.current === 'pay' && <PayStep token={token} refetch={refetch} />}
      {done && (
        <div className="card" data-testid="journey-done">
          <Ok emoji="✅">{t('pub.journey.done.title')}</Ok>
          <Muted>{t('pub.journey.done.body')}</Muted>
        </div>
      )}
    </>
  );
}

function VacanciesStep({ token, state, refetch }: { token: string; state: JourneyState; refetch: () => void }) {
  const { t, language } = useI18n();
  const list = useQuery({ queryKey: ['journey-vacancies', token], queryFn: () => journeyApi.vacancies(token), retry: false });
  const [requestId, setRequestId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [accepted, setAccepted] = useState<Record<string, boolean>>({});
  const [triedWithoutTick, setTriedWithoutTick] = useState(false);
  const [changed, setChanged] = useState(false);

  if (list.isLoading) return <Loading />;
  if (list.error || !list.data) return <LinkProblem error={list.error} onRetry={() => void list.refetch()} />;
  const vacancies = list.data.vacancies;
  const proof = state.proof;
  const needsGate = proof.mode === 'number_proof' && !proof.ready;
  const belowMissing = vacancies.some((v) => v.belowLegalMinimum && !accepted[v.id]);

  const run = async (typed: string | null) => {
    setBusy(true);
    setError(null);
    try {
      // The code the owner types proves his number for this session; the vacancies are then confirmed in the same step.
      if (!proof.ready && proof.mode === 'code') await journeyApi.prove(token, requestId ?? '', typed ?? '');
      // The server takes at most 10 at a time: send a longer list in batches of 10.
      const below = vacancies.every((v) => !v.belowLegalMinimum || accepted[v.id]);
      let anyNotConfirmed = false;
      for (let i = 0; i < vacancies.length; i += 10) {
        const result = await journeyApi.confirm(token, vacancies.slice(i, i + 10).map((v) => ({ id: v.id, round: v.round })), below);
        if (result.vacancies.some((v) => !v.confirmed)) anyNotConfirmed = true;
      }
      if (anyNotConfirmed) setChanged(true);
      await list.refetch();
      refetch();
    } catch (e) {
      setError(e);
      setCode('');
      refetch();
    } finally {
      setBusy(false);
    }
  };

  if (!vacancies.length) {
    return (
      <div className="card">
        <Ok>{t('pub.journey.vac.done')}</Ok>
      </div>
    );
  }
  if (needsGate && proof.pageGate) {
    return (
      <>
        <VacancyCards vacancies={vacancies} accepted={accepted} onAccept={setAccepted} triedWithoutTick={triedWithoutTick} language={language} />
        <PageGateWall gate={proof.pageGate} maskedPhone={state.maskedPhone} onCheck={refetch} />
      </>
    );
  }
  return (
    <>
      <Muted>{t('pub.journey.vac.intro')}</Muted>
      <VacancyCards vacancies={vacancies} accepted={accepted} onAccept={setAccepted} triedWithoutTick={triedWithoutTick} language={language} />
      {changed && <Warn>{t('pub.journey.vac.someChanged')}</Warn>}
      <Muted>{t('pub.journey.vac.wrong')}</Muted>
      {proof.ready ? (
        <div className="fld">
          <Muted>{t('pub.journey.vac.proved')}</Muted>
          <button
            type="button"
            className="btn bp full"
            disabled={busy}
            aria-busy={busy || undefined}
            onClick={() => {
              if (belowMissing) {
                setTriedWithoutTick(true);
                return;
              }
              void run(null);
            }}
          >
            {busy ? t('pub.journey.vac.confirming') : vacancies.length === 1 ? t('pub.journey.vac.confirmOne') : t('pub.journey.vac.confirmAll', { count: vacancies.length })}
          </button>
          {triedWithoutTick && belowMissing && (
            <span className="lb-pub-blocked" role="alert" data-testid="send-blocked">{t('pub.journey.vac.acceptFirst')}</span>
          )}
        </div>
      ) : (
        <>
          <Muted>{t('pub.journey.vac.needCode')}</Muted>
          <OtpBlock
            maskedPhone={state.maskedPhone}
            send={(channel) => journeyApi.sendOtp(token, channel)}
            requestId={requestId}
            onRequestId={setRequestId}
            code={code}
            onCode={setCode}
            invalid={Boolean(error)}
            sendLabel={t('pub.journey.vac.sendCode')}
            checkBeforeSend={() => (belowMissing ? t('pub.journey.vac.acceptFirst') : null)}
            onBlocked={() => setTriedWithoutTick(true)}
            hint={t('pub.journey.vac.codeConfirms')}
            onComplete={(typed) => void run(typed)}
            submitting={busy}
            submittingLabel={t('pub.journey.vac.confirming')}
          />
        </>
      )}
      <ActionError error={error} />
    </>
  );
}

function VacancyCards({
  vacancies, accepted, onAccept, triedWithoutTick, language,
}: {
  vacancies: JourneyVacancy[];
  accepted: Record<string, boolean>;
  onAccept: (next: Record<string, boolean>) => void;
  triedWithoutTick: boolean;
  language: 'en';
}) {
  const { t } = useI18n();
  return (
    <>
      {vacancies.map((v) => {
        const salary = rupeeRange(v.salaryMinPaise, v.salaryMaxPaise);
        const per = v.salaryPeriod === 'daily' ? t('pub.offer.perDay') : t('pub.offer.perMonth');
        return (
          <div key={v.id} className="card" data-testid="journey-vacancy">
            <Row label={t('pub.journey.vac.trade')}>{v.roleTitle ? `${v.roleTitle} · ${v.trade}` : v.trade}</Row>
            <Row label={t('pub.journey.vac.people')}>{v.headcount}</Row>
            {salary && <Row label={t('pub.journey.vac.salary')}>{salary} {per}</Row>}
            {v.shift && <Row label={t('pub.journey.vac.shift')}>{shiftText(v.shift, t)}</Row>}
            {v.startDate && <Row label={t('pub.journey.vac.start')}>{dayLabel(v.startDate, language)}</Row>}
            {v.belowLegalMinimum && (
              <>
                {v.legalMinimumPaise ? <Warn emoji="⚠️">{t('pub.journey.vac.belowMinimum', { amount: rupeeRange(v.legalMinimumPaise, null) })}</Warn> : null}
                <Choice checked={Boolean(accepted[v.id])} onChange={(on) => onAccept({ ...accepted, [v.id]: on })} title={t('pub.journey.vac.acceptBelow')} missing={triedWithoutTick} />
              </>
            )}
          </div>
        );
      })}
    </>
  );
}

function PayStep({ token, refetch }: { token: string; refetch: () => void }) {
  const t = useI18n().t;
  const pay = useQuery({ queryKey: ['journey-payment', token], queryFn: () => journeyApi.payment(token), retry: false });
  // The bank match can take a while: ask again now and then; the step moves on by itself once it is in.
  const latest = useRef(refetch);
  latest.current = refetch;
  useEffect(() => {
    const timer = setInterval(() => latest.current(), 8000);
    return () => clearInterval(timer);
  }, []);
  if (pay.isLoading) return <Muted>{t('pub.journey.pay.loading')}</Muted>;
  if (pay.error || !pay.data) return <LinkProblem error={pay.error} onRetry={() => void pay.refetch()} />;
  const p = pay.data;
  // Owner, 19 Dec 2026: the agent set the plan; the page only shows it, then the way to pay (no choice here).
  const plan = p.choice ? <FirstHirePlanSummary choice={p.choice} /> : null;
  if (p.paid || !p.upiUri || p.amountPaise === undefined) return <Muted>{t('pub.journey.pay.waiting')}</Muted>;
  const amount = formatINR(p.amountPaise);
  return (
    <>
    {plan}
    <div className="card" data-testid="journey-pay">
      <strong>{t('pub.journey.pay', { amount })}</strong>
      <Muted>{t('pub.journey.pay.intro', { amount })}</Muted>
      {/* 16 Dec (owner): same big "Pay ₹…" button as the job seeker's page (phone UPI apps; QR on a laptop). */}
      <UpiAppButtons upiUri={p.upiUri} />
      {p.qrSvg && (
        <>
          <Muted>{t('pub.journey.pay.orScan')}</Muted>
          <UpiQr svg={p.qrSvg} payeeName={p.payeeName ?? 'Laboura'} reference={p.upiReference ?? p.paymentCode ?? ''} upiUri={p.upiUri} />
        </>
      )}
      <Muted>{t('pub.journey.pay.waiting')}</Muted>
    </div>
    </>
  );
}
