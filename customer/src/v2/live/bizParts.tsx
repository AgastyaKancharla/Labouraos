import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { isApiError } from '@/api/errors';
import { errorText } from '@/api/errorText';
import { queryKeys } from '@/api/queryClient';
import { PIN_PROOF, type BusinessHome, type BusinessInterview, type BusinessShift, type OtpProof, type SalaryPeriod, type VacancyStatus } from '@/api/types';
import type { HiringVacancy, PipelineStage, VacancyEdit, VacancyView } from '@/api/v3b';
import { useI18n } from '@/i18n';
import { rupees } from '@/lib/money';
import { monthlyPaise } from '@/lib/validate';
import { hhmm, useShifts } from '@/screens/shared/Shifts';
import { EXPERIENCE_NEEDED, experienceYears, type ExperienceNeeded } from '@/screens/shared/choices';
import { useSignInMode } from '@/screens/shared/useSignInMode';
import { asTyped, t2 } from '../i18n';
import { formatDateKey, formatDayIst, formatShiftTime, formatTimeIst } from '../i18n/format';
import { rich } from '../i18n/rich';
import { useNav } from '../nav';
import { Btn, C, Card, Chip, Col, Grid, Input, NOTE_FG, Need, Note, Num, Row, Seg, Stepper, Tick, TileIcon, Txt, ic, type Tone } from '../ui';
import { LoadingBody, PAY_OFF_TEXT } from './accountParts';
import { CHOICE_PIC } from '../pictures';
import { ExtrasPicker } from './extras';
import { FairPayTip, StartDate } from './designForms';
import { useMeetingsOn, usePaySwitch } from './payParts';

/**
 * Parts shared by the connected business screens (set-up and vacancies, Hiring, one vacancy, Your staff).
 * Everything here shows only what the person typed or what Laboura's server answered, and nothing here pays.
 */

export type Translate = Parameters<typeof errorText>[0];

// ------------------------------------------------------------------ plain words

export const VACANCY_WORDS: Record<VacancyStatus, { pill: string; tone: Tone }> = {
  draft: { pill: 'Not live yet', tone: 'amber' },
  awaiting_otp: { pill: 'Not live yet', tone: 'amber' },
  // Confirmed by the business and with Laboura. It is not called open, and nothing here says that anyone waits for the team.
  waiting_for_visit: { pill: 'Confirmed', tone: 'blue' },
  open: { pill: 'Live', tone: 'green' },
  filled: { pill: 'Filled', tone: 'blue' },
  closed: { pill: 'Closed', tone: 'grey' },
  being_checked: { pill: 'Being checked by Laboura', tone: 'amber' },
};

/**
 * The state to show. The hiring answers call a confirmed vacancy "open" even before Laboura approves the business,
 * when no one is shown for it yet: then it is only confirmed (as the home answer already says it).
 */
export function shownStatus(status: VacancyStatus, home: BusinessHome | null, meetings = false): VacancyStatus {
  // Paid interviews on: a confirmed vacancy is shown to people at once, whatever is still looked at before the first payment.
  if (meetings) return status === 'being_checked' || status === 'waiting_for_visit' ? 'open' : status;
  return status === 'open' && home !== null && home.tracker.approval !== 'approved' ? 'waiting_for_visit' : status;
}

/**
 * A vacancy the business typed but has not made live yet (pay under the legal minimum needs the owner's tick, or it left
 * the page half way): nobody sees it, so it is said on Home, People and Hiring, with the one button that opens it.
 */
export function NotLiveYet({ trade, testID }: { trade: string | null; testID: string }) {
  const nav = useNav();
  return (
    <Card variant="focus" tone="due" gap={14} testID={testID}>
      <Row gap={12} align="flex-start">
        <TileIcon d={ic.lock} tone="orange" />
        <Col gap={4} grow>
          <Txt v="title">{trade ? t2('Your {work} vacancy is not live yet', { work: t2(trade) }) : 'Your vacancies are not live yet'}</Txt>
          <Txt v="small" muted>No one can see it. Make it live to find people.</Txt>
        </Col>
      </Row>
      <Btn label="Make it live" size="lg" onPress={() => nav.go('B8Setup', { open: '1' })} testID={`${testID}-go`} />
    </Card>
  );
}

export const STAGE_WORDS: Record<PipelineStage, string> = {
  shown: 'Shown to you',
  interview_booked: 'Interview fixed',
  came: 'Came to the interview',
  did_not_come: 'Did not come',
  selected: 'Selected',
  not_selected: 'Not selected',
  fee_paid: 'Fee paid',
  joined: 'Joined',
  left: 'Left',
};

export function peopleWord(n: number): string {
  return t2(n === 1 ? 'person' : 'people');
}

/** How far a vacancy got, from the server's own counts. */
export function countsLine(v: Pick<HiringVacancy, 'counts'>, meetings = false): string {
  const c = v.counts;
  // Paid interviews on: the owner looks at people under People, so only what came of them is counted here.
  if (meetings) {
    if (c.interviews === 0 && c.selected === 0 && c.joined === 0) return t2('No interview yet');
    return [t2(c.interviews === 1 ? '1 interview' : '{n} interviews', { n: c.interviews }), t2('{n} selected', { n: c.selected }), t2('{n} joined', { n: c.joined })].join(' · ');
  }
  if (c.shown === 0 && c.interviews === 0 && c.selected === 0 && c.joined === 0) return t2('No one shown yet');
  return [
    t2(c.shown === 1 ? '1 person shown' : '{n} people shown', { n: c.shown }),
    t2(c.interviews === 1 ? '1 interview' : '{n} interviews', { n: c.interviews }),
    t2('{n} selected', { n: c.selected }),
    t2('{n} joined', { n: c.joined }),
  ].join(' · ');
}

/** "₹18,000 to ₹22,000 a month", from the server's paise; null when no pay is set. */
export function payLine(v: { salaryMinPaise?: number | null; salaryMaxPaise?: number | null; salaryPeriod?: SalaryPeriod | null }): string | null {
  if (!v.salaryMinPaise) return null;
  const daily = v.salaryPeriod === 'daily';
  const from = rupees(v.salaryMinPaise);
  if (!v.salaryMaxPaise || v.salaryMaxPaise === v.salaryMinPaise) return t2(daily ? '{amount} a day' : '{amount} a month', { amount: from });
  return t2(daily ? '{from} to {to} a day' : '{from} to {to} a month', { from, to: rupees(v.salaryMaxPaise) });
}

/** "Mon 9 Nov, 2:05 PM" in India time. */
export function dayAndTime(iso: string): string {
  return `${formatDayIst(iso)}, ${formatTimeIst(iso)}`;
}

/** "Morning · 7:00 AM to 3:00 PM". */
export function shiftWords(shift: { name: string; startTime: string; endTime: string }): string {
  return `${shift.name} · ${t2('{from} to {to}', { from: formatShiftTime(shift.startTime), to: formatShiftTime(shift.endTime) })}`;
}

/** A person, as a business may see them before hiring: first name, age, work and years. Never a surname or a number. */
export function personLine(c: { firstName: string; age: number | null; trade: string | null; years: number | null }): string {
  const facts = [c.age ? t2('{n} years old', { n: c.age }) : null, c.trade ? t2(c.trade) : null, c.years !== null ? t2(c.years === 1 ? '1 year of work' : '{n} years of work', { n: c.years }) : null].filter(Boolean);
  const name = c.firstName ? asTyped(c.firstName) : t2('A person');
  return facts.length > 0 ? `${name} · ${facts.join(' · ')}` : name;
}

/**
 * Where an interview stands, as the server says it. `past` = it is in the server's list of past interviews:
 * one with no result there (cancelled, or a state this app does not know) is only called over, never "fixed".
 */
export function interviewWords(iv: Pick<BusinessInterview, 'state' | 'result'>, past = false): { pill: string; tone: Tone } {
  if (iv.result === 'selected') return { pill: 'Selected', tone: 'green' };
  if (iv.result === 'not_selected') return { pill: 'Not selected', tone: 'grey' };
  if (iv.result === 'candidate_no_show') return { pill: 'Did not come', tone: 'red' };
  if (past && iv.state !== 'result_due') return { pill: 'Over', tone: 'grey' };
  if (iv.state === 'waiting_for_candidate') return { pill: 'Waiting for their reply', tone: 'amber' };
  if (iv.state === 'result_due') return { pill: 'Result not given yet', tone: 'amber' };
  if (iv.state === 'result_sent') return { pill: 'Result given', tone: 'grey' };
  return { pill: 'Fixed', tone: 'blue' };
}

/**
 * A refused business action in the person's own words. The server's own wording (written for staff and
 * testers) is never shown.
 */
export function bizProblem(t: Translate, err: unknown): string {
  if (!isApiError(err) || err.isNetworkError) return errorText(t, err);
  const code = err.code;
  if (code === 'PIN_INVALID' || code === 'PIN_LOCKED') return errorText(t, err);
  if (code === 'PAYMENTS_OFF') return 'Paying in this app is not open right now. Nothing was asked and nothing was charged.';
  if (code === 'STEP_UP_REQUIRED') return 'Please type your PIN again.';
  if (code === 'NOT_ALLOWED' && err.status === 403) return 'Only the owner or the contact person of this business can do this.';
  if (code === 'NOT_ALLOWED' || code === 'VACANCY_NOT_CLOSABLE') return 'This cannot be done right now. Ask Laboura for a call and we will help.';
  if (code === 'BELOW_MINIMUM_WAGE_TICK_REQUIRED') return 'The pay is below the legal minimum wage. Tick the box about the legal minimum wage first.';
  if (code === 'LIMIT_REACHED') return 'You have reached the limit for now. Ask Laboura for a call and we will help.';
  if (code === 'SIGN_IN_BY_PIN' || code === 'OTP_INVALID' || code === 'OTP_EXPIRED' || code === 'OTP_LIMIT') {
    return 'This step needs a code that we cannot send right now. Ask Laboura for a call and we will do it with you.';
  }
  if (code === 'VALIDATION_FAILED' || code === 'VACANCY_NOT_FOUND' || (code === null && (err.status === 400 || err.status === 409 || err.status === 422))) {
    return 'Some details were not accepted. Check them and try again, or ask Laboura for a call.';
  }
  return errorText(t, err);
}

// ------------------------------------------------------------------ payment

/**
 * Where the server says money is due. Paying switched on: the way to the page that asks for it (`to`: the first hire
 * fee; else the list of what is due). Off: only that nothing is paid here and nothing is charged.
 */
export function PaySoon({ testID, to = 'Q1Payment' }: { testID?: string; to?: 'P1Pay' | 'Q1Payment' }) {
  const nav = useNav();
  const payOn = usePaySwitch() === 'on';
  if (payOn) {
    return (
      <Note tone="info" onPress={() => nav.go(to, { for: 'business' })}>
        <Txt v="note" color={NOTE_FG.info} testID={testID}>
          The owner can pay this by UPI in this app. Tap here to see it.
        </Txt>
      </Note>
    );
  }
  return (
    <Note tone="info">
      <Txt v="note" color={NOTE_FG.info} testID={testID}>
        {PAY_OFF_TEXT}
      </Txt>
    </Note>
  );
}

/** The first hire fee as the server reports it (GET …/first-hire): its amount and whether it is paid. Paying is on its own page. */
export function FirstHireNote({ profileId, testID }: { profileId: string; testID: string }) {
  const api = useCustomerApi();
  const firstHire = useQuery({ queryKey: queryKeys.firstHire(profileId), queryFn: () => api.firstHire(profileId), enabled: !!profileId, retry: false });
  const f = firstHire.data;
  // Paid interviews on: a business pays for a position after a match, so an unpaid first hire fee is not asked for.
  const meetings = useMeetingsOn();
  const payOn = usePaySwitch() === 'on';
  // Paying switched off: no fee is spoken of that nobody can pay here.
  if (f && !f.paid && !payOn) return null;
  // Nothing is asked before people are shown on "full at selection" (set by Laboura's team), or before an agreement that asks for it.
  if (!f || !f.required || f.plan === 'full_at_selection' || (meetings && !f.paid)) return null;
  return (
    <Col gap={8}>
      <Note tone={f.paid ? 'ok' : 'warn'}>
        <Txt v="note" color={f.paid ? NOTE_FG.ok : NOTE_FG.warn} testID={testID}>
          {t2(f.paid ? 'First hire fee {amount}: paid.' : 'First hire fee {amount}: not paid yet.', { amount: rupees(f.firstHireFeePaise) })}
        </Txt>
      </Note>
      {f.paid ? null : <PaySoon to="P1Pay" testID={`${testID}-soon`} />}
    </Col>
  );
}

// ------------------------------------------------------------------ the PIN as proof

interface PinConfirmProps {
  /** Tapped while `disabled`: the page shows what is still missing. */
  onBlocked?: () => void;
  /** Does the confirmed action with the PIN as its proof. Throw to show the refusal and stay. */
  onConfirm: (proof: OtpProof) => Promise<void>;
  label: string;
  disabled?: boolean;
  testID: string;
}

/**
 * PIN sign-in: a sensitive step is proven with the person's 4-digit PIN (`{ requestId: PIN_PROOF, code: pin }`,
 * as the old app's code card does). The PIN is asked here each time, lives only in this box and is cleared
 * the moment it is used. With codes on instead of PINs the step cannot be done in this version.
 */
export function PinConfirm({ onConfirm, label, disabled, onBlocked, testID }: PinConfirmProps) {
  const { t } = useI18n();
  const mode = useSignInMode();
  const [pin, setPin] = useState('');
  const [tries, setTries] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (mode === null) return <LoadingBody />;
  if (mode !== 'pin') {
    return (
      <Note tone="info">
        <Txt v="note" color={NOTE_FG.info} testID={`${testID}-no-code`}>
          This step cannot be done in the app right now. Ask Laboura for a call and we will do it with you.
        </Txt>
      </Note>
    );
  }

  const go = async () => {
    if (busy) return;
    if (disabled) {
      onBlocked?.();
      return;
    }
    if (pin.length !== 4) {
      setTries((n) => n + 1);
      return;
    }
    setTries(0);
    const proof: OtpProof = { requestId: PIN_PROOF, code: pin };
    setPin('');
    setBusy(true);
    setError(null);
    try {
      await onConfirm(proof);
    } catch (err) {
      setError(bizProblem(t, err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Col gap={10}>
      <Input
        label="Your 4-digit PIN"
        value={pin}
        onChangeText={(text) => setPin(text.replace(/\D/g, '').slice(0, 4))}
        keyboardType="number-pad"
        secure
        maxLength={4}
        bad={pin.length !== 4 && tries}
        testID={`${testID}-pin`}
      />
      <Btn label={busy ? 'Checking…' : label} variant={busy || disabled ? 'dis' : 'primary'} onPress={() => void go()} testID={`${testID}-go`} />
      {error ? (
        <Note tone="bad">
          <Txt v="note" color={NOTE_FG.bad} testID={`${testID}-error`}>
            {error}
          </Txt>
        </Note>
      ) : null}
    </Col>
  );
}

// ------------------------------------------------------------------ the business's own shifts

/** Why a shift was not saved, in plain words. */
function shiftProblem(t: Translate, err: unknown): string {
  if (isApiError(err) && !err.isNetworkError) {
    if (err.code === 'VALIDATION_FAILED' && err.status === 409) return 'You already have a shift with this name.';
    if (err.code === 'LIMIT_REACHED') return 'You have the most shifts a business can keep. Pick one of them.';
    if (err.code === 'VALIDATION_FAILED') return 'These times were not accepted. Type them like 7 am and 3 pm.';
  }
  return bizProblem(t, err);
}

interface ShiftPickProps {
  profileId: string;
  /** The picked shift's id ('' = none yet). */
  value: string;
  onChange: (shiftId: string) => void;
  testID: string;
}

/** Sun for a shift that starts by day, moon for one that starts in the evening or at night. */
function shiftPic(startTime: string) {
  const hour = Number(startTime.slice(0, 2));
  return CHOICE_PIC[hour >= 17 || hour < 4 ? 'night' : 'day'];
}

/** The vacancy's shift: one of the business's own shifts from the server, or a new one added here with real times. */
export function ShiftPick({ profileId, value, onChange, testID }: ShiftPickProps) {
  const api = useCustomerApi();
  const client = useQueryClient();
  const { t } = useI18n();
  const shifts = useShifts(profileId);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [tries, setTries] = useState(0);
  const add = useMutation({
    mutationFn: (input: { name: string; startTime: string; endTime: string }) => api.addShift(profileId, input),
    onSuccess: (shift) => {
      client.setQueryData<BusinessShift[]>(queryKeys.shifts(profileId), (list) => [...(list ?? []), shift].sort((a, b) => a.startTime.localeCompare(b.startTime)));
      setName('');
      setStart('');
      setEnd('');
      setTries(0);
      setAdding(false);
      onChange(shift.id);
    },
  });

  const list = shifts.data ?? [];
  const startTime = hhmm(start);
  const endTime = hhmm(end);
  const showForm = adding || (shifts.isSuccess && list.length === 0);
  const save = () => {
    if (add.isPending) return;
    setTries((n) => n + 1);
    if (!name.trim() || !startTime || !endTime || startTime === endTime) return;
    add.mutate({ name: name.trim(), startTime, endTime });
  };

  if (shifts.isLoading) {
    return (
      <Txt v="tiny" muted>
        Loading your shifts…
      </Txt>
    );
  }
  if (shifts.isError) {
    return (
      <Note tone="bad" onPress={() => void shifts.refetch()}>
        <Txt v="note" color={NOTE_FG.bad} testID={`${testID}-error`}>
          {t2('{problem} Tap here to try again.', { problem: t2(bizProblem(t, shifts.error)) })}
        </Txt>
      </Note>
    );
  }

  return (
    <Col gap={8}>
      {list.length > 0 ? (
        <Grid cols={2} gap={8} fill>
          {list.map((shift) => (
            <Chip key={shift.id} label={shiftWords(shift)} pic={shiftPic(shift.startTime)} half block on={value === shift.id} onPress={() => onChange(shift.id)} />
          ))}
          {showForm ? null : <Chip label="+ Add a shift" onPress={() => setAdding(true)} center style={{ alignSelf: 'stretch' }} />}
        </Grid>
      ) : (
        <Txt v="tiny" muted>
          Your business has no shifts yet. Add the first one here.
        </Txt>
      )}
      {showForm ? (
        <Col gap={8}>
          <Input label="Shift name" placeholder="Morning" value={name} onChangeText={setName} maxLength={40} bad={!name.trim() && tries} testID={`${testID}-name`} />
          <Grid cols={2}>
            <Input label="Starts at" placeholder="7 am" value={start} onChangeText={setStart} maxLength={8} bad={!startTime && tries} testID={`${testID}-start`} />
            <Input label="Ends at" placeholder="3 pm" value={end} onChangeText={setEnd} maxLength={8} bad={(!endTime || endTime === startTime) && tries} testID={`${testID}-end`} />
          </Grid>
          {tries > 0 && ((start.trim() !== '' && !startTime) || (end.trim() !== '' && !endTime) || (startTime !== null && startTime === endTime)) ? (
            <Txt v="tiny" color={C.redText} w={600} testID={`${testID}-invalid`}>
              Type the times like 7 am and 3 pm.
            </Txt>
          ) : null}
          {add.isError ? (
            <Note tone="bad">
              <Txt v="note" color={NOTE_FG.bad} testID={`${testID}-add-error`}>
                {shiftProblem(t, add.error)}
              </Txt>
            </Note>
          ) : null}
          <Row gap={8}>
            <Btn label={add.isPending ? 'Saving…' : 'Save this shift'} size="sm" variant={add.isPending ? 'dis' : 'line'} onPress={save} testID={`${testID}-save`} />
            {list.length > 0 ? (
              <Txt v="link" onPress={() => setAdding(false)} testID={`${testID}-cancel`}>
                Cancel
              </Txt>
            ) : null}
          </Row>
        </Col>
      ) : null}
    </Col>
  );
}

// ------------------------------------------------------------------ a vacancy's answers

export const EXPERIENCE_WORDS: Record<ExperienceNeeded, string> = { '0': 'New is fine', '1': '1 year', '2': '2 years', '3': '3 years', '5': '5 years or more' };

/** The experience choice for a number of years ('0', '1', '2', '3', '5'), as the old app picks it. */
export function experienceValue(years: number | null): ExperienceNeeded | '' {
  if (years === null) return '';
  const pick = [...EXPERIENCE_NEEDED].reverse().find((x) => years >= x.years);
  return pick?.value ?? '0';
}

export function experienceWords(years: number | null): string | null {
  const value = experienceValue(years);
  return value ? EXPERIENCE_WORDS[value] : null;
}

const PERIODS: readonly { value: SalaryPeriod; label: string }[] = [
  { value: 'monthly', label: 'Each month' },
  { value: 'daily', label: 'Each day' },
];


/** What a business answers about a vacancy, apart from the work itself. Money is in paise, the date is YYYY-MM-DD. */
export interface VacancyFields {
  openings: number;
  salaryPeriod: SalaryPeriod;
  salaryMinPaise: number | null;
  salaryMaxPaise: number | null;
  /** One of the business's own shifts ('' = none yet). */
  shiftId: string;
  startDate: string;
  /** '' until picked, then '0', '1', '2', '3' or '5'. */
  experience: ExperienceNeeded | '';
  description: string;
  /** What the job gives besides the pay. */
  extras: string[];
  /** The tick "I know the legal minimum wage". */
  ownerTold: boolean;
}

export const emptyFields = (): VacancyFields => ({
  openings: 1,
  salaryPeriod: 'monthly',
  salaryMinPaise: null,
  salaryMaxPaise: null,
  shiftId: '',
  startDate: '',
  experience: '',
  description: '',
  extras: [],
  ownerTold: false,
});

/** A vacancy from the server as the answers of the form. */
export const fieldsOf = (v: VacancyView): VacancyFields => ({
  openings: v.openings,
  salaryPeriod: v.salaryPeriod,
  salaryMinPaise: v.salaryMinPaise,
  salaryMaxPaise: v.salaryMaxPaise,
  shiftId: v.shiftId ?? '',
  startDate: v.startDate ?? '',
  experience: experienceValue(v.experienceYears),
  description: v.description ?? '',
  extras: v.extras ?? [],
  ownerTold: false,
});

/** The pay is under the legal minimum for this work (a day's pay is counted over 26 days, as the server counts it). */
export function belowMinimum(f: Pick<VacancyFields, 'salaryMinPaise' | 'salaryPeriod'>, legalMinimumPaise: number | null): boolean {
  if (!f.salaryMinPaise || !legalMinimumPaise) return false;
  return monthlyPaise(f.salaryMinPaise, f.salaryPeriod) < legalMinimumPaise;
}

function payProblems(f: VacancyFields): string[] {
  if (!f.salaryMinPaise || f.salaryMinPaise <= 0) return ['pay from'];
  if (f.salaryMaxPaise && f.salaryMaxPaise < f.salaryMinPaise) return ['pay up to (it is less than pay from)'];
  return [];
}

function tickProblems(f: VacancyFields, legalMinimumPaise: number | null): string[] {
  return belowMinimum(f, legalMinimumPaise) && !f.ownerTold ? ['the tick about the legal minimum wage'] : [];
}

/** What is still missing on a new vacancy, in the person's words. The server needs every one of these. */
export function fieldsMissing(f: VacancyFields, legalMinimumPaise: number | null): string[] {
  const missing: string[] = [];
  if (f.openings < 1) missing.push('how many people');
  missing.push(...payProblems(f));
  if (!f.shiftId) missing.push('the shift');
  if (!f.startDate) missing.push('when they should start');
  if (!f.experience) missing.push('experience needed');
  missing.push(...tickProblems(f, legalMinimumPaise));
  return missing;
}

/** What stops a change to a vacancy that exists: only a wrong pay or the missing tick (the rest keeps what the server has). */
export function editMissing(f: VacancyFields, legalMinimumPaise: number | null): string[] {
  return [...payProblems(f), ...tickProblems(f, legalMinimumPaise)];
}

/** Only what the owner changed, in the server's shape (the old vacancy page's rule, field for field). */
export function vacancyChanges(before: VacancyView, f: VacancyFields): VacancyEdit {
  const c: VacancyEdit = {};
  if (f.openings !== before.openings) c.openings = f.openings;
  if (f.salaryMinPaise !== null && f.salaryMinPaise !== before.salaryMinPaise) c.salaryMinPaise = f.salaryMinPaise;
  if (f.salaryMaxPaise !== before.salaryMaxPaise) c.salaryMaxPaise = f.salaryMaxPaise;
  if (f.salaryPeriod !== before.salaryPeriod) c.salaryPeriod = f.salaryPeriod;
  if (f.shiftId && f.shiftId !== (before.shiftId ?? '')) c.shiftId = f.shiftId;
  if (f.startDate && f.startDate !== (before.startDate ?? '')) c.startDate = f.startDate;
  if (f.experience && experienceYears(f.experience) !== before.experienceYears) c.experienceYears = experienceYears(f.experience);
  if (f.description.trim() !== (before.description ?? '')) c.description = f.description.trim();
  if (before.extras && [...f.extras].sort().join() !== [...before.extras].sort().join()) c.extras = f.extras;
  return c;
}

/** Rupees typed in a box → paise (null when empty). */
function typedPaise(text: string): number | null {
  const digits = text.replace(/\D/g, '').slice(0, 7);
  return digits ? Number(digits) * 100 : null;
}

function paiseTyped(paise: number | null): string {
  return paise ? String(Math.round(paise / 100)) : '';
}

export interface UsualPay {
  minPaise: number;
  maxPaise: number;
  work: string;
}

/** The best pay offered is under what people for this work usually get: said before it is saved, with one tap to put it right. */
export function LowPay({ from, upTo, usual, onFix, testID }: { from: number | null; upTo: number | null; usual: UsualPay; onFix: (patch: { salaryMinPaise: number; salaryMaxPaise: number }) => void; testID: string }) {
  const best = upTo ?? from;
  if (!best || best >= usual.minPaise) return null;
  return (
    <Note tone="bad">
      <Col gap={8}>
        <Txt v="note" color={NOTE_FG.bad} testID={testID}>
          {rich('<b>You may not find people at this pay.</b> For {work}, try {from} or more a month.', { work: t2(usual.work), from: rupees(usual.minPaise) })}
        </Txt>
        <Btn label={t2('Change to {amount}', { amount: rupees(usual.minPaise) })} variant="line" size="sm" onPress={() => onFix({ salaryMinPaise: usual.minPaise, salaryMaxPaise: Math.max(usual.minPaise, upTo ?? 0) })} testID={`${testID}-fix`} />
      </Col>
    </Note>
  );
}

interface VacancyFieldsFormProps {
  profileId: string;
  value: VacancyFields;
  onChange: (patch: Partial<VacancyFields>) => void;
  /** The legal minimum for this work, paise a month, when known (the warning and its tick show under it). */
  legalMinimumPaise: number | null;
  /** What a job may give (the server's list). Without it nothing is asked. */
  offered?: readonly string[];
  /** The same range as figures, with the work's name: a pay under it gets a warning before it is saved. */
  usual?: UsualPay | null;
  today: string;
  /** The number of the first question (after "Which work?" it is 2). */
  first?: number;
  /** What still needs an answer turns red: 0, or how many times Save was tapped. */
  tries?: number;
  testID: string;
}

/** A question of the form with its number in front, as the design counts them. */
export function Ask({ n, label }: { n: number; label: string }) {
  return (
    <Row gap={10} style={{ marginTop: 4 }}>
      <Num quiet>{String(n)}</Num>
      <Txt v="lbl" style={{ flex: 1 }}>
        {label}
      </Txt>
    </Row>
  );
}

/** How many people, the pay, the shift, the start, the experience and a note: the answers the server takes for a vacancy. */
export function VacancyFieldsForm({ profileId, value, onChange, legalMinimumPaise, offered = [], usual = null, today, first = 1, tries = 0, testID }: VacancyFieldsFormProps) {
  const period = PERIODS.find((p) => p.value === value.salaryPeriod)?.label ?? 'Each month';
  const below = belowMinimum(value, legalMinimumPaise);
  return (
    <>
      <Ask n={first} label="How many people?" />
      <Card style={{ padding: 12 }}>
        <Stepper
          value={String(value.openings)}
          unit={peopleWord(value.openings)}
          onDown={() => onChange({ openings: Math.max(1, value.openings - 1) })}
          onUp={() => onChange({ openings: Math.min(99, value.openings + 1) })}
          downLabel="Fewer people"
          upLabel="More people"
        />
      </Card>
      <Ask n={first + 1} label="Pay" />
      <Seg
        options={PERIODS.map((p) => p.label)}
        value={period}
        onChange={(label) => {
          const next = PERIODS.find((p) => p.label === label);
          // A month's pay is never a day's pay: the amounts are typed again.
          if (next && next.value !== value.salaryPeriod) onChange({ salaryPeriod: next.value, salaryMinPaise: null, salaryMaxPaise: null });
        }}
      />
      <Grid cols={2}>
        <Input label={value.salaryPeriod === 'daily' ? 'Pay from (₹ a day)' : 'Pay from (₹ a month)'} value={paiseTyped(value.salaryMinPaise)} onChangeText={(text) => onChange({ salaryMinPaise: typedPaise(text) })} keyboardType="number-pad" maxLength={7} bad={!value.salaryMinPaise && tries} testID={`${testID}-pay-from`} />
        <Input label="Pay up to (optional)" value={paiseTyped(value.salaryMaxPaise)} onChangeText={(text) => onChange({ salaryMaxPaise: typedPaise(text) })} keyboardType="number-pad" maxLength={7} wrong={tries > 0 && value.salaryMinPaise && value.salaryMaxPaise && value.salaryMaxPaise < value.salaryMinPaise ? 'This is less than "Pay from".' : null} testID={`${testID}-pay-to`} />
      </Grid>
      <FairPayTip testID={`${testID}-fair-pay`} />
      {usual && value.salaryPeriod !== 'daily' ? <LowPay from={value.salaryMinPaise} upTo={value.salaryMaxPaise} usual={usual} onFix={(patch) => onChange(patch)} testID={`${testID}-low-pay`} /> : null}
      {below && legalMinimumPaise ? (
        <Col gap={8}>
          <Note tone="warn">
            <Txt v="note" color={NOTE_FG.warn} testID={`${testID}-below`}>
              {t2('This pay is below the legal minimum wage. The legal minimum for this work is about {amount} a month. You are the employer and must pay at least the legal minimum wage, PF and ESI.', { amount: rupees(legalMinimumPaise) })}
            </Txt>
          </Note>
          <Tick on={value.ownerTold} warn={!value.ownerTold && tries > 0} onPress={() => onChange({ ownerTold: !value.ownerTold })}>
            I know the legal minimum wage
          </Tick>
        </Col>
      ) : null}
      <ExtrasPicker label="What do you give besides the pay? (optional)" offered={offered} values={value.extras} onChange={(extras) => onChange({ extras })} testID={`${testID}-extras`} />
      <Ask n={first + 2} label="Shift and timing" />
      <Need on={!value.shiftId && tries} testID={`${testID}-shift-red`}>
        <ShiftPick profileId={profileId} value={value.shiftId} onChange={(shiftId) => onChange({ shiftId })} testID={`${testID}-shift`} />
      </Need>
      <Ask n={first + 3} label="When should they start?" />
      <Need on={!value.startDate && tries} testID={`${testID}-start-red`}>
        <StartDate business value={value.startDate} today={today} onChange={(startDate) => onChange({ startDate })} testID={`${testID}-start`} lineTestID={`${testID}-start-on`} />
      </Need>
      {value.startDate && value.startDate < today ? (
        <Txt v="tiny" muted testID={`${testID}-start-now`}>
          {t2('Start date now: {date}. Pick one above to change it.', { date: formatDateKey(value.startDate) })}
        </Txt>
      ) : null}
      <Ask n={first + 4} label="Experience needed" />
      <Need on={!value.experience && tries} testID={`${testID}-experience-red`}>
        <Grid cols={2} gap={8} fill>
          {EXPERIENCE_NEEDED.map((x) => (
            <Chip key={x.value} label={EXPERIENCE_WORDS[x.value]} on={value.experience === x.value} onPress={() => onChange({ experience: x.value })} center style={{ alignSelf: 'stretch' }} />
          ))}
        </Grid>
      </Need>
      <Input
        label="Anything else the person should know (optional)"
        placeholder="Food, stay, weekly off…"
        value={value.description}
        onChangeText={(text) => onChange({ description: text })}
        multiline
        testID={`${testID}-about`}
      />
    </>
  );
}
