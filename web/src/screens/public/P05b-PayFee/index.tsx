import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useI18n } from '../../../i18n/I18nProvider';
import { paymentApi } from '../shared/api';
import { FirstHirePlanPicker } from '../shared/FirstHirePlanPicker';
import { dateTimeLabel, dayLabel, dayTimeLabel, rupees } from '../shared/format';
import { UpiAppButtons } from '../shared/UpiApps';
import { LinkProblem, Loading, Muted, Ok, PageTitle, PaidConfirming, Row, UpiQr, Warn } from '../shared/ui';

/**
 * P05b-PayFee: a UPI payment for the exact amount, by its reference. For a
 * placement: "Selected" means pay now — the fee percent of the salary plus GST (Settings), due
 * within 24 hours; the joining date and the candidate's details follow only
 * when the money reaches the bank. The same page serves the ₹499 payment
 * link sent to a job seeker. It never says "paid" before the bank does.
 */
export default function PayFee() {
  const { t, language } = useI18n();
  const reference = useParams<{ token: string }>().token ?? '';
  const [tapped, setTapped] = useState(false);
  const summary = useQuery({
    queryKey: ['payment-summary', reference],
    queryFn: () => paymentApi.summary(reference),
    enabled: Boolean(reference),
    refetchInterval: (q) => (q.state.data && (q.state.data.state === 'pending' || q.state.data.state === 'confirming') && tapped ? 15_000 : false),
  });

  if (summary.isLoading) return <Loading />;
  if (summary.error || !summary.data) return <LinkProblem error={summary.error} onRetry={() => void summary.refetch()} />;
  const s = summary.data;
  const p = s.placement;

  // 4 Dec 2026: a first hire covered by the ₹499 is not money the bank confirmed today.
  if (s.state === 'received' && s.coveredByFirstHire) {
    const cover = s.coveredByFirstHire;
    return (
      <>
        <Ok>
          {cover.paidAt
            ? t('pub.fee.covered', { amount: rupees(cover.amountPaise), date: dayLabel(cover.paidAt, language) })
            : t('pub.fee.coveredNoDate', { amount: rupees(cover.amountPaise) })}
        </Ok>
        {(p?.candidateFullName || p?.joiningDate) && (
          <div className="card">
            {p?.candidateFullName && <Row label={t('legal.fee.fullName')}>{p.candidateFullName}</Row>}
            {p?.joiningDate && <Row label={t('legal.fee.joining')}>{dayLabel(p.joiningDate, language)}</Row>}
          </div>
        )}
        <Muted>{t('pub.fee.coveredNote', { name: p?.candidateFirstName ?? '', amount: rupees(cover.amountPaise) })}</Muted>
        {/* No message to the owner goes for a covered hire: the details are on this page (4 Dec 2026). */}
        {p && <Muted>{t('pub.fee.coveredJoiningNote', { name: p.candidateFirstName ?? '' })}</Muted>}
      </>
    );
  }
  if (s.state === 'received') {
    return (
      <>
        <Ok>{t('pub.fee.received', { amount: rupees(s.amountPaise) })}</Ok>
        <div className="card">
          {s.confirmedAt && <Row label={t('pub.paid.confirmedBy')}>{dateTimeLabel(s.confirmedAt, language)}</Row>}
          {/* D17 (rev 176): after paying — the full name and the joining details, never the phone number. */}
          {p?.candidateFullName && <Row label={t('legal.fee.fullName')}>{p.candidateFullName}</Row>}
          {p?.joiningDate && <Row label={t('legal.fee.joining')}>{dayLabel(p.joiningDate, language)}</Row>}
          {/* INF-1: the receipt and GST invoice links go by SMS / WhatsApp, never on this page. */}
          {s.sentBySms && (
            <Row label={s.sentBySms === 'receipt_and_invoice' ? t('pub.fee.invoice') : t('pub.paid.receipt')}>
              {s.sentBySms === 'receipt_and_invoice' ? t('pub.fee.invoiceSent') : t('pub.paid.receiptSent')}
            </Row>
          )}
        </div>
        {p && <Muted>{t('pub.fee.receivedNote', { name: p.candidateFirstName ?? '' })}</Muted>}
      </>
    );
  }
  if (s.stopped) {
    return (
      <>
        <PageTitle emoji="⚠️">{t('pub.error.title')}</PageTitle>
        <Warn>{t('pub.fee.stopped')}</Warn>
      </>
    );
  }
  if (s.state === 'closed' || !s.pay) {
    return (
      <>
        <PageTitle emoji="⚠️">{t('pub.error.title')}</PageTitle>
        <Warn>{t('pub.fee.closed')}</Warn>
      </>
    );
  }

  // 16 Dec (owner): same as the job seeker's page: one big "Pay ₹…" button on a phone that opens the
  // phone's UPI apps; per-app buttons folded under it; on a laptop a note to scan the QR.
  const payButton = <UpiAppButtons upiUri={s.pay.upiUri} onTap={() => setTapped(true)} />;

  if (!p) {
    return (
      <>
        <PageTitle emoji="💳">
          {t(s.forWhat === 'first_hire' ? 'pub.pay.titleFirstHire' : s.forWhat === 'guarantee_upgrade' ? 'pub.pay.titleGuarantee' : 'pub.pay.title', { amount: rupees(s.amountPaise) })}
        </PageTitle>
        {s.jobSeeker && <span className="sub">{t('pub.fee.registrationFor', { name: s.jobSeeker.firstName ?? '', code: s.jobSeeker.code })}</span>}
        {s.forWhat === 'first_hire' && !s.firstHire && <span className="sub">{t('pub.fee.firstHireFor', { business: s.businessName ?? '' })}</span>}
        {s.forWhat === 'first_hire' && s.firstHire && <span className="sub">{s.businessName ?? ''}</span>}
        {s.forWhat === 'first_hire' && s.firstHire && (
          <FirstHirePlanPicker
            choice={s.firstHire}
            onChoose={async (plan) => {
              await paymentApi.chooseFirstHirePlan(reference, plan);
              await summary.refetch();
            }}
          />
        )}
        {/* Owner, 18 Dec 2026: no way to pay a first hire until a plan is picked. */}
        {!(s.forWhat === 'first_hire' && s.firstHire && !s.firstHire.chosen) && (
          <>
            <UpiQr svg={s.pay.qrSvg} payeeName={s.pay.payeeName} reference={s.pay.upiReference} upiUri={s.pay.upiUri} />
            {payButton}
            {(tapped || s.state === 'confirming') && <PaidConfirming onHint={(utr) => paymentApi.utrHint(reference, utr)} />}
          </>
        )}
      </>
    );
  }

  return (
    <>
      <Ok>{t('pub.fee.selected', { name: p.candidateFirstName ?? '' })}</Ok>
      <div className="card">
        <Row label={t('pub.fee.fee', { percent: p.feePercent ?? 50, salary: rupees(p.agreedSalaryPaise) })}>{rupees(p.placementFeePaise)}</Row>
        {p.gstPaise > 0 && <Row label={t('pub.fee.gst', { percent: p.gstPercent ?? 18 })}>{rupees(p.gstPaise)}</Row>}
        {(p.firstHireCreditPaise ?? 0) > 0 && <Row label={t('pub.fee.firstHireCredit')}>− {rupees(p.firstHireCreditPaise ?? 0)}</Row>}
        <Row label={t('pub.fee.total')}>
          <strong>{rupees(s.amountPaise)}</strong>
        </Row>
        {p.paymentDueAt && (
          <Row label={t('pub.fee.payBy')}>
            <span className="tag ta">{dayTimeLabel(p.paymentDueAt, language)}</span>
          </Row>
        )}
      </div>
      {payButton}
      {(tapped || s.state === 'confirming') && <PaidConfirming onHint={(utr) => paymentApi.utrHint(reference, utr)} />}
      <Muted>{t(p.gstPaise > 0 ? 'pub.fee.note' : 'pub.fee.noteNoGst', { name: p.candidateFirstName ?? '' })}</Muted>
    </>
  );
}

