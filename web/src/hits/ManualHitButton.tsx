import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/AuthProvider';
import { Button } from '../components/Button';
import { Modal } from '../components/Modal';
import { SelectField } from '../components/fields';
import { useToast } from '../components/Toast';
import { useT } from '../i18n/I18nProvider';
import type { MessageKey } from '../i18n/en';
import { api } from '../lib/api/client';
import { ApiError } from '../lib/api/errors';
import { formatDateTimeIST } from '../lib/format/date';
import { useRuntimeSwitches } from '../screens/shared/useRuntimeSwitches';

/** Owner, 26 Dec 2026: the three reasons staff can give for a hand-made hit. */
export const MANUAL_HIT_REASONS = ['no_pickup', 'offer_declined', 'interview_no_show'] as const;
export type ManualHitReason = (typeof MANUAL_HIT_REASONS)[number];
export const MANUAL_HIT_NOTE_MIN = 5;
/** Roles that may press it (the server checks the same list). */
export const MANUAL_HIT_ROLES = ['call_agent', 'field_agent', 'team_lead', 'manager', 'ceo'] as const;

export interface ProfileHit {
  id: string;
  reason: string;
  note: string | null;
  manual?: boolean;
  recordedBy: string;
  recordedByName?: string | null;
  recordedByCode?: string | null;
  recordedAt: string;
  reversedAt: string | null;
  supersededAt: string | null;
}

const hitsKey = (jobSeekerId: string) => ['job-seeker-hits', jobSeekerId] as const;
const sameDayIST = (a: string, b: Date) => {
  const f = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  return f(new Date(a)) === f(b);
};
const errorText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

/**
 * "Add hit" for a job seeker's profile, with the hit list under it (manual tag, who pressed it, reason, note) and Undo where the
 * signed-in person may take a hit back: Team Lead, Manager and CEO any hit; an agent only a manual hit he added himself, the same day.
 * Not for businesses (the owner has not decided what a business hit means).
 */
export function ManualHitButton({ jobSeekerId, code }: { jobSeekerId: string; code?: string | null }) {
  const t = useT();
  const toast = useToast();
  const qc = useQueryClient();
  const { session } = useAuth();
  const { automaticHits } = useRuntimeSwitches();
  const role = session?.staff.role;
  const staffId = session?.staff.id;
  const allowed = Boolean(role && (MANUAL_HIT_ROLES as readonly string[]).includes(role));
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ManualHitReason | ''>('');
  const [note, setNote] = useState('');
  const [undoing, setUndoing] = useState<ProfileHit | null>(null);
  const [undoReason, setUndoReason] = useState('');

  const hits = useQuery({
    queryKey: hitsKey(jobSeekerId),
    queryFn: () => api.get<ProfileHit[]>(`/job-seekers/${encodeURIComponent(jobSeekerId)}/hits`),
    enabled: allowed && Boolean(jobSeekerId),
    retry: false,
  });

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: hitsKey(jobSeekerId) });
    void qc.invalidateQueries();
  };
  const add = useMutation({
    mutationFn: () => api.post(`/job-seekers/${encodeURIComponent(jobSeekerId)}/manual-hit`, { reason, note: note.trim() }),
    onSuccess: () => {
      toast.success(t('hit.manual.done'));
      setOpen(false);
      setReason('');
      setNote('');
      refresh();
    },
    onError: (e) => toast.error(errorText(e, t('error.server'))),
  });
  const undo = useMutation({
    mutationFn: (hit: ProfileHit) => api.post(`/job-seeker-hits/${encodeURIComponent(hit.id)}/reverse`, { reversalReason: undoReason.trim() }),
    onSuccess: () => {
      toast.success(t('hit.manual.undone'));
      setUndoing(null);
      setUndoReason('');
      refresh();
    },
    onError: (e) => toast.error(errorText(e, t('error.server'))),
  });

  if (!allowed || !jobSeekerId) return null;
  const canUndo = (h: ProfileHit) => {
    if (h.reversedAt || h.supersededAt) return false;
    if (role === 'team_lead' || role === 'manager' || role === 'ceo') return true;
    return Boolean(h.manual && h.recordedBy === staffId && sameDayIST(h.recordedAt, new Date()));
  };
  const reasonLabel = (r: string) => {
    const key = `hit.reason.${r}` as MessageKey;
    const words = t(key);
    return words === key ? r.replace(/_/g, ' ') : words;
  };
  const rows = hits.data ?? [];
  const noteOk = note.trim().length >= MANUAL_HIT_NOTE_MIN;

  return (
    <section className="lb-manual-hit" data-testid="manual-hit">
      <div className="row" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <b>{t('hit.manual.listTitle')}</b>
        <Button data-testid="manual-hit-button" className="lb-ca-small" onClick={() => setOpen(true)}>
          {t('hit.manual.button')}
        </Button>
      </div>
      {hits.data && rows.length === 0 && <p className="pp-muted">{t('hit.manual.none')}</p>}
      {rows.length > 0 && (
        <ul data-testid="manual-hit-list" style={{ listStyle: 'none', padding: 0, margin: '8px 0 0' }}>
          {rows.map((h) => {
            const dead = Boolean(h.reversedAt || h.supersededAt);
            const who = h.recordedByName ?? h.recordedByCode ?? (h.recordedBy === 'system' ? 'System' : null);
            return (
              <li key={h.id} data-testid={`hit-${h.id}`} style={{ padding: '6px 0', opacity: dead ? 0.6 : 1, textDecoration: dead ? 'line-through' : undefined }}>
                <span>{formatDateTimeIST(h.recordedAt)} · {reasonLabel(h.reason)}</span>
                {h.manual && <span className="tag tn" style={{ marginLeft: 6 }}>{t('hit.manual.tag')}</span>}
                {who && <span> · {t('hit.manual.by', { who })}</span>}
                {h.reversedAt && <span className="tag tn" style={{ marginLeft: 6 }}>{t('hit.manual.removed')}</span>}
                {!h.reversedAt && h.supersededAt && <span className="tag tn" style={{ marginLeft: 6 }}>{t('hit.manual.old')}</span>}
                {h.note && <div className="pp-muted">{h.note}</div>}
                {canUndo(h) && (
                  <Button data-testid={`hit-undo-${h.id}`} className="lb-ca-small" onClick={() => setUndoing(h)}>
                    {t('hit.manual.undo')}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={t('hit.manual.title')}
        dismissible={!add.isPending}
        footer={
          <>
            <Button onClick={() => setOpen(false)} disabled={add.isPending}>{t('common.cancel')}</Button>
            <Button variant="primary" data-testid="manual-hit-save" onClick={() => add.mutate()} loading={add.isPending} disabled={!reason || !noteOk}>
              {t('hit.manual.save')}
            </Button>
          </>
        }
      >
        <SelectField
          label={t('hit.manual.reason')}
          value={reason}
          onChange={setReason}
          required
          searchable={false}
          options={MANUAL_HIT_REASONS.map((r) => ({ value: r, label: t(`hit.manual.reason.${r}` as MessageKey) }))}
        />
        <div className="fld lb-field">
          <label htmlFor="manual-hit-note">{t('hit.manual.note')}</label>
          <textarea id="manual-hit-note" rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} required />
        </div>
        <p className="warn" role="status" data-testid="manual-hit-confirm">
          {automaticHits ? t('hit.manual.confirmOn', { code: code ?? '' }) : `${t('hit.manual.confirm', { code: code ?? '' })} ${t('hit.manual.confirmPaused')}`}
        </p>
      </Modal>

      <Modal
        open={Boolean(undoing)}
        onClose={() => setUndoing(null)}
        title={t('hit.manual.undoTitle')}
        dismissible={!undo.isPending}
        footer={
          <>
            <Button onClick={() => setUndoing(null)} disabled={undo.isPending}>{t('common.cancel')}</Button>
            <Button variant="primary" data-testid="manual-hit-undo-save" onClick={() => undoing && undo.mutate(undoing)} loading={undo.isPending} disabled={!undoReason.trim()}>
              {t('hit.manual.undoSave')}
            </Button>
          </>
        }
      >
        <div className="fld lb-field">
          <label htmlFor="manual-hit-undo-reason">{t('hit.manual.undoReason')}</label>
          <textarea id="manual-hit-undo-reason" rows={2} maxLength={300} value={undoReason} onChange={(e) => setUndoReason(e.target.value)} required />
        </div>
      </Modal>
    </section>
  );
}
