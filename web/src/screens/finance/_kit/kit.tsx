import { useState, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, type ButtonVariant } from '../../../components/Button';
import { Modal } from '../../../components/Modal';
import { DateField, MoneyField, SelectField, TextField, type SelectOption } from '../../../components/fields';
import { useToast } from '../../../components/Toast';
import { ApiError } from '../../../lib/api/errors';
import './fin.css';

/**
 * A field's live check (NB-11 / NB-14, 5 Dec 2026): an error message shown under the field, and the
 * confirm button stays disabled while any field has one. The server checks the same.
 */
type FieldCheck = (value: string | number | null, values: FormValues) => string | undefined;

/** One input in a FormAction's confirm step. */
export type FormFieldDef =
  | { name: string; kind: 'text'; label: string; required?: boolean; hint?: string; placeholder?: string; initial?: string; inputMode?: 'numeric' | 'text'; warn?: (value: string) => string | undefined; check?: FieldCheck }
  | { name: string; kind: 'money'; label: string; required?: boolean; hint?: string; initial?: number | null; check?: FieldCheck }
  | { name: string; kind: 'select'; label: string; options: SelectOption[]; required?: boolean; initial?: string; check?: FieldCheck; placeholder?: string }
  | { name: string; kind: 'date'; label: string; required?: boolean; hint?: string; initial?: string; max?: string; check?: FieldCheck };

/** "Keep it under N characters" (the server's limit for reasons and names). */
export function maxChars(max: number): FieldCheck {
  return (v) => (typeof v === 'string' && v.trim().length > max ? `Keep it to ${max} characters (now ${v.trim().length})` : undefined);
}

export type FormValues = Record<string, string | number | null>;

/**
 * A button that opens a confirm step with a few inputs, calls the API, shows
 * the result as a toast and refreshes every screen's data. Every Finance
 * action goes through one of these, so each one gives a result.
 */
export function FormAction({
  label,
  title,
  description,
  variant = 'secondary',
  size,
  confirmLabel,
  fields = [],
  run,
  success,
  disabled,
}: {
  label: ReactNode;
  title: string;
  description?: ReactNode;
  variant?: ButtonVariant;
  size?: 'compact' | 'regular';
  confirmLabel?: string;
  fields?: FormFieldDef[];
  run: (values: FormValues) => Promise<unknown>;
  success: string | ((result: unknown) => string);
  disabled?: boolean;
}) {
  // A select starts on its first option, unless it has a `placeholder`: then it starts empty ("Choose…") and a required one keeps the confirm button off until a real choice is made.
  const initial = (): FormValues => Object.fromEntries(fields.map((f) => [f.name, f.kind === 'money' ? (f.initial ?? null) : f.kind === 'select' ? (f.initial ?? (f.placeholder ? '' : (f.options[0]?.value ?? ''))) : (f.initial ?? '')]));
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<FormValues>(initial);
  const toast = useToast();
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: () => run(values),
    onSuccess: (result) => {
      toast.success(typeof success === 'function' ? success(result) : success);
      setOpen(false);
      setValues(initial());
      void queryClient.invalidateQueries();
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Something went wrong. Try again.'),
  });
  const errors: Record<string, string | undefined> = Object.fromEntries(fields.map((f) => [f.name, f.check?.(values[f.name] ?? null, values)]));
  const missing = fields.some((f) => (f.required && (values[f.name] === null || values[f.name] === '')) || Boolean(errors[f.name]));
  const set = (name: string, v: string | number | null) => setValues((old) => ({ ...old, [name]: v }));
  return (
    <>
      <Button variant={variant} size={size} onClick={() => setOpen(true)} disabled={disabled}>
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
            <Button variant={variant === 'secondary' ? 'primary' : variant} onClick={() => mutation.mutate()} loading={mutation.isPending} disabled={missing}>
              {confirmLabel ?? title}
            </Button>
          </>
        }
      >
        {description && <div style={{ marginTop: 0, marginBottom: 12, fontSize: 13.5 }}>{description}</div>}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {fields.map((f) =>
            f.kind === 'money' ? (
              <MoneyField key={f.name} label={f.label} value={(values[f.name] as number | null) ?? null} onChange={(v) => set(f.name, v)} required={f.required} hint={f.hint} error={errors[f.name]} />
            ) : f.kind === 'date' ? (
              <DateField key={f.name} label={f.label} value={String(values[f.name] ?? '')} onChange={(v) => set(f.name, v)} required={f.required} hint={f.hint} max={f.max} error={errors[f.name]} />
            ) : f.kind === 'select' ? (
              <SelectField key={f.name} label={f.label} value={String(values[f.name] ?? '')} onChange={(v) => set(f.name, v)} options={f.options} required={f.required} placeholder={f.placeholder} />
            ) : (
              <TextField
                key={f.name}
                label={f.label}
                value={String(values[f.name] ?? '')}
                onChange={(v) => set(f.name, v)}
                required={f.required}
                hint={f.warn?.(String(values[f.name] ?? '')) ?? f.hint}
                error={errors[f.name]}
                placeholder={f.placeholder}
                inputMode={f.inputMode}
              />
            ),
          )}
        </div>
      </Modal>
    </>
  );
}

/** The design's footnote line under a list. */
export function Note({ children }: { children: ReactNode }) {
  return <div className="fin-note">{children}</div>;
}

/** "Waiting · 5 days", "1 day". */
export function days(n: number): string {
  return `${n} day${n === 1 ? '' : 's'}`;
}

/**
 * 5 Dec 2026 (S9): what the screen says about a typed UTR. The server refuses anything that is not
 * 6 to 30 letters and numbers; a UPI / IMPS UTR is exactly 12 digits, so anything else gets a
 * "check it" note before it is saved (NEFT / RTGS references are longer and have letters).
 */
export function utrWarning(value: string): string | undefined {
  const v = value.replace(/\s+/g, '');
  if (!v) return undefined;
  if (!/^[A-Za-z0-9]{6,30}$/.test(v)) return '⚠ Not a UTR: 6 to 30 letters and numbers only (a UPI / IMPS UTR is 12 digits). The server will refuse it.';
  if (!/^\d{12}$/.test(v)) return `⚠ ${v.length} characters, not the 12 digits of a UPI / IMPS UTR. Fine for a NEFT / RTGS reference — check it against the bank before saving.`;
  return undefined;
}

/** A UTR input with the shape note (S9). */
export function utrField(name: string, label: string, required = true): FormFieldDef {
  return { name, kind: 'text', label, required, placeholder: '12-digit UTR', inputMode: 'text', hint: 'UPI / IMPS: 12 digits · NEFT / RTGS: the bank reference', warn: utrWarning };
}

/** "Paid on" (5 Dec 2026): the day the money left the bank, today (IST) unless changed. */
export function paidOnField(todayIst: string, name = 'paidOn'): FormFieldDef {
  return { name, kind: 'date', label: 'Paid on', required: true, initial: todayIst, max: todayIst, hint: 'The day the money left the bank (paid last evening? pick yesterday)' };
}
