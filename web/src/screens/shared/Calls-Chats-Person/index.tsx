import '../Calls-Chats/calls-chats.css';
import { useMemo, useState, type ReactNode } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { StatGrid, StatTile } from '../../../components/StatTile';
import { Tabs } from '../../../components/Tabs';
import { TopBar } from '../../../components/TopBar';
import { formatDateTimeIST, formatLongDateIST, formatTimeIST, istDateKey } from '../../../lib/format/date';
import { usePortal, useScreenPath } from '../../../portals/PortalContext';
import { RecordingPlayer } from '../../call-agent/_quality/RecordingPlayer';
import { KIND_LABEL, length, personPage, recordPath, type HistoryEvent } from '../Calls-Chats/api';

type View = 'all' | 'calls' | 'chats' | 'steps';
const IN_VIEW: Record<View, (e: HistoryEvent) => boolean> = {
  all: () => true,
  calls: (e) => e.kind === 'call' || e.kind === 'missed' || e.kind === 'outcome',
  chats: (e) => e.kind === 'message' || e.kind === 'sent',
  steps: (e) => e.kind === 'registered' || e.kind === 'link' || e.kind === 'payment' || e.kind === 'interview',
};

const words = (code: string) => {
  const s = code.replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const LINK: Record<string, string> = { registration: 'Consent and registration link', payment_only: 'Payment link', business_agreement: 'Agreement link', referral_registration: 'Partner link', offer_reply: 'Job offer link', payout_details: 'Payout details link', vacancy_confirm: 'Vacancy confirm link' };
const SENT: Record<string, string> = {
  consent_link: 'Consent link message', payment_request: 'Payment request', first_payment_link: 'Payment link message', payment_stuck: 'Payment reminder', agreement_link: 'Agreement link message',
  js_steps_left_details: 'Registration reminder', js_steps_left_pay: 'Payment reminder', call_attempt_notice: '"We tried to call you" message', registration_stopped: '"Registration not finished" message', registration_successful: 'Registration done message',
};
const PAYMENT: Record<string, string> = { received: 'Payment received', waiting: 'Payment not confirmed yet', failed: 'Payment failed' };

/**
 * One person, everything that happened, newest first (owner, 22 Dec 2026: "chat and call in one place, a kind of timeline"):
 * calls with who took them, how long and ▶, missed rings, WhatsApp messages, links, payments, interviews and outcomes.
 * Works for someone nobody has registered too. No rupee amounts.
 */
export default function CallsAndChatsPerson() {
  const { ref = '' } = useParams();
  const portal = usePortal();
  const to = useScreenPath();
  const navigate = useNavigate();
  const [view, setView] = useState<View>('all');
  const q = useInfiniteQuery({
    queryKey: ['contact-history', 'person', ref],
    queryFn: ({ pageParam }) => personPage(ref, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => (last.hasMore ? last.olderBefore : undefined),
    refetchInterval: (query) => ((query.state.data?.pages.length ?? 0) <= 1 ? 30_000 : false),
  });
  const first = q.data?.pages[0];
  const p = first?.person;
  const s = first?.summary;
  const events = useMemo(() => q.data?.pages.flatMap((x) => x.events) ?? [], [q.data]);
  const shown = events.filter(IN_VIEW[view]);
  const days = useMemo(() => {
    const out: Array<{ day: string; events: HistoryEvent[] }> = [];
    for (const e of shown) {
      const day = istDateKey(e.at);
      if (out[out.length - 1]?.day !== day) out.push({ day, events: [] });
      out[out.length - 1].events.push(e);
    }
    return out;
  }, [shown]);
  const profile = p ? recordPath(portal, p.kind, p.code) : null;
  const chatPath = p?.chat?.id && portal.screens.some((x) => x.id === 'CA18-WhatsApp') ? `${to('CA18-WhatsApp')}?c=${encodeURIComponent(p.chat.id)}` : null;
  const title = p ? p.name ?? p.phone ?? 'Number not kept' : 'Calls and chats';

  return (
    <div className="lb-page">
      <TopBar showSearch={false} back={{ to: to('Calls-Chats'), label: 'Calls and chats' }} title={title} subtitle={p ? [KIND_LABEL[p.kind], p.code].filter(Boolean).join(' · ') : undefined} />
      {q.error && !q.data && <ErrorState error={q.error} onRetry={() => void q.refetch()} />}
      {q.isPending && <SkeletonCard height={320} />}
      {p && s && (
        <>
          <Card>
            <div className="cc-person">
              <div className="cc-person__line">
                {p.phone && <span>Phone <strong>{p.phone}</strong></span>}
                {p.otherPhones.map((o) => <span key={o.phone}>Also <strong>{o.phone}</strong></span>)}
                {p.registeredAt && <span>Registered <strong>{formatDateTimeIST(p.registeredAt)}</strong>{p.registeredBy ? ` by ${p.registeredBy}` : ''}</span>}
                {p.chat && <span>Chat is with <strong>{p.chat.with ?? 'nobody yet'}</strong></span>}
              </div>
              {p.chat && !p.chat.readable && <p className="cc-hint">Only {p.chat.with ?? 'that agent'} and the seniors can read the chat messages.</p>}
              {(profile || chatPath) && (
                <div className="cc-person__links">
                  {profile && <Link className="btn bs lb-btn" to={profile}>Open profile</Link>}
                  {chatPath && <Link className="btn bs lb-btn" to={chatPath}>Open WhatsApp chat</Link>}
                </div>
              )}
            </div>
          </Card>
          <StatGrid>
            <StatTile label="Calls" value={s.calls} detail={`${s.answered} answered`} tone="royal" />
            <StatTile label="Talk time" value={length(s.talkSec)} detail={s.longestSec ? `longest ${length(s.longestSec)}` : undefined} tone="cyan" />
            <StatTile label="Missed rings" value={s.missed} tone={s.missed ? 'orange' : 'navy'} />
          </StatGrid>
          <Card title="What happened, newest first">
            <Tabs
              label="What to show"
              value={view}
              onChange={setView}
              items={[{ key: 'all', label: 'Everything' }, { key: 'calls', label: 'Calls' }, { key: 'chats', label: 'Chats' }, { key: 'steps', label: 'Payments' }]}
            >
              <div className="cc-time">
                {shown.length === 0 && <p className="cc-hint">{q.hasNextPage ? 'Nothing here yet. Older ones may have it.' : 'Nothing here.'}</p>}
                {days.map((d) => (
                  <section key={d.day} className="cc-time" aria-label={formatLongDateIST(`${d.day}T00:00:00+05:30`)}>
                    <h3 className="cc-day">{formatLongDateIST(`${d.day}T00:00:00+05:30`)}</h3>
                    {d.events.map((e) => <Event key={`${e.kind}${e.id}`} e={e} person={title} />)}
                  </section>
                ))}
              </div>
              {q.hasNextPage && (
                <div className="cc-more">
                  <Button onClick={() => void q.fetchNextPage()} loading={q.isFetchingNextPage}>Show older</Button>
                </div>
              )}
            </Tabs>
          </Card>
        </>
      )}
      {q.error && !q.data && <Button onClick={() => navigate(-1)}>Go back</Button>}
    </div>
  );
}

function Line({ icon, tone, title, sub, children }: { icon: string; tone?: 'good' | 'bad' | 'call'; title: ReactNode; sub: ReactNode; children?: ReactNode }) {
  return (
    <div className="cc-ev">
      <span className={`cc-ico${tone ? ` is-${tone}` : ''}`} aria-hidden="true">{icon}</span>
      <div className="cc-ev__body">
        <div className="cc-ev__title">{title}</div>
        <div className="cc-ev__sub">{sub}</div>
        {children && <div className="cc-ev__play">{children}</div>}
      </div>
    </div>
  );
}

function Event({ e, person }: { e: HistoryEvent; person: string }) {
  const at = formatTimeIST(e.at);
  const by = (name: string | null, verb = 'by') => (name ? `${verb} ${name} · ${at}` : at);
  switch (e.kind) {
    case 'message': {
      const who = e.by === 'customer' ? person : e.by === 'person' ? e.staffName ?? 'Laboura' : e.by === 'bot' ? 'Automatic questions' : 'Automatic message';
      return (
        <div className={`cc-msg${e.direction === 'out' ? ' is-out' : ''}`}>
          <div className="cc-msg__who">{who} · {at}</div>
          <div className="cc-msg__text">{e.text || (e.media ? `Sent ${e.media === 'image' ? 'a photo' : e.media === 'audio' ? 'a voice note' : e.media === 'video' ? 'a video' : 'a file'}. Open the chat to see it.` : 'Message with no text')}</div>
          {e.failed && <div className="cc-msg__bad">Not delivered</div>}
        </div>
      );
    }
    case 'call':
      return (
        <Line
          icon={e.direction === 'in' ? '↙' : '↗'}
          tone={e.answered ? (e.direction === 'in' ? 'good' : 'call') : 'bad'}
          title={`${e.direction === 'in' ? 'Incoming call' : 'Outgoing call'}, ${e.ownPhone ? (e.answered ? 'made from the agent’s own phone' : 'not made') : e.answered ? length(e.durationSec) : 'not answered'}`}
          sub={<>{by(e.staffName, e.direction === 'in' ? 'taken by' : 'called by')}{e.noRecording ? <> · {e.noRecording}</> : null}</>}
        >
          {e.canPlay ? <RecordingPlayer callId={e.id} compact label="▶ Play" /> : null}
        </Line>
      );
    case 'missed':
      return (
        <Line
          icon="↙"
          tone="bad"
          title={e.rings > 1 ? `Missed call, rang ${e.rings} times` : 'Missed call'}
          sub={<>{e.rings > 1 ? `${formatTimeIST(e.firstAt)} to ${at}` : at} · {e.calledBackAt ? `called back${e.staffName ? ` by ${e.staffName}` : ''} at ${formatDateTimeIST(e.calledBackAt)}` : e.staffName ? `with ${e.staffName}, not called back yet` : 'nobody has it yet'}</>}
        />
      );
    case 'outcome':
      return <Line icon="✓" tone="good" title={`Outcome: ${e.label}`} sub={<>{by(e.staffName)}{e.note ? <div>{e.note}</div> : null}</>} />;
    case 'sent': {
      const failed = e.status === 'failed';
      return <Line icon="✉" tone={failed ? 'bad' : undefined} title={`${SENT[e.template] ?? words(e.template)}${failed ? (e.times > 1 ? `, failed ${e.times} times` : ', failed') : ''}`} sub={`${e.channel === 'sms' ? 'SMS' : 'WhatsApp'} · ${failed ? 'not delivered' : e.status} · ${at}`} />;
    }
    case 'link':
      return <Line icon="🔗" tone={e.done ? 'good' : undefined} title={LINK[e.purpose] ?? `${words(e.purpose)} link`} sub={<>{by(e.staffName, 'made by')} · {e.done ? 'finished' : e.opened ? 'opened, not finished' : 'not opened yet'}</>} />;
    case 'payment':
      return <Line icon="₹" tone={e.state === 'received' ? 'good' : e.state === 'failed' ? 'bad' : undefined} title={PAYMENT[e.state]} sub={at} />;
    case 'interview':
      return <Line icon="📅" title={`Interview with ${e.with}`} sub={<>{formatDateTimeIST(e.slotAt)} · {words(e.status)} · {by(e.staffName, 'booked by')}</>} />;
    default:
      return <Line icon="★" tone="good" title={`Registered${e.code ? ` as ${e.code}` : ''}`} sub={by(e.staffName)} />;
  }
}
