import { useEffect, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { useT } from '../../../i18n/I18nProvider';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';

/**
 * The agent's own call (any time since 16 Dec 2026; before, only once audited). `compact` is the small ▶ Play on a call history row. Nothing is fetched until he presses play (every play is logged by the server); an
 * expired link (they last a few minutes) asks again on the next press. No download button.
 */
export function RecordingPlayer({ callId, compact = false, autoStart = false, refusedText }: { callId: string; compact?: boolean; /** The play button is elsewhere and was just pressed: start at once. */ autoStart?: boolean; /** Shown instead of the server's words when it refuses (403 / 404). */ refusedText?: string }) {
  const t = useT();
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const play = useMutation({
    mutationFn: () => api.get<{ url: string }>(`/calls/${encodeURIComponent(callId)}/recording`),
    onSuccess: (r) => {
      setUrl(r.url);
      setError(null);
    },
    onError: (e) => setError(e instanceof ApiError ? (refusedText && (e.status === 403 || e.status === 404) ? refusedText : e.message) : t('mqr.playError')),
  });
  const started = useRef(false);
  const { mutate } = play;
  useEffect(() => {
    if (!autoStart || started.current) return;
    started.current = true;
    mutate();
  }, [autoStart, mutate]);
  if (!url) {
    return (
      <div>
        <Button variant={compact ? 'secondary' : 'primary'} size={compact ? 'compact' : undefined} onClick={() => play.mutate()} loading={play.isPending}>
          {t('mqr.play')}
        </Button>
        {error && <p className="sub" role="alert">{error}</p>}
      </div>
    );
  }
  return <audio controls autoPlay controlsList="nodownload" src={url} style={{ width: '100%' }} aria-label={t('mqr.player')} onError={() => { setUrl(null); setError(null); }} />;
}
