import '../_lib/console.css';
import './call.css';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { TopBar } from '../../../components/TopBar';
import { Tabs } from '../../../components/Tabs';
import { useToast } from '../../../components/Toast';
import { useAuth } from '../../../auth/AuthProvider';
import { useT } from '../../../i18n/I18nProvider';
import { api } from '../../../lib/api/client';
import { isApiError } from '../../../lib/api/errors';
import { formatTimeIST } from '../../../lib/format/date';
import { isSearchable, useSearch } from '../../../lib/search/searchApi';
import { LiveCallPanel } from '../../../phone/LiveCallPanel';
import { usePhone } from '../../../phone/PhoneProvider';
import { usePortal, useScreenPath } from '../../../portals/PortalContext';
import { seedRegistrationDraft } from '../CA18-WhatsApp/api';

type SubjectType = 'job_seeker' | 'business' | 'referral';
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'] as const;

interface DialKnown {
  known: true;
  subjectType: SubjectType;
  subjectId: string;
  matches: number;
}
interface DialUnknown {
  known: false;
  callRecordId: string;
  callCode: string;
  prefill: string;
}
type DialResult = DialKnown | DialUnknown;

interface RecentCall {
  id: string;
  direction: 'inbound' | 'outbound';
  status: string;
  answered: boolean;
  durationSec: number | null;
  at: string;
  subjectType: SubjectType | null;
  subjectId: string | null;
  name: string | null;
  personCode: string | null;
}

const lenText = (sec: number | null): string => {
  const s = Math.max(0, Math.round(sec ?? 0));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}`;
};

/** Place a call to someone who is on a record: the same request as Call on their profile. */
function usePlaceKnown() {
  return useMutation({
    mutationFn: (v: { subjectType: SubjectType; subjectId: string }) =>
      api.post<{ callRecordId: string }>('/calls', { subjectType: v.subjectType, subjectId: v.subjectId, purpose: 'general' }),
  });
}

/**
 * The Call tab (7 Dec 2026), the same for everyone who calls from the office: a dial pad, the live call (mute, hold, keypad,
 * hand-over, three-way), recent calls, and a person search with a Call button. A typed number that is on a record is called
 * through that record; a number we do not have is called as a new number and the agent is asked to add the details after.
 */
export default function CallTab() {
  const t = useT();
  const toast = useToast();
  const navigate = useNavigate();
  const to = useScreenPath();
  const portal = usePortal();
  const { session } = useAuth();
  const phone = usePhone();
  const qc = useQueryClient();
  const [digits, setDigits] = useState('');
  const [tab, setTab] = useState<'recent' | 'people'>('recent');
  const [unknown, setUnknown] = useState<DialUnknown | null>(null);
  const placeKnown = usePlaceKnown();
  const can = (id: string) => portal.screens.some((s) => s.id === id);

  const recent = useQuery({
    queryKey: ['call-tab', 'recent'],
    queryFn: () => api.get<RecentCall[]>('/call-tab/recent'),
    refetchInterval: 15_000,
  });

  const fail = (e: unknown) => toast.error(isApiError(e) ? e.message : t('call.dial.failed'));
  const notReady = phone?.state.kind !== 'ready';
  const refreshSoon = () => void qc.invalidateQueries({ queryKey: ['call-tab', 'recent'] });

  const dial = useMutation({
    mutationFn: (number: string) => api.post<DialResult>('/call-tab/dial', { phone: number }),
    onSuccess: (res) => {
      if (res.known) {
        placeKnown.mutate({ subjectType: res.subjectType, subjectId: res.subjectId }, { onSuccess: refreshSoon, onError: fail });
        return;
      }
      setUnknown(res);
      refreshSoon();
    },
    onError: fail,
  });

  const press = (k: string) => setDigits((d) => (d + k).replace(/[^\d]/g, '').slice(0, 13));
  const startDial = () => {
    if (notReady) {
      toast.error(t('call.dial.notReady'));
      return;
    }
    if (digits.replace(/\D/g, '').length < 10) {
      toast.error(t('call.dial.badNumber'));
      return;
    }
    setUnknown(null);
    dial.mutate(digits);
  };
  const callPerson = (subjectType: SubjectType, subjectId: string) => {
    if (notReady) {
      toast.error(t('call.dial.notReady'));
      return;
    }
    placeKnown.mutate({ subjectType, subjectId }, { onSuccess: refreshSoon, onError: fail });
  };

  const inCall = phone?.state.kind === 'live' || phone?.state.kind === 'ringing';
  const lastCallId = phone?.callRecordId ?? null;
  const canRecord = can('CA05-OnCall');
  const canRegister = can('CA08-Register');

  const addDetails = () => {
    if (!unknown) return;
    seedRegistrationDraft('job-seeker', session?.staff.id, { prefillRef: unknown.prefill });
    navigate(to('CA08-Register'));
  };

  return (
    <div className="lb-page lb-ca">
      <TopBar icon="callCenter" iconTone="navy" title={t('call.title')} subtitle={t('call.sub')} />
      <div className="ct-grid">
        <div className="ct-left">
          {inCall ? (
            <LiveCallPanel />
          ) : (
            <section className="card ct-dial" aria-label={t('call.dial.title')}>
              <h2 className="ct-h">{t('call.dial.title')}</h2>
              <input
                className="ct-number"
                inputMode="tel"
                value={digits}
                placeholder={t('call.dial.placeholder')}
                aria-label={t('call.dial.placeholder')}
                onChange={(e) => setDigits(e.target.value.replace(/[^\d]/g, '').slice(0, 13))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') startDial();
                }}
              />
              <div className="ct-keys">
                {KEYS.map((k) => (
                  <button key={k} type="button" className="ct-key" onClick={() => press(k)} aria-label={`dial ${k}`}>
                    {k}
                  </button>
                ))}
              </div>
              <div className="ct-actions">
                <button type="button" className="btn bs" onClick={() => setDigits((d) => d.slice(0, -1))} aria-label={t('call.dial.back')}>
                  ⌫
                </button>
                <button type="button" className="btn bg ct-call" onClick={startDial} disabled={dial.isPending || placeKnown.isPending}>
                  {t('call.dial.call')}
                </button>
              </div>
              <p className="ct-help">{t('call.dial.help')}</p>
            </section>
          )}

          {unknown && (
            <section className="card ct-note" role="status">
              <strong>{t('call.unknown.title')}</strong>
              <p>{t('call.unknown.body')}</p>
              <div className="ct-actions">
                {canRegister && !inCall && (
                  <button type="button" className="btn bg" onClick={addDetails}>
                    {t('call.unknown.add')}
                  </button>
                )}
                <button type="button" className="btn bs" onClick={() => setUnknown(null)}>
                  {t('call.unknown.dismiss')}
                </button>
              </div>
            </section>
          )}

          {!inCall && lastCallId && canRecord && (
            <section className="card ct-note">
              <strong>{t('call.last.title')}</strong>
              <div className="ct-actions">
                <Link className="btn bg" to={to('CA05-OnCall', { id: lastCallId })}>
                  {t('call.last.open')}
                </Link>
              </div>
            </section>
          )}
        </div>

        <div className="ct-right">
          <Tabs
            label={t('call.title')}
            value={tab}
            onChange={setTab}
            items={[
              { key: 'recent', label: t('call.tab.recent') },
              { key: 'people', label: t('call.tab.people') },
            ]}
          >
            {tab === 'recent' ? <Recent rows={recent.data ?? []} onCall={callPerson} to={to} can={can} /> : <People onCall={callPerson} />}
          </Tabs>
          <TodayLinks can={can} to={to} />
        </div>
      </div>
    </div>
  );
}

function Recent({
  rows,
  onCall,
  to,
  can,
}: {
  rows: RecentCall[];
  onCall: (type: SubjectType, id: string) => void;
  to: ReturnType<typeof useScreenPath>;
  can: (id: string) => boolean;
}) {
  const t = useT();
  if (rows.length === 0) return <p className="ct-help">{t('call.recent.empty')}</p>;
  return (
    <ul className="ct-list">
      {rows.map((r) => {
        const state = r.answered
          ? t('call.recent.answered', { len: lenText(r.durationSec) })
          : r.status === 'no_answer'
            ? t('call.recent.noAnswer')
            : r.status === 'failed'
              ? t('call.recent.failed')
              : ['completed', 'busy', 'failed'].includes(r.status)
                ? t('call.recent.noAnswer')
                : t('call.recent.ringing');
        const profile = r.personCode && r.subjectType === 'job_seeker' && can('CA04-Profile') ? to('CA04-Profile', { id: r.personCode }) : null;
        return (
          <li key={r.id} className="ct-row">
            <span className={`ct-dir ct-dir--${r.direction}`} aria-label={r.direction === 'inbound' ? t('call.recent.in') : t('call.recent.out')}>
              {r.direction === 'inbound' ? '↙' : '↗'}
            </span>
            <span className="ct-who">
              <strong>{profile ? <Link to={profile}>{r.name}</Link> : (r.name ?? t('call.recent.unknown'))}</strong>
              <span className="ct-sub">
                {state} · {formatTimeIST(r.at)}
              </span>
            </span>
            {r.subjectType && r.subjectId && (
              <button type="button" className="btn bs lb-btn" onClick={() => onCall(r.subjectType as SubjectType, r.subjectId as string)}>
                {t('call.recent.callAgain')}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function People({ onCall }: { onCall: (type: SubjectType, id: string) => void }) {
  const t = useT();
  const [q, setQ] = useState('');
  const search = useSearch(q, null);
  const rows = (search.data?.results ?? []).filter((r) => r.type === 'job_seeker' || r.type === 'business' || r.type === 'referral');
  return (
    <div className="ct-people">
      <input className="ct-number" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('call.people.placeholder')} aria-label={t('call.people.placeholder')} />
      <p className="ct-help">{t('call.people.help')}</p>
      {isSearchable(q) && !search.isLoading && rows.length === 0 && <p className="ct-help">{t('call.people.none')}</p>}
      <ul className="ct-list">
        {rows.map((r) => (
          <li key={`${r.type}:${r.id}`} className="ct-row">
            <span className="ct-who">
              <strong>{r.name}</strong>
              <span className="ct-sub">
                {r.code} · {r.maskedPhone ?? ''}
              </span>
            </span>
            <button type="button" className="btn bg lb-btn" onClick={() => onCall(r.type as SubjectType, r.id)}>
              {t('call.people.call')}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function TodayLinks({ can, to }: { can: (id: string) => boolean; to: ReturnType<typeof useScreenPath> }) {
  const t = useT();
  const links = [
    can('CA10-FollowUps') && { to: to('CA10-FollowUps'), label: t('call.today.followUps') },
    can('T-MissedCalls') && { to: to('T-MissedCalls'), label: t('call.today.missed') },
    can('CA18-WhatsApp') && { to: to('CA18-WhatsApp'), label: t('call.today.whatsapp') },
  ].filter(Boolean) as { to: string; label: string }[];
  if (links.length === 0) return null;
  return (
    <section className="card ct-today">
      <h3 className="ct-h">{t('call.today.title')}</h3>
      <ul className="ct-links">
        {links.map((l) => (
          <li key={l.to}>
            <Link to={l.to}>{l.label}</Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
