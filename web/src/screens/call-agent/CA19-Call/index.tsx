import '../_lib/console.css';
import './call.css';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { TopBar } from '../../../components/TopBar';
import { Modal } from '../../../components/Modal';
import { useToast } from '../../../components/Toast';
import { useAuth } from '../../../auth/AuthProvider';
import { useT } from '../../../i18n/I18nProvider';
import { api } from '../../../lib/api/client';
import { isApiError } from '../../../lib/api/errors';
import { usePhoneLayout } from '../../../lib/usePhoneLayout';
import { LiveCallPanel } from '../../../phone/LiveCallPanel';
import { outcomeGateStore } from '../../../phone/outcomeOwed';
import { usePhone } from '../../../phone/PhoneProvider';
import { usePortal, useScreenPath } from '../../../portals/PortalContext';
import { CallOutcomeForm } from '../../shared/ContactOutcome/CallOutcomeForm';
import { outcomeKeys } from '../../shared/ContactOutcome/api';
import { seedRegistrationDraft } from '../CA18-WhatsApp/api';
import { outcomeOwedBy } from '../_lib/useCallActions';
import { CallLog } from './CallLog';
import { Dialler } from './Dialler';
import { kindOf, type RecentCall, type SubjectType } from './log';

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
  // At this width the dial pad and the call list are one above the other (call.css).
  const stacked = usePhoneLayout();
  const toast = useToast();
  const navigate = useNavigate();
  const to = useScreenPath();
  const portal = usePortal();
  const { session } = useAuth();
  const phone = usePhone();
  const qc = useQueryClient();
  const [owed, setOwed] = useState<{ callId: string; who: string; code: string | null } | null>(null);
  const [unknown, setUnknown] = useState<DialUnknown | null>(null);
  const placeKnown = usePlaceKnown();
  const can = (id: string) => portal.screens.some((s) => s.id === id);

  const recent = useQuery({
    queryKey: ['call-tab', 'recent'],
    queryFn: () => api.get<RecentCall[]>('/call-tab/recent'),
    refetchInterval: 15_000,
  });
  // 23 Dec 2026: every open missed person (one row each, newest ring first), 50 at a time, with the true total for the chip.
  const missedPages = useInfiniteQuery({
    queryKey: ['call-tab', 'missed'],
    queryFn: ({ pageParam }) => api.get<MissedPage>(`/call-tab/missed?offset=${pageParam}&limit=${MISSED_PAGE}`),
    initialPageParam: 0,
    getNextPageParam: (last, all) => (last.hasMore ? all.reduce((n, p) => n + p.rows.length, 0) : undefined),
    refetchInterval: 15_000,
    retry: false,
  });
  // Every missed ring, returned or not: the history behind each person's line.
  const rings = useQuery({
    queryKey: ['call-tab', 'missed-log'],
    queryFn: () => api.get<RecentCall[]>('/call-tab/missed-log'),
    refetchInterval: 60_000,
    retry: false,
  });
  const fromList = (recent.data ?? []).filter((r) => kindOf(r) !== 'missed');
  const missedRows = missedPages.data ? missedPages.data.pages.flatMap((p) => p.rows) : (recent.data ?? []).filter((r) => kindOf(r) === 'missed');
  const ringRows = Array.isArray(rings.data) ? rings.data : [];
  const ringIds = new Set(ringRows.map((r) => r.id));
  // The paged list also holds people who have waited longer than the 14 days of the history.
  const allRows = [...fromList, ...ringRows, ...missedRows.filter((r) => !ringIds.has(r.id))].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));

  const fail = (e: unknown) => {
    toast.error(isApiError(e) ? e.message : t('call.dial.failed'));
    // 21 Dec 2026: blocked because an answered call has no outcome. Open that call's outcome box right here.
    const callId = outcomeOwedBy(e);
    if (!callId) return;
    // With the outcome gate on, the gate opens its own box; do not put a second one under it.
    if (outcomeGateStore.get().active) {
      void qc.invalidateQueries({ queryKey: outcomeKeys.pending });
      return;
    }
    const row = allRows.find((r) => r.id === callId);
    setOwed({ callId, who: row?.name ?? row?.phone ?? '', code: row?.subjectType === 'job_seeker' ? row.personCode : null });
  };
  const notReady = phone?.state.kind !== 'ready';
  const refreshSoon = () => void qc.invalidateQueries({ queryKey: ['call-tab'] });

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

  /** "Call again" on a number we do not have: the server looks the number up, the browser never holds it. */
  const redial = useMutation({
    mutationFn: (row: RecentCall) =>
      api.post<DialResult>(kindOf(row) === 'missed' ? `/call-tab/missed/${row.id}/call` : `/call-tab/recent/${row.id}/redial`, {}),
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
  /** "Register" on a row: a registration prefill from the server, then the registration opens with it. */
  const registerRow = useMutation({
    mutationFn: (row: RecentCall) =>
      api.post<{ prefill: string }>(kindOf(row) === 'missed' ? `/call-tab/missed/${row.id}/prefill` : `/call-tab/recent/${row.id}/prefill`, {}),
    onSuccess: (res) => {
      seedRegistrationDraft('job-seeker', session?.staff.id, { prefillRef: res.prefill });
      navigate(to('CA08-Register'));
    },
    onError: fail,
  });
  const callRow = (row: RecentCall) => {
    if (notReady) {
      toast.error(t('call.dial.notReady'));
      return;
    }
    if (row.subjectType && row.subjectId) {
      placeKnown.mutate({ subjectType: row.subjectType, subjectId: row.subjectId }, { onSuccess: refreshSoon, onError: fail });
      return;
    }
    setUnknown(null);
    redial.mutate(row);
  };

  const startDial = (digits: string) => {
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
      <TopBar icon="callCenter" iconTone="navy" title={t('call.title')} subtitle={t(stacked ? 'call.sub.stacked' : 'call.sub')} />
      <div className="ct-grid">
        <div className="ct-left">
          {inCall ? <LiveCallPanel /> : <Dialler recent={allRows} busy={dial.isPending || placeKnown.isPending} onDial={startDial} onCallPerson={callPerson} />}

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
          <TodayLinks can={can} to={to} />
        </div>

        <CallLog
          rows={allRows}
          assigned={missedRows}
          assignedTotal={missedPages.data?.pages[0]?.total ?? missedRows.length}
          hasMoreMissed={Boolean(missedPages.hasNextPage)}
          loadingMore={missedPages.isFetchingNextPage}
          onMore={() => void missedPages.fetchNextPage()}
          onCall={callRow}
          onRegister={(row) => registerRow.mutate(row)}
          onAddOutcome={(row, who) => setOwed({ callId: row.id, who, code: row.subjectType === 'job_seeker' ? row.personCode : null })}
          canRegister={canRegister}
          busy={redial.isPending || placeKnown.isPending || registerRow.isPending}
        />
      </div>
      <Modal open={Boolean(owed)} onClose={() => setOwed(null)} title={owed?.who || t('call.recent.addOutcome')} width={640}>
        {owed && (
          <CallOutcomeForm
            callId={owed.callId}
            profileCode={owed.code}
            showLinks={false}
            onSaved={() => {
              setOwed(null);
              refreshSoon();
            }}
          />
        )}
      </Modal>
    </div>
  );
}

const MISSED_PAGE = 50;
interface MissedPage {
  rows: RecentCall[];
  total: number;
  hasMore: boolean;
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
