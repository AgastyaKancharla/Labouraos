import { useState } from 'react';
import { sentResultKey, sentResultVars } from '../../../components/SendLinkButtons';
import { CopyLinkButton } from '../_lib/CopyLinkButton';
import { JobSeekerPayLinks } from '../../shared/PayLinks/JobSeekerPayLinks';
import { BusinessPayLinks } from '../../shared/PayLinks/BusinessPayLinks';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../../components/Button';
import { useToast } from '../../../components/Toast';
import { SelectField, TextField } from '../../../components/fields/TextField';
import { useAuth } from '../../../auth/AuthProvider';
import { useT } from '../../../i18n/I18nProvider';
import type { MessageKey } from '../../../i18n/en';
import { isApiError } from '../../../lib/api/errors';
import { useScreenPath } from '../../../portals/PortalContext';
import { useNumberChoice } from '../../shared/NumberPicker';
import { useCallActions } from '../_lib/useCallActions';
import { seedRegistrationDraft, useCallById, useConversationAction, useRegistrationPrefill, useWhatsAppOverview, type Thread } from './api';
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
  const sendLink = useConversationAction<{ kind: string }, { sentBy: 'whatsapp' | 'sms' }>(c.id, 'send-link');
  const close = useConversationAction<{ outcome: string; note: string }>(c.id, 'outcome');
  const link = useConversationAction<{ code: string }>(c.id, 'link');
  const callNew = useCallById((id) => `/whatsapp/conversations/${encodeURIComponent(id)}/call`);
  const prefill = useRegistrationPrefill((id) => `/whatsapp/conversations/${encodeURIComponent(id)}/registration-prefill`);
  const registerPanel = useRegisterPanel();
  // Owner, 21 Dec 2026: a business or job seeker with several numbers is asked which one; the number marked for it is preselected.
  const personKind = c.person?.type === 'job_seeker' || c.person?.type === 'business' ? c.person.type : null;
  const callNumber = useNumberChoice(personKind ?? 'business', c.person?.id ?? '', 'call', personKind !== null);
  // The link goes to this chat's own number (the server checks it is on the record) and is noted in the chat.
  const sendLinkTo = (kind: string) =>
    sendLink.mutate(
      { kind },
      {
        onSuccess: (res) => (res.sentBy === null ? toast.error(t(sentResultKey('whatsapp', res), sentResultVars(res))) : toast.success(t(res.sentBy === 'sms' ? 'wa.sentBySms' : 'wa.sentOnWhatsApp'))),
        onError: fail,
      },
    );
  const fail = (e: unknown) => toast.error(isApiError(e) ? e.message : t('error.server'));
  const plainLink = (k: 'registration' | 'agreement' | 'referral_terms') => {
    const id = c.person?.id ?? '';
    const copy =
      k === 'registration' ? { path: '/consent/links/copy', body: { jobSeekerId: id, kind: 'registration' } }
      : k === 'agreement' ? { path: `/businesses/${encodeURIComponent(id)}/agreement-links/copy`, body: undefined }
      : { path: `/referrals/${encodeURIComponent(id)}/terms-links/copy`, body: undefined };
    return (
      <span style={{ display: 'inline-flex', gap: 6, alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <Button className="lb-ca-small" loading={sendLink.isPending} onClick={() => sendLinkTo(k)}>
          {t(`wa.sendLink.${k}` as MessageKey)}
        </Button>
        {c.person ? <CopyLinkButton quiet copyPath={copy.path} copyBody={copy.body} testId={`drawer-copy-${k}`} /> : null}
      </span>
    );
  };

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
                {c.person?.type === 'job_seeker' && (
                  <JobSeekerPayLinks jobSeekerId={c.person.id} chat={{ send: sendLinkTo, busy: sendLink.isPending }} fallback={c.links.registration ? plainLink('registration') : undefined} />
                )}
                {c.person?.type === 'business' && (
                  <BusinessPayLinks businessId={c.person.id} chat={{ send: sendLinkTo, busy: sendLink.isPending }} fallback={c.links.agreement ? plainLink('agreement') : undefined} />
                )}
                {c.links.referral_terms && plainLink('referral_terms')}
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
