import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { Modal } from '../../../components/Modal';
import { DateField, FieldShell, MoneyField, TextField } from '../../../components/fields';
import { useToast } from '../../../components/Toast';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { formatINR } from '../../../lib/format/money';
import { istDateKey, istMinutesOfDay } from '../../../lib/format/date';
import { useNow } from '../../../lib/useNow';
import { useT } from '../../../i18n/I18nProvider';
import { FormAction, utrWarning } from './kit';

/**
 * "Add from statement" — Finance types one credit from the bank statement
 * (POST /payments/bank-credits, Finance and CEO only, audited). Until the
 * bank sends its statement automatically, this is how money that landed is
 * put in the books. The same UTR twice is refused by the server; the credit
 * is then matched (FN-Match), returned, or set aside like any other.
 */
/** Minutes since midnight of an <input type="time"> value ("HH:MM"); NaN when it is not a time. */
function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function AddFromStatement({ variant = 'primary' }: { variant?: 'primary' | 'secondary' }) {
  const t = useT();
  const now = useNow(60_000);
  // Both in India time: at 00:10 IST on 4 Dec, today is 4 Dec and the time is 00:10.
  const today = istDateKey(now);
  const minuteNow = istMinutesOfDay(now);
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(today);
  const [time, setTime] = useState('');
  const [amountPaise, setAmountPaise] = useState<number | null>(null);
  const [utr, setUtr] = useState('');
  const [payerName, setPayerName] = useState('');
  const [remark, setRemark] = useState('');
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const queryClient = useQueryClient();
  const reset = () => {
    setDate(today);
    setTime('');
    setAmountPaise(null);
    setUtr('');
    setPayerName('');
    setRemark('');
    setError(null);
  };
  const mutation = useMutation({
    mutationFn: () =>
      api.post<{ match?: { status: string; paymentId: string | null }; closedDay?: string | null }>('/payments/bank-credits', {
        bankUtr: utr.trim(),
        amountPaise,
        // The statement's date and time are Indian time. With no time, the date alone:
        // the server books today at the moment it is added, an earlier day at that day's end (never a made-up noon).
        receivedAt: time ? `${date}T${time}:00+05:30` : date,
        payerName: payerName.trim() || undefined,
        remark: remark.trim() || undefined,
      }),
    onSuccess: (res) => {
      const matched = res?.match?.status === 'succeeded';
      toast.success(`${formatINR(amountPaise ?? 0)} added from the statement · UTR ${utr.replace(/\s+/g, '').toUpperCase()}${matched ? ' · matched by its reference' : ''}`);
      // The bank day was already closed: its closing no longer agrees with the books.
      if (res?.closedDay) toast.error(`${res.closedDay} was already closed with the statement's balance. Check that day on Bank: it is marked as changed.`);
      setOpen(false);
      reset();
      void queryClient.invalidateQueries();
    },
    onError: (e) =>
      setError(
        e instanceof ApiError
          ? e.status === 409
            ? `UTR ${utr.replace(/\s+/g, '').toUpperCase()} is already in the books. Each statement line is added once.`
            : /receivedAt cannot be in the future/.test(e.message)
              ? t('statement.laterThanNow')
              : e.message
          : 'Something went wrong. Try again.',
      ),
  });
  const future = date > today;
  // A time later than now on today's date (both IST).
  const laterThanNow = !future && date === today && time !== '' && minutesOf(time) > minuteNow;
  const missing = !date || !utr.trim() || !amountPaise || amountPaise <= 0 || future || laterThanNow;
  const openForm = () => {
    // A page left open since yesterday starts the form on today (IST), unless something was typed.
    if (!utr.trim() && !amountPaise && !time) setDate(today);
    setOpen(true);
  };
  return (
    <>
      <Button variant={variant} onClick={openForm}>
        Add from statement
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Add a credit from the bank statement"
        dismissible={!mutation.isPending}
        footer={
          <>
            <Button onClick={() => setOpen(false)} disabled={mutation.isPending}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => { setError(null); mutation.mutate(); }} loading={mutation.isPending} disabled={missing}>
              Add the credit
            </Button>
          </>
        }
      >
        <div style={{ marginTop: 0, marginBottom: 12, fontSize: 13.5 }}>
          Copy one line from the statement exactly. It is matched automatically if the note carries a payment reference; otherwise it waits under Money in for you to match, return or set aside. It is logged with your name.
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="fin-form">
            <DateField label="Date on the statement" value={date} onChange={setDate} max={today} required error={future ? 'The date cannot be in the future' : undefined} />
            <FieldShell label="Time (if shown)" hint="Leave empty if the statement shows no time" error={laterThanNow ? t('statement.laterThanNow') : undefined}>
              {({ inputId, describedBy }) => <input id={inputId} type="time" value={time} onChange={(e) => setTime(e.target.value)} aria-describedby={describedBy} />}
            </FieldShell>
          </div>
          <MoneyField label="Amount credited" value={amountPaise} onChange={setAmountPaise} required mustBePositive />
          <TextField label="UTR / reference" value={utr} onChange={setUtr} required placeholder="12-digit UTR" hint={utrWarning(utr) ?? "The bank's reference for this line (spaces are ignored). The same UTR is never added twice."} />
          <TextField label="Payer name (if shown)" value={payerName} onChange={setPayerName} />
          <TextField label="Narration / note" value={remark} onChange={setRemark} hint="Copy it as written; a payment reference here matches it automatically" />
          {error && (
            <p className="vno" role="alert" style={{ margin: 0 }}>
              {error}
            </p>
          )}
        </div>
      </Modal>
    </>
  );
}

/**
 * "Set aside" — the credit is not Laboura's money (a personal transfer, a
 * wrong account): POST /payments/bank-credits/:id/ignore with a required
 * reason (Finance and CEO, audited; its open mismatch flags close with the
 * same reason). It cannot be undone, and a matched credit can't be set aside.
 */
export function SetAside({ id, amountPaise, size = 'compact' }: { id: string; amountPaise: number; size?: 'compact' | 'regular' }) {
  return (
    <FormAction
      label="Set aside"
      size={size}
      title={`Set ${formatINR(amountPaise)} aside`}
      description="Only for money that is not Laboura's (a personal transfer, a payment meant for another account). If someone paid Laboura by mistake, return it instead. Setting aside can't be undone; it is logged with your name and reason."
      fields={[{ name: 'reason', kind: 'text', label: 'Why this is not Laboura’s money', required: true, placeholder: 'e.g. owner’s rent sent to the wrong account' }]}
      confirmLabel="Set it aside"
      run={(v) => api.post(`/payments/bank-credits/${encodeURIComponent(id)}/ignore`, { reason: String(v.reason).trim() })}
      success="Set aside — not Laboura's money"
    />
  );
}

/**
 * "Undo set-aside" — the CEO only (owner decision 14 Nov): the credit goes back
 * to "not matched", counted as received again, with a required reason
 * (POST /payments/bank-credits/:id/undo-set-aside; refused in a closed month).
 */
export function UndoSetAside({ id, amountPaise, size = 'compact' }: { id: string; amountPaise: number; size?: 'compact' | 'regular' }) {
  return (
    <FormAction
      label="Undo set-aside"
      size={size}
      title={`Undo the set-aside of ${formatINR(amountPaise)}`}
      description="The credit goes back to “not matched”: it counts as received again and Finance matches or returns it. It is logged with your name and reason."
      fields={[{ name: 'reason', kind: 'text', label: 'Why it is undone', required: true }]}
      confirmLabel="Undo set-aside"
      run={(v) => api.post(`/payments/bank-credits/${encodeURIComponent(id)}/undo-set-aside`, { reason: String(v.reason).trim() })}
      success="Set-aside undone · the credit is back with Finance"
    />
  );
}

interface StatementPreviewRow {
  line: number;
  kind: string;
  receivedAt: string | null;
  amountPaise: number | null;
  utr: string | null;
  status: 'new' | 'already_in_books' | 'repeated_in_file' | 'money_out' | 'unreadable';
  note: string | null;
}
interface StatementPreview {
  rows: StatementPreviewRow[];
  columns: string[];
  counts: Record<StatementPreviewRow['status'], number>;
  newTotalPaise: number;
}
interface StatementImportResult {
  added: number;
  matched: number;
  alreadyInBooks: number;
  failed: number;
  rows: { line: number; utr: string; result: string; note: string | null }[];
}

/** The file's text (FileReader, so it also works where File.text() is missing). */
function readFileText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the file'));
    reader.readAsText(file);
  });
}

const STATUS_WORDS: Record<StatementPreviewRow['status'], string> = {
  new: 'Will be added',
  already_in_books: 'Already in the books',
  repeated_in_file: 'Repeated in this file',
  money_out: 'Money out (skipped)',
  unreadable: 'Cannot read',
};

/**
 * "Upload statement" (10 Dec 2026): Finance picks the bank's CSV, sees every line and what would happen to it, then adds
 * all the new credits at once. Each credit goes through the same checks and automatic matching as one typed with
 * "Add from statement" (POST /payments/bank-credits/statement/preview, then /import). Nothing is added at the preview.
 */
export function UploadStatement({ variant = 'secondary' }: { variant?: 'primary' | 'secondary' }) {
  const [open, setOpen] = useState(false);
  const [csv, setCsv] = useState<string | null>(null);
  const [fileName, setFileName] = useState('');
  const [preview, setPreview] = useState<StatementPreview | null>(null);
  const [done, setDone] = useState<StatementImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const queryClient = useQueryClient();
  const reset = () => {
    setCsv(null);
    setFileName('');
    setPreview(null);
    setDone(null);
    setError(null);
  };
  const close = () => {
    setOpen(false);
    reset();
  };
  const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Try again.');
  const check = useMutation({
    mutationFn: (text: string) => api.post<StatementPreview>('/payments/bank-credits/statement/preview', { csv: text }),
    onSuccess: (res) => {
      setPreview(res);
      setError(null);
    },
    onError: (e) => {
      setPreview(null);
      setError(messageOf(e));
    },
  });
  const add = useMutation({
    mutationFn: () => api.post<StatementImportResult>('/payments/bank-credits/statement/import', { csv }),
    onSuccess: (res) => {
      setDone(res);
      setPreview(null);
      toast.success(`${res.added} ${res.added === 1 ? 'credit' : 'credits'} added from the statement${res.matched ? ` · ${res.matched} matched by reference` : ''}`);
      void queryClient.invalidateQueries();
    },
    onError: (e) => setError(messageOf(e)),
  });
  const pick = async (file: File | undefined) => {
    reset();
    if (!file) return;
    setFileName(file.name);
    try {
      const text = await readFileText(file);
      setCsv(text);
      check.mutate(text);
    } catch {
      setError('Could not read that file. Choose the CSV downloaded from the bank.');
    }
  };
  const newCount = preview?.counts.new ?? 0;
  return (
    <>
      <Button variant={variant} onClick={() => setOpen(true)}>
        Upload statement
      </Button>
      <Modal
        open={open}
        onClose={close}
        title="Upload the bank statement"
        dismissible={!add.isPending}
        footer={
          <>
            <Button onClick={close} disabled={add.isPending}>{done ? 'Close' : 'Cancel'}</Button>
            {!done && (
              <Button variant="primary" onClick={() => { setError(null); add.mutate(); }} loading={add.isPending} disabled={!preview || newCount === 0}>
                {newCount > 0 ? `Add ${newCount} ${newCount === 1 ? 'credit' : 'credits'} (${formatINR(preview?.newTotalPaise ?? 0)})` : 'Nothing new to add'}
              </Button>
            )}
          </>
        }
      >
        <div style={{ marginTop: 0, marginBottom: 12, fontSize: 13.5 }}>
          Choose the CSV file downloaded from the bank. Money-in lines are added one by one, each matched by the payment reference in its note when there is one.
          Lines already in the books are skipped, so uploading an overlapping file is safe. Up to about 800 lines at a time.
        </div>
        {!done && (
          <FieldShell label="Statement file (CSV)">
            {({ inputId, describedBy }) => (
              <input id={inputId} type="file" accept=".csv,.txt,text/csv" aria-describedby={describedBy} onChange={(e) => void pick(e.target.files?.[0])} />
            )}
          </FieldShell>
        )}
        {check.isPending && <p style={{ margin: '8px 0' }}>Reading {fileName}…</p>}
        {error && (
          <p className="vno" role="alert" style={{ margin: '8px 0' }}>
            {error}
          </p>
        )}
        {preview && (
          <div data-testid="statement-preview">
            <p style={{ margin: '10px 0' }}>
              <strong>{preview.counts.new}</strong> new · {preview.counts.already_in_books + preview.counts.repeated_in_file} already in the books · {preview.counts.money_out} money out skipped
              {preview.counts.unreadable > 0 ? <> · <strong style={{ color: 'var(--tomato, #c0392b)' }}>{preview.counts.unreadable} cannot be read</strong></> : null}
            </p>
            <div style={{ maxHeight: 280, overflow: 'auto' }}>
              <table style={{ width: '100%', fontSize: 13 }}>
                <caption className="sr-only">Lines of the statement and what will happen to each</caption>
                <thead>
                  <tr>
                    <th scope="col" align="left">Line</th>
                    <th scope="col" align="left">Date</th>
                    <th scope="col" align="right">Amount</th>
                    <th scope="col" align="left">UTR</th>
                    <th scope="col" align="left">What happens</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.map((r) => (
                    <tr key={r.line} style={r.status === 'unreadable' ? { color: 'var(--tomato, #c0392b)' } : r.status === 'new' ? undefined : { opacity: 0.65 }}>
                      <td>{r.line}</td>
                      <td>{r.receivedAt?.slice(0, 10) ?? '—'}</td>
                      <td align="right">{r.amountPaise !== null ? formatINR(r.amountPaise) : '—'}</td>
                      <td>{r.utr ?? '—'}</td>
                      <td>
                        {STATUS_WORDS[r.status]}
                        {r.note ? <div style={{ fontSize: 12 }}>{r.note}</div> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
        {done && (
          <div data-testid="statement-done">
            <p style={{ margin: '10px 0' }}>
              <strong>{done.added}</strong> added{done.matched ? ` (${done.matched} matched to a payment)` : ''} · {done.alreadyInBooks} already in the books
              {done.failed > 0 ? <> · <strong style={{ color: 'var(--tomato, #c0392b)' }}>{done.failed} failed</strong></> : null}. The credits that did not match wait under Money in.
            </p>
            {done.rows.filter((r) => r.result === 'failed').map((r) => (
              <p key={r.line} className="vno" role="alert" style={{ margin: '4px 0' }}>
                Line {r.line} (UTR {r.utr}): {r.note}
              </p>
            ))}
          </div>
        )}
      </Modal>
    </>
  );
}
