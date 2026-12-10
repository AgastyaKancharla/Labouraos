import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '../components/Button';
import { Modal } from '../components/Modal';
import { useToast } from '../components/Toast';
import { DateField } from '../components/fields';
import { api } from '../lib/api/client';
import { isApiError } from '../lib/api/errors';
import { formatDateIST, istDateKey } from '../lib/format/date';
import { useNow } from '../lib/useNow';

/**
 * "Change joining date" on a confirmed placement (owner decision, 10 Dec 2026): the new day and why.
 * POST /placements/:id/joining-date tells the job seeker and the business and keeps the change in the audit log.
 * The server refuses a placement that has joined, a day in the past and a day more than 60 days away.
 */
export function ChangeJoiningDate({ placementId, current, onDone }: { placementId: string; current: string | null; onDone?: () => void }) {
  const toast = useToast();
  const client = useQueryClient();
  const today = istDateKey(useNow());
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => api.post(`/placements/${encodeURIComponent(placementId)}/joining-date`, { joiningDate: date, reason: reason.trim() }),
    onSuccess: () => {
      toast.success('Joining date changed. Both people are told.');
      setOpen(false);
      setDate('');
      setReason('');
      void client.invalidateQueries();
      onDone?.();
    },
    onError: (e) => setError(isApiError(e) ? e.message : 'Something went wrong. Try again.'),
  });
  const ready = date !== '' && reason.trim().length >= 3;
  return (
    <>
      <Button variant="secondary" onClick={() => { setError(null); setOpen(true); }}>Change joining date</Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Change the joining date"
        dismissible={!save.isPending}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={save.isPending}>Cancel</Button>
            <Button variant="primary" disabled={!ready} loading={save.isPending} onClick={() => { setError(null); save.mutate(); }}>Change date</Button>
          </>
        }
      >
        <p className="sub">{current ? `Now: ${formatDateIST(current)}. ` : ''}The job seeker and the business get a message with the new day.</p>
        <DateField label="New joining date" required value={date} min={today} onChange={setDate} />
        <div className="fld">
          <label htmlFor="cjd-reason">Why does it move?</label>
          <textarea id="cjd-reason" rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
        {error && <p className="vno" role="alert">{error}</p>}
      </Modal>
    </>
  );
}
