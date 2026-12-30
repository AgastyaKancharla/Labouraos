import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { ErrorState } from '../../../components/ErrorState';
import { Modal } from '../../../components/Modal';
import { StatusPill } from '../../../components/Badge';
import { DateField, MoneyField, TextField } from '../../../components/fields';
import { TopBar } from '../../../components/TopBar';
import { useToast } from '../../../components/Toast';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { formatDateIST, istDateKey, istStartOfDay } from '../../../lib/format/date';
import { formatINR } from '../../../lib/format/money';
import { useNow } from '../../../lib/useNow';
import { useScreenPath } from '../../../portals/PortalContext';
import { ActionButton } from '../_kit/actions';
import { PricingTabs } from '../_kit/tabs';
import { SearchSelect } from '../../../components/fields/SearchSelect';

/**
 * Pricing & policy — design C-Pricing.dc.html. Every number the software runs
 * on. A change starts on the date picked and never alters old records. Also
 * the attendance and leave settings (shift, grace, tolerance, weekly day off)
 * and the public holiday list, which only the CEO changes.
 */
type Policy = Record<string, unknown> & { id: string; weeklyOffDays: number[] };
interface History {
  current: Policy;
  since: Record<string, string>;
  scheduled: { id: string; effectiveFrom: string; setBy: string | null; changes: { field: string; before: unknown; after: unknown }[] }[];
  history: { id: string; effectiveFrom: string; setBy: string | null; changes: { field: string; before: unknown; after: unknown }[] }[];
}
type Kind = 'paise' | 'int' | 'hours' | 'time';
interface Field {
  key: string;
  label: string;
  kind: Kind;
  /** C2-13: the largest value allowed (a percentage is 0–100). */
  max?: number;
}

/** Percentages that cannot pass 100 (C2-13: 101% was accepted by the form). */
const PERCENT_MAX: Record<string, number> = { placementFeePercent: 100, gstPercent: 100, behindPaceThresholdPercent: 100 };

/** The field's error, or null. */
export function fieldError(f: Field, v: unknown): string | null {
  if (f.kind === 'time') return /^\d{2}:\d{2}$/.test(String(v ?? '')) ? null : 'Pick a time';
  if (typeof v !== 'number' || Number.isNaN(v)) return 'Type a number';
  if (v < 0) return 'Cannot be below 0';
  const max = f.max ?? PERCENT_MAX[f.key];
  if (max !== undefined && v > max) return `Between 0 and ${max}`;
  return null;
}
interface Rule {
  name: string;
  fields: Field[];
  show: (p: Policy) => string;
  /** Saved through its own endpoint instead of a new policy version. */
  save?: (values: Record<string, unknown>) => Promise<unknown>;
}

/** A column left empty means this number (menstrual leave: 1 a month until the CEO sets it). */
const DEFAULTS: Record<string, number> = { menstrualLeavePerMonth: 1 };
const valueOf = (p: Policy, k: string): unknown => p[k] ?? DEFAULTS[k];
const n = (p: Policy, k: string) => Number(valueOf(p, k));
const t12 = (hhmm: unknown) => {
  const [h, m] = String(hhmm).split(':').map(Number);
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hh = h % 12 || 12;
  return m ? `${hh}:${String(m).padStart(2, '0')} ${suffix}` : `${hh} ${suffix}`;
};

export const RULES: Rule[] = [
  { name: 'Activation fee (job seeker)', fields: [{ key: 'activationFeePaise', label: 'Fee', kind: 'paise' }], show: (p) => `${formatINR(n(p, 'activationFeePaise'))} · no GST` },
  { name: 'Placement fee', fields: [{ key: 'placementFeePercent', label: "% of first month's salary", kind: 'int' }, { key: 'gstPercent', label: 'GST %', kind: 'int' }], show: (p) => `${n(p, 'placementFeePercent')}% of first month's salary + ${n(p, 'gstPercent')}% GST` },
  {
    name: 'First hire (agreement 1.3)',
    fields: [
      { key: 'firstHireFeePaise', label: 'First-hire fee', kind: 'paise' },
      { key: 'firstHireRefundDays', label: 'Refund if no one selected in (days)', kind: 'int' },
      { key: 'firstHireRefundTurnDowns', label: 'Unless this many were turned down', kind: 'int' },
    ],
    show: (p) => !Number.isFinite(n(p, 'firstHireFeePaise')) ? 'Not set yet' : `${formatINR(n(p, 'firstHireFeePaise'))} for the first person, no replacement (or the placement fee with the guarantee) · refunded after ${n(p, 'firstHireRefundDays')} days with no one selected, unless ${n(p, 'firstHireRefundTurnDowns')} were turned down`,
  },
  {
    name: 'Meetings in the Laboura app',
    fields: [
      { key: 'appSinglePlanPeople', label: 'People for one fixed fee', kind: 'int' },
      { key: 'appFullPlanPeople', label: 'People for one percent fee', kind: 'int' },
      { key: 'appFreeRebookings', label: 'Free rebookings after a no-show', kind: 'int' },
      { key: 'appSeekerInterviews', label: 'Meetings for one job seeker fee', kind: 'int' },
      { key: 'appSeekerPayHours', label: 'Hours the job seeker has to pay', kind: 'int' },
    ],
    show: (p) => !Number.isFinite(n(p, 'appSinglePlanPeople')) ? 'Not set yet' : `Per person needed: ${n(p, 'appSinglePlanPeople')} on the fixed fee, up to ${n(p, 'appFullPlanPeople')} on the percent fee · ${n(p, 'appFreeRebookings')} free rebooking after a no-show · job seeker: up to ${n(p, 'appSeekerInterviews')} meetings, ${n(p, 'appSeekerPayHours')} hours to pay · used only while "Paid interviews in the Laboura app" is on`,
  },
  { name: 'Job seeker guarantee', fields: [{ key: 'jobSeekerGuaranteeDays', label: 'Days', kind: 'int' }], show: (p) => `${n(p, 'jobSeekerGuaranteeDays')} days` },
  { name: 'Hits before deactivation', fields: [{ key: 'maxHits', label: 'Hits', kind: 'int' }], show: (p) => String(n(p, 'maxHits')) },
  { name: 'Registration link valid', fields: [{ key: 'registrationLinkValidHours', label: 'Registration link (hours)', kind: 'int' }, { key: 'paymentOnlyLinkMinutes', label: 'Payment-only link (minutes)', kind: 'int' }], show: (p) => `${n(p, 'registrationLinkValidHours')} hours · payment-only link ${n(p, 'paymentOnlyLinkMinutes') || 15} minutes` },
  { name: 'Behind pace (bells to Team Lead, Manager and CEO)', fields: [{ key: 'behindPaceStartDay', label: 'From day of the month', kind: 'int' }, { key: 'behindPaceThresholdPercent', label: 'Below % of where the target should be', kind: 'int' }], show: (p) => `From day ${n(p, 'behindPaceStartDay')} · below ${n(p, 'behindPaceThresholdPercent')}% of the target's pace` },
  { name: 'Offer reply time', fields: [{ key: 'offerReplyHours', label: 'Hours', kind: 'int' }], show: (p) => `${n(p, 'offerReplyHours')} hours` },
  { name: 'Fee due after selection', fields: [{ key: 'placementPaymentDueHours', label: 'Hours', kind: 'int' }], show: (p) => `${n(p, 'placementPaymentDueHours')} hours` },
  { name: 'Replacement guarantee', fields: [{ key: 'replacementWindowDays', label: 'Days', kind: 'int' }, { key: 'maxFreeReplacements', label: 'Free replacements', kind: 'int' }], show: (p) => `${n(p, 'replacementWindowDays')} days · ${n(p, 'maxFreeReplacements')} free replacements` },
  { name: 'Replacement search before refund', fields: [{ key: 'replacementSearchDays', label: 'Days', kind: 'int' }], show: (p) => `${n(p, 'replacementSearchDays')} days, then 100% refund` },
  { name: 'Salary difference payment time', fields: [{ key: 'upgradePaymentCancelDays', label: 'Days (1–30)', kind: 'int' }], show: (p) => `${n(p, 'upgradePaymentCancelDays') || 7} days, then the higher-paid replacement is cancelled` },
  { name: 'No-bypass', fields: [{ key: 'noBypassMonths', label: 'Months', kind: 'int' }, { key: 'noBypassPenaltyPercent', label: 'Penalty % on top of the fee', kind: 'int' }], show: (p) => `${n(p, 'noBypassMonths')} months · ${Math.round(n(p, 'placementFeePercent') * (100 + n(p, 'noBypassPenaltyPercent'))) / 100}% of the first month's salary + GST (the fee + ${n(p, 'noBypassPenaltyPercent')}% of it on top — owner 5 Dec: 50%) · new agreements only: a signed business keeps the terms it signed` },
  { name: 'Referral payout', fields: [{ key: 'referralPayoutPaise', label: 'Payout', kind: 'paise' }], show: (p) => `${formatINR(n(p, 'referralPayoutPaise'))} when the referred person joins` },
  // "Calling hours" removed (owner decision, 5 Dec 2026): staff may call at any time of day.
  {
    name: 'Shift and hours worked',
    fields: [
      { key: 'shiftStart', label: 'Shift starts', kind: 'time' },
      { key: 'shiftEnd', label: 'Shift ends', kind: 'time' },
      { key: 'productionHoursFullDay', label: 'Hours worked for a full day', kind: 'hours' },
      { key: 'halfDayBelowHours', label: 'Half day below (hours)', kind: 'hours' },
      { key: 'dayToleranceMinutes', label: 'Full/half-day tolerance (minutes)', kind: 'int' },
      { key: 'lateGraceMinutes', label: 'Late-login grace (minutes)', kind: 'int' },
    ],
    show: (p) => `${t12(p.shiftStart)} – ${t12(p.shiftEnd)} · ${n(p, 'productionHoursFullDay')} hours worked · half day under ${n(p, 'halfDayBelowHours')} h · tolerance ${n(p, 'dayToleranceMinutes')} min · late after ${n(p, 'lateGraceMinutes')} min grace`,
  },
  {
    name: 'Breaks and idle',
    fields: [
      { key: 'shortBreakMinutes', label: 'Short break (minutes, ×2)', kind: 'int' },
      { key: 'lunchMinutes', label: 'Lunch (minutes)', kind: 'int' },
      { key: 'idleAfterMinutes', label: 'Ask "Still there?" after (minutes with no call and no click)', kind: 'int' },
    ],
    show: (p) => `2 × ${n(p, 'shortBreakMinutes')} min + ${n(p, 'lunchMinutes')} min lunch · "Still there?" after ${n(p, 'idleAfterMinutes')} min with no call or click`,
  },
  {
    name: "Business area from the shop's GPS",
    fields: [{ key: 'areaAutoFillMaxMeters', label: 'Fill in the nearest area when its centre is within (metres)', kind: 'int' }],
    show: (p) => `Nearest area within ${(n(p, 'areaAutoFillMaxMeters') || 1000).toLocaleString('en-IN')} m of the pin · farther, the agent picks it`,
  },
  {
    name: 'Paid leave',
    fields: [
      { key: 'casualLeavePerMonth', label: 'Casual a month', kind: 'int' },
      { key: 'emergencyLeavePerMonth', label: 'Emergency a month', kind: 'int' },
      { key: 'menstrualLeavePerMonth', label: 'Menstrual a month (women staff; never carries forward)', kind: 'int', max: 2 },
    ],
    show: (p) =>
      `${n(p, 'casualLeavePerMonth') + n(p, 'emergencyLeavePerMonth')} a month (${n(p, 'casualLeavePerMonth')} casual, ${n(p, 'emergencyLeavePerMonth')} emergency) · carries forward · menstrual ${n(p, 'menstrualLeavePerMonth') === 0 ? 'off' : `${n(p, 'menstrualLeavePerMonth')} a month`}, never carries forward`,
  },
  {
    name: 'Approval limits (Finance)',
    fields: [{ key: 'financeBusinessRefundLimitPaise', label: 'Business refund up to', kind: 'paise' }, { key: 'financeExpenseLimitPaise', label: 'Expense limit (this and above: the CEO)', kind: 'paise' }],
    show: (p) => `Finance approves refunds up to ${formatINR(n(p, 'financeBusinessRefundLimitPaise'))} (above that, the CEO) and expenses below ${formatINR(n(p, 'financeExpenseLimitPaise'))} (that amount and above, the CEO)`,
    save: (v) => api.put('/pricing/approval-limits', { businessRefundLimitPaise: v.financeBusinessRefundLimitPaise, expenseLimitPaise: v.financeExpenseLimitPaise }),
  },
];

const FIELD_LABEL: Record<string, string> = {
  ...Object.fromEntries(RULES.flatMap((r) => r.fields.map((f) => [f.key, `${r.name} · ${f.label}`]))),
  weeklyOffDays: 'Weekly day off',
  goLiveDate: 'Go-live date',
};
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function show(v: unknown, key: string): string {
  if (key.endsWith('Paise') && typeof v === 'number') return formatINR(v);
  if (key === 'weeklyOffDays' && Array.isArray(v)) return v.map((d) => WEEKDAYS[d as number]?.slice(0, 3)).join(', ') || 'none';
  if (key === 'goLiveDate') return typeof v === 'string' && v ? formatDateIST(v) : 'not set';
  return String(v ?? DEFAULTS[key] ?? v);
}

export default function Pricing() {
  const to = useScreenPath();
  const history = useQuery({ queryKey: ['ceo', 'pricing', 'history'], queryFn: () => api.get<History>('/ceo/pricing/history') });
  const [editing, setEditing] = useState<Rule | null>(null);
  const h = history.data;
  const p = h?.current;
  const since = (r: Rule) => {
    const dates = r.fields.map((f) => h?.since[f.key]).filter((x): x is string => Boolean(x)).sort();
    return dates.length ? formatDateIST(dates[dates.length - 1]) : '—';
  };
  return (
    <div className="lb-page">
      <TopBar icon="pricingAndPolicy" iconTone="royal"
        back={{ to: to('Main'), label: 'Command Center' }}
        title="Pricing & policy"
        subtitle="Every number the software runs on, in one place. Nothing is hard-coded."
        actions={
          <Button variant="primary" onClick={() => setEditing(RULES[0])} disabled={!p}>
            + Schedule a change
          </Button>
        }
      />
      <PricingTabs />
      {history.error ? (
        <ErrorState error={history.error} onRetry={() => void history.refetch()} />
      ) : (
        <Card flush>
          <div className="scrollx">
            <table className="rules-table">
              <thead><tr><th>Rule</th><th>In force</th><th>Since</th><th /></tr></thead>
              <tbody>
                {p &&
                  RULES.map((r) => (
                    <tr key={r.name}>
                      <td>{r.name}</td>
                      <td><strong>{r.show(p)}</strong></td>
                      <td>{since(r)}</td>
                      <td><Button onClick={() => setEditing(r)}>Change →</Button></td>
                    </tr>
                  ))}
                {p && (
                  <tr>
                    <td>Weekly day off</td>
                    <td><strong>{show(p.weeklyOffDays, 'weeklyOffDays')}</strong></td>
                    <td>{h?.since.weeklyOffDays ? formatDateIST(h.since.weeklyOffDays) : '—'}</td>
                    <td><WeeklyOff current={p.weeklyOffDays} /></td>
                  </tr>
                )}
                {p && (
                  <tr>
                    <td>Go-live date</td>
                    <td>
                      <strong>{show(p.goLiveDate, 'goLiveDate')}</strong>
                      <div className="ceo-sub" style={{ whiteSpace: 'normal', maxWidth: 420 }}>
                        Salaries and paid leave count from the later of each person&apos;s joining date and this day. Days before it are handled outside the app — never absent.
                      </div>
                    </td>
                    <td>{h?.since.goLiveDate ? formatDateIST(h.since.goLiveDate) : '—'}</td>
                    <td><GoLive current={typeof p.goLiveDate === 'string' ? p.goLiveDate.slice(0, 10) : ''} /></td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="ceo-note" style={{ padding: '0 18px 14px' }}>Only the CEO can change these. A change starts on the date you pick and never alters old records — every payment and placement keeps the numbers it was made with.</p>
        </Card>
      )}
      <div className="two-col">
        <Card icon="auditLog" tone="cyan" title="Recent changes">
          {h && !h.history.length && !h.scheduled.length ? (
            <p className="ceo-sub">No changes yet.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}>
              {h?.scheduled.map((v) => (
                <div key={v.id} className="rule" style={{ borderLeftColor: 'var(--gold-raw)' }}>
                  <StatusPill tone="warn">{`Starts ${formatDateIST(v.effectiveFrom)}`}</StatusPill> {v.changes.map((c) => `${FIELD_LABEL[c.field] ?? c.field} ${show(c.before, c.field)} → ${show(c.after, c.field)}`).join('; ') || 'No change'} · by {v.setBy ?? '—'}
                </div>
              ))}
              {h?.history.map((v) => (
                <div key={v.id} className="rule" style={{ borderLeftColor: 'var(--royal)' }}>
                  <strong>{formatDateIST(v.effectiveFrom)}</strong> {v.changes.map((c) => `${FIELD_LABEL[c.field] ?? c.field} ${show(c.before, c.field)} → ${show(c.after, c.field)}`).join('; ')} · by {v.setBy ?? '—'}
                </div>
              ))}
            </div>
          )}
        </Card>
        <Holidays />
      </div>
      {editing && p && <ChangeRule key={editing.name} rule={editing} policy={p} onPick={setEditing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function ChangeRule({ rule, policy, onPick, onClose }: { rule: Rule; policy: Policy; onPick: (r: Rule) => void; onClose: () => void }) {
  const today = istDateKey(useNow());
  const [values, setValues] = useState<Record<string, unknown>>(() => Object.fromEntries(rule.fields.map((f) => [f.key, valueOf(policy, f.key)])));
  const [from, setFrom] = useState(today);
  const toast = useToast();
  const qc = useQueryClient();
  const save = useMutation({
    mutationFn: () => {
      if (rule.save) return rule.save(values);
      return api.post('/pricing', { ...values, effectiveFrom: from === today ? undefined : istStartOfDay(from).toISOString() });
    },
    onSuccess: () => {
      toast.success(rule.save || from === today ? `${rule.name} changed` : `${rule.name} changes on ${formatDateIST(istStartOfDay(from))}`);
      void qc.invalidateQueries({ queryKey: ['ceo'] });
      void qc.invalidateQueries({ queryKey: ['pricing'] });
      onClose();
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not save. Try again.'),
  });
  const set = (k: string, v: unknown) => setValues((x) => ({ ...x, [k]: v }));
  const invalid = rule.fields.some((f) => fieldError(f, values[f.key]) !== null);
  // C2-13: "Change now" stays grey until something was changed.
  const unchanged = rule.fields.every((f) => values[f.key] === valueOf(policy, f.key));
  return (
    <Modal
      open
      onClose={onClose}
      title={`Change: ${rule.name}`}
      dismissible={!save.isPending}
      footer={
        <>
          <Button onClick={onClose} disabled={save.isPending}>Cancel</Button>
          <Button variant="primary" onClick={() => save.mutate()} loading={save.isPending} disabled={invalid || unchanged}>
            {rule.save || from === today ? 'Change now' : 'Schedule change'}
          </Button>
        </>
      }
    >
      <label className="field">
        Rule
        <SearchSelect value={rule.name} onChange={(e) => onPick(RULES.find((r) => r.name === e.target.value) ?? rule)}>
          {RULES.map((r) => (
            <option key={r.name}>{r.name}</option>
          ))}
        </SearchSelect>
      </label>
      <p className="ceo-sub">Now: {rule.show(policy)}</p>
      {rule.fields.map((f) =>
        f.kind === 'paise' ? (
          <MoneyField key={f.key} label={f.label} value={(values[f.key] as number) ?? null} onChange={(v) => set(f.key, v)} required />
        ) : f.kind === 'time' ? (
          <label key={f.key} className="field">
            {f.label}
            <input type="time" value={String(values[f.key] ?? '')} onChange={(e) => set(f.key, e.target.value)} required />
          </label>
        ) : (
          <TextField
            key={f.key}
            label={f.label}
            inputMode="decimal"
            value={values[f.key] === undefined || values[f.key] === null || Number.isNaN(values[f.key]) ? '' : String(values[f.key])}
            onChange={(v) => set(f.key, v.trim() === '' ? NaN : f.kind === 'hours' ? Number(v) : Math.trunc(Number(v.replace(/\D/g, ''))))}
            error={values[f.key] === valueOf(policy, f.key) ? undefined : (fieldError(f, values[f.key]) ?? undefined)}
            required
          />
        ),
      )}
      {!rule.save && <DateField label="Starts on" value={from} onChange={(v) => v && setFrom(v)} min={today} hint="Today changes it straight away; a later date schedules it." />}
    </Modal>
  );
}

function WeeklyOff({ current }: { current: number[] }) {
  const [days, setDays] = useState<number[]>(current);
  return (
    <ActionButton
      label="Change →"
      title="Weekly day off"
      description={
        <span style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          {WEEKDAYS.map((d, i) => (
            <label key={d} style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
              <input type="checkbox" checked={days.includes(i)} onChange={(e) => setDays((x) => (e.target.checked ? [...x, i].sort() : x.filter((y) => y !== i)))} />
              {d}
            </label>
          ))}
          <span className="ceo-sub">No absent day is marked on a day off; time worked on it is make-up time.</span>
        </span>
      }
      run={() => api.post('/pricing', { weeklyOffDays: days })}
      success="Weekly day off changed"
    />
  );
}

/** The go-live date (owner decision 12 Nov): the CEO sets it; payroll and paid leave count from it. */
function GoLive({ current }: { current: string }) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(current);
  const toast = useToast();
  const qc = useQueryClient();
  const save = useMutation({
    mutationFn: () => api.put('/pricing/go-live', { goLiveDate: date || null }),
    onSuccess: () => {
      toast.success(date ? `Go-live date set to ${formatDateIST(`${date}T06:00:00Z`)}` : 'Go-live date cleared');
      void qc.invalidateQueries({ queryKey: ['ceo'] });
      void qc.invalidateQueries({ queryKey: ['pricing'] });
      setOpen(false);
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not save. Try again.'),
  });
  return (
    <>
      <Button onClick={() => setOpen(true)}>Change →</Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Go-live date"
        dismissible={!save.isPending}
        footer={
          <>
            <Button onClick={() => setOpen(false)} disabled={save.isPending}>Cancel</Button>
            <Button variant="primary" onClick={() => save.mutate()} loading={save.isPending}>
              {date ? 'Save go-live date' : 'Clear go-live date'}
            </Button>
          </>
        }
      >
        <DateField label="Laboura starts using the software on" value={date} onChange={setDate} />
        <p className="ceo-sub">
          Salaries count only from the later of a person&apos;s joining date and this day; days before it are paid outside the app and are never marked
          absent or taken off pay. Paid leave is earned from the later of the two as well. Leave the date empty to clear it.
        </p>
      </Modal>
    </>
  );
}

interface HolidayList {
  year: number;
  holidays: { id: string; date: string; name: string; weekday: number }[];
}

function Holidays() {
  const now = useNow();
  const [year, setYear] = useState(Number(istDateKey(now).slice(0, 4)));
  const [date, setDate] = useState('');
  const [name, setName] = useState('');
  const toast = useToast();
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['attendance', 'holidays', year], queryFn: () => api.get<HolidayList>('/attendance/holidays', { query: { year: String(year) } }) });
  const add = useMutation({
    mutationFn: () => api.post('/attendance/holidays', { date, name: name.trim() }),
    onSuccess: () => {
      toast.success('Holiday added');
      setDate('');
      setName('');
      void qc.invalidateQueries({ queryKey: ['attendance'] });
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not add. Try again.'),
  });
  return (
    <Card icon="leave" tone="gold"
      title="Public holidays"
      aside={
        <span className="ceo-actions">
          <Button size="compact" onClick={() => setYear(year - 1)} aria-label="Previous year">←</Button>
          <strong>{year}</strong>
          <Button size="compact" onClick={() => setYear(year + 1)} aria-label="Next year">→</Button>
        </span>
      }
    >
      {list.error ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} compact />
      ) : list.data && !list.data.holidays.length ? (
        <p className="ceo-sub">No holidays set for {year}.</p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {list.data?.holidays.map((hd) => (
            <div key={hd.id} className="ceo-rule-row">
              <span>
                <strong>{formatDateIST(`${hd.date}T06:00:00Z`)}</strong> · {WEEKDAYS[hd.weekday]?.slice(0, 3)} · {hd.name}
              </span>
              <span />
              <ActionButton label="Remove" variant="danger" title={`Remove ${hd.name}`} description="Anyone absent that day is worked out again." run={() => api.delete(`/attendance/holidays/${hd.id}`)} success="Holiday removed" />
            </div>
          ))}
        </div>
      )}
      <form
        className="ceo-inline-form"
        style={{ marginTop: 12 }}
        onSubmit={(e) => {
          e.preventDefault();
          if (date && name.trim()) add.mutate();
        }}
      >
        <DateField label="Date" value={date} onChange={setDate} />
        <TextField label="Holiday" value={name} onChange={setName} placeholder="Kannada Rajyotsava" />
        <Button type="submit" loading={add.isPending} disabled={!date || !name.trim()}>
          + Add holiday
        </Button>
      </form>
      <p className="ceo-note">A holiday is a paid day off for everyone — never absent and not a leave day.</p>
    </Card>
  );
}
