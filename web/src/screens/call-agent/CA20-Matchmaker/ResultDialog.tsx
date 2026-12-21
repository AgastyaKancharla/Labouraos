import { useState } from 'react';
import { Button } from '../../../components/Button';
import { Modal } from '../../../components/Modal';
import { useToast } from '../../../components/Toast';
import { useT } from '../../../i18n/I18nProvider';
import type { MessageKey } from '../../../i18n/en';
import { useRecordResult, useSendResultCode, type StaffResultInput, type WaitingResultRow } from './api';

/** The fixed reasons (same list the owner page offers). */
export const NOT_SELECTED_REASONS = ['skills', 'experience', 'communication', 'salary_expectation', 'not_suitable', 'other'] as const;
const DECISIONS = ['selected', 'not_selected', 'candidate_no_show'] as const;
const NOTE_MIN = 5;
const PAISE_PER_RUPEE = 100;

/**
 * Record the owner's interview result for him (owner decision 12 Dec 2026). Preferred: the owner reads a code out
 * (we send it to his phone with the details, so a changed detail needs a new code). Otherwise: no code, only on the
 * agent's own answered call to this business, with a note. A no-show is refused by the server when the candidate was
 * marked arrived or said he was offered the job. No fee or rupee amount is shown here.
 */
export function ResultDialog({ row, onClose }: { row: WaitingResultRow | null; onClose: () => void }) {
  return row ? <Form key={row.interviewId} row={row} onClose={onClose} /> : null;
}

function Form({ row, onClose }: { row: WaitingResultRow; onClose: () => void }) {
  const t = useT();
  const toast = useToast();
  const [decision, setDecision] = useState<(typeof DECISIONS)[number] | ''>('');
  const [salary, setSalary] = useState('');
  const [joining, setJoining] = useState('');
  const [reason, setReason] = useState('');
  // 21 Dec 2026: a salary below the legal minimum wage is refused without this tick (as on the vacancy form).
  const [ownerTold, setOwnerTold] = useState(false);
  const [via, setVia] = useState<'code' | 'call'>('code');
  const [code, setCode] = useState('');
  const [note, setNote] = useState('');
  const [otp, setOtp] = useState<{ requestId: string; sentTo: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const send = useSendResultCode(row.interviewId);
  const record = useRecordResult(row.interviewId);

  const details = (): StaffResultInput | null => {
    if (decision === 'selected') {
      const rupees = Number.parseInt(salary, 10);
      if (!Number.isFinite(rupees) || rupees <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(joining)) return null;
      return { decision, salaryPaise: rupees * PAISE_PER_RUPEE, joiningDate: joining, ...(ownerTold ? { ownerToldMinimumWage: true } : {}) };
    }
    if (decision === 'not_selected') return reason ? { decision, reason } : null;
    if (decision === 'candidate_no_show') return { decision };
    return null;
  };
  const input = details();
  const busy = send.isPending || record.isPending;
  const fail = (e: unknown) => setError(e instanceof Error ? e.message : String(e));
  // Any change to the details makes the code already sent useless (the server binds it to them): ask again.
  const changed = <T,>(set: (v: T) => void) => (v: T) => { set(v); setOtp(null); setCode(''); };

  const sendCode = () => {
    if (!input) return;
    setError(null);
    send.mutate(input, {
      onSuccess: (res) => setOtp({ requestId: res.otpRequestId, sentTo: res.sentToPhone || res.sentToLast4 }),
      onError: fail,
    });
  };
  const save = () => {
    if (!input) return;
    setError(null);
    const body = via === 'code' ? { ...input, otpRequestId: otp?.requestId, code: code.trim() } : { ...input, note: note.trim() };
    record.mutate(body, {
      onSuccess: () => { toast.success(t('mm.result.saved')); onClose(); },
      onError: fail,
    });
  };
  const ready = Boolean(input) && (via === 'code' ? Boolean(otp) && code.trim().length > 0 : note.trim().length >= NOTE_MIN);

  return (
    <Modal
      open
      onClose={onClose}
      dismissible={!busy}
      title={t('mm.result.title', { candidate: row.candidateName })}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>{t('mm.result.cancel')}</Button>
          <Button onClick={save} disabled={!ready || busy} loading={record.isPending}>{t('mm.result.save')}</Button>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <p className="sub">{row.businessName} · {row.jobTitle}</p>
        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="lbl">{t('mm.result.decision')}</legend>
          {DECISIONS.map((d) => (
            <label key={d} style={{ display: 'block' }}>
              <input type="radio" name="mm-decision" value={d} checked={decision === d} onChange={() => changed(setDecision)(d)} /> {t(`mm.result.${d}` as MessageKey)}
            </label>
          ))}
        </fieldset>
        {decision === 'selected' && (
          <>
            <label className="lbl">
              {t('mm.result.salary')}
              <input className="inp" inputMode="numeric" value={salary} onChange={(e) => changed(setSalary)(e.target.value.replace(/\D/g, ''))} />
            </label>
            <label className="lbl">
              {t('mm.result.joining')}
              <input className="inp" type="date" value={joining} onChange={(e) => changed(setJoining)(e.target.value)} />
            </label>
            <label style={{ display: 'block' }}>
              <input type="checkbox" checked={ownerTold} onChange={(e) => setOwnerTold(e.target.checked)} /> I told the owner the legal minimum wage (only if the salary is below it)
            </label>
          </>
        )}
        {decision === 'not_selected' && (
          <label className="lbl">
            {t('mm.result.reason')}
            <select className="inp" value={reason} onChange={(e) => changed(setReason)(e.target.value)}>
              <option value="" />
              {NOT_SELECTED_REASONS.map((r) => (
                <option key={r} value={r}>{t(`mm.result.reason.${r}` as MessageKey)}</option>
              ))}
            </select>
          </label>
        )}
        {decision !== '' && (
          <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
            <legend className="lbl">{t('mm.result.how')}</legend>
            <label style={{ display: 'block' }}>
              <input type="radio" name="mm-via" checked={via === 'code'} onChange={() => setVia('code')} /> {t('mm.result.viaCode')}
            </label>
            <label style={{ display: 'block' }}>
              <input type="radio" name="mm-via" checked={via === 'call'} onChange={() => setVia('call')} /> {t('mm.result.viaCall')}
            </label>
          </fieldset>
        )}
        {decision !== '' && via === 'code' && (
          <>
            <Button variant="secondary" onClick={sendCode} disabled={!input || busy} loading={send.isPending}>{t('mm.result.sendCode')}</Button>
            {!input && <p className="sub">{t('mm.result.needDetails')}</p>}
            {otp && <p className="sub" role="status">{t(otp.sentTo.replace(/\D/g, '').length > 4 ? 'mm.result.codeSentTo' : 'mm.result.codeSent', { last4: otp.sentTo, number: otp.sentTo })}</p>}
            {otp && (
              <label className="lbl">
                {t('mm.result.code')}
                <input className="inp" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} />
              </label>
            )}
          </>
        )}
        {decision !== '' && via === 'call' && (
          <>
            <p className="sub">{t('mm.result.callHint')}</p>
            <label className="lbl">
              {t('mm.result.note')}
              <textarea className="inp" rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
          </>
        )}
        {error && <div className="warn" role="alert">{error}</div>}
      </div>
    </Modal>
  );
}
