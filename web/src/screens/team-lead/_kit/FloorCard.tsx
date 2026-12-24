import { useMutation } from '@tanstack/react-query';
import { Button, ButtonLink } from '../../../components/Button';
import { StatusPill } from '../../../components/Badge';
import { useToast } from '../../../components/Toast';
import { api } from '../../../lib/api/client';
import { isApiError } from '../../../lib/api/errors';
import { formatTimeIST } from '../../../lib/format/date';
import { useScreenPath } from '../../../portals/PortalContext';
import { STATUS_LABEL, statusTone } from './api';
import { minutesText, type CallFloorCard, type FieldFloorCard, type FloorCardData } from './todayBoard';

/**
 * One agent on "The floor" (Team Lead redesign, owner 21 Dec 2026): what he is doing now, today's numbers in
 * scorecard words, what he holds, and his week's points with the scorecard's own colour. Counts and points only.
 * A shared piece, so the Manager's pages can use it later.
 */
function statusText(card: FloorCardData, now: Date): string {
  const label = STATUS_LABEL[card.status] ?? card.status;
  if (card.notLoggedInMinutes !== null) return `${label} · ${minutesText(card.notLoggedInMinutes)} after shift start`;
  if (!card.since) return label;
  const secs = Math.max(0, Math.floor((now.getTime() - new Date(card.since).getTime()) / 1000));
  if (card.status === 'on_call' || card.status === 'after_call_notes') return `${label} · ${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`;
  if (card.overBreak) return `${label} · over time`;
  if (['idle', 'short_break', 'lunch', 'start_of_day', 'on_visit', 'travelling'].includes(card.status)) return `${label} · ${minutesText(Math.floor(secs / 60))}`;
  return label;
}

function Remind({ staffId, name }: { staffId: string; name: string }) {
  const toast = useToast();
  const remind = useMutation({
    mutationFn: () => api.post('/team-lead/remind', { staffId, text: 'Your Team Lead asks you to check your waiting chats, missed calls and follow-ups.' }),
    onSuccess: () => toast.success(`Reminder sent to ${name}`),
    onError: (e) => toast.error(isApiError(e) ? e.message : 'Could not send the reminder'),
  });
  return (
    <Button size="compact" loading={remind.isPending} onClick={() => remind.mutate()} aria-label={`Remind ${name}`}>
      Remind
    </Button>
  );
}

function Num({ value, label }: { value: string | number; label: string }) {
  return (
    <div className="tl-fcard__num">
      <b>{value}</b>
      <span>{label}</span>
    </div>
  );
}

function CallBody({ card }: { card: CallFloorCard }) {
  const t = card.today;
  const h = card.holding;
  const target = t?.onboardedTarget ? ` of ${t.onboardedTarget.min === t.onboardedTarget.max ? t.onboardedTarget.min : `${t.onboardedTarget.min}-${t.onboardedTarget.max}`}` : '';
  return (
    <>
      <div>
        <div className="tl-fcard__label">Today</div>
        <div className="tl-fcard__nums">
          <Num value={t ? `${t.jobSeekersOnboarded}${target}` : '—'} label="Job seekers onboarded" />
          <Num value={t ? t.jobSeekerPayments + t.businessPayments : '—'} label="Payments" />
          <Num value={t?.interviewsHeld ?? '—'} label="Interviews held" />
        </div>
      </div>
      <div>
        <div className="tl-fcard__label">Holding now</div>
        <div className="tl-fcard__line">
          <span className={h.chatsOver5 > 0 ? 'is-red' : undefined}>
            {h.chatsWaiting} {h.chatsWaiting === 1 ? 'chat' : 'chats'} waiting{h.oldestChatMinutes !== null ? ` (oldest ${minutesText(h.oldestChatMinutes)})` : ''}
          </span>
          <span className={h.missedOver30 > 0 ? 'is-red' : undefined}>
            {h.missedCalls} missed {h.missedCalls === 1 ? 'call' : 'calls'} to call back{h.oldestMissedMinutes !== null ? ` (oldest ${minutesText(h.oldestMissedMinutes)})` : ''}
          </span>
          <span>{h.noOutcome} with no outcome</span>
          <span>{h.followUpsOverdue} follow-ups overdue</span>
        </div>
      </div>
      <div>
        <div className="tl-fcard__label">{card.week ? `This ${card.week.period === 'month' ? 'month' : 'week'} · ${card.week.label}` : 'This week'}</div>
        <div className="tl-fcard__line">
          {card.week ? (
            <span>
              <span className={`tl-rag ${card.week.rag ?? ''}`} aria-hidden="true" />
              <b>{card.week.points}</b>
              {card.week.pointsTarget !== null ? ` of ${card.week.pointsTarget} points` : ' points · measure only'}
              <span className="sr-only">{card.week.rag ? ` (${card.week.rag})` : ''}</span>
            </span>
          ) : (
            <span>No scorecard yet</span>
          )}
        </div>
      </div>
    </>
  );
}

function FieldBody({ card }: { card: FieldFloorCard }) {
  const t = card.today;
  return (
    <>
      <div>
        <div className="tl-fcard__label">Today</div>
        <div className="tl-fcard__nums">
          <Num value={t.visits} label="Visits" />
          <Num value={t.businessesOnboarded} label="Businesses onboarded" />
          <Num value={t.interviews} label="Interviews" />
        </div>
      </div>
      <div className="tl-fcard__line">
        <span>{t.firstVisitAt ? `First visit ${formatTimeIST(t.firstVisitAt)}` : 'Not started'}</span>
        {card.atBusiness && <span>At {card.atBusiness}</span>}
        <span className={t.visitsFlagged > 0 ? 'is-red' : undefined}>{t.visitsFlagged} visits flagged</span>
      </div>
      <div className="tl-fcard__line">
        <StatusPill tone="muted">Measure only</StatusPill>
      </div>
    </>
  );
}

export function FloorCard({ card, now }: { card: FloorCardData; now: Date }) {
  const to = useScreenPath();
  const tone = card.notLoggedInMinutes !== null ? 'danger' : statusTone(card);
  return (
    <article className="tl-fcard" aria-label={card.staff.name}>
      <div className="tl-fcard__head">
        <span className="tl-fcard__name">{card.staff.name}</span>
        <StatusPill tone={tone === 'start' ? 'warn' : tone}>{statusText(card, now)}</StatusPill>
      </div>
      {card.lateMinutes > 0 && <div className="tl-sub">Late by {minutesText(card.lateMinutes)} today</div>}
      {card.kind === 'call_agent' ? <CallBody card={card} /> : <FieldBody card={card} />}
      <div className="tl-actions">
        <Remind staffId={card.staff.id} name={card.staff.name} />
        {card.kind === 'field_agent' && (
          <ButtonLink size="compact" to={to('T-Field')}>
            Assign a visit
          </ButtonLink>
        )}
        <ButtonLink size="compact" to={to('T-Agent', { id: card.staff.id })}>
          Open
        </ButtonLink>
      </div>
    </article>
  );
}
