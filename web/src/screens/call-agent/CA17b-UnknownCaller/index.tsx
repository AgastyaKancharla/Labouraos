import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { Button } from '../../../components/Button';
import { EmptyState, ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { TopBar } from '../../../components/TopBar';
import { useToast } from '../../../components/Toast';
import { useT } from '../../../i18n/I18nProvider';
import { api } from '../../../lib/api/client';
import { isApiError } from '../../../lib/api/errors';
import { useNow } from '../../../lib/useNow';
import { usePhone } from '../../../phone/PhoneProvider';
import { useScreenPath } from '../../../portals/PortalContext';
import { useIncoming } from '../_lib/api';
import { stopwatch, whenShort } from '../_lib/format';
import { outcomeGateStore } from '../../../phone/outcomeOwed';
import { outcomeOwedBy } from '../_lib/useCallActions';

type CallBackResult =
  | { known: true; subjectType: 'job_seeker' | 'business' | 'referral'; subjectId: string }
  | { known: false; callRecordId?: string };

/**
 * Unknown caller — design CA17b-UnknownCaller. One tap starts the right registration (the registration screens receive
 * `?incomingCall=<task id>` and fill the number from the call on the server side).
 *
 * 17 Dec 2026 (owner): the card shows the caller's FULL number, and a missed call (nobody is on the line now) says so —
 * "Missed call from 98765 43210 · called 8:42 PM" — with a Call back button, instead of a ringing timer that kept running.
 */
export default function UnknownCaller() {
  const t = useT();
  const toast = useToast();
  const to = useScreenPath();
  const now = useNow(1000);
  const phone = usePhone();
  const qc = useQueryClient();
  const [params] = useSearchParams();
  const task = params.get('task');
  const card = useIncoming(task);
  const c = card.data;
  const from = (id: string) => `${to(id)}?incomingCall=${encodeURIComponent(task ?? '')}`;
  const onTheLine = Boolean(
    task && phone?.callContext?.callbackTaskId === task && (phone.state.kind === 'ringing' || phone.state.kind === 'live'),
  );
  const number = c?.phone ?? c?.maskedPhone ?? '';

  const fail = (e: unknown) => {
    toast.error(isApiError(e) ? e.message : t('ca.unk.callFailed'));
    // 21 Dec 2026: blocked because the last answered call has no outcome: open that call's outcome box.
    const owed = outcomeOwedBy(e);
    if (owed) outcomeGateStore.openBox(owed);
  };
  const placeKnown = useMutation({
    mutationFn: (v: { subjectType: string; subjectId: string }) =>
      api.post('/calls', { subjectType: v.subjectType, subjectId: v.subjectId, purpose: 'general' }),
  });
  const callBack = useMutation({
    mutationFn: (id: string) => api.post<CallBackResult>(`/call-tab/missed/${encodeURIComponent(id)}/call`, {}),
    onSuccess: (res) => {
      if (res.known) placeKnown.mutate({ subjectType: res.subjectType, subjectId: res.subjectId }, { onError: fail });
      void qc.invalidateQueries({ queryKey: ['call-tab', 'recent'] });
    },
    onError: fail,
  });
  const pressCallBack = () => {
    if (!task) return;
    if (phone && phone.state.kind !== 'ready') {
      toast.error(t('ca.unk.notReady'));
      return;
    }
    callBack.mutate(task);
  };

  return (
    <div className="lb-page lb-ca">
      <TopBar title={t('screen.CA17b-UnknownCaller')} titleHidden />
      {!task && <EmptyState emoji="📞" title={t('ca.in.none')} />}
      {card.error && <ErrorState error={card.error} onRetry={() => void card.refetch()} />}
      {task && !c && !card.error && <SkeletonCard height={200} />}
      {c && (
        <div className="card" style={{ maxWidth: 820, display: 'flex', flexDirection: 'column', gap: 14 }}>
          {onTheLine ? (
            <div className="ok lb-ca-ringing" role="status">
              ☎ {t('ca.unk.banner', { time: stopwatch((now.getTime() - new Date(c.ringingSince).getTime()) / 1000), phone: number })}
            </div>
          ) : (
            <div className="warn" role="status" data-testid="missed-call-banner">
              {t('ca.unk.missed', { phone: number, time: whenShort(c.ringingSince, now, t) })}
            </div>
          )}
          {!onTheLine && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <Button variant="success" loading={callBack.isPending || placeKnown.isPending} onClick={pressCallBack}>
                {t('ca.unk.callBack')}
              </Button>
              <span className="sub">{t('ca.unk.callBackHint')}</span>
            </div>
          )}
          <div className="warn">
            <strong>{t('ca.unk.new')}</strong> {t('ca.unk.ask')}
          </div>
          <div className="lb-ca-options">
            <Link className="qc" to={from('CA08-Register')}>{t('ca.unk.seeker')}</Link>
            <Link className="qc" to={from('CA13-BusinessLead')}>{t('ca.unk.business')}</Link>
            <Link className="qc" to={from('CA15-RegisterReferral')}>{t('ca.unk.partner')}</Link>
            <Link className="qc" to={to('CA16-Search')}>{t('ca.unk.search')}</Link>
          </div>
          <p className="sub">{t('ca.unk.note')}</p>
        </div>
      )}
    </div>
  );
}
