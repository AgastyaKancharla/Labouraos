import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { Modal } from '../../../components/Modal';
import { TextField } from '../../../components/fields';
import { useToast } from '../../../components/Toast';
import { api } from '../../../lib/api/client';
import { useRecordsPortal } from '../_kit/records';

/**
 * Owner, 23 Dec 2026: a banned job seeker is in no list, only under the "Banned" chip. There the CEO (and only the CEO)
 * can "Remove profile completely": the name, number and ID are wiped for good; payments and receipts stay and the ban
 * still stops the same phone or ID from registering again. The server checks the role again and writes the audit entry.
 */
export interface RemoveResult {
  removed: boolean;
  alreadyRemoved: boolean;
  code: string;
  message: string;
}

export function RemoveProfileButton({ code, id }: { code: string; id: string }) {
  const { api: base, ceo } = useRecordsPortal();
  const toast = useToast();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const save = useMutation({
    mutationFn: () => api.post<RemoveResult>(`/permanent-bans/job_seeker/${encodeURIComponent(id)}/remove-profile`, { confirm: true, reason: reason.trim() }),
    onSuccess: (res) => {
      if (res.alreadyRemoved) toast.success(`${res.code}: this profile was already removed.`);
      else toast.success(`${res.code}: profile removed. Payments and receipts stay.`);
      setOpen(false);
      setReason('');
      void qc.invalidateQueries({ queryKey: ['ceo'] });
      void qc.invalidateQueries({ queryKey: [base] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Could not remove the profile. Try again.'),
  });
  // Only the CEO sees the button (the server refuses anyone else with a 403).
  if (!ceo) return null;
  const tooShort = reason.trim().length < 5;
  // Inside a clickable table row: the row must not open the profile (React events bubble out of the dialog's portal too).
  return (
    <span onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} style={{ display: 'inline-flex' }}>
      <Button variant="danger" onClick={() => setOpen(true)} aria-label={`Remove profile completely, ${code}`}>
        Remove profile completely
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        dismissible={!save.isPending}
        title="Remove profile completely"
        footer={
          <>
            <Button onClick={() => setOpen(false)} disabled={save.isPending}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => save.mutate()} disabled={tooShort} loading={save.isPending}>
              Remove for good
            </Button>
          </>
        }
      >
        <p style={{ marginTop: 0 }}>
          This wipes the name, number and ID of {code} for good. Payments and receipts stay. They still cannot register again. This cannot be undone.
        </p>
        <TextField label="Why are you removing it?" value={reason} onChange={setReason} required maxLength={300} hint="A short reason, at least 5 letters. It is kept in the audit log." />
      </Modal>
    </span>
  );
}
