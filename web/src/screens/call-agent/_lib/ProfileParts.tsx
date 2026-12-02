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
import { clock12, salaryRange, time12 } from './format';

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

interface SlotRow { id: string; startsAt: string; endsAt: string; remainingCapacity: number | null }

/**
 * 3 Dec 2026 (deep check item 18): the agent who booked an interview (or the business's agent,
 * or a Team Lead) cancels it or moves it to another slot or walk-in day. A reason is required;
 * the job seeker and, once he had the candidate's details, the owner are told on WhatsApp.
 */
function InterviewChange({ interviewId, vacancyId }: { interviewId: string; vacancyId: string }) {
  const t = useT();
  const [mode, setMode] = useState<'idle' | 'cancel' | 'move'>('idle');
  const [reason, setReason] = useState('');
  const [slots, setSlots] = useState<SlotRow[] | null>(null);
  const [slotId, setSlotId] = useState('');
  const [walkInDate, setWalkInDate] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle');
  const [message, setMessage] = useState('');

  const openMove = async () => {
    setMode('move');
    try {
      setSlots(await api.get<SlotRow[]>(`/interviews/vacancies/${encodeURIComponent(vacancyId)}/slots`));
    } catch {
      setSlots([]);
    }
  };
  const submit = async () => {
    setState('busy');
    try {
      if (mode === 'cancel') {
        await api.post(`/interviews/${encodeURIComponent(interviewId)}/cancel`, { reason: reason.trim() });
        setMessage(t('ca.ivChange.cancelled'));
      } else {
        await api.post(`/interviews/${encodeURIComponent(interviewId)}/reschedule`, { reason: reason.trim(), ...(slotId ? { slotId } : { walkInDate }) });
        setMessage(t('ca.ivChange.moved'));
      }
      setState('done');
    } catch (e) {
      setState('error');
      setMessage(e instanceof ApiError ? e.message : t('common.retry'));
    }
  };

  if (state === 'done') return <span className="sub" data-testid="iv-change-done" style={{ marginLeft: 8 }}>{message}</span>;
  if (mode === 'idle') {
    return (
      <span style={{ marginLeft: 8 }}>
        <button type="button" className="btn bs" onClick={() => void openMove()} data-testid="iv-move-open">{t('ca.ivChange.move')}</button>{' '}
        <button type="button" className="btn bs" onClick={() => setMode('cancel')} data-testid="iv-cancel-open">{t('ca.ivChange.cancel')}</button>
      </span>
    );
  }
  const freeSlots = (slots ?? []).filter((slot) => slot.remainingCapacity === null || slot.remainingCapacity > 0);
  const ready = reason.trim().length >= 3 && (mode === 'cancel' || Boolean(slotId) || Boolean(walkInDate));
  return (
    <span style={{ marginLeft: 8, display: 'inline-grid', gap: 6 }} data-testid={mode === 'cancel' ? 'iv-cancel' : 'iv-move'}>
      <strong>{mode === 'cancel' ? t('ca.ivChange.cancelTitle') : t('ca.ivChange.moveTitle')}</strong>
      {mode === 'move' && slots === null && <span className="sub">{t('common.loading')}</span>}
      {mode === 'move' && slots !== null && freeSlots.length > 0 && (
        <select aria-label={t('ca.ivChange.newSlot')} value={slotId} onChange={(e) => setSlotId(e.target.value)}>
          <option value="">{t('ca.ivChange.pickSlot')}</option>
          {freeSlots.map((slot) => (
            <option key={slot.id} value={slot.id}>{formatDayMonthIST(slot.startsAt)} {time12(slot.startsAt)}</option>
          ))}
        </select>
      )}
      {mode === 'move' && slots !== null && freeSlots.length === 0 && (
        <label className="sub">
          {t('ca.ivChange.walkInDay')}{' '}
          <input type="date" aria-label={t('ca.ivChange.walkInDay')} value={walkInDate} onChange={(e) => setWalkInDate(e.target.value)} />
        </label>
      )}
      <input aria-label={t('ca.ivChange.reason')} placeholder={t('ca.ivChange.reason')} value={reason} onChange={(e) => setReason(e.target.value)} />
      <span className="sub">{t('ca.ivChange.told')}</span>
      <span>
        <button type="button" className={mode === 'cancel' ? 'btn bd' : 'btn bp'} disabled={!ready || state === 'busy'} onClick={() => void submit()} data-testid="iv-change-submit">
          {mode === 'cancel' ? t('ca.ivChange.confirmCancel') : t('ca.ivChange.confirmMove')}
        </button>{' '}
        <button type="button" className="btn bs" onClick={() => { setMode('idle'); setState('idle'); }}>{t('common.back')}</button>
      </span>
      {state === 'error' && <span role="alert">{message}</span>}
    </span>
  );
}

export function History({ rows }: { rows: HistoryRow[] }) {
  const t = useT();
  const now = useNow();
  const today = formatDateIST(now);
  return (
    <div className="card">
      <h2 className="h2 lb-h-tile" style={{ marginBottom: 6 }}>
        <ToneTile icon="auditLog" tone="navy" size="sm" />
        {t('ca.history.title')}
      </h2>
      {rows.length === 0 && <p className="sub">{t('ca.history.none')}</p>}
      {rows.map((row, i) => {
        const when = formatDateIST(row.at) === today ? `${t('ca.today')} ${time12(row.at)}` : `${formatDayMonthIST(row.at)} ${time12(row.at)}`;
        return (
          <div className="row" key={`${row.kind}-${row.at}-${i}`} style={{ justifyContent: 'flex-start' }}>
            <span className="sub" style={{ minWidth: 110 }}>
              {when}
            </span>
            <span>{historyText(row, t)}</span>
            {row.kind === 'offer' && row.shopCheckPending === true && typeof row.interviewId === 'string' && <ShopCheck interviewId={row.interviewId} />}
            {row.kind === 'offer' && row.canChange === true && typeof row.interviewId === 'string' && typeof row.vacancyId === 'string' && (
              <InterviewChange interviewId={row.interviewId} vacancyId={row.vacancyId} />
            )}
          </div>
        );
      })}
    </div>
  );
}
