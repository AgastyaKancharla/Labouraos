import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../components/Button';
import { Modal } from '../../components/Modal';
import { useToast } from '../../components/Toast';
import { SelectField, TextField } from '../../components/fields';
import { api } from '../../lib/api/client';
import { ApiError } from '../../lib/api/errors';

/**
 * Deactivating a call agent, and "Move open work" for one already switched off (owner, 28 Dec 2026): the dialog shows what
 * they still hold and asks who takes it. The server moves it in one go.
 */
export interface OpenWorkAnswer {
  counts: { missedCalls: number; callTasks: number; followUps: number; callbackLeads: number; chats: number; partnerLeads: number; signups: number };
  total: number;
  takers: { id: string; code: string; name: string; parked: boolean }[];
}

/** "57 missed calls, 3 follow-ups, 12 chats". */
export function openWorkWords(c: OpenWorkAnswer['counts']): string {
  const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
  const parts = [n(c.missedCalls, 'missed call', 'missed calls'), n(c.callTasks + c.followUps + c.callbackLeads, 'follow-up', 'follow-ups'), n(c.chats, 'chat', 'chats')];
  if (c.partnerLeads) parts.push(n(c.partnerLeads, 'partner lead', 'partner leads'));
  if (c.signups) parts.push(n(c.signups, 'app sign-up', 'app sign-ups'));
  return parts.join(', ');
}

interface Props {
  id: string;
  name: string;
  /** 'deactivate': switch the login off and move in one step. 'move': the login is already off. */
  mode: 'deactivate' | 'move';
  /** A Manager says why they are deactivating. */
  reasonLabel?: string;
}

export function OpenWorkButton({ id, name, mode, reasonLabel }: Props) {
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState('');
  const [reason, setReason] = useState('');
  const toast = useToast();
  const qc = useQueryClient();
  const work = useQuery({ queryKey: ['staff', id, 'open-work'], queryFn: () => api.get<OpenWorkAnswer>(`/staff/${id}/open-work`), enabled: open, staleTime: 0 });
  const data = work.data;
  const total = data?.total ?? 0;
  const moving = mode === 'move';
  const close = () => {
    setOpen(false);
    setTo('');
    setReason('');
  };
  const run = useMutation({
    mutationFn: () =>
      moving
        ? api.post(`/staff/${id}/move-open-work`, { toStaffId: to })
        : api.post(`/staff/${id}/deactivate`, { ...(reasonLabel ? { reason: reason.trim() } : {}), ...(total > 0 ? { moveToStaffId: to } : {}) }),
    onSuccess: async () => {
      toast.success(moving ? `${name}'s open work is moved` : `${name} is deactivated`);
      await qc.invalidateQueries();
      close();
    },
    onError: (e) => {
      toast.error(e instanceof ApiError ? e.message : 'Something went wrong. Try again.');
      void qc.invalidateQueries();
    },
  });
  const label = moving ? 'Move open work' : 'Deactivate';
  // Never confirm before the counts are in, and never leave work behind: with something open, someone must be picked.
  const blocked = !data || (total > 0 && !to) || (moving && total === 0) || Boolean(reasonLabel && !reason.trim());
  return (
    <>
      <Button variant={moving ? 'secondary' : 'danger'} onClick={() => setOpen(true)}>
        {label}
      </Button>
      <Modal
        open={open}
        onClose={close}
        title={moving ? `Move open work · ${name}` : `Deactivate ${name}`}
        dismissible={!run.isPending}
        footer={
          <>
            <Button onClick={close} disabled={run.isPending}>
              Cancel
            </Button>
            <Button variant={moving ? 'primary' : 'danger'} onClick={() => run.mutate()} loading={run.isPending} disabled={blocked || run.isPending}>
              {label}
            </Button>
          </>
        }
      >
        {!moving && <p style={{ marginTop: 0 }}>For someone who has left. Their records stay; they can never sign in again unless reactivated.</p>}
        {work.isError && <p role="alert">Could not read their open work. Close and try again.</p>}
        {!data && !work.isError && <p>Counting their open work…</p>}
        {data && total === 0 && <p>No open work to move.</p>}
        {data && total > 0 && (
          <>
            <p data-testid="open-work-counts">
              Still open with them: <b>{openWorkWords(data.counts)}</b>
            </p>
            {data.takers.length === 0 ? (
              <p role="alert">There is no active call agent to take it. Add one, or wait until they have signed in.</p>
            ) : (
              <SelectField
                label="Move their open work to:"
                value={to}
                onChange={setTo}
                placeholder="Choose"
                required
                options={data.takers.map((t) => ({ value: t.id, label: `${t.name} · ${t.code}${t.parked ? ' (parked list)' : ''}` }))}
              />
            )}
          </>
        )}
        {reasonLabel && <TextField label={reasonLabel} value={reason} onChange={setReason} required />}
      </Modal>
    </>
  );
}
