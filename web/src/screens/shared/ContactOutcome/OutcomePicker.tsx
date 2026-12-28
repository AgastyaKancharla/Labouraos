import { useState, type FormEvent } from 'react';
import { Button } from '../../../components/Button';
import { DateField } from '../../../components/fields/DateField';
import { useT } from '../../../i18n/I18nProvider';
import type { MessageKey } from '../../../i18n/en';
import { istDateKey } from '../../../lib/format/date';
import { useNow } from '../../../lib/useNow';
import { useOutcomeOptions, type OutcomePayload } from './api';
import { SearchSelect } from '../../../components/fields/SearchSelect';

/** The next 12 months after this one (IST), as { value: 'YYYY-MM', label: 'February 2027' }. */
export function futureMonths(now: Date): Array<{ value: string; label: string }> {
  const [y, m] = istDateKey(now).split('-').map(Number) as [number, number];
  return Array.from({ length: 12 }, (_, i) => {
    const index = (m - 1) + 1 + i;
    const year = y + Math.floor(index / 12);
    const month = (index % 12) + 1;
    const label = new Date(Date.UTC(year, month - 1, 1)).toLocaleString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    return { value: `${year}-${String(month).padStart(2, '0')}`, label };
  });
}

/**
 * The outcome chips (owner, 21 Dec 2026) used after a call, above the chat's reply box and in the end-of-day sweep: ten
 * outcomes in four groups, a date and time for "call back", a month for "Future", reasons for "Not interested" (the reason
 * "Other" needs a typed note of 3 to 200 characters). `suggested` is pre-ticked; the agent confirms.
 */
export function OutcomePicker({
  suggested,
  initial,
  busy,
  error,
  onSubmit: onSubmitOutside,
  submitLabel,
  secondaryLabel,
  extra,
  compact,
}: {
  suggested?: string | null;
  initial?: string | null;
  busy?: boolean;
  error?: string | null;
  onSubmit: (payload: OutcomePayload, primary: boolean) => void;
  submitLabel?: string;
  /** A second save button ("Save" beside "Save & call next"); onSubmit gets primary = false for it. */
  secondaryLabel?: string;
  extra?: React.ReactNode;
  compact?: boolean;
}) {
  const t = useT();
  const now = useNow();
  const options = useOutcomeOptions();
  const [outcome, setOutcome] = useState<string>(initial ?? suggested ?? '');
  const [date, setDate] = useState(istDateKey(now));
  const [time, setTime] = useState('');
  const [month, setMonth] = useState('');
  const [reasons, setReasons] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [problem, setProblem] = useState<string | null>(null);

  const list = options.data;
  const chosen = list?.outcomes.find((o) => o.code === outcome);

  const submit = (primary: boolean) => (e?: FormEvent) => {
    e?.preventDefault();
    const onSubmit = (payload: OutcomePayload) => onSubmitOutside(payload, primary);
    setProblem(null);
    if (!chosen || !list) return setProblem(t('co.pickOne'));
    if (chosen.needs === 'date_time') {
      if (!date || !time) return setProblem(t('co.needTime'));
      return onSubmit({ outcome, followUpAt: new Date(`${date}T${time}:00+05:30`).toISOString(), note: note.trim() || undefined });
    }
    if (chosen.needs === 'month') {
      if (!month) return setProblem(t('co.needMonth'));
      return onSubmit({ outcome, month, reason: note.trim() || undefined });
    }
    if (chosen.needs === 'reasons') {
      if (reasons.length === 0) return setProblem(t('co.needReason'));
      if (reasons.includes('other') && (note.trim().length < list.noteMin || note.trim().length > list.noteMax)) return setProblem(t('co.needNote'));
      return onSubmit({ outcome, reasons, note: reasons.includes('other') ? note.trim() : undefined });
    }
    return onSubmit({ outcome });
  };

  const toggle = (code: string) => setReasons((r) => (r.includes(code) ? r.filter((x) => x !== code) : [...r, code]));

  return (
    <form onSubmit={submit(true)} style={{ display: 'flex', flexDirection: 'column', gap: compact ? 8 : 12 }} noValidate aria-label={t('co.title')}>
      {list && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {list.groups.map((group) => (
            <fieldset key={group} style={{ border: 0, padding: 0, margin: 0 }}>
              <legend className="sub" style={{ fontWeight: 700 }}>{t(`co.group.${group}` as MessageKey)}</legend>
              <div className="lb-ca-options">
                {list.outcomes.filter((o) => o.group === group).map((o) => (
                  <label key={o.code} className={`opt${outcome === o.code ? ' on' : ''}`}>
                    <input type="radio" name={`contact-outcome-${compact ? 'c' : 'f'}`} value={o.code} checked={outcome === o.code} onChange={() => setOutcome(o.code)} />
                    {o.label}
                    {suggested === o.code && <span className="sub"> · {t('co.suggested')}</span>}
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
        </div>
      )}
      {chosen?.needs === 'date_time' && (
        <div className="fg">
          <DateField label={t('co.callbackDate')} value={date} onChange={setDate} min={istDateKey(now)} required />
          <div className="fld">
            <label htmlFor="co-callback-time">{t('co.callbackTime')}</label>
            <input id="co-callback-time" type="time" value={time} step={900} required onChange={(e) => setTime(e.target.value)} />
          </div>
        </div>
      )}
      {chosen?.needs === 'month' && (
        <>
          <div className="fld">
            <label htmlFor="co-month">{t('co.month')}</label>
            <SearchSelect id="co-month" value={month} onChange={(e) => setMonth(e.target.value)}>
              <option value="">{t('co.pickMonth')}</option>
              {futureMonths(now).map((m) => (
                <option key={m.value} value={m.value}>{m.label}</option>
              ))}
            </SearchSelect>
          </div>
          <div className="fld">
            <label htmlFor="co-future-reason">{t('co.futureReason')}</label>
            <input id="co-future-reason" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
          </div>
          <p className="sub">{t('co.futureNote')}</p>
        </>
      )}
      {chosen?.needs === 'reasons' && list && (
        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="sub" style={{ fontWeight: 700 }}>{t('co.reasons')}</legend>
          <div className="lb-ca-options">
            {list.reasons.map((r) => (
              <label key={r.code} className={`opt${reasons.includes(r.code) ? ' on' : ''}`}>
                <input type="checkbox" checked={reasons.includes(r.code)} onChange={() => toggle(r.code)} />
                {r.label}
              </label>
            ))}
          </div>
          {reasons.includes('other') && (
            <div className="fld">
              <label htmlFor="co-other-note">{t('co.otherNote')}</label>
              <textarea id="co-other-note" rows={2} value={note} maxLength={list.noteMax} onChange={(e) => setNote(e.target.value)} />
            </div>
          )}
        </fieldset>
      )}
      {extra}
      {(problem || error) && <p className="vno" role="alert">{problem ?? error}</p>}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <Button type="submit" variant="primary" loading={busy}>{submitLabel ?? t('co.save')}</Button>
        {secondaryLabel && <Button type="button" variant="secondary" onClick={submit(false)} disabled={busy}>{secondaryLabel}</Button>}
      </div>
    </form>
  );
}
