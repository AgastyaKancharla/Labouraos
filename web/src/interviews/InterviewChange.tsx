import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../components/Button';
import { Modal } from '../components/Modal';
import { useT } from '../i18n/I18nProvider';
import { useRuntimeSwitches } from '../screens/shared/useRuntimeSwitches';
import type { MessageKey } from '../i18n/en';
import { api } from '../lib/api/client';
import { ApiError } from '../lib/api/errors';
import { formatDateTimeIST } from '../lib/format/date';
import { SearchSelect } from '../components/fields/SearchSelect';

/**
 * 4 Dec 2026 (owner): "Change time" and "Cancel interview" on a staff screen (the call agent's
 * person page, the CEO / Manager / Team Lead interview list). The server decides who may and
 * when (docs/api/phase-15.md); the buttons only open the forms.
 */
export interface ChangeOptions {
  interviewId: string;
  code: string;
  canChange: boolean;
  blockedReason: string | null;
  rescheduleCount: number;
  agentLimit: number;
  needsSenior: boolean;
  types: string[];
  askedBy: string[];
  cancelReasons: string[];
  walkInStart: string;
  walkInEnd: string;
  currentType: string | null;
  slotStartsAt: string;
  needsNewTime: boolean;
}

export interface RescheduleAnswer {
  interview: { id: string; code: string; slotStartsAt: string };
  messageSent: boolean;
  /** The owner had been told who comes: no approved template for a moved time, so call him. */
  callOwner?: boolean;
  hit: false;
}

export interface CancelAnswer {
  status: string;
  hit: boolean;
  /** Nothing went to the job seeker (e.g. "booked by mistake"): call him. */
  callJobSeeker?: boolean;
  /** The owner had been told who comes: call him. */
  callOwner?: boolean;
}

export const DECLINE_REASON = 'job_seeker_does_not_want';

export const interviewChangeApi = {
  options: (id: string) => api.get<ChangeOptions>(`/interviews/${encodeURIComponent(id)}/change-options`),
  reschedule: (id: string, body: { date: string; time?: string; type: string; askedBy: string; reason: string }) =>
    api.post<RescheduleAnswer>(`/interviews/${encodeURIComponent(id)}/reschedule`, body),
  cancel: (id: string, body: { reason: string; note?: string }) =>
    api.post<CancelAnswer>(`/interviews/${encodeURIComponent(id)}/cancel`, body),
};

function messageOf(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback;
}

/** "Rescheduled to Tue 10 Nov, 11:00 am" for a row whose time was changed. */
export function RescheduledTo({ at }: { at: string | null | undefined }) {
  const t = useT();
  if (!at) return null;
  return <span className="sub" data-testid="rescheduled-to">{t('iv.rescheduledTo', { when: formatDateTimeIST(at) })}</span>;
}

export function InterviewChangeButtons({ interviewId, onDone }: { interviewId: string; onDone?: () => void }) {
  const t = useT();
  const [open, setOpen] = useState<'change' | 'cancel' | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const finish = (text: string) => {
    setOpen(null);
    setDone(text);
    onDone?.();
  };
  return (
    <span className="lb-iv-change">
      <Button size="compact" onClick={() => setOpen('change')} data-testid={`iv-change-${interviewId}`}>
        {t('iv.change.button')}
      </Button>{' '}
      <Button size="compact" variant="danger" onClick={() => setOpen('cancel')} data-testid={`iv-cancel-${interviewId}`}>
        {t('iv.cancel.button')}
      </Button>
      {done && <span className="sub" role="status"> {done}</span>}
      {open === 'change' && <ChangeTimeDialog interviewId={interviewId} onClose={() => setOpen(null)} onDone={finish} />}
      {open === 'cancel' && <CancelDialog interviewId={interviewId} onClose={() => setOpen(null)} onDone={finish} />}
    </span>
  );
}

function useOptions(interviewId: string) {
  return useQuery({ queryKey: ['interview-change-options', interviewId], queryFn: () => interviewChangeApi.options(interviewId) });
}

export function ChangeTimeDialog({ interviewId, onClose, onDone }: { interviewId: string; onClose: () => void; onDone: (text: string) => void }) {
  const t = useT();
  const queryClient = useQueryClient();
  const options = useOptions(interviewId);
  const o = options.data;
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [type, setType] = useState<string>('');
  const [askedBy, setAskedBy] = useState('');
  const [reason, setReason] = useState('');
  const chosenType = type || (o && o.currentType && o.types.includes(o.currentType) ? o.currentType : o?.types[0]) || '';
  const save = useMutation({
    mutationFn: () => interviewChangeApi.reschedule(interviewId, { date, ...(time ? { time } : {}), type: chosenType, askedBy, reason: reason.trim() }),
    onSuccess: (answer) => {
      void queryClient.invalidateQueries();
      const parts = [answer.messageSent ? t('iv.change.done') : t('iv.change.notSent')];
      if (answer.callOwner) parts.push(t('iv.callOwner'));
      onDone(parts.join(' '));
    },
  });
  const ready = Boolean(o?.canChange && !o.needsSenior && date && chosenType && askedBy && reason.trim() && (chosenType === 'walk_in' || time));
  return (
    <Modal
      open
      onClose={onClose}
      dismissible={!save.isPending}
      title={t('iv.change.title')}
      footer={
        <>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" disabled={!ready} loading={save.isPending} onClick={() => save.mutate()} data-testid="iv-change-save">
            {t('iv.change.save')}
          </Button>
        </>
      }
    >
      {options.isPending && <p className="sub">{t('common.loading')}</p>}
      {options.error && <p className="vno" role="alert">{messageOf(options.error, t('error.network'))}</p>}
      {o && !o.canChange && <p className="warn" role="alert">{o.blockedReason}</p>}
      {o?.needsSenior && <p className="warn" role="alert" data-testid="iv-change-senior">{t('iv.change.senior', { count: o.rescheduleCount })}</p>}
      {o?.canChange && !o.needsSenior && (
        <div className="lb-form" style={{ display: 'grid', gap: 10 }}>
          <label>
            {t('iv.change.type')}
            <SearchSelect value={chosenType} onChange={(e) => setType(e.target.value)} data-testid="iv-change-type">
              {o.types.map((value) => (
                <option key={value} value={value}>{t(`iv.type.${value}` as MessageKey)}</option>
              ))}
            </SearchSelect>
          </label>
          <label>
            {t('iv.change.date')}
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} data-testid="iv-change-date" />
          </label>
          <label>
            {chosenType === 'walk_in' ? t('iv.change.timeWalkIn') : t('iv.change.time')}
            <input type="time" step={900} value={time} onChange={(e) => setTime(e.target.value)} data-testid="iv-change-time" />
          </label>
          <fieldset>
            <legend>{t('iv.change.askedBy')}</legend>
            {o.askedBy.map((value) => (
              <label key={value} style={{ display: 'block' }}>
                <input type="radio" name="askedBy" value={value} checked={askedBy === value} onChange={() => setAskedBy(value)} data-testid={`iv-asked-${value}`} />{' '}
                {t(`iv.askedBy.${value}` as MessageKey)}
              </label>
            ))}
          </fieldset>
          <label>
            {t('iv.change.reason')}
            <textarea maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} data-testid="iv-change-reason" />
          </label>
          <p className="sub">{t('iv.change.note')}</p>
        </div>
      )}
      {save.error && <p className="vno" role="alert">{messageOf(save.error, t('error.network'))}</p>}
    </Modal>
  );
}

export function CancelDialog({ interviewId, onClose, onDone }: { interviewId: string; onClose: () => void; onDone: (text: string) => void }) {
  const t = useT();
  const { automaticHits } = useRuntimeSwitches();
  const queryClient = useQueryClient();
  const options = useOptions(interviewId);
  const o = options.data;
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const declines = reason === DECLINE_REASON;
  const save = useMutation({
    mutationFn: () => interviewChangeApi.cancel(interviewId, { reason, ...(note.trim() ? { note: note.trim() } : {}) }),
    onSuccess: (answer) => {
      void queryClient.invalidateQueries();
      const parts = [answer.status === 'declined' ? t('iv.cancel.declinedDone') : t('iv.cancel.done')];
      if (answer.callJobSeeker) parts.push(t('iv.callJobSeeker'));
      if (answer.callOwner) parts.push(t('iv.callOwner'));
      onDone(parts.join(' '));
    },
  });
  return (
    <Modal
      open
      onClose={onClose}
      dismissible={!save.isPending}
      title={t('iv.cancel.title')}
      footer={
        <>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="danger" disabled={!o?.canChange || !reason} loading={save.isPending} onClick={() => save.mutate()} data-testid="iv-cancel-save">
            {declines ? t('iv.cancel.declineSave') : t('iv.cancel.save')}
          </Button>
        </>
      }
    >
      {options.isPending && <p className="sub">{t('common.loading')}</p>}
      {options.error && <p className="vno" role="alert">{messageOf(options.error, t('error.network'))}</p>}
      {o && !o.canChange && <p className="warn" role="alert">{o.blockedReason}</p>}
      {o?.canChange && (
        <div className="lb-form" style={{ display: 'grid', gap: 10 }}>
          <fieldset>
            <legend>{t('iv.cancel.reason')}</legend>
            {o.cancelReasons.map((value) => (
              <label key={value} style={{ display: 'block' }}>
                <input type="radio" name="cancelReason" value={value} checked={reason === value} onChange={() => setReason(value)} data-testid={`iv-reason-${value}`} />{' '}
                {t(`iv.reason.${value}` as MessageKey)}
              </label>
            ))}
          </fieldset>
          {declines ? (
            <p className="warn" role="alert" data-testid="iv-decline-warning">{t(automaticHits ? 'iv.cancel.declineWarning' : 'iv.cancel.declineWarningPaused')}</p>
          ) : reason ? (
            <p className="sub">
              {t('iv.cancel.noHit')}
              {reason === 'booked_by_mistake' ? ` ${t('iv.cancel.mistakeNote')}` : ''}
            </p>
          ) : null}
          <label>
            {t('iv.cancel.note')}
            <textarea maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} data-testid="iv-cancel-note" />
          </label>
        </div>
      )}
      {save.error && <p className="vno" role="alert">{messageOf(save.error, t('error.network'))}</p>}
    </Modal>
  );
}
