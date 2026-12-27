import { useState } from 'react';
import { sentResultKey, sentResultVars } from '../../../components/SendLinkButtons';
import { CopyLinkButton } from '../_lib/CopyLinkButton';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../../components/Button';
import { useToast } from '../../../components/Toast';
import { SelectField, TextField } from '../../../components/fields/TextField';
import { useAuth } from '../../../auth/AuthProvider';
import { useT } from '../../../i18n/I18nProvider';
import type { MessageKey } from '../../../i18n/en';
import { isApiError } from '../../../lib/api/errors';
import { useScreenPath } from '../../../portals/PortalContext';
import { api } from '../../../lib/api/client';
import { useNumberChoice } from '../../shared/NumberPicker';
import { useCallActions } from '../_lib/useCallActions';
import { seedRegistrationDraft, useCallById, useConversationAction, useRegistrationPrefill, useWhatsAppOverview, type LinkKind, type Thread } from './api';
import { recordToCall } from './helpers';
import { useRegisterPanel } from './RegisterPanel';

/**
 * The right-hand drawer of a chat (a full-screen sheet on a phone): today's quick actions, unchanged
 * (call, send a link, register, link a record, close with an outcome) and, for seniors, reassign.
 */
export function ActionsDrawer({ thread: c, senior, onClose }: { thread: Thread; senior: boolean; onClose: () => void }) {
  const t = useT();
  const toast = useToast();
  const to = useScreenPath();
  const navigate = useNavigate();
  const { session } = useAuth();
  const { call, placing } = useCallActions();
  const [outcome, setOutcome] = useState('');
  const [note, setNote] = useState('');
  const [code, setCode] = useState('');
  const sendLink = useConversationAction<{ kind: LinkKind }, { sentBy: 'whatsapp' | 'sms' }>(c.id, 'send-link');
  const close = useConversationAction<{ outcome: string; note: string }>(c.id, 'outcome');
  const link = useConversationAction<{ code: string }>(c.id, 'link');
  const callNew = useCallById((id) => `/whatsapp/conversations/${encodeURIComponent(id)}/call`);
  const prefill = useRegistrationPrefill((id) => `/whatsapp/conversations/${encodeURIComponent(id)}/registration-prefill`);
  const registerPanel = useRegisterPanel();
  // Owner, 21 Dec 2026: a business or job seeker with several numbers is asked which one; the number marked for it is preselected.
  const personKind = c.person?.type === 'job_seeker' || c.person?.type === 'business' ? c.person.type : null;
  const callNumber = useNumberChoice(personKind ?? 'business', c.person?.id ?? '', 'call', personKind !== null);
  const waNumber = useNumberChoice(personKind ?? 'business', c.person?.id ?? '', 'whatsapp', personKind !== null);
  // registration / agreement go to a picked extra number through the one-time "send to another number" route.
  const sendLinkTo = (k: LinkKind) => {
    const onOk = (res: { sentBy: 'whatsapp' | 'sms' | null }) =>
      res.sentBy === null ? toast.error(t(sentResultKey('whatsapp', res), sentResultVars(res))) : toast.success(t(res.sentBy === 'sms' ? 'wa.sentBySms' : 'wa.sentOnWhatsApp'));
    const purpose = k === 'registration' && personKind === 'job_seeker' ? 'registration' : k === 'agreement' && personKind === 'business' ? 'agreement' : null;
    if (waNumber.extraNumberId && purpose && c.person) {
      const base = personKind === 'business' ? 'businesses' : 'job-seekers';
      void api
        .post<{ sentBy: 'whatsapp' | 'sms' | null }>(`/${base}/${encodeURIComponent(c.person.id)}/send-to-other-number`, { purpose, extraNumberId: waNumber.extraNumberId, channel: 'whatsapp' })
        .then(onOk, fail);
      return;
    }
    sendLink.mutate({ kind: k }, { onSuccess: onOk, onError: fail });
  };
  const fail = (e: unknown) => toast.error(isApiError(e) ? e.message : t('error.server'));

  // Job seeker and business open beside the chat (21 Dec 2026); the referral partner keeps its own page.
  const registerPartner = () => {
    prefill.mutate(c.id, {
      onSuccess: (p) => {
        // The number stays on the server: the form gets the name, "heard from" and a prefill reference only.
        seedRegistrationDraft('referral', session?.staff.id, { name: p.name, heardFrom: p.heardFrom, prefillRef: p.prefillRef });
        toast.success(t('wa.registerNote', { phone: p.maskedPhone }));
        navigate(to('CA15-RegisterReferral'));
      },
      onError: fail,
    });
  };

  return (
    <aside className="wa-drawer" role="dialog" aria-label={t('wa.actions')} onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
      <div className="wa-drawer-head">
        <strong>{t('wa.actions.title')}</strong>
        <button type="button" className="wa-icon-btn" aria-label={t('wa.actions.close')} onClick={onClose}>✕</button>
      </div>
      <div className="wa-drawer-body">
        {senior && c.status === 'open' && <Reassign conversationId={c.id} current={c.assignedTo?.id ?? null} />}

        {c.canAct && (
          <>
            <div className="wa-section">
              <div className="lbl">{t('wa.quick')}</div>
              {!senior && callNumber.picker}
              {(c.links.registration || c.links.agreement) && waNumber.picker}
              <div className="lb-ca-actions">
                {senior ? null : c.person ? (
                  <Button className="lb-ca-small" disabled={placing} onClick={() => call({ subjectType: c.person!.type, subjectId: c.person!.id, purpose: 'general', ...(callNumber.extraNumberId ? { extraNumberId: callNumber.extraNumberId } : {}) })}>
                    📞 {t('wa.callNow')}
                  </Button>
                ) : (
                  <Button
                    className="lb-ca-small"
                    loading={callNew.isPending}
                    onClick={() =>
                      callNew.mutate(c.id, {
                        onSuccess: () => toast.success(t('wa.calling')),
                        onError: (e) => {
                          const record = recordToCall(e);
                          if (record) call({ ...record, purpose: 'general' });
                          else fail(e);
                        },
                      })
                    }
                  >
                    📞 {t('wa.callNow')}
                  </Button>
                )}
                {(['registration', 'agreement', 'referral_terms'] as const).filter((k) => c.links[k]).map((k) => (
                  <span key={k} style={{ display: 'inline-flex', gap: 6, alignItems: 'flex-start', flexWrap: 'wrap' }}>
                    <Button
                      className="lb-ca-small"
                      loading={sendLink.isPending}
                      onClick={() => sendLinkTo(k)}
                    >
                      {t(`wa.sendLink.${k}` as MessageKey)}
                    </Button>
                    {/* 23 Dec 2026: Meta caps the template messages: copy the same link and paste it in this chat (nothing is sent). */}
                    {c.person ? (
                      k === 'registration' ? <CopyLinkButton quiet jobSeekerId={c.person.id} kind="registration" testId="drawer-copy-registration" />
                      : k === 'agreement' ? <CopyLinkButton quiet businessId={c.person.id} testId="drawer-copy-agreement" />
                      : <CopyLinkButton quiet copyPath={`/referrals/${encodeURIComponent(c.person.id)}/terms-links/copy`} testId="drawer-copy-referral_terms" />
                    ) : null}
                  </span>
                ))}
              </div>
              {!c.person && (
                <>
                  <div className="lb-ca-actions" style={{ marginTop: 8 }}>
                    <span className="sub">{t('wa.register')}</span>
                    <Button className="lb-ca-small" onClick={() => { registerPanel.open('job'); onClose(); }}>{t('wa.register.seeker')}</Button>
                    <Button className="lb-ca-small" onClick={() => { registerPanel.open('business'); onClose(); }}>{t('wa.register.business')}</Button>
                    <Button className="lb-ca-small" onClick={registerPartner}>{t('wa.register.partner')}</Button>
                  </div>
                  <form
                    className="wa-inline"
                    onSubmit={(e) => {
                      e.preventDefault();
                      link.mutate({ code }, { onSuccess: () => { toast.success(t('wa.linked', { code: code.toUpperCase() })); setCode(''); }, onError: fail });
                    }}
                  >
                    <TextField label={t('wa.linkRecordLabel')} value={code} onChange={setCode} maxLength={20} />
                    <Button type="submit" className="lb-ca-small" disabled={code.trim().length < 4} loading={link.isPending}>{t('wa.link')}</Button>
                  </form>
                </>
              )}
            </div>

            <form
              className="wa-section wa-inline"
              onSubmit={(e) => {
                e.preventDefault();
                close.mutate({ outcome, note }, { onSuccess: () => { toast.success(t('wa.closedToast')); setOutcome(''); setNote(''); }, onError: fail });
              }}
            >
              <SelectField label={t('wa.outcome')} value={outcome} onChange={(v) => setOutcome(v)} options={c.outcomes.map((o) => ({ value: o, label: t(`wa.outcome.${o}` as MessageKey) }))} />
              <TextField label={t('wa.outcomeNote')} value={note} onChange={setNote} maxLength={500} />
              <Button type="submit" disabled={!outcome} loading={close.isPending}>{t('wa.close')}</Button>
            </form>
          </>
        )}
      </div>
    </aside>
  );
}

/** Seniors hand a chat to one of their call agents (on shift first). The server checks the agent is in their tree. */
function Reassign({ conversationId, current }: { conversationId: string; current: string | null }) {
  const t = useT();
  const toast = useToast();
  const overview = useWhatsAppOverview(true);
  const assign = useConversationAction<{ staffId: string }, { assigned: boolean; staffCode: string }>(conversationId, 'assign');
  const [staffId, setStaffId] = useState('');
  const agents = [...(overview.data?.agents ?? [])]
    .filter((a) => a.id !== current)
    .sort((a, b) => Number(b.onShift) - Number(a.onShift) || a.open - b.open || a.name.localeCompare(b.name));
  // B6 (5 Dec): with one call agent in the team who already has the chat, say so (not "no call agents").
  const holder = overview.data?.agents.find((a) => a.id === current);
  if (overview.data && agents.length === 0) {
    return <p className="sub wa-section">{holder ? t('wa.onlyAgentHasIt', { name: holder.name }) : t('wa.noAgents')}</p>;
  }
  return (
    <form
      className="wa-section wa-inline"
      onSubmit={(e) => {
        e.preventDefault();
        const agent = agents.find((a) => a.id === staffId);
        assign.mutate(
          { staffId },
          {
            onSuccess: () => {
              toast.success(t('wa.reassigned', { name: agent?.name ?? '' }));
              setStaffId('');
            },
            onError: (err) => toast.error(isApiError(err) ? err.message : t('error.server')),
          },
        );
      }}
    >
      <SelectField
        label={t('wa.reassignLabel')}
        value={staffId}
        onChange={(v) => setStaffId(v)}
        options={agents.map((a) => ({
          value: a.id,
          label: t('wa.agentOption', { name: a.name, code: a.code, state: t(a.onShift ? 'wa.onShift' : 'wa.offShift'), open: a.open }),
        }))}
      />
      <Button type="submit" className="lb-ca-small" disabled={!staffId} loading={assign.isPending}>{t('wa.reassign')}</Button>
    </form>
  );
}
