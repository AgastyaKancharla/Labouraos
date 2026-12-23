import { useState } from 'react';
import { Button } from '../../../components/Button';
import { useT } from '../../../i18n/I18nProvider';
import { api } from '../../../lib/api/client';

/**
 * Owner, 22 Dec 2026: "Copy link" beside the send buttons. Meta caps template messages, so the agent asks the person to send
 * "Hi" on WhatsApp, copies the consent, payment or (for a business) agreement link here and pastes it into the chat. Makes a fresh link, sends nothing.
 * 23 Dec 2026: the same button beside EVERY send-link button: `copyPath` is the copy route that sits next to the send route
 * (POST <send route>/copy), `copyBody` its body (only the payment-only link needs one).
 */
type Props = { testId?: string; /** In a narrow list row: show the link text only when the clipboard refused it. */ quiet?: boolean } & (
  | { jobSeekerId: string; kind: 'registration' | 'payment' | 'first_payment' | 'balance' }
  | { businessId: string }
  | { copyPath: string; copyBody?: Record<string, unknown>; disabled?: boolean }
);

export function CopyLinkButton({ testId, quiet, ...of }: Props) {
  const t = useT();
  const [state, setState] = useState<'idle' | 'busy' | 'copied' | 'failed'>('idle');
  const [shown, setShown] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [clipboardRefused, setClipboardRefused] = useState(false);
  const copy = async () => {
    setState('busy');
    setMessage(null);
    try {
      const res = 'copyPath' in of
        ? await api.post<{ text: string }>(of.copyPath, of.copyBody ?? {})
        : 'businessId' in of
        ? await api.post<{ text: string }>(`/businesses/${encodeURIComponent(of.businessId)}/agreement-links/copy`, {})
        : of.kind === 'balance'
          ? await api.post<{ text: string }>('/two-part-fee/balance-link/copy', { jobSeekerId: of.jobSeekerId })
          : await api.post<{ text: string }>('/consent/links/copy', of);
      setShown(res.text);
      setClipboardRefused(false);
      try {
        await navigator.clipboard.writeText(res.text);
      } catch {
        // The clipboard can be refused; the text stays on screen to copy by hand.
        setClipboardRefused(true);
      }
      setState('copied');
    } catch (e) {
      if (shown) setState('copied');
      else {
        setMessage(e instanceof Error && e.message ? e.message : null);
        setState('failed');
      }
    }
  };
  return (
    <div>
      <Button size="compact" disabled={state === 'busy' || ('disabled' in of && of.disabled === true)} onClick={() => void copy()} data-testid={testId}>
        {state === 'copied' ? t('reg.copyLink.copied') : t('reg.copyLink')}
      </Button>
      {state === 'failed' && <p className="muted" role="alert">{message ?? t('reg.copyLink.failed')}</p>}
      {state === 'copied' && !quiet && <p className="muted">{t('reg.copyLink.hint')}</p>}
      {shown && state === 'copied' && (!quiet || clipboardRefused) && <code className="wa-share-url">{shown}</code>}
    </div>
  );
}
