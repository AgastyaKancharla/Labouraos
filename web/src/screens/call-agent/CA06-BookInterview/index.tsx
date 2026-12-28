import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '../../../components/Button';
import { EmptyState, ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { TopBar } from '../../../components/TopBar';
import { useT } from '../../../i18n/I18nProvider';
import { useRuntimeSwitches } from '../../shared/useRuntimeSwitches';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { formatDayMonthIST, hhmmTo12h, hoursTextTo12h, istMinutesOfDay } from '../../../lib/format/date';
import { useClock } from '../../../lib/useNow';
import { useScreenPath } from '../../../portals/PortalContext';
import { useJobs, useProfile, type JobMatch, type SeekerProfile } from '../_lib/api';
import { salaryRange, time12 } from '../_lib/format';
import { BestJobs } from '../_lib/ProfileParts';
import { OTHER_BUSINESS_TYPE, businessTypeLabel } from '../_registration/businessTypes';

/**
 * Book an interview — design CA06-BookInterview. A real walk-in slot at a
 * verified business, for a job the matching rules already found suitable
 * (same trade, salary inside his range, within his travel distance, his
 * shift). "Send the offer" books it (POST /interviews); the offer goes out by
 * SMS and WhatsApp with the business name hidden until he says yes.
 */
export default function BookInterview() {
  const t = useT();
  const [params] = useSearchParams();
  const person = params.get('person') ?? '';
  const vacancy = params.get('vacancy');
  const to = useScreenPath();
  const profile = useProfile(person);
  const p = profile.data?.type === 'job_seeker' ? (profile.data as SeekerProfile) : null;
  const first = p?.name.split(/\s+/)[0] ?? '';
  return (
    <div className="lb-page lb-ca">
      <TopBar icon="interviews" iconTone="gold" title={p ? t('ca.book.title', { name: first }) : t('screen.CA06-BookInterview')} back={person ? { to: to('CA04-Profile', { id: person }), label: t('common.back') } : undefined} />
      {profile.error && <ErrorState error={profile.error} onRetry={() => void profile.refetch()} />}
      {!person && <EmptyState emoji="👤" title={t('ca.book.pickPerson')} />}
      {person && !p && !profile.error && <SkeletonCard height={300} />}
      {p && (vacancy ? <BookJob profile={p} vacancyId={vacancy} /> : <BestJobs profile={p} />)}
    </div>
  );
}

function BookJob({ profile, vacancyId }: { profile: SeekerProfile; vacancyId: string }) {
  const t = useT();
  const jobs = useJobs(profile.code, 1, vacancyId);
  const job = jobs.data?.jobs.find((j) => j.vacancyId === vacancyId);
  if (jobs.error) return <ErrorState error={jobs.error} onRetry={() => void jobs.refetch()} />;
  if (!jobs.data) return <SkeletonCard height={300} />;
  if (!job) return <EmptyState emoji="🔎" title={t('ca.book.notFound')}>{jobs.data.blockedReason ? t(`ca.jobs.blocked.${jobs.data.blockedReason}` as never) : null}</EmptyState>;
  return <BookForm profile={profile} job={job} />;
}

function BookForm({ profile, job }: { profile: SeekerProfile; job: JobMatch }) {
  const t = useT();
  const { automaticHits } = useRuntimeSwitches();
  const navigate = useNavigate();
  const to = useScreenPath();
  const qc = useQueryClient();
  const first = profile.name.split(/\s+/)[0] ?? profile.name;
  const clock = useClock();
  // 3 Dec (bug 9 of 2 Dec): a slot that has started since the list loaded is not offered.
  const future = job.slots.filter((s) => new Date(s.startsAt).getTime() > clock().getTime());
  const open = future.filter((s) => s.placesLeft === null || s.placesLeft > 0);
  const [slotId, setSlotId] = useState(open[0]?.id ?? '');
  // 1 Dec: a walk-in job with no open slot (a vacancy added in Laboura Field) — pick the day; the interview is at the usual walk-in hours.
  const walkInDays = open.length === 0 && (job.interviewType ?? 'walk_in') === 'walk_in' && job.walkIn ? nextWalkInDays(job.walkIn.start, clock()) : [];
  const [walkInDate, setWalkInDate] = useState(walkInDays[0]?.key ?? '');
  const walkInDay = walkInDays.find((d) => d.key === walkInDate);
  const [error, setError] = useState<string | null>(null);
  // 25 Nov (rev 212, B9f): a workplace inside the owner's home — the first interview is at the Laboura office (or by phone).
  const [homeWorkplace, setHomeWorkplace] = useState(false);
  const slot = job.slots.find((s) => s.id === slotId);
  // 4 Dec 2026 (live test): a readable type ("a tea / coffee stall"), never the stored value ("a tea_coffee_stall").
  const typeWords = job.businessType && job.businessType !== OTHER_BUSINESS_TYPE ? businessTypeLabel(job.businessType).toLowerCase() : '';
  const place = [
    typeWords ? t('ca.book.aBusiness', { article: /^[aeiou]/.test(typeWords) ? 'an' : 'a', type: typeWords }) : null,
    job.locality,
  ].filter(Boolean).join(' · ');
  const book = useMutation({
    mutationFn: (interviewType?: 'laboura_office') =>
      api.post<{ id: string; replyDueAt: string; slotStartsAt?: string }>('/interviews', {
        vacancyId: job.vacancyId,
        jobSeekerId: profile.id,
        ...(walkInDay ? { walkInDate: walkInDay.key } : { slotId }),
        ...(interviewType ? { interviewType } : {}),
      }),
    onSuccess: (interview) => {
      void qc.invalidateQueries({ queryKey: ['call-work'] });
      navigate(
        `${to('CA06b-OfferSent')}?person=${encodeURIComponent(profile.code)}&interview=${encodeURIComponent(interview.id)}&due=${encodeURIComponent(interview.replyDueAt)}${interview.slotStartsAt ? `&slot=${encodeURIComponent(interview.slotStartsAt)}` : ''}`,
      );
    },
    onError: (err) => {
      if (err instanceof ApiError && /owner's home/.test(err.message)) setHomeWorkplace(true);
      setError(err instanceof ApiError ? err.message : String(err));
    },
  });

  return (
    <div className="grid2" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(320px,1fr))' }}>
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div>
          <div className="lbl">{t('ca.book.job')}</div>
          <h2 className="h2" style={{ marginTop: 4 }}>{t('ca.book.jobLine', { trade: job.roleTitle ?? job.trade, place })}</h2>
          <p className="sub">
            {[
              t('ca.book.perMonth', { salary: salaryRange(job.salaryMinPaise, job.salaryMaxPaise) }),
              job.shift ? `${job.shift}${job.workingHours ? `, ${hoursTextTo12h(job.workingHours)}` : ''}` : job.workingHours ? hoursTextTo12h(job.workingHours) : job.workingHours,
              job.weeklyOff ? t('ca.book.weeklyOff', { day: job.weeklyOff }) : null,
              ...job.extras,
              t('ca.book.fromHim', { km: job.distanceKm, name: first }),
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        <div>
          <div className="lbl" style={{ marginBottom: 4 }}>{t('ca.book.suits')}</div>
          <div className="row"><span>{t('ca.book.sameTrade')}</span><span className="tag tg">{t('ca.book.yes')}</span></div>
          <div className="row"><span>{t('ca.book.salary')}</span><span className="tag tg">{t('ca.book.yes')}</span></div>
          <div className="row">
            <span>{t('ca.book.distance')}</span>
            <span className="tag tg">{t('ca.book.distanceValue', { km: job.suitability.distanceKm, max: job.suitability.travelDistanceKm })}</span>
          </div>
          <div className="row"><span>{t('ca.book.shift')}</span><span className="tag tg">{job.suitability.shift ?? t('ca.book.yes')}</span></div>
        </div>
        <fieldset style={{ border: 0, padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <legend className="lbl" style={{ marginBottom: 6 }}>{t('ca.book.pick')}</legend>
          {future.length === 0 && walkInDays.length === 0 && <p className="sub">{t('ca.book.noSlots')}</p>}
          {walkInDays.length > 0 && job.walkIn && (
            <>
              <p className="sub" data-testid="walk-in-pick">{t('ca.book.walkInPick', { start: clock12(job.walkIn.start), end: clock12(job.walkIn.end) })}</p>
              {walkInDays.map((d) => (
                <label key={d.key} className={`opt${walkInDate === d.key ? ' on' : ''}`}>
                  <input type="radio" name="walk-in-day" value={d.key} checked={walkInDate === d.key} onChange={() => setWalkInDate(d.key)} />
                  {t('ca.book.walkInDay', { date: d.label, start: clock12(job.walkIn!.start), end: clock12(job.walkIn!.end) })}
                </label>
              ))}
            </>
          )}
          {future.map((s) => {
            const full = s.placesLeft !== null && s.placesLeft <= 0;
            return (
              <label key={s.id} className={`opt${slotId === s.id ? ' on' : ''}${full ? ' dis' : ''}`}>
                <input type="radio" name="slot" value={s.id} checked={slotId === s.id} disabled={full} onChange={() => setSlotId(s.id)} />
                {t('ca.book.slot', { date: formatDayMonthIST(s.startsAt), start: time12(s.startsAt), end: time12(s.endsAt) })}
                {s.placesLeft !== null && ` · ${t('ca.book.places', { count: s.placesLeft })}`}
              </label>
            );
          })}
        </fieldset>
        {error && <p className="vno" role="alert">{error}</p>}
        {homeWorkplace && (
          <button type="button" className="btn bp" data-testid="book-at-office" disabled={book.isPending} onClick={() => { setError(null); book.mutate('laboura_office'); }}>
            {t('ca.book.atOffice')}
          </button>
        )}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Button variant="primary" disabled={!slotId && !walkInDay} loading={book.isPending} onClick={() => book.mutate(undefined)}>{t('ca.book.send')}</Button>
          <Link className="btn bs lb-btn" to={to('CA04-Profile', { id: profile.code })}>{t('common.cancel')}</Link>
        </div>
      </div>
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <h2 className="h2">{t('ca.book.receives', { name: first })}</h2>
        <div className="script">
          {t('ca.book.preview', {
            trade: job.roleTitle ?? job.trade,
            place: job.locality ?? '',
            salary: salaryRange(job.salaryMinPaise, job.salaryMaxPaise),
            shift: job.shift ?? '',
            date: slot ? formatDayMonthIST(slot.startsAt) : walkInDay ? walkInDay.label : '—',
            start: slot ? time12(slot.startsAt) : walkInDay && job.walkIn ? clock12(job.walkIn.start) : '',
            end: slot ? time12(slot.endsAt) : walkInDay && job.walkIn ? clock12(job.walkIn.end) : '',
          })}
        </div>
        <p className="sub">{t('ca.book.hiddenNote')}</p>
        <div className="warn">{t(automaticHits ? 'ca.book.guarantee' : 'ca.book.guaranteePaused')}</div>
      </div>
    </div>
  );
}

/** "18:00" → "6:00 PM". */
function clock12(clock: string): string {
  return hhmmTo12h(clock);
}

/**
 * The next 7 walk-in days in India time: today only while today's walk-in has not started
 * (the server refuses a day that has started; at most 14 days ahead).
 */
function nextWalkInDays(start: string, now: Date): Array<{ key: string; label: string }> {
  const ist = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  const [startH = 0, startM = 0] = start.split(':').map(Number);
  const first = istMinutesOfDay(now) < startH * 60 + startM ? 0 : 1;
  const days: Array<{ key: string; label: string }> = [];
  for (let i = first; i < first + 7; i++) {
    const d = new Date(now.getTime() + i * 24 * 60 * 60 * 1000);
    days.push({ key: ist(d), label: new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short' }).format(d) });
  }
  return days;
}
