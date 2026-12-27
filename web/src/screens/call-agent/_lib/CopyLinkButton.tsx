import { useState } from 'react';
import { Button } from '../../../components/Button';
import { useT } from '../../../i18n/I18nProvider';
import { api } from '../../../lib/api/client';

/**
 * "Copy link" for the links that are not a person's consent or payment link: a referral partner's terms, a vacancy
 * confirmation, an interview result. `copyPath` is the copy route beside the send route. Owner, 28 Dec 2026: a job
 * seeker's or business's consent and payment links are never copied (see screens/shared/PayLinks).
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
