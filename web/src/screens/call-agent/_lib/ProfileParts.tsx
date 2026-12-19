import { useState } from 'react';
import { businessTypeLabel } from '../_registration/businessTypes';
import { ToneTile } from '../../../components/ToneTile';
import { AppSignupBadgeFor } from '../../shared/AppSignupBadge';
import { Link } from 'react-router-dom';
import { Skeleton } from '../../../components/Skeleton';
import { ErrorState } from '../../../components/ErrorState';
import { useT } from '../../../i18n/I18nProvider';
import type { MessageKey } from '../../../i18n/en';
import { formatDayMonthIST, formatDateIST } from '../../../lib/format/date';
import { useNow } from '../../../lib/useNow';
import { useScreenPath } from '../../../portals/PortalContext';
import { useJobs, type HistoryRow, type Profile, type SeekerProfile } from './api';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { ResendResultLink } from '../../../components/ResendResultLink';
import { AskToRemoveHit } from '../../../hits/AskToRemoveHit';
import { clock12, salaryRange, time12 } from './format';
import { ActivityTimeline, type ActivityEvent } from '../../../components/ActivityTimeline';

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');
}

const SEEKER_STATUSES = ['lead', 'consented', 'pending_activation', 'paid_waiting_id', 'active', 'paused', 'deactivated', 'placed', 'closed', 'refunded'];

/** The header card: avatar, name, masked phone · trade · languages · salary, status · ID. */
export function ProfileHeader({ profile }: { profile: Profile }) {
  const t = useT();
  let line: string[] = [profile.maskedPhone];
  let status = '';
  if (profile.type === 'job_seeker') {
    const main = profile.trades[0];
    // Owner, 19 Dec 2026: his age (and gender) at a glance, from the date of birth.
    if (profile.about?.age != null) line.push(`Age ${profile.about.age}${profile.about.gender ? ` · ${profile.about.gender}` : ''}`);
    if (main) line.push(`${main.trade}, ${t('ca.years', { count: main.years })}`);
    if (profile.languages.length) line.push(profile.languages.join(', '));
    line.push(t('ca.profile.wants', { salary: salaryRange(profile.salary.minPaise, profile.salary.maxPaise) }));
    status = SEEKER_STATUSES.includes(profile.status) ? t(`ca.seekerStatus.${profile.status}` as MessageKey) : profile.status;
  } else if (profile.type === 'business') {
    // 30 Nov: "Tea / coffee stall", not "tea_coffee_stall".
    line = [profile.maskedPhone, profile.businessType ? businessTypeLabel(profile.businessType, profile.businessTypeOther) : '', profile.locality ?? ''].filter(Boolean);
    status = profile.verificationStatus ?? '';
  } else {
    line = [profile.maskedPhone, profile.occupation ?? '', profile.locality ?? ''].filter(Boolean);
    status = t('ca.ref.referred', { referred: profile.referred, joined: profile.joined });
  }
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
      <div className="av lb-ca-avatar" aria-hidden="true">
        {initials(profile.name)}
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <h2 className="h1" style={{ margin: 0 }}>
          {profile.name}
          <AppSignupBadgeFor type={profile.type} id={profile.id} />
        </h2>
        <div className="sub">{line.join(' · ')}</div>
      </div>
      <span className={`tag ${profile.type === 'job_seeker' && profile.status === 'active' ? 'tg' : 'tn'}`}>
        {[status, profile.code].filter(Boolean).join(' · ')}
      </span>
    </div>
  );
}

/**
 * The ₹499 line. 30 Nov: a placed worker read "30 days start after the ID check"
 * though his ID was verified — only someone waiting for the ID check gets that line.
 */
export function feeLabel(profile: SeekerProfile, t: ReturnType<typeof useT>): string {
  const g = profile.glance;
  if (!g.paid) return t('ca.glance.notPaid');
  if (g.guaranteeDay) return t('ca.glance.paidDay', { day: g.guaranteeDay, days: g.guaranteeDays });
  if (profile.status === 'placed') return t('ca.glance.paidPlaced');
  if (profile.status === 'paid_waiting_id' || profile.status === 'pending_activation') return t('ca.glance.paidWaitingId');
  return t('ca.glance.paidOnly');
}

/** "Ramesh at a glance": consent, ₹499, Aadhaar, hits, best time to call. */
export function Glance({ profile }: { profile: SeekerProfile }) {
  const t = useT();
  const g = profile.glance;
  const first = profile.name.split(/\s+/)[0] ?? profile.name;
  const aadhaar = ['verified', 'pending', 'failed', 'not_started'].includes(g.aadhaar) ? t(`ca.aadhaar.${g.aadhaar}` as MessageKey) : g.aadhaar;
  return (
    <div className="card">
      <h2 className="h2 lb-h-tile" style={{ marginBottom: 6 }}>
        <ToneTile icon="consentAndPrivacy" tone="cyan" size="sm" />
        {t('ca.glance.title', { name: first })}
      </h2>
      <div className="row">
        <span>{t('ca.glance.consent')}</span>
        <span className={`tag ${g.consentsGiven === g.consentsRequired ? 'tg' : 'ta'}`}>
          {g.consentsGiven === g.consentsRequired
            ? t('ca.glance.consentAll', { count: g.consentsRequired })
            : t('ca.glance.consentSome', { given: g.consentsGiven, count: g.consentsRequired })}
        </span>
      </div>
      <div className="row">
        <span>{t('ca.glance.fee')}</span>
        <span className={`tag ${g.paid ? (g.priority ? 'tr' : 'tg') : 'tn'}`}>
          {/* 29 Nov: paid but the ID check is left (rev 211) is still paid, not "Not paid yet". */}
          {feeLabel(profile, t)}
        </span>
      </div>
      <div className="row">
        <span>{t('ca.glance.aadhaar')}</span>
        <span className={`tag ${g.aadhaar === 'verified' ? 'tg' : 'tn'}`}>{aadhaar}</span>
      </div>
      <div className="row">
        <span>{t('ca.glance.hits')}</span>
        <span className={`tag ${g.hits >= g.maxHits - 1 && g.hits > 0 ? 'tr' : 'tn'}`}>{t('ca.glance.hitsValue', { hits: g.hits, max: g.maxHits })}</span>
      </div>
      {g.hits > 0 && (
        <div className="row">
          <span />
          <AskToRemoveHit jobSeekerId={profile.id} hitCount={g.hits} />
        </div>
      )}
      <div className="row">
        <span>{t('ca.glance.bestTime')}</span>
        <b>
          {clock12(profile.bestTime.start)} – {clock12(profile.bestTime.end)}
        </b>
      </div>
    </div>
  );
}

/** "Best matching jobs" with Book interview and Show next 3 (seeker-first matching). */
export function BestJobs({ profile, compact }: { profile: SeekerProfile; compact?: boolean }) {
  const t = useT();
  const to = useScreenPath();
  const [page, setPage] = useState(1);
  const jobs = useJobs(profile.code, page);
  const data = jobs.data;
  const more = data ? data.page * data.pageSize < data.total : false;
  return (
    <div className="card">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <h2 className="h2 lb-h-tile">
          <ToneTile icon="vacancies" tone="gold" size="sm" />
          {t('ca.jobs.title')}
        </h2>
        {(more || page > 1) && (
          <button type="button" className="lb-ca-link" onClick={() => setPage((p) => (more ? p + 1 : 1))}>
            {more ? t('ca.jobs.showNext', { count: data?.pageSize ?? 3 }) : t('ca.jobs.startOver')}
          </button>
        )}
      </div>
      {jobs.isLoading && <Skeleton height={60} />}
      {jobs.error && <ErrorState error={jobs.error} onRetry={() => void jobs.refetch()} compact />}
      {data?.blockedReason && <p className="sub">{t(`ca.jobs.blocked.${data.blockedReason}` as MessageKey)}</p>}
      {data && !data.blockedReason && data.jobs.length === 0 && <p className="sub">{t('ca.jobs.none')}</p>}
      {data?.jobs.map((job) => {
        const slot = job.slots[0];
        return (
          <div className="row" key={job.vacancyId} style={{ alignItems: 'flex-start' }}>
            <div style={{ minWidth: 0 }}>
              <div className="nm">
                {job.roleTitle ?? job.trade}
                {job.locality ? ` · ${job.locality}` : ''}
              </div>
              <div className="sub">
                {[
                  salaryRange(job.salaryMinPaise, job.salaryMaxPaise),
                  job.shift ? t('ca.jobs.shift', { shift: job.shift }) : null,
                  t('ca.km', { km: job.distanceKm }),
                  slot ? t('ca.jobs.walkIn', { date: formatDayMonthIST(slot.startsAt), start: time12(slot.startsAt), end: time12(slot.endsAt) }) : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
            </div>
            {!compact && (
              <Link
                className="btn bs lb-btn"
                style={{ minHeight: 36, padding: '6px 12px', whiteSpace: 'nowrap' }}
                to={`${to('CA06-BookInterview')}?person=${encodeURIComponent(profile.code)}&vacancy=${encodeURIComponent(job.vacancyId)}`}
              >
                {t('ca.jobs.book')}
              </Link>
            )}
          </div>
        );
      })}
      <p className="sub" style={{ marginTop: 8 }}>
        {t('ca.jobs.hidden')}
      </p>
    </div>
  );
}

function historyText(row: HistoryRow, t: ReturnType<typeof useT>): string {
  switch (row.kind) {
    case 'call': {
      const by = row.by === 'you' ? t('ca.you') : (row.by as string | null) ?? '';
      if (row.direction === 'inbound') return t('ca.history.inbound');
      if (row.answered) {
        const base = t('ca.history.callAnswered', { min: Math.max(1, Math.round(Number(row.durationSec ?? 0) / 60)), by });
        return row.note ? `${base} · “${row.note as string}”` : base;
      }
      return t('ca.history.callMissed');
    }
    case 'message':
      return t('ca.history.message', { channel: row.channel === 'whatsapp' ? 'WhatsApp' : 'SMS', template: String(row.template).replace(/_/g, ' ') });
    case 'offer':
      return t('ca.history.offer', { business: String(row.businessName), status: String(row.result ?? row.status).replace(/_/g, ' ') });
    case 'payment_confirmed':
      return t('ca.history.paid');
    case 'registered':
      return t('ca.history.registered', { by: (row.by as string | null) ?? '—' });
    case 'payment_link_after_id':
      return t(row.sent ? 'ca.history.linkAfterIdSent' : 'ca.history.linkAfterIdNotSent');
    case 'paid_waiting_id':
      return t('ca.history.paidWaitingId');
    case 'guarantee_started':
      return t('ca.history.guaranteeStarted');
    default:
      return row.kind;
  }
}

/**
 * 25 Nov (rev 211, B6): after the first interview at a business the candidate is asked "Was the
 * shop real, at this address, and was the job as described?". The agent records what he said on
 * the call (his own answered call) or wrote in WhatsApp; "No" pauses the business at once.
 */
function ShopCheck({ interviewId }: { interviewId: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [channel, setChannel] = useState<'call' | 'whatsapp'>('call');
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle');
  const [message, setMessage] = useState('');
  const send = async (answer: 'yes' | 'no') => {
    setState('busy');
    try {
      await api.post(`/interviews/${interviewId}/shop-check`, { answer, channel, note: note.trim() || undefined });
      setState('done');
      setMessage(answer === 'no' ? t('ca.shop.savedNo') : t('ca.shop.savedYes'));
    } catch (e) {
      setState('error');
      setMessage(e instanceof ApiError ? e.message : t('common.retry'));
    }
  };
  if (state === 'done') return <span className="sub" data-testid="shop-check-done" style={{ marginLeft: 8 }}>{message}</span>;
  if (!open) {
    return (
      <button type="button" className="btn bs" style={{ marginLeft: 8 }} onClick={() => setOpen(true)} data-testid="shop-check-open">
        {t('ca.shop.ask')}
      </button>
    );
  }
  return (
    <span className="ca-shop-check" style={{ marginLeft: 8, display: 'inline-grid', gap: 6 }} data-testid="shop-check">
      <strong>{t('ca.shop.question')}</strong>
      <select aria-label={t('ca.shop.heardOn')} value={channel} onChange={(e) => setChannel(e.target.value as 'call' | 'whatsapp')}>
        <option value="call">{t('ca.shop.onCall')}</option>
        <option value="whatsapp">{t('ca.shop.onWhatsApp')}</option>
      </select>
      <input aria-label={t('ca.shop.note')} placeholder={t('ca.shop.note')} value={note} onChange={(e) => setNote(e.target.value)} />
      <span>
        <button type="button" className="btn bg" disabled={state === 'busy'} onClick={() => void send('yes')}>{t('ca.shop.yes')}</button>{' '}
        <button type="button" className="btn bd" disabled={state === 'busy' || !note.trim()} onClick={() => void send('no')}>{t('ca.shop.no')}</button>
      </span>
      {state === 'error' && <span role="alert">{message}</span>}
    </span>
  );
}

/** "28 s", "3 min", "1 min 5 s": the real talk time, not rounded up to a minute. */
function talkTime(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  return r === 0 ? `${m} min` : `${m} min ${r} s`;
}

const MESSAGE_AFTER_CALL_MS = 10 * 60 * 1000;

/** Newest-first history rows → timeline events; the "call attempt notice" messages sit under the missed call that caused them. */
export function historyEvents(rows: HistoryRow[], t: ReturnType<typeof useT>): { events: ActivityEvent[]; calls: number; answered: number; messages: number } {
  const ordered = [...rows].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
  const missedBefore = new Map<number, number>(); // message index → missed-call index
  let calls = 0;
  let answered = 0;
  let messages = 0;
  // Oldest to newest: a notice belongs to the closest missed call before it (within 10 minutes).
  let lastMissed = -1;
  for (let i = ordered.length - 1; i >= 0; i--) {
    const row = ordered[i]!;
    if (row.kind === 'call') {
      calls++;
      if (row.answered) answered++;
      lastMissed = !row.answered && row.direction !== 'inbound' ? i : -1;
    } else if (row.kind === 'message') {
      messages++;
      if (lastMissed >= 0 && row.template === 'call_attempt_notice') {
        const gap = new Date(row.at).getTime() - new Date(ordered[lastMissed]!.at).getTime();
        if (gap >= 0 && gap <= MESSAGE_AFTER_CALL_MS) missedBefore.set(i, lastMissed);
      }
    }
  }
  const subs = new Map<number, string[]>();
  for (const [msg, call] of missedBefore) {
    const row = ordered[msg]!;
    const list = subs.get(call) ?? [];
    list.unshift(t('ca.history.noticeSent', { channel: row.channel === 'whatsapp' ? 'WhatsApp' : 'SMS' }));
    subs.set(call, list);
  }
  const events: ActivityEvent[] = [];
  ordered.forEach((row, i) => {
    if (missedBefore.has(i)) return;
    const by = row.by === 'you' ? t('ca.you') : (row.by as string | null) ?? '';
    const base = { key: `${row.kind}-${row.at}-${i}`, at: row.at };
    switch (row.kind) {
      case 'call':
        if (row.direction === 'inbound') events.push({ ...base, tone: 'info', glyph: '☎', title: t('ca.history.inbound') });
        else if (row.answered)
          events.push({
            ...base,
            tone: 'good',
            glyph: '☎',
            title: t('ca.history.callAnsweredTitle'),
            detail: [talkTime(Number(row.durationSec ?? 0)), by, row.note ? `“${row.note as string}”` : ''].filter(Boolean).join(' · '),
          });
        else events.push({ ...base, tone: 'bad', glyph: '☎', title: t('ca.history.callMissed'), sub: subs.get(i) });
        break;
      case 'message':
        events.push({ ...base, tone: 'info', glyph: '✉', title: t('ca.history.message', { channel: row.channel === 'whatsapp' ? 'WhatsApp' : 'SMS', template: String(row.template).replace(/_/g, ' ') }) });
        break;
      case 'offer':
        events.push({
          ...base,
          tone: 'gold',
          glyph: '★',
          title: t('ca.history.offer', { business: String(row.businessName), status: String(row.result ?? row.status).replace(/_/g, ' ') }),
          actions: (
            <>
              {row.shopCheckPending === true && typeof row.interviewId === 'string' && <ShopCheck interviewId={row.interviewId} />}
              {row.resultLinkResendable === true && typeof row.interviewId === 'string' && <ResendResultLink interviewId={row.interviewId} />}
            </>
          ),
        });
        break;
      case 'payment_confirmed':
        events.push({ ...base, tone: 'good', glyph: '₹', title: t('ca.history.paid') });
        break;
      case 'registered':
        events.push({ ...base, tone: 'good', glyph: '✓', title: t('ca.history.registered', { by: (row.by as string | null) ?? '—' }) });
        break;
      default:
        events.push({ ...base, tone: 'plain', glyph: '•', title: historyText(row, t) });
    }
  });
  return { events, calls, answered, messages };
}

export function History({ rows }: { rows: HistoryRow[] }) {
  const t = useT();
  const now = useNow();
  const { events, calls, answered, messages } = historyEvents(rows, t);
  const yesterday = new Date(new Date(now).getTime() - 24 * 60 * 60 * 1000);
  const summary = events.length
    ? [calls ? t('ca.history.sumCalls', { n: calls, a: answered }) : '', messages ? t('ca.history.sumMessages', { n: messages }) : ''].filter(Boolean).join(' · ')
    : undefined;
  return (
    <div className="card">
      <h2 className="h2 lb-h-tile" style={{ marginBottom: 6 }}>
        <ToneTile icon="auditLog" tone="navy" size="sm" />
        {t('ca.history.title')}
      </h2>
      <ActivityTimeline
        events={events}
        summary={summary}
        labels={{ today: t('ca.today'), yesterday: t('ca.history.yesterday'), showEarlier: (n) => t('ca.history.showEarlier', { n }), empty: t('ca.history.none') }}
        dayKey={formatDateIST}
        dayLabel={formatDayMonthIST}
        timeLabel={time12}
        todayKey={formatDateIST(now)}
        yesterdayKey={formatDateIST(yesterday)}
      />
    </div>
  );
}
