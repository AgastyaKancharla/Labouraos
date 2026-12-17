import { useCallback, useEffect, useRef } from 'react';
import { useT } from '../../../i18n/I18nProvider';
import { useServerFeatures } from '../../../lib/api/serverFeatures';
import { PageTitle, Muted, Warn, tabMemory } from './ui';

/**
 * NO_CODE_PROOF (13 Dec 2026): the page gate that takes the place of the code box on a link page.
 *
 * The browser sends its page pass in the header `x-page-pass` on every page request. The link's
 * status answer carries `pageGate`:
 *   open               show the page;
 *   send_hi            Laboura has no WhatsApp "Hi" from this number yet: show "Send Hi on WhatsApp"
 *                      and ask again every 5 seconds;
 *   too_many_browsers  the link was opened on too many phones: ask them to ask the agent to resend;
 *   not_used           the setting is off for this link: the page is exactly as before (code box).
 * `pass` appears only when a new one was just issued; the page keeps it for this tab and sends it back.
 * Answers without `pageGate` (an older server) are the old behaviour too.
 */
export type PageGateState = 'open' | 'send_hi' | 'too_many_browsers' | 'not_used';

export interface PageGate {
  state: PageGateState;
  pass?: string;
  /** Laboura's WhatsApp number (digits, with 91) for the "Send Hi" button, when the server sends it. */
  whatsappNumber?: string;
}

/** Ask again this often while waiting for the Hi. */
export const PAGE_GATE_POLL_MS = 5000;
/** Sent where a step call still wants a request id: with a page pass there is no code request. */
export const PAGE_PASS_REQUEST_ID = 'page-pass';
/** The text the "Send Hi" button puts in the WhatsApp message box. */
export const SEND_HI_TEXT = 'Hi';

const passKey = (token: string) => `laboura_page_pass:${token}`;
const openKey = (token: string) => `laboura_page_open:${token}`;

/**
 * Owner, 18 Dec 2026 ("this link was already opened on other phones" on a link he had not opened): the pass is kept for
 * the whole browser, not one tab, so tapping the link again (a new tab each time) reuses it instead of using up a place.
 */
const browserMemory = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(key) ?? tabMemory.get(key);
    } catch {
      return tabMemory.get(key);
    }
  },
  set(key: string, value: string) {
    tabMemory.set(key, value);
    try {
      localStorage.setItem(key, value);
    } catch {
      // private mode: this tab still has it
    }
  },
  remove(key: string) {
    tabMemory.remove(key);
    try {
      localStorage.removeItem(key);
    } catch {
      // nothing kept
    }
  },
};

export const pagePass = {
  get: (token: string): string | null => browserMemory.get(passKey(token)),
  set: (token: string, pass: string) => browserMemory.set(passKey(token), pass),
  /** True once the server said this link's page is open for this browser. */
  isOpen: (token: string): boolean => tabMemory.get(openKey(token)) === '1',
  setOpen: (token: string, open: boolean) => (open ? tabMemory.set(openKey(token), '1') : tabMemory.remove(openKey(token))),
  clear: (token: string) => {
    browserMemory.remove(passKey(token));
    tabMemory.remove(openKey(token));
  },
};

/** The header every page request carries (empty before the first pass is issued). */
export function pagePassHeaders(token: string): Record<string, string> {
  const pass = pagePass.get(token);
  return pass ? { 'x-page-pass': pass } : {};
}

/** Reads `pageGate` from a status answer: keeps a newly issued pass, and remembers whether the page is open. */
export function notePageGate<T extends { pageGate?: PageGate }>(token: string, data: T): T {
  const gate = data?.pageGate;
  if (!gate) return data;
  if (gate.pass) pagePass.set(token, gate.pass);
  pagePass.setOpen(token, gate.state === 'open');
  return data;
}

/** True when the page is held back (send Hi, or too many browsers): nothing personal may show. */
export function isGateClosed(data: { pageGate?: PageGate } | null | undefined): boolean {
  const state = data?.pageGate?.state;
  return state === 'send_hi' || state === 'too_many_browsers';
}

/** For a query's refetchInterval: ask again every 5 seconds while the page waits for the Hi. */
export function gatePollInterval(data: { pageGate?: PageGate } | null | undefined): number | false {
  return data?.pageGate?.state === 'send_hi' ? PAGE_GATE_POLL_MS : false;
}

export function whatsappHiHref(number: string | undefined): string | null {
  const digits = (number ?? '').replace(/\D/g, '');
  if (!digits) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(SEND_HI_TEXT)}`;
}

/**
 * What a closed gate shows: nothing about the person, only what to do.
 * `onCheck` asks the server again at once (the page also asks by itself every 5 seconds).
 */
export function PageGateWall({
  gate,
  maskedPhone,
  onCheck,
  checking,
}: {
  gate: PageGate;
  maskedPhone?: string;
  onCheck?: () => void;
  checking?: boolean;
}) {
  const t = useT();
  const hi = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    // A new wall puts the reader at the button.
    hi.current?.focus?.();
  }, [gate.state]);
  const check = useCallback(() => onCheck?.(), [onCheck]);
  const features = useServerFeatures();

  if (gate.state === 'too_many_browsers') {
    return (
      <>
        <PageTitle emoji="⚠️">{t('pub.gate.tooManyTitle')}</PageTitle>
        <Warn>{t('pub.gate.tooMany')}</Warn>
      </>
    );
  }
  // Laboura's number comes with the gate, else from /health; without it there is no link, only the words.
  const href = whatsappHiHref(gate.whatsappNumber ?? features.data?.whatsappNumber);
  return (
    <>
      <PageTitle emoji="💬">{t('pub.gate.title')}</PageTitle>
      <Muted>{maskedPhone ? t('pub.gate.intro', { phone: maskedPhone }) : t('pub.gate.introNoNumber')}</Muted>
      <ol className="lb-pub-muted lb-gate-steps">
        <li>{t('pub.gate.step1')}</li>
        <li>{t('pub.gate.step2')}</li>
        <li>{t('pub.gate.step3')}</li>
      </ol>
      {href ? (
        <a ref={hi} className="btn bp full" href={href} target="_blank" rel="noopener noreferrer">
          {t('pub.gate.button')}
        </a>
      ) : (
        <Warn>{t('pub.gate.noNumberButton')}</Warn>
      )}
      <p className="lb-pub-muted" role="status" aria-live="polite">
        {t('pub.gate.waiting')}
      </p>
      {onCheck && (
        <button type="button" className="btn bs full" disabled={checking} aria-busy={checking || undefined} onClick={check}>
          {t('pub.gate.checkNow')}
        </button>
      )}
      <Muted>{t('pub.gate.noWhatsApp')}</Muted>
    </>
  );
}
