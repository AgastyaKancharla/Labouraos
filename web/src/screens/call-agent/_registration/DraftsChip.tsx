import { useEffect, useMemo, useState, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../../auth/AuthProvider';
import { Button } from '../../../components/Button';
import { Modal } from '../../../components/Modal';
import { useT } from '../../../i18n/I18nProvider';
import type { MessageKey } from '../../../i18n/en';
import { isApiError } from '../../../lib/api/errors';
import { usePortal, useScreenPath } from '../../../portals/PortalContext';
import { DRAFTS_EVENT, listRecords, SCREEN_OF, type DraftKind, type DraftRecord } from './draftStore';
import { discardEverywhere, draftsKey, mergeDrafts, prepareResume, useConsoleDrafts, useServerDraftList } from './serverDraft';
import { moveOldDrafts } from './useDraft';
import './drafts.css';
import { useDismiss } from '../../../lib/useDismiss';

const KIND: Record<DraftKind, { icon: string; label: MessageKey }> = {
  job_seeker: { icon: '👤', label: 'reg.drafts.kind.job_seeker' },
  business: { icon: '🏪', label: 'reg.drafts.kind.business' },
  vacancy: { icon: '📋', label: 'reg.drafts.kind.vacancy' },
  referral: { icon: '🤝', label: 'reg.drafts.kind.referral' },
};

function ago(iso: string, now: number): string {
  const minutes = Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ago`;
  const days = Math.floor(minutes / (24 * 60));
  return days === 1 ? '1 day ago' : `${days} days ago`;
}

/**
 * "Drafts (N)": every unfinished form, on Home and on each registration form (owner, 28 Dec 2026, in place of the list
 * of banners). `current` is the draft open on this screen, which is not listed. Nothing shows when there are none.
 */
export function DraftsChip({ current }: { current?: string }) {
  const t = useT();
  const to = useScreenPath();
  const portal = usePortal();
  const navigate = useNavigate();
  const location = useLocation();
  const { session } = useAuth();
  const staffId = session?.staff.id;
  const inConsole = useConsoleDrafts();
  const server = useServerDraftList();
  const queryClient = useQueryClient();
  const [tick, setTick] = useState(0);
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState<DraftRecord | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const chip = useRef<HTMLDivElement>(null);
  useDismiss(open, () => setOpen(false), chip);

  useEffect(() => {
    const refresh = () => setTick((n) => n + 1);
    window.addEventListener(DRAFTS_EVENT, refresh);
    window.addEventListener('storage', refresh);
    moveOldDrafts(staffId);
    refresh();
    return () => {
      window.removeEventListener(DRAFTS_EVENT, refresh);
      window.removeEventListener('storage', refresh);
    };
  }, [staffId]);

  // eslint-disable-next-line react-hooks/exhaustive-deps -- tick: the browser's drafts changed
  const local = useMemo(() => listRecords(staffId), [staffId, tick]);
  const rows = mergeDrafts(local, server).filter((d) => d.id !== current && portal.screens.some((s) => s.id === SCREEN_OF[d.kind]));
  if (rows.length === 0 && !asking) return null;

  const title = (d: DraftRecord) => {
    if (d.name) return d.name;
    const digits = (d.mobile ?? '').replace(/\D/g, '');
    return digits.length >= 4 ? t('reg.drafts.mobileEnds', { last: digits.slice(-4) }) : t('reg.drafts.noName');
  };

  return (
    <div className="lb-drafts-chip" ref={chip}>
      <button type="button" className="lb-drafts-chip__button" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span aria-hidden="true">📝</span> {t('reg.drafts.chip', { count: rows.length })}
      </button>
      {open && (
        <ul className="lb-drafts-chip__panel" aria-label={t('reg.drafts.region')}>
          {rows.map((d) => (
            <li key={d.id}>
              <span aria-hidden="true">{KIND[d.kind].icon}</span>
              <span className="lb-drafts-chip__text">
                <b>{title(d)}</b>
                <span className="sub">
                  {[t(KIND[d.kind].label), d.section, ago(d.updatedAt, Date.now())].filter(Boolean).join(' · ')}
                </span>
              </span>
              <Button
                variant="primary"
                onClick={() => {
                  prepareResume(d, staffId);
                  setOpen(false);
                  navigate(to(SCREEN_OF[d.kind]), { state: { resume: `${d.id}:${Date.now()}` }, replace: location.pathname === to(SCREEN_OF[d.kind]) });
                }}
              >
                {t('reg.drafts.resume')}
              </Button>
              <Button onClick={() => setAsking(d)}>{t('reg.drafts.discard')}</Button>
            </li>
          ))}
        </ul>
      )}
      <Modal
        open={Boolean(asking)}
        onClose={() => setAsking(null)}
        title={t('reg.drafts.discardTitle')}
        footer={
          <>
            <Button onClick={() => setAsking(null)}>{t('common.cancel')}</Button>
            <Button
              variant="danger"
              onClick={async () => {
                if (!asking) return;
                setProblem(null);
                try {
                  await discardEverywhere(asking, staffId, inConsole);
                  await queryClient.invalidateQueries({ queryKey: draftsKey });
                  setAsking(null);
                } catch (e) {
                  setProblem(isApiError(e) ? e.message : t('error.server'));
                }
              }}
            >
              {t('reg.drafts.discardYes')}
            </Button>
          </>
        }
      >
        <p>{t('reg.drafts.discardBody', { name: asking ? title(asking) : '' })}</p>
        {problem && (
          <p className="vno" role="alert">
            {problem}
          </p>
        )}
      </Modal>
    </div>
  );
}
