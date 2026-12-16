import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import { api } from '../../../lib/api/client';
import type { PublicLanguage } from './api';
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
}: {
  summaryHtml: string | null;
  bodyHtml: string | null;
  version?: string | null;
  onRead?: () => void;
}) {
  const { t } = useI18n();
  return (
    <>
      {summaryHtml && (
        <div className="card lb-legal-short" data-testid="legal-in-short">
          {/* Rendered by the server from its own versioned template; no user text in it. */}
          <div dangerouslySetInnerHTML={{ __html: summaryHtml }} />
        </div>
      )}
      {bodyHtml &&
        (onRead ? (
          <ScrollTerms bodyHtml={bodyHtml} onRead={onRead} />
        ) : (
          <details className="card lb-pub-terms" data-testid="legal-full">
            <summary>{t('legal.readFull')}</summary>
            <div dangerouslySetInnerHTML={{ __html: bodyHtml }} />
          </details>
        ))}
      {version && <Muted>{t('legal.version', { version })}</Muted>}
    </>
  );
}

/**
 * The full terms, open, as part of the page (16 Dec, owner): no inner scrolling box any more, so the page
 * cannot scroll past the terms to locked ticks. The person scrolls the page through the whole text, and the
 * ticks unlock as soon as the end of the terms comes on screen.
 */
function ScrollTerms({ bodyHtml, onRead }: { bodyHtml: string; onRead: () => void }) {
  const { t } = useI18n();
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
        className="card lb-pub-terms lb-pub-terms--open"
        data-testid="legal-full"
        role="region"
        aria-label={t('legal.readFull')}
      >
        {/* Rendered by the server from its own versioned template; no user text in it. */}
        <div dangerouslySetInnerHTML={{ __html: bodyHtml }} />
        <div ref={end} data-testid="terms-end" aria-hidden="true" />
      </div>
    </>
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
      <LegalSummary summaryHtml={d.summaryHtml} bodyHtml={d.bodyHtml} version={d.version} onRead={() => setRead(true)} />
      {d.consentNotice && <ConsentNotice text={d.consentNotice} />}
      <strong>{t('legal.updated.ticks')}</strong>
      {d.consents.map((c) => (
        <Choice
          key={c.purpose}
          checked={Boolean(ticked[c.purpose])}
          onChange={(checked) => setTicked((prev) => ({ ...prev, [c.purpose]: checked }))}
          title={c.title}
          description={c.description}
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
  return (
    <p className="lb-pub-notice" data-testid="consent-notice">
      <strong>{text}</strong>
    </p>
  );
}
