import { useEffect, useState } from 'react';
import { apiBlob } from '../../../lib/api/client';
import { isApiError } from '../../../lib/api/errors';
import { useT } from '../../../i18n/I18nProvider';
import type { ThreadMessage } from './api';

/**
 * Item 37 (3 Dec 2026): "Play" / "View" an incoming voice note, photo, video or document. The file
 * comes from Meta through the API when the agent asks (never stored by Laboura), and lives only in
 * this page's memory while it is open.
 */
export function MediaPreview({ message }: { message: ThreadMessage }) {
  const t = useT();
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url);
  }, [url]);
  const type = message.media?.type;
  if (!type) return null;

  const open = async () => {
    setBusy(true);
    setError(null);
    try {
      const blob = await apiBlob(`/whatsapp/messages/${encodeURIComponent(message.id)}/media`);
      setUrl(URL.createObjectURL(blob));
    } catch (err) {
      setError(isApiError(err) && err.status === 410 ? t('wa.mediaGone') : t('wa.mediaFailed'));
    } finally {
      setBusy(false);
    }
  };

  if (url) {
    if (type === 'audio') return <audio className="wa-media" controls autoPlay src={url} />;
    if (type === 'video') return <video className="wa-media" controls src={url} />;
    if (type === 'image' || type === 'sticker') return <img className="wa-media" src={url} alt={t('wa.mediaImage')} />;
    return (
      <a className="wa-media-link" href={url} download={message.media?.fileName ?? 'whatsapp-file'}>
        {t('wa.mediaSave')}
      </a>
    );
  }
  return (
    <span className="wa-media-open">
      <button type="button" className="btn bs" disabled={busy} onClick={() => void open()}>
        {busy ? t('wa.mediaLoading') : type === 'audio' ? t('wa.mediaPlay') : t('wa.mediaView')}
      </button>
      {error ? <span className="sub wa-failed"> {error}</span> : null}
    </span>
  );
}
