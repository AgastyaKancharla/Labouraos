import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../components/Button';
import { Modal } from '../components/Modal';
import { SelectField, TextField } from '../components/fields';
import { useToast } from '../components/Toast';
import { useT } from '../i18n/I18nProvider';
import type { MessageKey } from '../i18n/en';
import { api } from '../lib/api/client';
import { ApiError } from '../lib/api/errors';
import { formatDateIST } from '../lib/format/date';

interface HitRow {
  id: string;
  reason: string;
  recordedAt: string;
  reversedAt: string | null;
  supersededAt: string | null;
}

/** Hits that still count: not removed, not from an earlier guarantee. */
export function liveHits(rows: HitRow[] | undefined): HitRow[] {
  return (rows ?? []).filter((h) => !h.reversedAt && !h.supersededAt);
}

/**
 * 5 Dec 2026 (Team Lead plan M-1): "Ask to remove a hit" for a call agent or a
 * field agent. It raises a hit-removal request (POST /requests, kind hit_removal)
 * that lands in the Team Lead's Requests with the reason; the server checks the
 * job seeker is the team's and that the same hit has no request waiting.
 */
export function AskToRemoveHit({ jobSeekerId, hitCount }: { jobSeekerId: string; hitCount: number }) {
  const t = useT();
  const toast = useToast();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [hitId, setHitId] = useState('');
  const [reason, setReason] = useState('');
  const hits = useQuery({
    queryKey: ['job-seeker-hits', jobSeekerId],
    queryFn: () => api.get<HitRow[]>(`/job-seekers/${encodeURIComponent(jobSeekerId)}/hits`),
    enabled: open,
  });
  const live = liveHits(hits.data);
  const chosen = live.some((h) => h.id === hitId) ? hitId : (live[0]?.id ?? '');
  const send = useMutation({
    mutationFn: () => api.post('/requests', { kind: 'hit_removal', hitId: chosen, reason: reason.trim() }),
    onSuccess: () => {
      toast.success(t('hit.ask.done'));
      setOpen(false);
      setReason('');
      void qc.invalidateQueries();
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : t('error.server')),
  });
  if (hitCount <= 0) return null;
  const label = (h: HitRow) => {
    const key = `hit.reason.${h.reason}` as MessageKey;
    const words = t(key);
    return `${formatDateIST(h.recordedAt)} · ${words === key ? h.reason.replace(/_/g, ' ') : words}`;
  };
  return (
    <>
      <Button className="lb-ca-small" onClick={() => setOpen(true)}>
        {t('hit.ask.button')}
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={t('hit.ask.title')}
        dismissible={!send.isPending}
        footer={
          <>
            <Button onClick={() => setOpen(false)} disabled={send.isPending}>
              {t('common.cancel')}
            </Button>
            <Button variant="primary" onClick={() => send.mutate()} loading={send.isPending} disabled={!chosen || !reason.trim()}>
              {t('hit.ask.send')}
            </Button>
          </>
        }
      >
        <p style={{ marginTop: 0 }}>{t('hit.ask.note')}</p>
        {hits.data && live.length === 0 ? (
          <p>{t('hit.ask.none')}</p>
        ) : (
          <SelectField label={t('hit.ask.which')} value={chosen} onChange={setHitId} options={live.map((h) => ({ value: h.id, label: label(h) }))} />
        )}
        <TextField label={t('hit.ask.reason')} value={reason} onChange={setReason} required />
      </Modal>
    </>
  );
}
