import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { EmptyState } from '../../../components/ErrorState';
import { Modal } from '../../../components/Modal';
import { useToast } from '../../../components/Toast';
import { useAuth } from '../../../auth/AuthProvider';
import { useT } from '../../../i18n/I18nProvider';
import { api } from '../../../lib/api/client';
import { isApiError } from '../../../lib/api/errors';
import { formatDateTimeIST, istDateKey, formatTimeIST } from '../../../lib/format/date';
import { formatMobile } from '../../../lib/format/phone';
import { useNow } from '../../../lib/useNow';
import { usePhone } from '../../../phone/PhoneProvider';
import { useScreenPath } from '../../../portals/PortalContext';
import { OTHER_TRADE } from '../_registration/options';
import { CallBackDialog } from './CallBackDialog';
import { outcomeGateStore } from '../../../phone/outcomeOwed';
import { outcomeOwedBy } from '../_lib/useCallActions';
import { callbackLeadsApi, prepareCallbackResume, tenDigits, useCallbackLeads, useInvalidateCallbackLeads, workLine, type CallbackLead } from './api';

type DialResult = { known: true; subjectType: string; subjectId: string } | { known: false; callRecordId: string };

/**
 * "Call back later" on My follow-up calls (owner, 19 Dec 2026): the agent's own half-finished registrations with the
 * time to call each back, overdue ones first and marked. Call (through the calling system, like the Call tab's dial pad),
 * Resume (the registration form with what was typed), Reschedule, Drop. These are leads, never registrations.
 */
export function CallbackLeadsSection() {
  const t = useT();
  const toast = useToast();
  const navigate = useNavigate();
  const to = useScreenPath();
  const now = useNow(60_000);
  const phone = usePhone();
  const { session } = useAuth();
  const list = useCallbackLeads();
  const invalidate = useInvalidateCallbackLeads();
  const [rescheduling, setRescheduling] = useState<CallbackLead | null>(null);
  const [dropping, setDropping] = useState<CallbackLead | null>(null);

  const fail = (e: unknown, fallback: string) => {
    toast.error(isApiError(e) ? e.message : fallback);
    // 21 Dec 2026: blocked because the last answered call has no outcome: open that call's outcome box.
    const owed = outcomeOwedBy(e);
    if (owed) outcomeGateStore.openBox(owed);
  };

  /** The Call tab's dial: a number on a record is called through that record, any other as a new number. */
  const dial = useMutation({
    mutationFn: async (lead: CallbackLead) => {
      const res = await api.post<DialResult>('/call-tab/dial', { phone: tenDigits(lead.phone) });
      if (res.known) await api.post<{ callRecordId: string }>('/calls', { subjectType: res.subjectType, subjectId: res.subjectId, purpose: 'general' });
      return res;
    },
    onError: (e) => fail(e, t('call.dial.failed')),
  });
  const reschedule = useMutation({
    mutationFn: (v: { id: string; callBackAt: string; note: string | null }) => callbackLeadsApi.update(v.id, { callBackAt: v.callBackAt, note: v.note }),
    onSuccess: () => {
      setRescheduling(null);
      toast.success(t('cb.rescheduled'));
      void invalidate();
    },
  });
  const drop = useMutation({
    mutationFn: (id: string) => callbackLeadsApi.drop(id),
    onSuccess: () => {
      setDropping(null);
      toast.success(t('cb.dropped'));
      void invalidate();
    },
    onError: (e) => fail(e, t('error.server')),
  });
  const done = useMutation({
    mutationFn: (lead: CallbackLead) => callbackLeadsApi.done(lead.id, lead.registered?.id ?? null),
    onSuccess: () => {
      toast.success(t('cb.done'));
      void invalidate();
    },
    onError: (e) => fail(e, t('error.server')),
  });

  const call = (lead: CallbackLead) => {
    if (phone?.state.kind !== 'ready') {
      toast.error(t('call.dial.notReady'));
      return;
    }
    dial.mutate(lead);
  };
  const resume = (lead: CallbackLead) => {
    prepareCallbackResume(lead, session?.staff.id);
    navigate(to('CA08-Register'));
  };
  const nameOf = (lead: CallbackLead) => lead.name || t('cb.dialog.noName');
  const whenText = (iso: string) => (istDateKey(iso) === istDateKey(now) ? `${t('ca.today')} ${formatTimeIST(iso)}` : formatDateTimeIST(iso));

  const leads = list.data?.leads ?? [];
  return (
    <section className="card" style={{ padding: 0 }} aria-labelledby="cb-list-title">
      <div style={{ padding: '14px 16px 6px' }}>
        <h2 id="cb-list-title" className="h2" style={{ margin: 0 }}>
          {t('cb.list.title')}
          {leads.length > 0 ? ` (${leads.length})` : ''}
        </h2>
        <p className="sub" style={{ margin: '4px 0 0' }}>{t('cb.list.sub')}</p>
      </div>
      {list.error && (
        <p className="sub" role="alert" style={{ padding: '0 16px 14px' }}>
          {t('cb.list.failed')}{' '}
          <button type="button" className="reg-link-btn" onClick={() => void list.refetch()}>
            {t('common.retry')}
          </button>
        </p>
      )}
      {list.data && leads.length === 0 && <EmptyState emoji="📞" title={t('cb.list.empty')} />}
      {leads.length > 0 && (
        <div className="scroll">
          <table className="tbl lb-ca-table">
            <caption className="sr-only">{t('cb.list.title')}</caption>
            <thead>
              <tr>
                <th scope="col">{t('cb.list.person')}</th>
                <th scope="col">{t('cb.list.work')}</th>
                <th scope="col">{t('cb.list.when')}</th>
                <th scope="col">{t('cb.list.note')}</th>
                <th scope="col"><span className="sr-only">{t('cb.list.call')}</span></th>
              </tr>
            </thead>
            <tbody>
              {leads.map((lead) => {
                const overdue = new Date(lead.callBackAt).getTime() <= now.getTime();
                return (
                  <tr key={lead.id} data-testid={`cb-row-${lead.id}`}>
                    <td>
                      <div className="nm">{nameOf(lead)}</div>
                      <div className="sub">{formatMobile(tenDigits(lead.phone))}</div>
                      {lead.registered && <span className="tag tg">{t('cb.list.registered', { code: lead.registered.code })}</span>}
                    </td>
                    <td>{workLine(lead.data ?? {}, OTHER_TRADE) || '—'}</td>
                    <td>
                      <span className={`tag ${overdue ? 'tr' : 'tn'}`}>
                        {overdue ? `${t('cb.list.overdue')} · ` : ''}
                        {whenText(lead.callBackAt)}
                      </span>
                    </td>
                    <td>{lead.note || '—'}</td>
                    <td style={{ textAlign: 'right' }}>
                      <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                        <Button variant="primary" style={{ minHeight: 36, padding: '6px 14px' }} disabled={dial.isPending} onClick={() => call(lead)} aria-label={`${t('cb.list.call')} ${nameOf(lead)}`}>
                          {t('cb.list.call')}
                        </Button>
                        {lead.registered ? (
                          <Button style={{ minHeight: 36 }} disabled={done.isPending} onClick={() => done.mutate(lead)}>
                            {t('cb.list.markDone')}
                          </Button>
                        ) : (
                          <Button style={{ minHeight: 36 }} onClick={() => resume(lead)} aria-label={`${t('cb.list.resume')} ${nameOf(lead)}`}>
                            {t('cb.list.resume')}
                          </Button>
                        )}
                        <Button style={{ minHeight: 36 }} onClick={() => { reschedule.reset(); setRescheduling(lead); }} aria-label={`${t('cb.list.reschedule')} ${nameOf(lead)}`}>
                          {t('cb.list.reschedule')}
                        </Button>
                        <Button style={{ minHeight: 36 }} onClick={() => setDropping(lead)} aria-label={`${t('cb.list.drop')} ${nameOf(lead)}`}>
                          {t('cb.list.drop')}
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {rescheduling && (
        <CallBackDialog
          open
          title={t('cb.list.reschedule')}
          who={t('cb.dialog.who', { name: nameOf(rescheduling), number: formatMobile(tenDigits(rescheduling.phone)) })}
          initialNote={rescheduling.note ?? ''}
          saving={reschedule.isPending}
          error={reschedule.error ? (isApiError(reschedule.error) ? reschedule.error.message : t('error.server')) : null}
          onClose={() => setRescheduling(null)}
          onSave={(v) => reschedule.mutate({ id: rescheduling.id, ...v })}
        />
      )}
      <Modal
        open={Boolean(dropping)}
        onClose={() => setDropping(null)}
        dismissible={!drop.isPending}
        title={t('cb.drop.title')}
        footer={
          <>
            <Button onClick={() => setDropping(null)} disabled={drop.isPending}>
              {t('cb.dialog.cancel')}
            </Button>
            <Button variant="danger" loading={drop.isPending} onClick={() => dropping && drop.mutate(dropping.id)}>
              {t('cb.drop.confirm')}
            </Button>
          </>
        }
      >
        <p>{dropping ? t('cb.drop.body', { name: nameOf(dropping) }) : null}</p>
      </Modal>
    </section>
  );
}
