import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Button } from '../../../components/Button';
import { useT } from '../../../i18n/I18nProvider';
import { isApiError } from '../../../lib/api/errors';
import { CAPTION_MAX, FILE_MAX_BYTES, PHOTO_MAX_BYTES, pickedKind, sizeText, useSendMedia } from './mediaSend';
import './whatsapp-media.css';

/**
 * The picked photo or file before it goes (owner, 18 Dec 2026): a preview, a caption box (not for audio,
 * which WhatsApp shows without one), Send and Cancel. A file WhatsApp will not take, or one over its size,
 * says so in plain words and offers only Cancel. Escape cancels; Enter in the caption sends.
 */
export function AttachPreview({ conversationId, file, onClose }: { conversationId: string; file: File; onClose: () => void }) {
  const t = useT();
  const send = useSendMedia(conversationId);
  const [caption, setCaption] = useState('');
  const [error, setError] = useState<string | null>(null);
  const captionId = useId();
  const sendRef = useRef<HTMLButtonElement>(null);
  const captionRef = useRef<HTMLTextAreaElement>(null);
  const kind = pickedKind(file);
  const url = useMemo(() => (kind === 'image' || kind === 'video' || kind === 'audio' ? URL.createObjectURL(file) : null), [file, kind]);
  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url);
  }, [url]);

  const problem = !kind
    ? t('wa.media.wrongType')
    : file.size === 0
      ? t('wa.media.empty')
      : kind === 'image' && file.size > PHOTO_MAX_BYTES
        ? t('wa.media.photoTooBig', { size: sizeText(file.size) })
        : file.size > FILE_MAX_BYTES
          ? t('wa.media.fileTooBig', { size: sizeText(file.size) })
          : null;

  useEffect(() => {
    if (problem) return;
    (captionRef.current ?? sendRef.current)?.focus();
  }, [problem]);

  const submit = () => {
    if (problem || send.isPending) return;
    setError(null);
    send.mutate(
      { file, fileName: file.name, caption: kind === 'audio' ? undefined : caption.trim() || undefined },
      {
        onSuccess: onClose,
        onError: (e) => setError(isApiError(e) ? e.message : t('error.server')),
      },
    );
  };

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === 'Escape' && !send.isPending) {
      e.preventDefault();
      onClose();
    }
  };

  return (
    <section className="wa-attach" aria-label={t('wa.media.previewTitle')} onKeyDown={onKeyDown}>
      <div className="wa-attach-body">
        {kind === 'image' && url && !problem ? <img className="wa-attach-img" src={url} alt={file.name} /> : null}
        {kind === 'video' && url && !problem ? <video className="wa-attach-img" src={url} controls aria-label={file.name} /> : null}
        {kind === 'audio' && url && !problem ? <audio className="wa-attach-audio" src={url} controls aria-label={file.name} /> : null}
        <div className="wa-attach-file">
          <span aria-hidden="true">{kind === 'image' ? '📷' : kind === 'audio' ? '🎤' : kind === 'video' ? '🎥' : '📄'}</span>
          <span className="wa-attach-name">{file.name}</span>
          <span className="sub"> · {sizeText(file.size)}</span>
        </div>
      </div>
      {problem ? (
        <p className="wa-attach-error" role="alert">{problem}</p>
      ) : kind === 'audio' ? (
        <p className="sub">{t('wa.media.noCaptionOnAudio')}</p>
      ) : (
        <>
          <label className="sr-only" htmlFor={captionId}>{t('wa.media.captionLabel')}</label>
          <textarea
            id={captionId}
            ref={captionRef}
            className="wa-attach-caption"
            rows={1}
            maxLength={CAPTION_MAX}
            placeholder={t('wa.media.captionPlaceholder')}
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submit();
              }
            }}
          />
        </>
      )}
      {error ? <p className="wa-attach-error" role="alert">{error}</p> : null}
      <div className="wa-attach-actions">
        <Button variant="secondary" disabled={send.isPending} onClick={onClose}>{t('wa.media.cancel')}</Button>
        {!problem && (
          <Button ref={sendRef} variant="primary" loading={send.isPending} onClick={submit}>{t('wa.media.send')}</Button>
        )}
      </div>
    </section>
  );
}
