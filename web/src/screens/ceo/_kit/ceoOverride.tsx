import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { Modal } from '../../../components/Modal';
import { TextField } from '../../../components/fields';
import { useToast } from '../../../components/Toast';
import { ApiError } from '../../../lib/api/errors';
import { api } from '../../../lib/api/client';

/** The same keys as the server's CEO_OVERRIDE_CHECKS (src/modules/business/business-check-route.ts). */
export const DEFAULT_OVERRIDE_CHECKS: { key: string; label: string }[] = [
  { key: 'spoke_to_owner', label: 'Spoke to the owner' },
  { key: 'owner_id_seen', label: "Saw the owner's ID" },
  { key: 'workplace_seen', label: 'Saw the workplace (visit, photo or video)' },
  { key: 'address_confirmed', label: 'Confirmed the address' },
  { key: 'business_proof_seen', label: 'Saw a business proof (licence, GST, bills, UPI)' },
  { key: 'knows_owner_personally', label: 'Knows the owner personally' },
];

/**
 * Owner decision 5 Dec 2026 (CEO test C2-15): a business whose check waits for the CEO (nobody's
 * Team Lead) is approved by a CEO with a written reason, ticking what was actually verified, instead
 * of the Team Lead's verification call / small-business steps. The server allows it only for a CEO
 * and only for a check routed to the CEO, and audits it as an override.
 */
export function CeoOverrideApprove({
  businessId,
  businessName,
  checks = DEFAULT_OVERRIDE_CHECKS,
  minReason = 10,
}: {
  businessId: string;
  businessName: string;
  checks?: { key: string; label: string }[];
  minReason?: number;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [ticked, setTicked] = useState<string[]>([]);
  const toast = useToast();
  const client = useQueryClient();
  const mutation = useMutation({
    mutationFn: () => api.post(`/businesses/${businessId}/verification/approve`, { override: { reason: reason.trim(), verified: ticked } }),
    onSuccess: () => {
      toast.success(`${businessName} is verified (CEO override)`);
      setOpen(false);
      setReason('');
      setTicked([]);
      void client.invalidateQueries();
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Something went wrong. Try again.'),
  });
  const ready = reason.trim().length >= minReason;
  const toggle = (key: string) => setTicked((now) => (now.includes(key) ? now.filter((k) => k !== key) : [...now, key]));
  return (
    <>
      <Button variant="success" onClick={() => setOpen(true)} data-testid={`ceo-override-${businessId}`}>
        Approve with a reason (CEO)
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={`Approve ${businessName} without the Team Lead checks`}
        dismissible={!mutation.isPending}
        footer={
          <>
            <Button onClick={() => setOpen(false)} disabled={mutation.isPending}>
              Cancel
            </Button>
            <Button variant="success" onClick={() => mutation.mutate()} loading={mutation.isPending} disabled={!ready}>
              Approve (CEO override)
            </Button>
          </>
        }
      >
        <p style={{ marginTop: 0 }}>
          Nobody&apos;s Team Lead checks this business, so the check is yours. Tick what you actually verified and write why it is
          safe to approve. Your reason and ticks are kept in the audit log as a CEO override.
        </p>
        <fieldset style={{ border: 0, padding: 0, margin: '0 0 12px' }}>
          <legend style={{ fontWeight: 600, marginBottom: 6 }}>What you verified</legend>
          {checks.map((c) => (
            <label key={c.key} style={{ display: 'flex', gap: 8, alignItems: 'center', margin: '4px 0' }}>
              <input type="checkbox" checked={ticked.includes(c.key)} onChange={() => toggle(c.key)} />
              {c.label}
            </label>
          ))}
        </fieldset>
        <TextField
          label="Why you approve it"
          value={reason}
          onChange={setReason}
          required
          hint={`At least ${minReason} characters.`}
        />
      </Modal>
    </>
  );
}
