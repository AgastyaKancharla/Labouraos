import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Button } from '../../../components/Button';
import { useT } from '../../../i18n/I18nProvider';
import { isApiError } from '../../../lib/api/errors';
import { VOICE_MAX_SECONDS, clockText, recorderType, useSendMedia } from './mediaSend';
import './whatsapp-media.css';

type Phase = 'starting' | 'recording' | 'recorded' | 'error';

/** True when this browser can record a voice note at all. */
export function canRecordVoice(): boolean {
  return typeof window !== 'undefined' && typeof window.MediaRecorder === 'function' && Boolean(navigator.mediaDevices?.getUserMedia);
}

/**
 * A voice note from the browser (owner, 18 Dec 2026). Opening it starts the microphone; Stop ends the recording
 * (it also stops by itself at 2 minutes); the agent plays it back, then sends or deletes it. Firefox records
 * Ogg/Opus, which WhatsApp takes as it is; Chrome records WebM/Opus, which the server remuxes into Ogg/Opus
 * without re-encoding. Escape deletes it. The microphone is released as soon as the recording stops or the
 * bar closes.
 */
export function VoiceRecorder({ conversationId, onClose, maxSeconds = VOICE_MAX_SECONDS }: { conversationId: string; onClose: () => void; maxSeconds?: number }) {
  const t = useT();
  const send = useSendMedia(conversationId);
  const [phase, setPhase] = useState<Phase>('starting');
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<{ blob: Blob; url: string; type: string } | null>(null);
  const [limitHit, setLimitHit] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const discard = useRef(false);
  const stopBtn = useRef<HTMLButtonElement>(null);
  const sendBtn = useRef<HTMLButtonElement>(null);

  const release = () => {
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
  };

  useEffect(() => {
    // Each run keeps its own flag, so React's dev double-run (StrictMode) cannot drop the real recording.
    let cancelled = false;
    discard.current = false;
    let media: MediaStream | null = null;
    const releaseOwn = () => {
      media?.getTracks().forEach((track) => track.stop());
      if (stream.current === media) stream.current = null;
    };
    const start = async () => {
      try {
        media = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (cancelled) {
          releaseOwn();
          return;
        }
        stream.current = media;
        const type = recorderType(typeof MediaRecorder.isTypeSupported === 'function' ? (x) => MediaRecorder.isTypeSupported(x) : undefined);
        const rec = new MediaRecorder(media, type ? { mimeType: type } : undefined);
        const chunks: Blob[] = [];
        rec.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) chunks.push(e.data);
        };
        rec.onstop = () => {
          releaseOwn();
          if (cancelled || discard.current) return;
          const blobType = rec.mimeType || type || 'audio/webm';
          const blob = new Blob(chunks, { type: blobType });
          setNote({ blob, url: URL.createObjectURL(blob), type: blobType });
          setPhase('recorded');
        };
        recorder.current = rec;
        rec.start(1000);
        setPhase('recording');
      } catch (e) {
        releaseOwn();
        if (cancelled) return;
        const denied = e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
        setError(t(denied ? 'wa.media.micDenied' : 'wa.media.micFailed'));
        setPhase('error');
      }
    };
    void start();
    return () => {
      cancelled = true;
      if (recorder.current && recorder.current.state !== 'inactive') recorder.current.stop();
      recorder.current = null;
      releaseOwn();
    };
    // Runs once: the bar is opened for one recording.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => () => {
    if (note) URL.revokeObjectURL(note.url);
  }, [note]);

  // The time shown while recording; at the limit the recording stops by itself.
  useEffect(() => {
    if (phase !== 'recording') return;
    stopBtn.current?.focus();
    const id = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [phase]);

  useEffect(() => {
    if (phase === 'recording' && seconds >= maxSeconds) {
      setLimitHit(true);
      stop();
    }
  }, [seconds, phase, maxSeconds]);

  useEffect(() => {
    if (phase === 'recorded') sendBtn.current?.focus();
  }, [phase]);

  function stop() {
    if (recorder.current && recorder.current.state !== 'inactive') recorder.current.stop();
  }

  const cancel = () => {
    if (send.isPending) return;
    discard.current = true;
    stop();
    release();
    onClose();
  };

  const submit = () => {
    if (!note || send.isPending) return;
    setError(null);
    const ext = note.type.includes('ogg') ? 'ogg' : 'webm';
    send.mutate(
      { file: note.blob, fileName: `voice-note.${ext}` },
      { onSuccess: onClose, onError: (e) => setError(isApiError(e) ? e.message : t('error.server')) },
    );
  };

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      cancel();
    }
  };

  return (
    <section className="wa-voice" aria-label={t('wa.media.mic')} onKeyDown={onKeyDown}>
      {phase === 'starting' && <p className="sub" role="status">{t('wa.media.starting')}</p>}
      {phase === 'recording' && (
        <div className="wa-voice-row">
          <span className="wa-voice-dot" aria-hidden="true" />
          <span role="timer" aria-live="off" className="wa-voice-time">
            {t('wa.media.recording')} {t('wa.media.recordingTime', { time: clockText(seconds), max: clockText(maxSeconds) })}
          </span>
          <Button variant="secondary" onClick={cancel}>{t('wa.media.delete')}</Button>
          <Button ref={stopBtn} variant="primary" onClick={stop}>{t('wa.media.stop')}</Button>
        </div>
      )}
      {phase === 'recorded' && note && (
        <>
          <div className="wa-voice-row">
            <audio className="wa-attach-audio" controls src={note.url} aria-label={t('wa.media.voiceReady', { time: clockText(seconds) })} />
            <span className="sub">{clockText(seconds)}</span>
          </div>
          {limitHit && <p className="sub">{t('wa.media.voiceLimit')}</p>}
          <div className="wa-attach-actions">
            <Button variant="secondary" disabled={send.isPending} onClick={cancel}>{t('wa.media.delete')}</Button>
            <Button ref={sendBtn} variant="primary" loading={send.isPending} onClick={submit}>{t('wa.media.sendVoice')}</Button>
          </div>
        </>
      )}
      {error && <p className="wa-attach-error" role="alert">{error}</p>}
      {phase === 'error' && (
        <div className="wa-attach-actions">
          <Button variant="secondary" onClick={onClose}>{t('wa.media.cancel')}</Button>
        </div>
      )}
    </section>
  );
}
