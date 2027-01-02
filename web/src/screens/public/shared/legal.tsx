import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import { api } from '../../../lib/api/client';
import type { PublicLanguage } from './api';
import { kannadaTermsLines, kannadaTickGist } from '../../../i18n/knLegal';
import { ActionError, Choice, Loading, Muted, PageTitle } from './ui';

/**
 * Legal documents v1.1 (Master Guide rev 176). Every legal text is rendered by
 * the server from its versioned content (GET /legal/documents/:key) in the
 * person's language: the "In short" box first, the full text under "Read the
 * full terms". The HTML comes from the server's own templates — no user text.
 */
export type LegalDocumentKey = 'job_seeker_terms' | 'business_agreement' | 'referral_terms';

export interface LegalTick {
  purpose: string;
  required: boolean;
  title: string;
  description: string;
  withdrawal: string | null;
}

export interface LegalDocument {
  key: LegalDocumentKey;
  version: string;
  language: PublicLanguage;
  title: string;
  summary: string[];
  summaryHtml: string;
  bodyHtml: string;
  hash: string;
  noticeVersion: string | null;
  /** Notice 1.3 (rev 211): the line shown above a job seeker's ticks ("Your 30 days start only after…"). */
  consentNotice?: string | null;
  consents: LegalTick[];
}

export interface LegalCompany {
  legalName: string;
  cin: string | null;
  registeredOffice: string | null;
  gstin: string | null;
  grievanceOfficer: { name: string | null; phone: string | null; email: string | null };
  grievanceContact: string;
}

/** Which version someone accepted, from the server (re-consent). */
export interface LegalStatusView {
  documentKey: LegalDocumentKey;
  currentVersion: string;
  acceptedVersion: string | null;
  needsReconsent: boolean;
}

const PUBLIC = { auth: false } as const;

export const legalApi = {
  document: (key: LegalDocumentKey, language: string) =>
    api.get<LegalDocument>(`/legal/documents/${key}`, { ...PUBLIC, query: { lang: language } }),
  company: (language: string) => api.get<LegalCompany>('/legal/company', { ...PUBLIC, query: { lang: language } }),
  /** "We've updated our terms" on the job seeker's or partner's link, with the code verified on opening it. */
  reconsent: (token: string, requestId: string, purposes: string[], language: string, textHash?: string) =>
    api.post<{ success: boolean; version: string }>('/consent/reconsent', { token, otpRequestId: requestId, purposes, language, textHash }, PUBLIC),
};

export function useLegalDocument(key: LegalDocumentKey, enabled = true) {
  const { language } = useI18n();
  return useQuery({
    queryKey: ['legal-document', key, language],
    queryFn: () => legalApi.document(key, language),
    enabled,
    staleTime: 10 * 60_000,
    retry: false,
  });
}

/** Switch terms_two_part: the "Your payment" (job seeker) or "Your plan" (business) box the server built for this link. */
export interface YourPaymentBoxData {
  title: string;
  lines: string[];
}

/**
 * The server's words for what THIS link takes (job seeker: ₹99, ₹499 or nothing yet; business: the plan). Shown only when the
 * server sends it (the switch is on); the same words are saved with the tick. Nothing is shown otherwise.
 */
export function YourPaymentBox({ box }: { box?: YourPaymentBoxData | null }) {
  if (!box) return null;
  return (
    <div className="card lb-legal-short" data-testid="your-payment-box">
      <strong>{box.title}</strong>
      <ul>
        {box.lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The "In short" box and the full terms.
 * 7 Dec (owner): where the page has boxes to tick, it passes `onRead`: the full terms then show open in a
 * page (not behind a tap) and `onRead` is called once the end of the terms has come on screen. The page keeps
 * its ticks locked until then, but the ticks sit after the terms, so by the time they are seen they are open.
 */
export function LegalSummary({
  summaryHtml,
  bodyHtml,
  version,
  onRead,
  documentKey,
  folded,
  showProgress,
}: {
  summaryHtml: string | null;
  bodyHtml: string | null;
  version?: string | null;
  onRead?: () => void;
  /** Which document: in Kannada a plain-Kannada summary of its key points is shown above the English. */
  documentKey?: LegalDocumentKey;
  /**
   * 18 Dec 2026 (owner: "make it very much easy"): "In short" and the full text both sit behind "Read the full
   * terms". With `onRead` the boxes still unlock only once the end of the full text has been on screen.
   */
  folded?: boolean;
  /** 30 Dec 2026, job seeker consent page: "You are 40% there" stays on screen while the terms scroll by. It unlocks nothing. */
  showProgress?: boolean;
}) {
  const { t } = useI18n();
  const inShort = summaryHtml && (
    <div className="card lb-legal-short" data-testid="legal-in-short">
      {/* Rendered by the server from its own versioned template; no user text in it. */}
      <div dangerouslySetInnerHTML={{ __html: summaryHtml }} />
    </div>
  );
  const full =
    bodyHtml &&
    (onRead ? (
      <ScrollTerms bodyHtml={bodyHtml} onRead={onRead} showProgress={showProgress} />
    ) : folded ? (
      <div className="lb-pub-terms" data-testid="legal-full">
        <div dangerouslySetInnerHTML={{ __html: bodyHtml }} />
      </div>
    ) : (
      <details className="card lb-pub-terms" data-testid="legal-full">
        <summary>{t('legal.readFull')}</summary>
        <div dangerouslySetInnerHTML={{ __html: bodyHtml }} />
      </details>
    ));
  return (
    <>
      {documentKey && <KannadaTermsSummary documentKey={documentKey} summaryHtml={summaryHtml} version={version} />}
      {folded ? (
        <details className="card lb-pub-terms lb-pub-terms--folded" data-testid="legal-folded">
          <summary>{t('legal.readFull')}</summary>
          {inShort}
          {full}
        </details>
      ) : (
        <>
          {inShort}
          {full}
        </>
      )}
      {version && <Muted>{t('legal.version', { version })}</Muted>}
    </>
  );
}

/**
 * Owner, 18 Dec 2026 ("Terms & conditions in Kannada"): there is no Kannada legal text, and none may be made up
 * here. When the reader chose Kannada, the key points (what they agree to, the fee, the refund rule, the guarantee)
 * are shown in plain Kannada, with the numbers read from the English "In short" lines, and a line saying the
 * English text is the official one. What is accepted and recorded is the English text and its hash, unchanged.
 */
export function KannadaTermsSummary({ documentKey, summaryHtml, version }: { documentKey: LegalDocumentKey; summaryHtml: string | null; version?: string | null }) {
  const { t, display } = useI18n();
  if (display !== 'kn') return null;
  const lines = kannadaTermsLines(documentKey, summaryHtml ? plainText(summaryHtml.replace(/<\/li>/g, '\n')) : '', version);
  return (
    <div className="card lb-kn-terms" lang="kn" data-testid="kannada-terms-summary">
      <strong>{t('legal.kn.title')}</strong>
      <ul>
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <p className="lb-kn-terms__official">{t('legal.kn.official')}</p>
    </div>
  );
}

/**
 * The full terms, open, as part of the page (16 Dec, owner): no inner scrolling box any more, so the page
 * cannot scroll past the terms to locked ticks. The person scrolls the page through the whole text, and the
 * ticks unlock as soon as the end of the terms comes on screen.
 */
function ScrollTerms({ bodyHtml, onRead, showProgress }: { bodyHtml: string; onRead: () => void; showProgress?: boolean }) {
  const { t } = useI18n();
  const terms = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const [read, setRead] = useState(false);
  const onReadRef = useRef(onRead);
  onReadRef.current = onRead;
  const markRead = useCallback(() => {
    setRead((was) => {
      if (!was) onReadRef.current();
      return true;
    });
  }, []);
  useEffect(() => {
    const el = end.current;
    if (!el || read) return;
    if (typeof IntersectionObserver !== 'undefined') {
      const watcher = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) markRead();
      });
      watcher.observe(el);
      return () => watcher.disconnect();
    }
    // No IntersectionObserver (very old browsers): check on every page scroll.
    const check = () => {
      if (el.getBoundingClientRect().top <= window.innerHeight) markRead();
    };
    check();
    window.addEventListener('scroll', check, { passive: true });
    return () => window.removeEventListener('scroll', check);
  }, [bodyHtml, read, markRead]);
  return (
    <>
      {!read && (
        <span className="sub" data-testid="terms-scroll-hint">
          {t('legal.scrollToTick')}
        </span>
      )}
      <div
        ref={terms}
        className="card lb-pub-terms lb-pub-terms--open"
        data-testid="legal-full"
        role="region"
        aria-label={t('legal.readFull')}
      >
        {/* Rendered by the server from its own versioned template; no user text in it. */}
        <div dangerouslySetInnerHTML={{ __html: bodyHtml }} />
        <div ref={end} data-testid="terms-end" aria-hidden="true" />
      </div>
      {showProgress && !read && <TermsProgress terms={terms} />}
    </>
  );
}

/**
 * How far down the terms the bottom of the screen is, in percent. Only a hint: the ticks are unlocked by ScrollTerms
 * alone, when the end of the terms comes on screen (then this goes away). There is no "jump to the end" button on
 * purpose: it would bring the end on screen, and so unlock the ticks, without the terms passing by.
 */
function TermsProgress({ terms }: { terms: RefObject<HTMLDivElement | null> }) {
  const { t, display } = useI18n();
  const [percent, setPercent] = useState(0);
  useEffect(() => {
    const measure = () => {
      const box = terms.current?.getBoundingClientRect();
      if (!box || box.height <= 0) return;
      const seen = Math.floor(((window.innerHeight - box.top) / box.height) * 100);
      setPercent(Math.min(99, Math.max(0, seen)));
    };
    measure();
    window.addEventListener('scroll', measure, { passive: true });
    window.addEventListener('resize', measure);
    return () => {
      window.removeEventListener('scroll', measure);
      window.removeEventListener('resize', measure);
    };
  }, [terms]);
  if (percent < 1) return null;
  return (
    <div className="lb-terms-progress" lang={display} data-testid="terms-progress">
      <span>{t('pub.short.progress', { percent })}</span>
      <span className="lb-terms-progress__bar" aria-hidden="true">
        <span style={{ width: `${percent}%` }} />
      </span>
    </div>
  );
}

/** The company and Grievance Officer line at the foot of every public page. */
export function LegalFooter() {
  const { t, language } = useI18n();
  const company = useQuery({
    queryKey: ['legal-company', language],
    queryFn: () => legalApi.company(language),
    staleTime: 30 * 60_000,
    retry: false,
  });
  if (!company.data) return null;
  const c = company.data;
  return (
    <footer className="lb-legal-footer" data-testid="legal-footer">
      <span>{t('legal.footer.grievance', { contact: c.grievanceContact })}</span>
      {c.cin && <span>{t('legal.footer.company', { name: c.legalName, cin: c.cin })}</span>}
    </footer>
  );
}

/**
 * The blocking "We've updated our terms" screen on a link: In short, Read
 * full, the itemised ticks (never pre-ticked) and Accept, sent with the code
 * verified when the link was opened.
 */
export function ReconsentForm({
  documentKey,
  acceptedVersion,
  onAccept,
}: {
  documentKey: LegalDocumentKey;
  acceptedVersion: string | null;
  /** The ticked purposes and the hash of the exact text shown (the server refuses a text that changed). */
  onAccept: (purposes: string[], textHash: string) => Promise<unknown>;
}) {
  const { t } = useI18n();
  const doc = useLegalDocument(documentKey);
  const [ticked, setTicked] = useState<Record<string, boolean>>({});
  const [read, setRead] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  if (doc.isLoading) return <Loading />;
  if (!doc.data) return <ActionError error={doc.error} />;
  const d = doc.data;
  const allRequired = d.consents.filter((c) => c.required).every((c) => ticked[c.purpose]);
  const accept = async () => {
    setBusy(true);
    setError(null);
    try {
      await onAccept(d.consents.filter((c) => ticked[c.purpose]).map((c) => c.purpose), d.hash);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <PageTitle emoji="📜">{t('legal.updated.title')}</PageTitle>
      <Muted>{acceptedVersion ? t('legal.updated.intro', { old: acceptedVersion, version: d.version }) : t('legal.updated.introNew', { version: d.version })}</Muted>
      <LegalSummary documentKey={documentKey} summaryHtml={d.summaryHtml} bodyHtml={d.bodyHtml} version={d.version} onRead={() => setRead(true)} />
      {d.consentNotice && <ConsentNotice text={d.consentNotice} />}
      <strong>{t('legal.updated.ticks')}</strong>
      {d.consents.map((c) => (
        <Choice
          key={c.purpose}
          checked={Boolean(ticked[c.purpose])}
          onChange={(checked) => setTicked((prev) => ({ ...prev, [c.purpose]: checked }))}
          title={c.title}
          description={<TickDescription documentKey={documentKey} purpose={c.purpose} text={c.description} />}
          disabled={!read}
        />
      ))}
      {!allRequired && <span className="sub">{t('legal.updated.needAll')}</span>}
      <ActionError error={error} />
      <button type="button" className="btn bp full" disabled={!allRequired || busy} aria-busy={busy || undefined} onClick={() => void accept()}>
        {t('legal.updated.accept')}
      </button>
    </>
  );
}

function plainText(html: string): string {
  return html
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/**
 * "Read this to them" for an agent (CA08, CA15): the document's "In short" as
 * plain lines, in English (rev 193). Null until it has loaded (the caller
 * keeps its older script meanwhile).
 */
export function useInShortScript(key: LegalDocumentKey): string | null {
  const doc = useQuery({
    queryKey: ['legal-document', key, 'en'],
    queryFn: () => legalApi.document(key, 'en'),
    staleTime: 10 * 60_000,
    retry: false,
  });
  if (!doc.data) return null;
  const d = doc.data;
  // Notice 1.3 (rev 211): the agent reads the "30 days start after the ID check" line too.
  const notice = d.consentNotice ? `\n\n${d.consentNotice}` : '';
  return `${d.summary.map((line) => `• ${plainText(line)}`).join('\n')}${notice}\n\n(${d.title} · v${d.version})`;
}

/** Notice 1.3 (rev 211): the line every job seeker consent page shows above the ticks, word for word. */
export function ConsentNotice({ text }: { text: string }) {
  const { t, display } = useI18n();
  return (
    <p className="lb-pub-notice" data-testid="consent-notice">
      {/* In Kannada: what it means first, then the official English line word for word. */}
      {display === 'kn' && (
        <span className="lb-kn-gist" lang="kn">
          {t('legal.kn.guaranteeStart')}
        </span>
      )}
      <strong>{text}</strong>
    </p>
  );
}

/**
 * A consent box's English description (the official words, from the server), with its meaning in plain Kannada
 * above it when the reader chose Kannada.
 */
export function TickDescription({ documentKey, purpose, text }: { documentKey: LegalDocumentKey; purpose: string; text: string }) {
  const { display } = useI18n();
  const gist = display === 'kn' ? kannadaTickGist(documentKey, purpose) : null;
  return (
    <>
      {gist && (
        <span className="lb-kn-gist" lang="kn" data-testid={`kn-tick-${purpose}`}>
          {gist}
        </span>
      )}
      {text}
    </>
  );
}
