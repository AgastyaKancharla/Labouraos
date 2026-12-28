import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { SelectField, TextField } from '../../../components/fields';
import { api } from '../../../lib/api/client';
import { isApiError } from '../../../lib/api/errors';
import { WEEKLY_OFF } from '../_registration/options';
import { useT } from '../../../i18n/I18nProvider';
import { useQuickOnboarding } from '../../../lib/api/serverFeatures';
import { vacancyBoardKeys, type BoardVacancy } from './api';
import './vacancies.css';

/**
 * Owner, 20 Dec 2026: a call agent changes a vacancy during a call with the owner — openings, salary, working hours,
 * weekly off — with a reason. The server's edit rules apply as for every staff edit (PATCH /vacancies/:id): a change
 * past the draft sends it back to "waiting for the owner" and the owner confirms again by OTP; a salary below the legal
 * minimum needs the owner-told tick; a vacancy with money involved is locked.
 */
const rupees = (paise: number | null) => (paise === null ? '' : String(Math.round(paise / 100)));
const paise = (text: string) => (text.trim() === '' ? null : Math.round(Number(text.replace(/[^\d.]/g, '')) * 100));

/** Only what the form reads, so the CEO's vacancy page can use it too. */
export type EditableVacancy = Pick<BoardVacancy, 'id' | 'headcount' | 'salaryMinPaise' | 'salaryMaxPaise' | 'workingHours' | 'weeklyOff' | 'savedOnCall'>;

export function EditVacancy({ v, onDone }: { v: EditableVacancy; onDone: (ownerMustConfirmAgain: boolean) => void }) {
  const queryClient = useQueryClient();
  const t = useT();
  // Owner, 21 Dec 2026: with quick onboarding an open vacancy the agent changes stays open (the server decides).
  const staysOpen = useQuickOnboarding() && !v.savedOnCall;
  const [headcount, setHeadcount] = useState(String(v.headcount));
  const [min, setMin] = useState(rupees(v.salaryMinPaise));
  const [max, setMax] = useState(rupees(v.salaryMaxPaise));
  const [hours, setHours] = useState(v.workingHours ?? '');
  const [weeklyOff, setWeeklyOff] = useState(v.weeklyOff ?? '');
  const [ownerTold, setOwnerTold] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const changes: Record<string, unknown> = {};
  const count = Number(headcount);
  if (Number.isInteger(count) && count !== v.headcount) changes.headcount = count;
  const minPaise = paise(min);
  const maxPaise = paise(max);
  if (minPaise !== null && minPaise !== v.salaryMinPaise) changes.salaryMinPaise = minPaise;
  if (maxPaise !== null && maxPaise !== v.salaryMaxPaise) changes.salaryMaxPaise = maxPaise;
  if (hours.trim() && hours.trim() !== (v.workingHours ?? '')) changes.workingHours = hours.trim();
  if (weeklyOff && weeklyOff !== (v.weeklyOff ?? '')) changes.weeklyOff = weeklyOff;
  const nothing = Object.keys(changes).length === 0;
  const invalid =
    !Number.isInteger(count) || count < 1 ||
    (minPaise !== null && (!Number.isFinite(minPaise) || minPaise <= 0)) ||
    (maxPaise !== null && minPaise !== null && maxPaise < minPaise);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (nothing || invalid || reason.trim().length < 5) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.patch<{ ownerMustConfirmAgain?: boolean }>(`/vacancies/${encodeURIComponent(v.id)}`, {
        ...changes,
        ...(ownerTold ? { ownerToldMinimumWage: true } : {}),
        reason: reason.trim(),
      });
      await queryClient.invalidateQueries({ queryKey: vacancyBoardKeys.all });
      onDone(Boolean(res?.ownerMustConfirmAgain));
    } catch (err) {
      setError(isApiError(err) ? err.message : 'Could not save the change. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="lb-vb-edit" onSubmit={(e) => void save(e)} aria-label="Change this vacancy" data-testid="vb-edit">
      <h3 className="h3">Change this vacancy</h3>
      <p className="sub">{staysOpen ? t('vac.edit.staysOpen') : 'Changed on the call with the owner. After saving, the owner confirms the new details again by OTP.'}</p>
      <div className="lb-vb-edit__grid">
        <TextField label="Openings" value={headcount} onChange={setHeadcount} inputMode="numeric" maxLength={3} />
        <TextField label="Salary from (₹)" value={min} onChange={setMin} inputMode="numeric" maxLength={7} />
        <TextField label="Salary up to (₹)" value={max} onChange={setMax} inputMode="numeric" maxLength={7} />
        <TextField label="Working hours" value={hours} onChange={setHours} placeholder="9:00 AM – 6:00 PM" maxLength={40} />
        <SelectField
          label="Weekly off"
          value={weeklyOff}
          onChange={setWeeklyOff}
          options={[{ value: '', label: '—' }, ...WEEKLY_OFF.map((o) => ({ value: o.value, label: t(o.label) }))]}
        />
      </div>
      <label className="mt-check">
        <input type="checkbox" checked={ownerTold} onChange={(e) => setOwnerTold(e.target.checked)} /> I told the owner the legal minimum wage (only if the salary is below it)
      </label>
      <TextField label="Why it changed" value={reason} onChange={setReason} placeholder="Owner asked on the call for…" maxLength={300} />
      {invalid && <p className="warn" role="status">Openings must be at least 1, and the salary "up to" cannot be below "from".</p>}
      {error && <p className="lb-error" role="alert">{error}</p>}
      <Button variant="primary" type="submit" loading={busy} disabled={nothing || invalid || reason.trim().length < 5}>
        Save change
      </Button>
    </form>
  );
}
