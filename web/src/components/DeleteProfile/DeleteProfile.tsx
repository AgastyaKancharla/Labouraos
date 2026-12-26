import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../auth/AuthProvider';
import { Button } from '../Button';
import { Modal } from '../Modal';
import { RowMenu } from '../RowMenu';
import { SelectField, TextField } from '../fields';
import { useToast } from '../Toast';
import { ApiError } from '../../lib/api/errors';
import { askToDelete, DELETE_REASONS, eraseProfile, useEraseCheck, type DeleteKind, type DeleteReason } from './api';

/**
 * "Delete profile" / "Ask to delete" (owner, 26 Dec 2026) for a job seeker or a business, on every screen that shows one.
 *
 * - CEO and Manager: "Delete profile". A dialog says what goes and what stays, lists anything that stands in the way
 *   (the server's one check, in plain words), and asks for the code (JS-00123) to be typed. The server checks the role,
 *   the Manager's own tree and the blockers again.
 * - Call agent, field agent, Team Lead: "Ask to delete" with a reason. Nothing is deleted; the CEO decides on C-Privacy.
 * - Any other role (HR, Finance, Quality): nothing at all.
 *
 * Mounted as ONE line on a profile page (<DeleteProfileButton … />) or a row (<DeleteProfileMenu … />).
 */
export type DeleteMode = 'delete' | 'ask';

/** What this login does with a profile: delete it, ask the CEO, or nothing. */
export function useDeleteMode(): DeleteMode | null {
  const role = useAuth().session?.staff.role;
  if (role === 'ceo' || role === 'manager') return 'delete';
  if (role === 'call_agent' || role === 'field_agent' || role === 'team_lead') return 'ask';
  return null;
}

export interface DeleteTarget {
  kind: DeleteKind;
  /** The record's id (or its code). */
  id: string;
  /** JS-00123 or BZ-00045: shown and typed; the only name the dialog uses. */
  code: string;
}

export function modeLabel(mode: DeleteMode): string {
  return mode === 'delete' ? 'Delete profile' : 'Ask to delete';
}

const WHAT = (code: string) => `This removes the name, phone numbers, photo and ID details of ${code} for ever. Payments and invoices stay. It cannot be undone.`;

function Blockers({ reasons, intro }: { reasons: Array<{ code: string; text: string }>; intro: string }) {
  if (!reasons.length) return null;
  return (
    <div className="warn" role="alert" data-testid="delete-blockers">
      <p style={{ margin: '0 0 6px' }}>{intro}</p>
      <ul style={{ margin: 0, paddingLeft: 18 }}>
        {reasons.map((r) => (
          <li key={r.code}>{r.text}</li>
        ))}
      </ul>
    </div>
  );
}

function messageOf(e: unknown, fallback: string): string {
  if (e instanceof ApiError) return e.message;
  return e instanceof Error && e.message ? e.message : fallback;
}

/** CEO / Manager: the confirm dialog. */
export function DeleteProfileDialog({ target, open, onClose, onDone }: { target: DeleteTarget; open: boolean; onClose: () => void; onDone?: () => void }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [typed, setTyped] = useState('');
  const check = useEraseCheck(target.kind, target.id, open);
  const reasons = check.data?.reasons ?? [];
  const mutation = useMutation({
    mutationFn: () => eraseProfile(target.kind, target.id),
    onSuccess: async () => {
      toast.success(`${target.code} is deleted. Payments and invoices stay.`);
      onClose();
      setTyped('');
      await queryClient.invalidateQueries();
      onDone?.();
    },
    // 409: something stands in the way (every reason is in the message); show it and read the list again.
    onError: (e) => {
      toast.error(messageOf(e, 'Could not delete the profile. Try again.'));
      void check.refetch();
    },
  });
  const matches = typed.trim().toUpperCase() === target.code.toUpperCase();
  const close = () => {
    if (mutation.isPending) return;
    setTyped('');
    onClose();
  };
  return (
    <Modal
      open={open}
      onClose={close}
      dismissible={!mutation.isPending}
      title="Delete profile"
      footer={
        <>
          <Button onClick={close} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button variant="danger" onClick={() => mutation.mutate()} loading={mutation.isPending} disabled={!matches || check.isPending || Boolean(check.error) || Boolean(check.data?.blocked)}>
            Delete profile
          </Button>
        </>
      }
    >
      <p style={{ marginTop: 0 }} data-testid="delete-what">{WHAT(target.code)}</p>
      {check.error ? <p className="warn" role="alert">{messageOf(check.error, 'Could not check this profile. Try again.')}</p> : null}
      <Blockers reasons={reasons} intro={`${target.code} cannot be deleted yet:`} />
      <TextField
        label={`Type ${target.code} to confirm`}
        value={typed}
        onChange={setTyped}
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        disabled={Boolean(check.data?.blocked)}
      />
    </Modal>
  );
}

/** Call agent / field agent / Team Lead: the reason dialog. */
export function AskToDeleteDialog({ target, open, onClose }: { target: DeleteTarget; open: boolean; onClose: () => void }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState<DeleteReason | ''>('');
  const [note, setNote] = useState('');
  const check = useEraseCheck(target.kind, target.id, open);
  const reasons = check.data?.reasons ?? [];
  const needsNote = reason === 'other';
  const mutation = useMutation({
    mutationFn: () => askToDelete(target.kind, target.id, { reason: reason as DeleteReason, ...(note.trim() ? { note: note.trim() } : {}) }),
    onSuccess: async (res) => {
      toast.success(res.alreadyAsked ? `The CEO was already asked about ${target.code}.` : `Asked. The CEO will decide on ${target.code}. Nothing is deleted yet.`);
      onClose();
      setReason('');
      setNote('');
      await queryClient.invalidateQueries({ queryKey: ['profile-deletions'] });
    },
    onError: (e) => toast.error(messageOf(e, 'Could not send the request. Try again.')),
  });
  const close = () => {
    if (mutation.isPending) return;
    onClose();
  };
  const ready = Boolean(reason) && (!needsNote || note.trim().length >= 3);
  return (
    <Modal
      open={open}
      onClose={close}
      dismissible={!mutation.isPending}
      title="Ask to delete"
      footer={
        <>
          <Button onClick={close} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => mutation.mutate()} loading={mutation.isPending} disabled={!ready}>
            Ask the CEO
          </Button>
        </>
      }
    >
      <p style={{ marginTop: 0 }} data-testid="ask-what">
        The CEO decides. Nothing is deleted until the CEO approves. If approved, the name, phone numbers, photo and ID details of {target.code} are removed for ever. Payments and invoices stay.
      </p>
      <Blockers reasons={reasons} intro="For now it could not be deleted, because:" />
      <SelectField label="Why delete it?" value={reason} onChange={setReason} options={DELETE_REASONS} placeholder="Choose why" required searchable={false} />
      <TextField
        label={needsNote ? 'Write why' : 'Anything the CEO should know (optional)'}
        value={note}
        onChange={setNote}
        required={needsNote}
        maxLength={300}
        hint="No phone numbers or ID numbers. Use the code."
      />
    </Modal>
  );
}

/** One button and its dialog; the whole of the feature on a profile page. Renders nothing for roles that cannot delete or ask. */
export function DeleteProfileButton({ kind, id, code, onDone }: DeleteTarget & { onDone?: () => void }) {
  const mode = useDeleteMode();
  const [open, setOpen] = useState(false);
  const [gone, setGone] = useState(false);
  if (!mode || gone || !id || !code) return null;
  const target = { kind, id, code };
  return (
    <>
      <Button variant={mode === 'delete' ? 'danger' : 'secondary'} onClick={() => setOpen(true)} data-testid="delete-profile-button">
        {modeLabel(mode)}
      </Button>
      {mode === 'delete' ? (
        <DeleteProfileDialog
          target={target}
          open={open}
          onClose={() => setOpen(false)}
          onDone={() => {
            setGone(true);
            onDone?.();
          }}
        />
      ) : (
        <AskToDeleteDialog target={target} open={open} onClose={() => setOpen(false)} />
      )}
    </>
  );
}

/**
 * The same action in a list row: a "More ▾" menu (the row itself stays a link, so a click here never opens the profile).
 * Renders nothing for roles that cannot delete or ask.
 */
export function DeleteProfileMenu({ kind, id, code, name }: DeleteTarget & { name?: string }) {
  const mode = useDeleteMode();
  const [open, setOpen] = useState(false);
  const [gone, setGone] = useState(false);
  if (!mode || gone || !id || !code) return null;
  const target = { kind, id, code };
  return (
    <span className="lb-delete-menu" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} style={{ display: 'inline-flex' }} data-testid={`delete-menu-${code}`}>
      <RowMenu label="More" name={name ?? code}>
        <Button variant={mode === 'delete' ? 'danger' : 'secondary'} onClick={() => setOpen(true)}>
          {modeLabel(mode)}
        </Button>
      </RowMenu>
      {mode === 'delete' ? (
        <DeleteProfileDialog target={target} open={open} onClose={() => setOpen(false)} onDone={() => setGone(true)} />
      ) : (
        <AskToDeleteDialog target={target} open={open} onClose={() => setOpen(false)} />
      )}
    </span>
  );
}
