import { useState } from 'react';
import { Button } from '../../../components/Button';
import { useT } from '../../../i18n/I18nProvider';
import { api } from '../../../lib/api/client';

/**
 * Owner, 22 Dec 2026: "Copy link" beside the send buttons. Meta caps template messages, so the agent asks the person to send
 * "Hi" on WhatsApp, copies the consent or payment link here and pastes it into the chat. Makes a fresh link, sends nothing.
 */
export function CopyLinkButton({ jobSeekerId, kind, testId }: { jobSeekerId: string; kind: 'registration' | 'payment' | 'first_payment'; testId?: string }) {
  const t = useT();
  const [state, setState] = useState<'idle' | 'busy' | 'copied' | 'failed'>('idle');
  const [shown, setShown] = useState<string | null>(null);
  const copy = async () => {
    setState('busy');
    try {
      const res = await api.post<{ text: string }>('/consent/links/copy', { jobSeekerId, kind });
      setShown(res.text);
      await navigator.clipboard.writeText(res.text);
      setState('copied');
    } catch {
      // The clipboard can be refused; the text stays on screen to copy by hand.
      setState(shown ? 'copied' : 'failed');
    }
  };
  return (
    <div>
      <Button size="compact" disabled={state === 'busy'} onClick={() => void copy()} data-testid={testId}>
        {state === 'copied' ? t('reg.copyLink.copied') : t('reg.copyLink')}
      </Button>
      {state === 'failed' && <p className="muted" role="alert">{t('reg.copyLink.failed')}</p>}
      {state === 'copied' && <p className="muted">{t('reg.copyLink.hint')}</p>}
      {shown && state === 'copied' && <code className="wa-share-url">{shown}</code>}
    </div>
  );
}
