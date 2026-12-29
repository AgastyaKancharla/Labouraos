import { useContext, useEffect, useState, useRef } from 'react';
import { Link, useInRouterContext, useLocation } from 'react-router-dom';
import { useT } from '../i18n/I18nProvider';
import { useNow } from '../lib/useNow';
import type { MessageKey } from '../i18n/en';
import { screenPath } from '../portals';
import { PortalContext } from '../portals/PortalContext';
import { afterCallSecondsLeft, clockText, savedOutcomeLink, quickActions, type EndedCall, type QuickAction, type QuickActionKey } from './phone';
import { followCallResult, useCallResult, type NoAnswerResult } from './callResult';
import { outcomeGateStore, useOutcomeOwed } from './outcomeOwed';
import { usePhone } from './PhoneProvider';
import { useDismiss } from '../lib/useDismiss';

const LABELS: Record<QuickActionKey, MessageKey> = {
  jobSeeker: 'phone.qa.jobSeeker',
  business: 'phone.qa.business',
  vacancy: 'phone.qa.vacancy',
  partner: 'phone.qa.partner',
  find: 'phone.qa.find',
  note: 'phone.qa.note',
  book: 'phone.qa.book',
  back: 'phone.qa.back',
};

/** Under this width the buttons fold into one "+ Add" sheet (the phone bar becomes a full-width bar at the bottom). */
export const NARROW_DOCK_QUERY = '(max-width: 760px)';

/** True on a narrow window. Without `matchMedia` (tests) it says false. */
export function useNarrowDock(): boolean {
  const read = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(NARROW_DOCK_QUERY).matches;
  const [narrow, setNarrow] = useState(read);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const list = window.matchMedia(NARROW_DOCK_QUERY);
    const onChange = () => setNarrow(list.matches);
    onChange();
    list.addEventListener('change', onChange);
    return () => list.removeEventListener('change', onChange);
  }, []);
  return narrow;
}

/** What a portal link needs: the signed-in person's own portal (so only screens their role has), and the current page. Null outside a router or portal (the phone's own tests). */
function useRoleLinks() {
  const portal = useContext(PortalContext);
  const inRouter = useInRouterContext();
  return portal && inRouter ? portal : null;
}

/**
 * The in-call buttons (9 Dec 2026): + Job seeker, + Business, + Vacancy, + Partner, Find, Note / outcome, Book interview,
 * Back to call. Each is a plain link to the EXISTING screen of this person's own portal, so only the screens their role has
 * are offered. The call keeps running (the phone sits in the page frame) and a form's draft survives leaving it. Links carry
 * record codes and ids only, never any digits of a phone number. On a narrow window they fold into one "+ Add" sheet.
 * `variant` only changes the look: `bar` is the phone bar, `panel` the live panel of the Call tab.
 */
export function QuickActions({ variant }: { variant: 'bar' | 'panel' }) {
  const portal = useRoleLinks();
  const phone = usePhone();
  if (!portal || !phone?.callContext) return null;
  return <Strip variant={variant} />;
}

function Strip({ variant }: { variant: 'bar' | 'panel' }) {
  const t = useT();
  const portal = useContext(PortalContext)!;
  const ctx = usePhone()!.callContext!;
  const { pathname } = useLocation();
  const narrow = useNarrowDock();
  const [open, setOpen] = useState(false);
  const strip = useRef<HTMLDivElement>(null);
  useDismiss(open && narrow, () => setOpen(false), strip);
  const actions = quickActions({
    ctx,
    can: (id) => portal.screens.some((s) => s.id === id),
    screenPath: (id, params) => screenPath(portal, id, params),
    pathname,
  });
  if (actions.length === 0) return null;
  const link = (a: QuickAction) => (
    <Link key={a.key} to={a.href} className="btn bs lb-btn lb-qa__btn" data-action={a.key} onClick={() => setOpen(false)}>
      {t(LABELS[a.key])}
    </Link>
  );
  return (
    <div ref={strip} className={`lb-qa lb-qa--${variant}`} role="group" aria-label={t('phone.qa.label')} data-testid="quick-actions">
      {narrow ? (
        <>
          <button type="button" className="btn bg lb-btn lb-qa__add" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            {t('phone.qa.add')}
          </button>
          {open && (
            <div className="lb-qa__sheet" role="dialog" aria-label={t('phone.qa.label')} data-testid="quick-actions-sheet">
              {actions.map(link)}
              <button type="button" className="btn bs lb-btn lb-qa__btn" onClick={() => setOpen(false)}>
                {t('phone.close')}
              </button>
            </div>
          )}
        </>
      ) : (
        actions.map(link)
      )}
    </div>
  );
}

/** "Call ended · 1:42 · Save outcome": stays on the bar until the outcome is saved (or 10 minutes). */
export function EndedCallNotice({ ended, time, onDismiss }: { ended: EndedCall; time: string; onDismiss: () => void }) {
  const portal = useRoleLinks();
  return portal ? <EndedWithLinks ended={ended} time={time} onDismiss={onDismiss} /> : <EndedText ended={ended} time={time} onDismiss={onDismiss} link={null} />;
}

/** How long "No answer — logged" stays on the bar before it goes back to Phone ready. */
export const NO_ANSWER_SHOWN_MS = 6000;

function EndedWithLinks(props: { ended: EndedCall; time: string; onDismiss: () => void }) {
  const t = useT();
  const portal = useContext(PortalContext)!;
  const { ended, onDismiss } = props;
  // Owner, 28 Dec 2026: on the call agent console, a call we placed is first checked with the calling system.
  const callId = portal.key === 'call-agent' && ended.direction === 'outbound' ? ended.callRecordId : null;
  useEffect(() => {
    if (callId) followCallResult(callId);
  }, [callId]);
  const result = useCallResult(callId);
  if (callId && result?.state === 'no_answer') return <NoAnswerLogged result={result} onDismiss={onDismiss} />;
  if (callId && result?.state !== 'answered') return <Waiting onDismiss={onDismiss} />;
  const target = savedOutcomeLink({
    ended,
    can: (id) => portal.screens.some((s) => s.id === id),
    screenPath: (id, params) => screenPath(portal, id, params),
  });
  const label = target ? t(target.kind === 'addDetails' ? 'phone.ended.addDetails' : 'phone.ended.save') : null;
  // The outcome box opens on the page the agent is on: no navigation.
  const open = callId && target?.kind === 'outcome' ? () => outcomeGateStore.openBox(callId) : null;
  return <EndedText {...props} link={target && label ? { href: target.href, label, open } : null} />;
}

function NoAnswerLogged({ result, onDismiss }: { result: NoAnswerResult; onDismiss: () => void }) {
  const t = useT();
  useEffect(() => {
    const timer = window.setTimeout(onDismiss, NO_ANSWER_SHOWN_MS);
    return () => window.clearTimeout(timer);
  }, [onDismiss]);
  const key = result.whatsapp === 'now' ? 'phone.noAnswerSent' : result.whatsapp === 'earlier' ? 'phone.noAnswerSentEarlier' : 'phone.noAnswer';
  return (
    <span className="lb-phone__ended" data-testid="call-ended">
      <span>{t(key)}</span>
    </span>
  );
}

function Waiting({ onDismiss }: { onDismiss: () => void }) {
  const t = useT();
  const owed = useOutcomeOwed();
  return (
    <span className="lb-phone__ended" data-testid="call-ended">
      <span>{t('phone.ended.waiting')}</span>
      {!owed && (
        <button type="button" className="btn bs lb-btn" onClick={onDismiss}>
          {t('phone.ended.dismiss')}
        </button>
      )}
    </span>
  );
}

function EndedText({ ended, time, onDismiss, link }: { ended: EndedCall; time: string; onDismiss: () => void; link: { href: string; label: string; open?: (() => void) | null } | null }) {
  const t = useT();
  const now = useNow(1000);
  const left = afterCallSecondsLeft(ended.endedAt, now.getTime());
  // Owner, 21 Dec 2026: no Dismiss while an outcome is owed (the outcome gate is on and the agent has not saved it).
  const owed = useOutcomeOwed();
  return (
    <span className="lb-phone__ended" data-testid="call-ended">
      <span>{t('phone.ended', { time })}</span>
      {left > 0 && (
        // Owner, 16 Dec 2026: the agent sees the After-call minute running down (1:00, 0:59, 0:58 ...).
        <span className="lb-phone__after" data-testid="after-call-countdown">
          {t('phone.afterCall', { time: clockText(left) })}
        </span>
      )}
      {link?.open && (
        <button type="button" className="btn bg lb-btn" data-action="save-outcome" onClick={link.open}>
          {link.label}
        </button>
      )}
      {link && !link.open && (
        <Link to={link.href} className="btn bg lb-btn" data-action="save-outcome">
          {link.label}
        </Link>
      )}
      {!owed && (
        <button type="button" className="btn bs lb-btn" onClick={onDismiss}>
          {t('phone.ended.dismiss')}
        </button>
      )}
    </span>
  );
}
