import { useState } from 'react';
import { Button } from '../../../components/Button';
import { useT } from '../../../i18n/I18nProvider';
import { api } from '../../../lib/api/client';

/**
 * "Copy link" beside a send button: the server makes the link for this record only, audits it and sends nothing, so the
 * agent can pass it on another way when WhatsApp stops a send (owner, 28 Dec 2026). `copyPath` is the copy route that
 * sits next to the send route, `copyBody` its body.
 */
async function writeClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const box = document.createElement('textarea');
    box.value = text;
    box.setAttribute('readonly', '');
    box.style.position = 'fixed';
    box.style.opacity = '0';
    document.body.appendChild(box);
    box.select();
    try {
      return document.execCommand?.('copy') === true;
    } catch {
      return false;
    } finally {
      box.remove();
    }
  }
}

type Props = { testId?: string; /** In a narrow list row: show the link text only when the clipboard refused it. */ quiet?: boolean; copyPath: string; copyBody?: Record<string, unknown>; disabled?: boolean; /** Shorter words for a narrow card. */ text?: string };

export function CopyLinkButton({ testId, quiet, copyPath, copyBody, disabled, text: idleText }: Props) {
  const t = useT();
  const [state, setState] = useState<'idle' | 'busy' | 'copied' | 'failed'>('idle');
  const [shown, setShown] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [clipboardRefused, setClipboardRefused] = useState(false);
  const copy = async () => {
    setState('busy');
    setMessage(null);
    try {
      const res = await api.post<{ text?: string; link?: string }>(copyPath, copyBody ?? {});
      const text = res.text ?? res.link;
      if (!text) throw new Error(t('reg.copyLink.failed'));
      setShown(text);
      // The clipboard can be refused (the browser forgets the press while the link is made): try the older way, and
      // say "Copied" only when one of them worked; else the text stays on screen to copy by hand.
      setClipboardRefused(!(await writeClipboard(text)));
      setState('copied');
    } catch (e) {
      setMessage(e instanceof Error && e.message ? e.message : null);
      setState('failed');
    }
  };
  return (
    <div>
      <Button size="compact" disabled={state === 'busy' || disabled === true} onClick={() => void copy()} data-testid={testId}>
        {state !== 'copied' ? idleText ?? t('reg.copyLink') : clipboardRefused ? 'Not copied: copy the text below' : t('reg.copyLink.copied')}
      </Button>
      {state === 'failed' && <p className="muted" role="alert">{message ?? t('reg.copyLink.failed')}</p>}
      {state === 'copied' && !quiet && <p className="muted">{t('reg.copyLink.hint')}</p>}
      {shown && state === 'copied' && (!quiet || clipboardRefused) && <code className="wa-share-url">{shown}</code>}
    </div>
  );
}
