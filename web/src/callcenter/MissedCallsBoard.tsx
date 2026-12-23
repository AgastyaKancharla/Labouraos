import './missed.css';
import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { StatusPill } from '../components/Badge';
import { Button } from '../components/Button';
import { RowStrip } from '../components/SamePersonStrip';
import { useToast } from '../components/Toast';
import { api } from '../lib/api/client';
import { ApiError } from '../lib/api/errors';
import { usePortal, useScreenPath } from '../portals/PortalContext';
import { formatDateTimeIST, formatTimeIST, istDateKey } from '../lib/format/date';
import { formatMobile } from '../lib/format/phone';
import { ActionButton } from '../screens/ceo/_kit/actions';
import { MessageHealthTile } from './MessageHealthTile';
import { MissedSummaryStrip } from './MissedSummaryStrip';
import { MissedBacklogPanel } from './MissedBacklogPanel';

export type MissedState = 'nobody' | 'with_agent' | 'called_back';
export type MissedStatusFilter = 'waiting' | MissedState | 'all';

export interface MissedGroup {
  id: string;
  ids: string[];
  count: number;
  rangAt?: string[];
  firstCalledAt: string;
  lastCalledAt: string;
  maskedPhone: string;
  caller: { type: string; id: string; code: string; name: string } | null;
  holder: { id: string; code: string; name: string } | null;
  state?: MissedState;
  detail?: MissedRowDetail | null;
  firstAttemptAt?: string | null;
  calledBackAt?: string | null;
}

/** The standard row's extra facts (22 Dec 2026). Words and counts only: no phone number, no rupee amount. */
export interface MissedRowDetail {
  kind: 'job_seeker' | 'business' | 'referral' | null;
  registered: boolean;
  payment: 'paid_499' | 'paid_99' | 'not_paid' | null;
  trade: string | null;
  area: string | null;
  chat: { id: string; lastLine: { from: 'them' | 'agent' | 'auto'; at: string; text: string } | null } | null;
  tries: number;
}

interface MissedList {
  now: string;
  rows: MissedGroup[];
  counts?: Record<MissedState, number>;
  rings?: Record<MissedState, number>;
  truncated?: boolean;
  agents: { id: string; name: string; role: string; onShift: boolean; openItems: number }[];
}

const KIND_WORDS = { job_seeker: 'Job seeker', business: 'Business', referral: 'Referral partner' } as const;
const SPEAKER = { them: 'They', agent: 'Us', auto: 'Automatic' } as const;

/** "Job seeker · Painter · JP Nagar", or "New number". */
export function whoLine(d: MissedRowDetail | null | undefined): string {
  if (!d?.kind) return 'New number';
  return [KIND_WORDS[d.kind], d.trade, d.area].filter(Boolean).join(' · ');
}

/** Registered and paid, in words only (₹99 / ₹499 paid or not). Never an amount collected. */
export function statusLine(d: MissedRowDetail | null | undefined): string {
  if (!d?.kind) return 'Not registered';
  const reg = d.registered ? 'Registered' : 'Not registered yet';
  if (d.kind === 'referral' || d.payment === null) return reg;
  if (d.payment === 'paid_499') return `${reg} · fully paid`;
  if (d.payment === 'paid_99') return `${reg} · ₹99 paid, ₹400 not paid yet`;
  return `${reg} · not paid (₹99 now + ₹400 later)`;
}

/** "Call" on a row: the same request as Call on a profile (a person on a record), or "Call again" on a missed call. */
function RowCallButton({ m }: { m: MissedGroup }) {
  const toast = useToast();
  const call = useMutation({
    mutationFn: () =>
      m.caller
        ? api.post('/calls', { subjectType: m.caller.type, subjectId: m.caller.id, purpose: 'general' })
        : api.post(`/call-tab/missed/${m.id}/call`, {}),
    onSuccess: () => toast.success('Calling now'),
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not start the call. Try again.'),
  });
  return (
    <Button size="compact" onClick={() => call.mutate()} loading={call.isPending} aria-label={`Call ${m.caller?.name ?? 'this number'}`}>
      Call
    </Button>
  );
}

/** "WhatsApp" on a row: opens the person's chat; with no chat yet it starts one the existing way (confirm first, never silently). */
function RowWhatsAppButton({ m }: { m: MissedGroup }) {
  const to = useScreenPath();
  const navigate = useNavigate();
  const canChat = usePortal().screens.some((screen) => screen.id === 'CA18-WhatsApp');
  const chat = m.detail?.chat ?? null;
  if (!canChat) return null;
  if (chat) {
    return (
      <Link className="btn bs lb-btn" to={`${to('CA18-WhatsApp')}?c=${encodeURIComponent(chat.id)}`} aria-label={`WhatsApp ${m.caller?.name ?? 'this number'}`}>
        WhatsApp
      </Link>
    );
  }
  if (!m.caller) return null;
  const who = m.caller;
  return (
    <ActionButton
      label="WhatsApp"
      title={`Start a WhatsApp chat with ${who.name}`}
      description="This opens the chat. If they have not written to us in the last 24 hours, the approved first message is sent."
      confirmLabel="Start chat"
      run={async () => {
        const r = await api.post<{ conversationId: string }>('/whatsapp/start', { subjectType: who.type, subjectId: who.id });
        navigate(`${to('CA18-WhatsApp')}?c=${encodeURIComponent(r.conversationId)}`);
        return r;
      }}
      success="Chat is open"
    />
  );
}

type DatePreset = 'today' | 'yesterday' | 'week' | 'month' | 'any';

const DAY_MS = 24 * 3600 * 1000;
/** IST calendar day (YYYY-MM-DD) `back` days before `now`. */
function istDay(now: Date, back = 0): string {
  return istDateKey(new Date(now.getTime() - back * DAY_MS));
}

/** The from/to (IST days) a preset means; `any` sends no dates. */
export function presetRange(preset: DatePreset, now: Date): { from?: string; to?: string } {
  if (preset === 'today') return { from: istDay(now), to: istDay(now) };
  if (preset === 'yesterday') return { from: istDay(now, 1), to: istDay(now, 1) };
  if (preset === 'week') return { from: istDay(now, 6), to: istDay(now) };
  if (preset === 'month') return { from: `${istDay(now).slice(0, 8)}01`, to: istDay(now) };
  return {};
}

const PRESETS: { value: DatePreset; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'week', label: 'Last 7 days' },
  { value: 'month', label: 'This month' },
  { value: 'any', label: 'Any date' },
];

/**
 * Owner, 20 Dec 2026: "the same number called multiple times shows the same list instead of merging", "filter by dates
 * and status", "in 100 missed calls have we not called anyone?". One row per number (and who has it): "rang 6 times",
 * ▾ shows each ring. Filters: date and status, each status with its real count (no 100 cap). Data:
 * GET /telephony/missed-calls?from&to&status (the server keeps a Team Lead or Manager to his own people).
 */
export function MissedCallsBoard({ now, canAssign = true }: { now: Date; canAssign?: boolean }) {
  const [preset, setPreset] = useState<DatePreset>('today');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [status, setStatus] = useState<MissedStatusFilter>('waiting');
  const [open, setOpen] = useState<string | null>(null);
  const canCall = usePortal().screens.some((screen) => screen.id === 'CA19-Call');
  const custom = Boolean(from || to);
  const range = custom ? { from: from || undefined, to: to || undefined } : presetRange(preset, now);
  const q = useQuery({
    queryKey: ['telephony', 'missed-calls', status, range.from ?? '', range.to ?? ''],
    queryFn: () => api.get<MissedList>('/telephony/missed-calls', { query: { status, ...(range.from ? { from: range.from } : {}), ...(range.to ? { to: range.to } : {}) } }),
    refetchInterval: 60_000,
  });
  const d = q.data;
  const counts = d?.counts;
  const rings = d?.rings;
  const waiting = counts ? counts.nobody + counts.with_agent : undefined;
  const chips: { value: MissedStatusFilter; label: string; n?: number; r?: number }[] = [
    { value: 'waiting', label: 'Not called back', n: waiting, r: rings ? rings.nobody + rings.with_agent : undefined },
    { value: 'nobody', label: 'Nobody has it', n: counts?.nobody, r: rings?.nobody },
    { value: 'with_agent', label: 'With an agent', n: counts?.with_agent, r: rings?.with_agent },
    { value: 'called_back', label: 'Called back', n: counts?.called_back, r: rings?.called_back },
    { value: 'all', label: 'All', n: counts ? counts.nobody + counts.with_agent + counts.called_back : undefined },
  ];
  const agentOptions = (d?.agents ?? []).filter((a) => a.role === 'call_agent').map((a) => ({ value: a.id, label: `${a.name}${a.onShift ? ' · working' : ''}` }));
  const when = (at: string) => (istDateKey(at) === istDateKey(now) ? `Today ${formatTimeIST(at)}` : formatDateTimeIST(at));
  return (
    <div data-testid="missed-board">
      <MessageHealthTile />
      <MissedSummaryStrip />
      <MissedBacklogPanel />
      <p className="ceo-sub" style={{ margin: '10px 0' }}>
        Someone rang the Laboura number and nobody picked up. Every number must be called back. Calling a number back once closes all its rings.
      </p>
      <div className="mcb-filters" role="group" aria-label="Date">
        {PRESETS.map((p) => (
          <button key={p.value} type="button" className={`mcb-chip${!custom && preset === p.value ? ' on' : ''}`} aria-pressed={!custom && preset === p.value} onClick={() => { setFrom(''); setTo(''); setPreset(p.value); }}>
            {p.label}
          </button>
        ))}
        <label className="mcb-date">From <input type="date" aria-label="From" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="mcb-date">To <input type="date" aria-label="To" value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </div>
      <div className="mcb-filters" role="group" aria-label="Status">
        {chips.map((c) => (
          <button key={c.value} type="button" className={`mcb-chip${status === c.value ? ' on' : ''}`} aria-pressed={status === c.value} onClick={() => setStatus(c.value)}>
            {c.label}
            {c.n !== undefined && <b> {c.n}</b>}
            {c.r !== undefined && c.r !== c.n && <span className="mcb-rings"> ({c.r} rings)</span>}
          </button>
        ))}
      </div>
      {d?.truncated && <p className="ceo-sub">Showing the first 2,000 rings; pick a shorter date range.</p>}
      {q.isPending ? (
        <p className="ceo-sub">Loading…</p>
      ) : q.isError ? (
        <p className="ceo-sub">Could not load missed calls. Try again.</p>
      ) : !d?.rows.length ? (
        <p className="ceo-sub">No missed calls for these filters.</p>
      ) : (
        <div className="scrollx">
          <table className="mcb-table">
            <thead><tr><th>Last rang</th><th>Number</th><th>Who it is</th><th>Rang</th><th>Status</th><th>Last chat</th><th>Tries</th><th>Same person</th><th /></tr></thead>
            <tbody>
              {d.rows.map((m) => {
                const times = m.rangAt ?? [m.lastCalledAt];
                const isOpen = open === m.id;
                const state: MissedState = m.state ?? (m.holder ? 'with_agent' : 'nobody');
                return (
                  <tr key={m.id} data-testid="missed-row">
                    <td data-label="Last rang">{when(m.lastCalledAt)}</td>
                    <td data-label="Number">{formatMobile(m.maskedPhone)}</td>
                    <td data-label="Who it is">
                      <div>{m.caller ? `${m.caller.name} · ${m.caller.code}` : 'New number'}</div>
                      {m.detail && (
                        <div className="mcb-sub">
                          <div data-testid="row-who">{whoLine(m.detail)}</div>
                          <div data-testid="row-status">{statusLine(m.detail)}</div>
                        </div>
                      )}
                    </td>
                    <td data-label="Rang">
                      {m.count > 1 ? (
                        <>
                          <button type="button" className="btn bs" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : m.id)}>
                            {isOpen ? '▴' : '▾'} {m.count} times
                          </button>
                          {isOpen && (
                            <ul className="mcb-rings-list" aria-label={`Each ring from ${formatMobile(m.maskedPhone)}`}>
                              {[...times].reverse().map((t, i) => <li key={`${t}-${i}`}>{when(t)}</li>)}
                            </ul>
                          )}
                        </>
                      ) : (
                        'Once'
                      )}
                    </td>
                    <td data-label="Status">
                      {state === 'called_back' ? (
                        <StatusPill tone="good">{`Called back${m.holder ? ` by ${m.holder.name}` : ''}${m.calledBackAt ? ` · ${when(m.calledBackAt)}` : ''}`}</StatusPill>
                      ) : state === 'with_agent' ? (
                        <StatusPill tone="warn">{`Not called back · with ${m.holder?.name ?? 'an agent'}${m.firstAttemptAt ? ` · tried ${when(m.firstAttemptAt)}` : ''}`}</StatusPill>
                      ) : (
                        <StatusPill tone="danger">Not called back · nobody has it</StatusPill>
                      )}
                    </td>
                    <td data-label="Last chat" data-testid="row-chat">
                      {m.detail?.chat?.lastLine ? (
                        <>
                          <span className="mcb-sub">{SPEAKER[m.detail.chat.lastLine.from]} · {when(m.detail.chat.lastLine.at)}</span>
                          <div>{m.detail.chat.lastLine.text}</div>
                        </>
                      ) : (
                        <span className="mcb-sub">{m.detail?.chat ? 'Chat open, no messages yet' : 'No chat'}</span>
                      )}
                    </td>
                    <td data-label="Tries" data-testid="row-tries">
                      {`${m.detail?.tries ?? 0} of 3`}
                      <div className="mcb-sub">{m.holder ? `with ${m.holder.name}` : 'nobody has it'}</div>
                    </td>
                    <td data-label="Same person"><RowStrip source={{ callbackTaskId: m.id }} /></td>
                    <td className="mcb-actions">
                      {canCall && <RowCallButton m={m} />}
                      <RowWhatsAppButton m={m} />
                      {canAssign && state !== 'called_back' && (
                        <ActionButton
                          label={state === 'with_agent' ? 'Give to another' : 'Assign'}
                          title="Give this number's missed calls to an agent"
                          choice={{ label: 'Agent', options: agentOptions }}
                          run={({ choice }) => api.post(`/telephony/callbacks/${m.id}/assign`, { staffId: choice })}
                          success="Missed calls assigned"
                          disabled={!agentOptions.length}
                        />
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
