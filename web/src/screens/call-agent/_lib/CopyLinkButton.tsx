import { useState } from 'react';
import { Button } from '../../../components/Button';
import { useT } from '../../../i18n/I18nProvider';
import { api } from '../../../lib/api/client';

/**
 * "Copy link" beside a send button: the server makes the link for this record only, audits it and sends nothing, so the
 * agent can pass it on another way when WhatsApp stops a send (owner, 28 Dec 2026). `copyPath` is the copy route that
 * sits next to the send route, `copyBody` its body.
 */
type Props = { testId?: string; /** In a narrow list row: show the link text only when the clipboard refused it. */ quiet?: boolean; copyPath: string; copyBody?: Record<string, unknown>; disabled?: boolean };

export function CopyLinkButton({ testId, quiet, copyPath, copyBody, disabled }: Props) {
  const t = useT();
  const [state, setState] = useState<'idle' | 'busy' | 'copied' | 'failed'>('idle');
  const [shown, setShown] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [clipboardRefused, setClipboardRefused] = useState(false);
  const copy = async () => {
    setState('busy');
    setMessage(null);
    try {
      const res = await api.post<{ text: string }>(copyPath, copyBody ?? {});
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
      <Button size="compact" disabled={state === 'busy' || disabled === true} onClick={() => void copy()} data-testid={testId}>
        {state === 'copied' ? t('reg.copyLink.copied') : t('reg.copyLink')}
      </Button>
      {state === 'failed' && <p className="muted" role="alert">{message ?? t('reg.copyLink.failed')}</p>}
      {state === 'copied' && !quiet && <p className="muted">{t('reg.copyLink.hint')}</p>}
      {shown && state === 'copied' && (!quiet || clipboardRefused) && <code className="wa-share-url">{shown}</code>}
    </div>
  );
}
