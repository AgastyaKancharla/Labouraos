import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '../../../components/Button';
import { SkeletonCard } from '../../../components/Skeleton';
import { useAuth } from '../../../auth/AuthProvider';
import { useT } from '../../../i18n/I18nProvider';
import { isApiError } from '../../../lib/api/errors';
import { useScreenPath } from '../../../portals/PortalContext';
import { JobSeekerPayLinks } from '../../shared/PayLinks/JobSeekerPayLinks';
import { RegistrationHostProvider, type SavedRegistration } from '../_registration/RegistrationHost';
import { seedRegistrationDraft, useConversationAction, useRegistrationPrefill, useThread } from './api';

/* The two registration screens are only loaded when an agent opens the panel. */
const RegisterJobSeeker = lazy(() => import('../CA08-Register'));
const RegisterBusiness = lazy(() => import('../CA13-BusinessLead'));
const AddVacancy = lazy(() => import('../CA09-AddVacancy'));

export type RegisterKind = 'job' | 'business';
/** What the side panel holds: a registration form, or (22 Dec 2026) the chat's business's vacancy form / the job seeker's links. */
export type PanelKind = RegisterKind | 'vacancy' | 'links';
const PANEL_KINDS: readonly string[] = ['job', 'business', 'vacancy', 'links'];

/** URL param `reg=job|business`: the registration side panel next to the open chat (21 Dec 2026). */
export function useRegisterPanel() {
  const [params, setParams] = useSearchParams();
  const raw = params.get('reg');
  const reg: PanelKind | null = raw && PANEL_KINDS.includes(raw) ? (raw as PanelKind) : null;
  const change = (next: PanelKind | null) => {
    const p = new URLSearchParams(params);
    if (next) p.set('reg', next);
    else p.delete('reg');
    setParams(p, { replace: true });
  };
  return { reg, open: (kind: PanelKind) => change(kind), close: () => change(null) };
}

/** The side panel of a chat already linked to a record: "Add vacancy" of its business, or the job seeker's consent and payment links. */
export function LinkedPanel({ conversationId, kind, onClose }: { conversationId: string; kind: 'vacancy' | 'links'; onClose: () => void }) {
  const t = useT();
  const person = useThread(conversationId).data?.person ?? null;
  const title = t(kind === 'vacancy' ? 'wa.addVacancy' : 'wa.sendLinks');
  const fits = person?.type === (kind === 'vacancy' ? 'business' : 'job_seeker');
  if (!person || !fits) return null;
  return (
    <aside className="wa-reg-panel" role="complementary" aria-label={title}>
      <div className="wa-drawer-head">
        <strong>{title}</strong>
        <button type="button" className="wa-icon-btn" aria-label={t('wa.regPanel.close')} onClick={onClose}>✕</button>
      </div>
      <div className="wa-reg-body">
        {kind === 'vacancy' ? (
          <Suspense fallback={<SkeletonCard height={200} />}><AddVacancy businessCode={person.code} onClose={onClose} /></Suspense>
        ) : (
          <div className="wa-section"><JobSeekerPayLinks jobSeekerId={person.id} /></div>
        )}
      </div>
    </aside>
  );
}

/** The whole number the server shows staff ("98765 43210") as the 10 digits the form takes. */
export function digitsOfNumber(shown: string): string {
  const digits = shown.replace(/\D/g, '');
  return digits.length > 10 ? digits.slice(-10) : digits;
}

type Phase = { step: 'preparing' } | { step: 'form' } | { step: 'failed'; message: string } | { step: 'saved'; record: SavedRegistration; linkError: string | null };

/**
 * Register the person of an unlinked chat beside the chat. The form opens with the name, where they heard of Laboura
 * (WhatsApp) and their number from the chat; the number is proved by the chat or by OTP as set for the console. After the
 * save the new record is linked to this chat.
 */
export function RegisterPanel({ conversationId, kind, onClose }: { conversationId: string; kind: RegisterKind; onClose: () => void }) {
  const t = useT();
  const { session } = useAuth();
  const to = useScreenPath();
  const navigate = useNavigate();
  const prefill = useRegistrationPrefill((id) => `/whatsapp/conversations/${encodeURIComponent(id)}/registration-prefill`);
  const link = useConversationAction<{ code: string }>(conversationId, 'link');
  const [phase, setPhase] = useState<Phase>({ step: 'preparing' });
  const started = useRef(false);
  const [chatMobile, setChatMobile] = useState<string | undefined>();

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    prefill.mutate(conversationId, {
      onSuccess: (p) => {
        const mobile = digitsOfNumber(p.maskedPhone);
        if (/^\d{10}$/.test(mobile)) setChatMobile(mobile);
        const values: Record<string, unknown> =
          kind === 'business'
            ? { contactName: p.name, boardName: p.businessName ?? '', heardFrom: p.heardFrom, mobile, prefillRef: p.prefillRef }
            : { name: p.name, heardFrom: p.heardFrom, mobile, prefillRef: p.prefillRef };
        seedRegistrationDraft(kind === 'business' ? 'business' : 'job-seeker', session?.staff.id, values);
        setPhase({ step: 'form' });
      },
      onError: (e) => setPhase({ step: 'failed', message: isApiError(e) ? e.message : t('error.server') }),
    });
    // Runs once per opened panel (the parent keys it by chat and kind).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const linkRecord = (record: SavedRegistration) =>
    link.mutate(
      { code: record.code },
      {
        onSuccess: () => setPhase({ step: 'saved', record, linkError: null }),
        onError: (e) => setPhase({ step: 'saved', record, linkError: isApiError(e) ? e.message : t('error.server') }),
      },
    );

  const host = {
    embedded: true as const,
    chatMobile,
    onSaved: (record: SavedRegistration) => {
      setPhase({ step: 'saved', record, linkError: null });
      linkRecord(record);
    },
  };

  const title = t(kind === 'business' ? 'wa.regPanel.business' : 'wa.regPanel.job');
  const openPage = (record: SavedRegistration) =>
    navigate(record.kind === 'business' ? `${to('CA13b-BusinessSaved')}?id=${encodeURIComponent(record.id)}` : to('CA08c-InProgress', { id: record.id }));

  return (
    <aside className="wa-reg-panel" role="complementary" aria-label={title}>
      <div className="wa-drawer-head">
        <strong>{title}</strong>
        <button type="button" className="wa-icon-btn" aria-label={t('wa.regPanel.close')} onClick={onClose}>✕</button>
      </div>
      <div className="wa-reg-body">
        {phase.step === 'preparing' && <SkeletonCard height={200} />}
        {phase.step === 'failed' && (
          <div className="wa-section">
            <p role="alert">{phase.message}</p>
            <Button className="lb-ca-small" onClick={onClose}>{t('wa.regPanel.closeBtn')}</Button>
          </div>
        )}
        {phase.step === 'form' && (
          <RegistrationHostProvider value={host}>
            <Suspense fallback={<SkeletonCard height={200} />}>{kind === 'business' ? <RegisterBusiness /> : <RegisterJobSeeker />}</Suspense>
          </RegistrationHostProvider>
        )}
        {phase.step === 'saved' && (
          <div className="wa-section wa-reg-done" role="status">
            <strong>{link.isPending ? t('wa.regPanel.linking', { code: phase.record.code }) : phase.linkError ? t('wa.regPanel.savedNotLinked', { code: phase.record.code }) : t('wa.regPanel.saved', { code: phase.record.code })}</strong>
            {phase.linkError && (
              <>
                <p role="alert">{phase.linkError}</p>
                <Button className="lb-ca-small" loading={link.isPending} onClick={() => linkRecord(phase.record)}>{t('wa.regPanel.retryLink')}</Button>
              </>
            )}
            {/* Owner, 22 Dec 2026: right after registering, the consent and payment links to send or copy. */}
            {phase.record.kind === 'job_seeker' && <JobSeekerPayLinks jobSeekerId={phase.record.id} />}
            <div className="lb-ca-actions">
              <Button variant="primary" className="lb-ca-small" onClick={() => openPage(phase.record)}>{t('wa.regPanel.openPage')}</Button>
              <Button className="lb-ca-small" onClick={onClose}>{t('wa.regPanel.closeBtn')}</Button>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
