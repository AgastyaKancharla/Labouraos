import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useI18n, type Language, type Translate } from '../../../i18n/I18nProvider';
import { interviewApi, type BookedDetails, type OfferDetails } from '../shared/api';
import { dayLabel, dayTimeLabel, rupeeRange, shiftText, timeLabel } from '../shared/format';
import { ActionError, LinkProblem, Loading, Muted, Ok, PageTitle, Row, Warn } from '../shared/ui';

/**
 * P03-OfferReply and P03b-OfferYes. The offer shows job, area, salary, shift
 * and the interview time — no business name yet. He has 48 hours to reply
 * (PricingPolicy.offerReplyHours); an interview that comes sooner needs his
 * answer before it, so the page says that instead of a later date (4 Dec).
 * Only after "Yes" does he see the business, address and who to ask for.
 */
export default function OfferReply() {
  const { t, language } = useI18n();
  const token = useParams<{ token: string }>().token ?? '';
  const offer = useQuery({ queryKey: ['offer', token], queryFn: () => interviewApi.offer(token), enabled: Boolean(token), retry: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [confirmNo, setConfirmNo] = useState(false);
  const [booked, setBooked] = useState<BookedDetails | null>(null);
  const [declined, setDeclined] = useState(false);
  const [timePassed, setTimePassed] = useState(false);

  if (offer.isLoading) return <Loading />;
  if (offer.error || !offer.data) return <LinkProblem error={offer.error} onRetry={() => void offer.refetch()} />;
  const o = offer.data;

  if (booked) {
    return (
      <>
        <Ok>{t('pub.offer.booked', { name: o.firstName })}</Ok>
        <div className="card">
          <Row label={t('pub.offer.business')}>
            <strong>{booked.businessName}</strong>
          </Row>
          {/* 4 Dec 2026: the area once — not again when the address already names it. */}
          <Row label={t('pub.offer.address')}>
            {[booked.address, booked.area && !booked.address.toLowerCase().includes(booked.area.toLowerCase()) ? booked.area : ''].filter(Boolean).join(', ')}
          </Row>
          <Row label={t('pub.offer.when')}>
            {t('pub.offer.whenValue', { day: dayLabel(booked.slotStartsAt, language), from: timeLabel(booked.slotStartsAt, language), to: timeLabel(booked.slotEndsAt, language) })}
          </Row>
          {booked.contactPerson && <Row label={t('pub.offer.askFor')}>{booked.contactPerson}</Row>}
        </div>
        <Muted>{t('pub.offer.afterNote')}</Muted>
      </>
    );
  }
  // 4 Dec 2026 (owner): a yes after the interview time has passed confirms nothing; his agent calls with a new time.
  if (timePassed || o.needsNewTime) {
    return (
      <>
        <PageTitle emoji="🕒">{t('pub.offer.timePassedTitle')}</PageTitle>
        <Warn>
          <span data-testid="time-passed">{t('pub.offer.timePassed')}</span>
        </Warn>
      </>
    );
  }
  if (declined) {
    return (
      <>
        <PageTitle emoji="👍">{t('pub.offer.declinedTitle')}</PageTitle>
        <Muted>{t('pub.offer.declined')}</Muted>
      </>
    );
  }

  const reply = async (answer: 'yes' | 'no') => {
    setBusy(true);
    setError(null);
    try {
      const result = await interviewApi.reply(token, answer);
      if (answer === 'yes' && result.booked) setBooked(result.booked);
      else if (answer === 'yes' && result.timePassed) setTimePassed(true);
      else setDeclined(true);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  const period = o.salaryPeriod === 'daily' ? t('pub.offer.perDay') : t('pub.offer.perMonth');
  return (
    <>
      <PageTitle emoji="🎉">{t('pub.offer.title', { name: o.firstName })}</PageTitle>
      <div className="card">
        <Row label={t('pub.offer.job')}>
          <strong>{o.job}</strong>
        </Row>
        {o.area && <Row label={t('pub.offer.area')}>{o.area}</Row>}
        {/* B9f (rev 212): told before the interview that the workplace is a home. */}
        {o.workplaceIsHome && <Row label={t('pub.offer.area')}><strong data-testid="home-workplace">{t('pub.reply.homeWorkplace')}</strong></Row>}
        {o.interviewType === 'laboura_office' && <Row label={t('pub.offer.interview')}>{t('pub.reply.officeInterview')}</Row>}
        {o.interviewType === 'phone' && <Row label={t('pub.offer.interview')}>{t('pub.reply.phoneInterview')}</Row>}
        {o.salaryMinPaise !== null && <Row label={t('pub.offer.salary')}>{`${rupeeRange(o.salaryMinPaise, o.salaryMaxPaise)} ${period}`}</Row>}
        {o.shift && <Row label={t('pub.offer.shift')}>{shiftText(o.shift, t)}</Row>}
        <Row label={t('pub.offer.interview')}>
          {t('pub.offer.interviewValue', { day: dayLabel(o.slotStartsAt, language), from: timeLabel(o.slotStartsAt, language), to: timeLabel(o.slotEndsAt, language) })}
        </Row>
      </div>
      {!o.awaitingReply ? (
        <Warn>{t('pub.offer.closed')}</Warn>
      ) : (
        <>
          <Muted>
            {replyLine(o, language, t)} {o.belowGuaranteeFloor ? t('pub.offer.belowFloor') : o.replyHours ? t('pub.offer.warningHours', { hours: o.replyHours }) : t('pub.offer.warning')}
          </Muted>
          {confirmNo ? (
            <div className="card lb-pub-card">
              <strong>{t('pub.offer.confirmNo')}</strong>
              {!o.belowGuaranteeFloor && <span className="sub">{t('pub.offer.confirmNoText')}</span>}
              <div className="lb-pub-grid2">
                <button type="button" className="btn bs" onClick={() => setConfirmNo(false)}>
                  {t('common.back')}
                </button>
                <button type="button" className="btn bd" disabled={busy} aria-busy={busy || undefined} onClick={() => void reply('no')}>
                  {t('pub.offer.no')}
                </button>
              </div>
            </div>
          ) : (
            <div className="lb-pub-grid2">
              <button type="button" className="btn bg" disabled={busy} aria-busy={busy || undefined} onClick={() => void reply('yes')}>
                {t('pub.offer.yes')}
              </button>
              <button type="button" className="btn bd" disabled={busy} onClick={() => setConfirmNo(true)}>
                {t('pub.offer.no')}
              </button>
            </div>
          )}
          <ActionError error={error} />
        </>
      )}
    </>
  );
}

/**
 * 4 Dec (live test): "Please reply by Sun, 6 Dec, 11:05 AM" for an interview today at 12:00 PM
 * misled him. The 48 hours (replyDueAt) do not change; when the interview starts before
 * them, the page asks for his reply before the interview instead.
 */
export function replyLine(o: Pick<OfferDetails, 'slotStartsAt' | 'replyDueAt'>, language: Language, t: Translate): string {
  return new Date(o.slotStartsAt).getTime() < new Date(o.replyDueAt).getTime()
    ? t('pub.offer.replyBeforeInterview', { when: dayTimeLabel(o.slotStartsAt, language) })
    : t('pub.offer.replyBy', { when: dayTimeLabel(o.replyDueAt, language) });
}
