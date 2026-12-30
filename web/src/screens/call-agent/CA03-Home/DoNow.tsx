import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { useToast } from '../../../components/Toast';
import { useT } from '../../../i18n/I18nProvider';
import { api } from '../../../lib/api/client';
import { isApiError } from '../../../lib/api/errors';
import { LIVE_REFRESH } from '../../../lib/liveRefresh';
import { useNow } from '../../../lib/useNow';
import { usePhone } from '../../../phone/PhoneProvider';
import { useScreenPath } from '../../../portals/PortalContext';
import { ACTION, copyButtonFor } from '../../shared/StuckBox';
import { useStuckList, type StuckListRow } from '../../shared/StuckList';
import type { HomeData, NewCallerRow, SubjectType, WorkItem } from '../_lib/api';
import { lockedLabel, personPageScreen, personRef, reasonTag, signupStepLabel, whenShort } from '../_lib/format';
import { stuckStatusText } from '../_lists/HomeLists';
import { RowAction, WaitingMark } from '../_lists/parts';
import { useCallActions } from '../_lib/useCallActions';
import type { AppRow, HomeExtra } from './api';

/** "Do now": four fixed-height boxes whose lists scroll inside. */
function Box({ id, title, note, count, color, top, foot, empty, children }: { id: string; title: string; note: string; count: number; color: string; top?: ReactNode; foot?: ReactNode; empty: boolean; children: ReactNode }) {
  return (
    <section className="lb-h-box" style={{ borderColor: color }} data-testid={id} aria-labelledby={`${id}-title`}>
      <div className="lb-h-head" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
        <div>
          <b id={`${id}-title`} style={{ fontSize: 16 }}>{title}</b>
          <div className="sub">{note}</div>
        </div>
        <span className="tag tn" data-testid="box-count">{count}</span>
      </div>
      {top}
      <div className="lb-h-list" tabIndex={0} role="region" aria-label={title}>
        {empty ? <p className="sub">Nothing waiting</p> : children}
      </div>
      {foot}
    </section>
  );
}

function CallButton({ label = 'Call', name, onClick, disabled }: { label?: string; name: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" className="btn bs lb-btn lb-cl-btn" onClick={onClick} disabled={disabled} aria-label={`${label} ${name}`}>
      {label}
    </button>
  );
}

// ① ------------------------------------------------------------ stuck registrations

export function StuckBoxList() {
  const t = useT();
  const to = useScreenPath();
  const { call, placing } = useCallActions();
  const list = useStuckList(LIVE_REFRESH);
  const rows = [...(list.data?.rows ?? [])].sort((a, b) => a.since.localeCompare(b.since));
  const subjectType = (r: StuckListRow): SubjectType => r.kind;
  return (
    <Box id="box-stuck" title="① Stuck registrations" note="Started with us, did not finish · oldest first" count={rows.length} color="#dc2626" empty={rows.length === 0}>
      {rows.map((r) => {
        const action = r.actions.find((a): a is keyof typeof ACTION => a in ACTION);
        return (
          <div className="lb-h-row" key={`${r.kind}-${r.id}`} data-testid="stuck-row">
            <span>
              <Link to={to(r.kind === 'job_seeker' ? 'PP-Person' : r.kind === 'business' ? 'PP-Business' : 'CA04-Profile', { id: r.code })}>
                <b>{r.name}</b>
              </Link>{' '}
              <span className="sub">· {r.code}</span>
              <br />
              <span className="sub" data-testid="row-status">{stuckStatusText(r, t)}</span>
            </span>
            <span className="lb-h-btns">
              <CallButton
                name={r.name}
                disabled={placing}
                onClick={() => call({ subjectType: subjectType(r), subjectId: r.id, purpose: r.kind === 'job_seeker' && r.step === 'consent' ? 'consent_explain' : 'general' })}
              />
              {r.waitingForTeamLead ? (
                <WaitingMark />
              ) : action ? (
                <RowAction name={r.name} label={t(ACTION[action].label)} send={(channel) => ACTION[action].run(r.id, channel)} copy={copyButtonFor(action, r.id, true)} />
              ) : null}
            </span>
          </div>
        );
      })}
    </Box>
  );
}

// ② ------------------------------------------------------------ call back

type BackTag = 'missed' | 'promised' | 'given';
const TAG: Record<BackTag, { word: string; cls: string }> = {
  missed: { word: 'Missed today', cls: 'tr' },
  promised: { word: 'You promised', cls: 'ta' },
  given: { word: 'Given to you', cls: 'tn' },
};
const CHIPS: Array<{ key: 'all' | BackTag; word: string }> = [
  { key: 'all', word: 'All' },
  { key: 'missed', word: 'Missed today' },
  { key: 'promised', word: 'You promised' },
  { key: 'given', word: 'Given to you' },
];
const BACK_KINDS = ['chat_request', 'callback', 'missed_call', 'refund_check', 'follow_up', 'retry'];
const IST_OFFSET_MS = 330 * 60 * 1000;
const istDay = (at: string | Date) => new Date(new Date(at).getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);

type BackRow = { tag: BackTag; at: string } & ({ item: WorkItem; caller?: never } | { caller: NewCallerRow; item?: never });

export function callBackRows(data: HomeData, now: Date): BackRow[] {
  const today = istDay(now);
  const missedTag = (lastCalledAt: string, tried: boolean): BackTag => (istDay(lastCalledAt) === today && !tried ? 'missed' : 'given');
  const items = (data.callBack ?? data.work.items).filter((i) => BACK_KINDS.includes(i.kind) && !i.detail.appTopic);
  const rows: BackRow[] = [
    ...items.map((item): BackRow => {
      if (item.kind === 'missed_call') {
        const last = String(item.detail.lastCalledAt ?? item.dueAt);
        return { item, at: last, tag: missedTag(last, Boolean(item.detail.tried)) };
      }
      return { item, at: item.dueAt, tag: item.kind === 'chat_request' ? 'given' : 'promised' };
    }),
    ...(data.newCallers ?? []).map((caller): BackRow => ({ caller, at: caller.lastCalledAt, tag: missedTag(caller.lastCalledAt, Boolean(caller.tried)) })),
  ];
  const order: BackTag[] = ['missed', 'promised', 'given'];
  return rows.sort((a, b) => order.indexOf(a.tag) - order.indexOf(b.tag) || a.at.localeCompare(b.at));
}

export function CallBackBox({ data, given }: { data: HomeData | undefined; given: HomeExtra['given'] | undefined }) {
  const t = useT();
  const to = useScreenPath();
  const toast = useToast();
  const navigate = useNavigate();
  const phone = usePhone();
  const qc = useQueryClient();
  const now = useNow(60_000);
  const { call, placing } = useCallActions();
  const [chip, setChip] = useState<'all' | BackTag>('all');
  const rows = data ? callBackRows(data, now) : [];
  const shown = rows.filter((r) => chip === 'all' || r.tag === chip);

  const fail = (e: unknown) => toast.error(isApiError(e) ? e.message : t('ca.unk.callFailed'));
  // The same route as the missed-call list and the unknown-caller card: a known caller is then placed as usual.
  const ringBack = useMutation({
    mutationFn: (id: string) => api.post<{ known: boolean; subjectType?: SubjectType; subjectId?: string; callRecordId?: string }>(`/call-tab/missed/${encodeURIComponent(id)}/call`, {}),
    onSuccess: (res) => {
      if (res.known && res.subjectType && res.subjectId) call({ subjectType: res.subjectType, subjectId: res.subjectId, purpose: 'general' });
      else if (res.callRecordId) navigate(to('CA05-OnCall', { id: res.callRecordId }));
      void qc.invalidateQueries({ queryKey: ['call-work'] });
    },
    onError: fail,
  });
  const pressRingBack = (id: string) => {
    if (phone && phone.state.kind !== 'ready') {
      toast.error(t('ca.unk.notReady'));
      return;
    }
    ringBack.mutate(id);
  };
  const close = useMutation({
    mutationFn: (id: string) => api.post(`/telephony/callbacks/${encodeURIComponent(id)}/complete`),
    onSuccess: () => {
      toast.success(t('ca.newCallers.doneToast'));
      void qc.invalidateQueries({ queryKey: ['call-work'] });
    },
    onError: fail,
  });

  return (
    <Box
      id="box-callback"
      title="② Call back"
      note="Every number you must call today, in one list"
      count={rows.length}
      color="#0b4fbf"
      empty={shown.length === 0}
      top={
        <div role="group" aria-label="Filter call backs" style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
          {CHIPS.map((c) => (
            <button key={c.key} type="button" className={`tag ${chip === c.key ? 'tb' : 'tn'} lb-ca-chip`} aria-pressed={chip === c.key} onClick={() => setChip(c.key)}>
              {c.word} {c.key === 'all' ? rows.length : rows.filter((r) => r.tag === c.key).length}
            </button>
          ))}
        </div>
      }
      foot={<div className="sub" data-testid="given-today">{given ? `Given to you today: ${given.total} · done ${given.done}` : ' '}</div>}
    >
      {shown.map((r) => {
        if (r.caller) {
          const c = r.caller;
          const who = `New number ••••${c.maskedPhone.replace(/\D/g, '').slice(-4)}`;
          return (
            <div className="lb-h-row" key={c.callbackTaskId} data-testid="back-row">
              <span>
                <Link to={`${to('CA17b-UnknownCaller')}?task=${encodeURIComponent(c.callbackTaskId)}`}><b>{who}</b></Link>
                <br />
                <span className="sub">
                  {c.count > 1 ? t('ca.newCallers.times', { count: c.count, time: whenShort(c.lastCalledAt, now, t) }) : t('ca.newCallers.when', { time: whenShort(c.lastCalledAt, now, t) })}
                </span>
              </span>
              <span className="lb-h-btns">
                <span className={`tag ${TAG[r.tag].cls}`}>{TAG[r.tag].word}</span>
                <CallButton name={who} disabled={ringBack.isPending || placing} onClick={() => pressRingBack(c.callbackTaskId)} />
                <button type="button" className="tag tn lb-ca-chip" disabled={close.isPending} onClick={() => close.mutate(c.callbackTaskId)}>
                  {t('ca.newCallers.done')}
                </button>
              </span>
            </div>
          );
        }
        const item = r.item;
        const reason = reasonTag(item, t, now);
        const locked = lockedLabel(item, t, now);
        const page =
          item.kind === 'follow_up' || item.kind === 'refund_check'
            ? `${to('CA04-Profile', { id: personRef(item) })}?followUp=${encodeURIComponent(String(item.detail.followUpTaskId ?? ''))}`
            : to(personPageScreen(item) ?? 'CA04-Profile', { id: personRef(item) });
        return (
          <div className="lb-h-row" key={item.key} data-testid="back-row">
            <span>
              <Link to={page}><b>{item.name}</b></Link>
              <br />
              <span className="sub">{reason.text}{locked ? ` · ${locked}` : ''}</span>
            </span>
            <span className="lb-h-btns">
              <span className={`tag ${TAG[r.tag].cls}`}>{TAG[r.tag].word}</span>
              <CallButton
                name={item.name}
                disabled={!item.callable || placing || ringBack.isPending}
                onClick={() => {
                  if (item.kind === 'missed_call' && item.detail.callbackTaskId) pressRingBack(String(item.detail.callbackTaskId));
                  else call({ subjectType: item.subjectType, subjectId: item.subjectId, ...item.call });
                }}
              />
            </span>
          </div>
        );
      })}
    </Box>
  );
}

// ③ ------------------------------------------------------------ app sign-ups and app chats

interface AppChatRow {
  id: string;
  person: { code: string; name: string } | null;
  summary: string | null;
  waitingSince: string | null;
  last: { sender: string; text: string } | null;
}

export function AppBox({ data, extra }: { data: HomeData | undefined; extra: HomeExtra | undefined }) {
  const t = useT();
  const to = useScreenPath();
  const { call, placing } = useCallActions();
  // The App chats screen's own list: chats of nobody yet and the agent's own.
  const chats = useQuery({ queryKey: ['app-chats', 'waiting'], queryFn: () => api.get<{ chats: AppChatRow[] }>('/app-chats?view=waiting'), retry: false, ...LIVE_REFRESH });
  const waiting = (chats.data?.chats ?? []).filter((c) => c.waitingSince);
  const items = data?.work.items ?? [];
  // Sign-up help tasks and "Call me" requests already on his queue (with the right call purpose).
  const queued = items.filter((i) => i.kind === 'signup_help' || i.kind === 'signup_payment' || Boolean(i.detail.appTopic));
  const seen = new Set(queued.map((i) => `${i.subjectType}:${i.subjectId}`));
  const others = (extra?.app ?? []).filter((r) => !(r.subjectId && seen.has(`${r.subjectType}:${r.subjectId}`)));
  const count = queued.length + others.length + waiting.length;

  const tagOfRow = (tag: AppRow['tag']) =>
    tag === 'asked_call' ? { word: 'Asked for a call', cls: 'tb' } : tag === 'payment' ? { word: 'Not paid', cls: 'tr' } : { word: 'Not finished', cls: 'ta' };
  const row = (key: string, name: ReactNode, detail: string, tag: { word: string; cls: string }, action: ReactNode) => (
    <div className="lb-h-row" key={key} data-testid="app-row">
      <span>
        <b>{name}</b>
        <br />
        <span className="sub">{detail}</span>
      </span>
      <span className="lb-h-btns">
        <span className={`tag ${tag.cls}`}>{tag.word}</span>
        {action}
      </span>
    </div>
  );

  return (
    <Box id="box-app" title="③ App · stuck or asking for help" note="People from the Laboura app who need us" count={count} color="#7c3aed" empty={count === 0}>
      {queued.map((i) =>
        row(
          i.key,
          <Link to={to(personPageScreen(i) ?? 'CA04-Profile', { id: personRef(i) })}>{i.name}</Link>,
          i.detail.appTopic ? String(i.detail.appNote ?? i.detail.appTopic) : `Stopped at: ${signupStepLabel(String(i.detail.step ?? ''), t)}${i.detail.stuckReason ? ` · ${i.detail.stuckReason}` : ''}`,
          tagOfRow(i.detail.appTopic ? 'asked_call' : i.kind === 'signup_payment' ? 'payment' : 'not_finished'),
          <CallButton name={i.name} disabled={!i.callable || placing} onClick={() => call({ subjectType: i.subjectType, subjectId: i.subjectId, ...i.call })} />,
        ),
      )}
      {others.map((r) => {
        const name = r.name ?? (r.phone ? `New number ••••${r.phone.replace(/\D/g, '').slice(-4)}` : 'App user');
        const detail =
          r.tag === 'asked_call' ? 'Pressed "Call me" in the app' : `Stopped at: ${signupStepLabel(r.step ?? '', t)}${r.stuckReason ? ` · ${r.stuckReason}` : ''}`;
        return row(
          r.key,
          r.code ? <Link to={to('CA04-Profile', { id: r.code })}>{name}</Link> : name,
          // No record yet: nothing to place a call on, so the number is there to dial from the Call screen.
          r.subjectId || !r.phone ? detail : `${detail} · ${r.phone}`,
          tagOfRow(r.tag),
          r.subjectType && r.subjectId ? (
            <CallButton name={name} disabled={placing} onClick={() => call({ subjectType: r.subjectType!, subjectId: r.subjectId!, purpose: r.step === 'consent' ? 'consent_explain' : 'general' })} />
          ) : null,
        );
      })}
      {waiting.map((c) =>
        row(
          `chat:${c.id}`,
          c.person?.name ?? 'App user',
          `App chat: ${c.summary ?? c.last?.text ?? 'waiting for an answer'}`,
          { word: 'Needs reply', cls: 'tn' },
          <Link className="btn bs lb-btn lb-cl-btn" to={`${to('App-Chats')}?c=${encodeURIComponent(c.id)}`}>Open</Link>,
        ),
      )}
    </Box>
  );
}

// ④ ------------------------------------------------------------ WhatsApp

const WHY = { registered: 'You registered them', spoke: 'You spoke to them', given: 'Given to you' } as const;

export function WhatsAppBox({ data, chats }: { data: HomeData | undefined; chats: HomeExtra['chats'] | undefined }) {
  const t = useT();
  const to = useScreenPath();
  const now = useNow(60_000);
  const rows = [...(data?.whatsapp?.waitingForYou ?? []), ...(data?.whatsapp?.waiting ?? [])];
  return (
    <Box id="box-whatsapp" title="④ My WhatsApp chats" note="Your own chats that wait for a reply" count={rows.length} color="#16a34a" empty={rows.length === 0}>
      {rows.map((r) => {
        const info = chats?.[r.id];
        return (
          <div className="lb-h-row" key={`${r.kind}:${r.id}`} data-testid="wa-row">
            <span>
              <b>{r.name}</b>
              <br />
              <span className="sub">
                {r.kind === 'referral_lead' ? t('ca.sections.partnerLead') : info ? WHY[info.why] : t('ca.sections.whatsapp')} · {whenShort(r.waitingSince, now, t)}
              </span>
            </span>
            <span className="lb-h-btns">
              {info && info.unread > 0 && <span className="tag tr">{info.unread} new</span>}
              <Link className="btn bs lb-btn lb-cl-btn" aria-label={`Open ${r.name}`} to={r.kind === 'referral_lead' ? `${to('CA18-WhatsApp')}?tab=leads` : `${to('CA18-WhatsApp')}?c=${encodeURIComponent(r.id)}`}>
                Open
              </Link>
            </span>
          </div>
        );
      })}
    </Box>
  );
}
