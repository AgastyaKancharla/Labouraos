import { useState } from 'react';
import { useT } from '../../../i18n/I18nProvider';
import { api } from '../../../lib/api/client';
import { ActionError } from './ui';

/**
 * 3 Dec 2026 (deep check items 12 and 13): "Download your signed copy" at the end of a job
 * seeker's or partner's registration (and on the agreement page after signing). The server
 * makes a 30-minute link to the exact terms they accepted, which opens with "Save as PDF".
 */
export function SignedCopy({ token }: { token: string }) {
  const t = useT();
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  if (url) {
    return (
      <a className="btn bs full" href={url} target="_blank" rel="noreferrer" data-testid="signed-copy-open">
        {t('pub.copy.open')}
      </a>
    );
  }
  const get = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.post<{ url: string }>(`/consent/${encodeURIComponent(token)}/copy-link`, {}, { auth: false });
      setUrl(res.url);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button type="button" className="btn bs full" disabled={busy} onClick={() => void get()} data-testid="signed-copy-get">
        {t('pub.copy.get')}
      </button>
      <ActionError error={error} />
    </>
  );
}
