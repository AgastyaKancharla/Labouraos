import './ceo.css';
import { useRef, useState, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, type ButtonVariant } from '../../../components/Button';
import { Modal } from '../../../components/Modal';
import { TextField, SelectField, type SelectOption } from '../../../components/fields';
import { useToast } from '../../../components/Toast';
import { ApiError } from '../../../lib/api/errors';
import { api } from '../../../lib/api/client';

/**
 * A button that opens a confirm step (optionally asking for a reason and a
 * choice), calls the API, shows the result as a toast and refreshes every
 * CEO screen's data.
 */
export function ActionButton({
  label,
  title,
  description,
  variant = 'secondary',
  confirmLabel,
  reason,
  choice,
  run,
  success,
  disabled,
}: {
  label: ReactNode;
  title: string;
  description?: ReactNode;
  variant?: ButtonVariant;
  confirmLabel?: string;
  /** Ask for a written reason (required when true). */
  reason?: boolean | {
    label: string;
    required?: boolean;
    /** A message when the text is not acceptable (shown once the box is left; the confirm button stays grey). */
    validate?: (text: string) => string | null;
    inputMode?: 'text' | 'numeric' | 'tel';
  };
  choice?: { label: string; options: SelectOption[]; initial?: string };
  run: (input: { reason: string; choice: string }) => Promise<unknown>;
  success: string | ((result: unknown) => string);
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [touched, setTouched] = useState(false);
  const [picked, setPicked] = useState(choice?.initial ?? choice?.options[0]?.value ?? '');
  const toast = useToast();
  const queryClient = useQueryClient();
  // Options can arrive after the button first renders; fall back to the first one then.
  const chosen = choice && choice.options.some((o) => o.value === picked) ? picked : (choice?.initial ?? choice?.options[0]?.value ?? '');
  const reasonCfg = reason === true ? { label: 'Reason', required: true } : reason || null;
  // One decision per click: a second click while the first is still running (or the screen is
  // still reading the new state) is ignored, so nothing is decided twice (TL / Manager test, 5 Dec).
  const busy = useRef(false);
  const mutation = useMutation({
    mutationFn: () => run({ reason: text.trim(), choice: chosen }),
    onSuccess: async (result) => {
      toast.success(typeof success === 'function' ? success(result) : success);
      // Wait for the screens to read the new state, then close: the old row never lingers.
      await queryClient.invalidateQueries();
      setOpen(false);
      setText('');
    },
    // A refused action (already decided by someone else, no longer allowed) refreshes too, so the stale row goes.
    onError: (e) => {
      toast.error(e instanceof ApiError ? e.message : 'Something went wrong. Try again.');
      void queryClient.invalidateQueries();
    },
    onSettled: () => {
      busy.current = false;
    },
  });
  const submit = () => {
    if (busy.current) return;
    busy.current = true;
    mutation.mutate();
  };
  const missingReason = Boolean(reasonCfg?.required && !text.trim());
  const invalidText = text.trim() && reasonCfg?.validate ? reasonCfg.validate(text.trim()) : null;
  return (
    <>
      <Button variant={variant} onClick={() => setOpen(true)} disabled={disabled}>
        {label}
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={title}
        dismissible={!mutation.isPending}
        footer={
          <>
            <Button onClick={() => setOpen(false)} disabled={mutation.isPending}>
              Cancel
            </Button>
            <Button variant={variant === 'secondary' ? 'primary' : variant} onClick={submit} loading={mutation.isPending} disabled={missingReason || Boolean(invalidText) || (choice ? !chosen : false)}>
              {confirmLabel ?? title}
            </Button>
          </>
        }
      >
        {description && <p style={{ marginTop: 0 }}>{description}</p>}
        {choice && <SelectField label={choice.label} value={chosen} onChange={setPicked} options={choice.options} />}
        {reasonCfg && (
          <TextField
            label={reasonCfg.label}
            value={text}
            onChange={setText}
            onBlur={() => setTouched(true)}
            required={reasonCfg.required}
            inputMode={reasonCfg.inputMode}
            error={touched && invalidText ? invalidText : undefined}
          />
        )}
      </Modal>
    </>
  );
}

/**
 * 3 Dec 2026 (test round): correct a job seeker's name once money is involved. The call agent's page
 * says "Editing is locked because he has paid. To correct something, ask your Team Lead", so the
 * Team Lead (and the Manager or CEO) does it here, with a reason kept in the audit log. Typical use:
 * the registered name differs from the name on his ID (a newer Aadhaar check then matches).
 */
export function CorrectNameButton({ jobSeekerId, currentName }: { jobSeekerId: string; currentName: string }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(currentName);
  const [reason, setReason] = useState('');
  const toast = useToast();
  const queryClient = useQueryClient();
  const trimmed = name.trim().replace(/\s+/g, ' ');
  const busy = useRef(false);
  const mutation = useMutation({
    mutationFn: () => api.patch(`/job-seekers/${encodeURIComponent(jobSeekerId)}`, { name: trimmed, reason: reason.trim() }),
    onSuccess: async () => {
      toast.success('Name corrected');
      // The heading, the History card and every list read the new name before the box closes.
      await queryClient.invalidateQueries();
      setOpen(false);
      setReason('');
    },
    onError: (e) => {
      toast.error(e instanceof ApiError ? e.message : 'Something went wrong. Try again.');
      void queryClient.invalidateQueries();
    },
    onSettled: () => {
      busy.current = false;
    },
  });
  const submit = () => {
    if (busy.current) return;
    busy.current = true;
    mutation.mutate();
  };
  const ready = trimmed.length >= 2 && trimmed !== currentName && reason.trim().length > 0;
  return (
    <>
      <Button onClick={() => { setName(currentName); setOpen(true); }}>Correct the name</Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Correct the name"
        dismissible={!mutation.isPending}
        footer={
          <>
            <Button onClick={() => setOpen(false)} disabled={mutation.isPending}>
              Cancel
            </Button>
            <Button variant="primary" onClick={submit} loading={mutation.isPending} disabled={!ready}>
              Save the name
            </Button>
          </>
        }
      >
        <p style={{ marginTop: 0 }}>Type the name exactly as it is on their ID. The change and your reason are kept in the audit log.</p>
        <TextField label="Full name" value={name} onChange={setName} required />
        <TextField label="Reason" value={reason} onChange={setReason} required />
      </Modal>
    </>
  );
}

