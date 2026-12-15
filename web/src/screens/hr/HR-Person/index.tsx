import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams, useSearchParams } from 'react-router-dom';
import { Button, ButtonLink } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { Modal } from '../../../components/Modal';
import { ErrorState } from '../../../components/ErrorState';
import { DateField, SelectField, TextField } from '../../../components/fields';
import { useToast } from '../../../components/Toast';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { useScreenPath } from '../../../portals/PortalContext';
import { PersonLetters, PersonPolicyPanel } from '../_kit/PersonLettersPanels';
import { ChecklistCard } from '../_kit/ChecklistCard';
import { JoiningFileCard } from '../_kit/JoiningFileCard';
import { LoginStep } from '../_kit/LoginStep';
import { BasicPre, PersonalPre, PfPre, usePreJoining, type PrePart } from '../_kit/PreJoiningPanel';
import { Week1Panel } from '../_kit/Week1Panel';
import { formatDateIST } from '../../../lib/format/date';
import { InsurancePanel } from '../_kit/InsurancePanel';
import { STATUS_NAME, type HrChecklist, type HrPersonResponse } from '../_kit/people';
import type { CreatedLogin } from '../_kit/joiners';
import { CALL_TRACK_NAME } from '../_kit/hiring';
import { staffRoleLabel } from '../../../lib/format/staffRole';
import { designationForRole, firstUnfinished, journeySteps, parseStep, STEP_NUMBERS, STEP_TITLE, type StepKey, type StepNumber } from '../_kit/journey';

/**
 * HR-Person (HR wave 1d, made a step-by-step onboarding journey on 15 Dec 2026) on GET /hr/people/:id: the staff master,
 * the HR profile and the joining file. Six steps with progress, then "Other" for everything that fits no step.
 * Whether a step is done is worked out from what is saved, never from a stored flag, and the open step is in the
 * address (`?step=`) so a reload stays put.
 * PAN, address and the emergency contact are never on the page until HR presses "Show": that call is audited
 * and limited to a number an hour. No salary, no Aadhaar field (the server refuses an Aadhaar number anywhere).
 */
const MENSTRUAL_REASONS = [
  { value: 'asked_by_staff', label: 'She asked me to' },
  { value: 'recorded_by_mistake', label: 'Recorded by mistake' },
  { value: 'other', label: 'Other' },
];
const EMPLOYMENT = [
  { value: 'full_time', label: 'Full time' },
  { value: 'intern', label: 'Intern' },
  { value: 'fixed_term', label: 'Fixed term' },
];

interface Form {
  legalName: string;
  designation: string;
  employmentType: string;
  dateOfBirth: string;
  probationEndsOn: string;
  noticeDays: string;
  callTrack: string;
  uanKycDone: boolean;
  esiRegisteredOn: string;
  uan: string;
  esiNumber: string;
  pan: string;
  address: string;
  emergencyName: string;
  emergencyPhone: string;
}
const EMPTY: Form = { legalName: '', designation: '', employmentType: '', dateOfBirth: '', probationEndsOn: '', noticeDays: '', callTrack: '', uanKycDone: false, esiRegisteredOn: '', uan: '', esiNumber: '', pan: '', address: '', emergencyName: '', emergencyPhone: '' };
/** The boxes of each step that are not in the before-joining set. */
const FORM_KEYS: Record<1 | 2 | 3, (keyof Form)[]> = {
  1: ['legalName', 'designation', 'employmentType', 'dateOfBirth', 'probationEndsOn', 'noticeDays', 'callTrack'],
  2: ['pan', 'address', 'emergencyName', 'emergencyPhone'],
  3: ['uan', 'uanKycDone', 'esiNumber', 'esiRegisteredOn'],
};
const PRE_PART: Record<1 | 2 | 3, PrePart> = { 1: 'basic', 2: 'personal', 3: 'pf' };

/** The boxes as saved. A person with no designation starts with the role's label: "Fill automatically, HR can edit." */
function formFrom(d: HrPersonResponse | undefined): Form {
  if (!d) return EMPTY;
  const p = d.profile;
  return {
    ...EMPTY,
    legalName: p.legalName ?? '',
    designation: p.designation?.trim() ? p.designation : designationForRole(d.staff.role),
    employmentType: p.employmentType ?? '',
    dateOfBirth: p.dateOfBirth ?? '',
    probationEndsOn: p.probationEndsOn ?? '',
    noticeDays: p.noticeDays === null ? '' : String(p.noticeDays),
    callTrack: p.callTrack ?? '',
    uanKycDone: p.uanKycDone,
    esiRegisteredOn: p.esiRegisteredOn ?? '',
    uan: p.uan ?? '',
    esiNumber: p.esiNumber ?? '',
  };
}

type Revealed = { pan?: string | null; address?: string | null; emergencyName?: string | null; emergencyPhone?: string | null };

function StepStatus({ done, missing }: { done: boolean; missing: string[] }) {
  return (
    <p role="status" className="lb-journey__status" data-done={done}>
      {done ? 'This step is done.' : `Still missing: ${missing.join(', ')}.`}
    </p>
  );
}

export default function HrPerson() {
  const { id = '' } = useParams<{ id: string }>();
  const [params, setParams] = useSearchParams();
  const to = useScreenPath();
  const toast = useToast();
  const client = useQueryClient();
  const query = useQuery({ queryKey: ['hr', 'person', id], queryFn: () => api.get<HrPersonResponse>(`/hr/people/${id}`) });
  const d = query.data;
  const [form, setForm] = useState<Form>(EMPTY);
  const [revealed, setRevealed] = useState<Revealed>({});
  const [menstrualReason, setMenstrualReason] = useState('asked_by_staff');
  const [issued, setIssued] = useState<CreatedLogin | null>(null);
  const [pendingStep, setPendingStep] = useState<StepKey | null>(null);
  const set = (k: keyof Form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));
  const pre = usePreJoining(d?.profile);

  const steps = useMemo(() => (d ? journeySteps(d) : []), [d]);
  const doneCount = steps.filter((s) => s.done).length;
  const next = firstUnfinished(steps);
  const asked = parseStep(params.get('step'));
  const current: StepKey = asked ?? next ?? 1;
  const initialForm = useMemo(() => formFrom(d), [d]);

  // The boxes start again from what is saved when the saved profile changes (not when a paper is uploaded or marked).
  const profileKey = d ? JSON.stringify([d.profile, d.staff.role]) : '';
  useEffect(() => {
    if (d) setForm(formFrom(d));
  }, [profileKey]); // eslint-disable-line react-hooks/exhaustive-deps -- by content, not by object

  const onError = (e: unknown) => toast.error(e instanceof ApiError ? e.message : 'Something went wrong. Try again.');
  const refresh = (data: HrPersonResponse) => client.setQueryData(['hr', 'person', id], data);

  const stepDirty = (step: StepKey): boolean => {
    if (step !== 1 && step !== 2 && step !== 3) return false;
    const typed = (k: keyof Form) => (k === 'pan' || k === 'address' || k === 'emergencyName' || k === 'emergencyPhone' ? form[k].trim() !== '' : form[k] !== initialForm[k]);
    return FORM_KEYS[step].some((k) => (k === 'callTrack' && d?.staff.role !== 'call_agent' ? false : typed(k))) || pre.dirty(PRE_PART[step]);
  };
  const currentDirty = stepDirty(current);

  useEffect(() => {
    if (!currentDirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [currentDirty]);

  const go = (step: StepKey) => {
    setPendingStep(null);
    setParams({ step: String(step) });
  };
  const requestGo = (step: StepKey) => {
    if (step === current) return;
    if (currentDirty) setPendingStep(step);
    else go(step);
  };
  const discard = (step: StepKey) => {
    if (step !== 1 && step !== 2 && step !== 3) return;
    setForm((f) => {
      const back = { ...f };
      for (const k of FORM_KEYS[step]) (back[k] as Form[keyof Form]) = initialForm[k];
      return back;
    });
    pre.discard(PRE_PART[step]);
  };

  const bodyFor = (step: 1 | 2 | 3): Record<string, unknown> => {
    const body: Record<string, unknown> = {};
    if (step === 1) {
      body.legalName = form.legalName.trim() || null;
      body.designation = form.designation.trim() || null;
      body.employmentType = form.employmentType || null;
      body.dateOfBirth = form.dateOfBirth || null;
      body.probationEndsOn = form.probationEndsOn || null;
      body.noticeDays = form.noticeDays.trim() === '' ? null : Number(form.noticeDays);
      if (d?.staff.role === 'call_agent') body.callTrack = form.callTrack || null;
    } else if (step === 2) {
      // Only what was typed is sent: an empty encrypted box means "leave as it is".
      if (form.pan.trim()) body.pan = form.pan.trim();
      if (form.address.trim()) body.address = form.address.trim();
      if (form.emergencyName.trim()) body.emergencyName = form.emergencyName.trim();
      if (form.emergencyPhone.trim()) body.emergencyPhone = form.emergencyPhone.trim();
    } else {
      body.uan = form.uan.trim() || null;
      body.uanKycDone = form.uanKycDone;
      body.esiRegisteredOn = form.esiRegisteredOn || null;
      body.esiNumber = form.esiNumber.trim() || null;
    }
    return { ...body, ...pre.body(PRE_PART[step]) };
  };

  const save = useMutation({
    mutationFn: ({ step }: { step: 1 | 2 | 3; goTo: StepKey }) => api.put<HrPersonResponse>(`/hr/people/${id}/profile`, bodyFor(step)),
    onSuccess: (data, { goTo }) => {
      refresh(data);
      setRevealed({});
      setForm((f) => ({ ...f, pan: '', address: '', emergencyName: '', emergencyPhone: '' }));
      toast.success('Saved');
      go(goTo);
    },
    onError,
  });
  const saveAndContinue = (step: 1 | 2 | 3) => save.mutate({ step, goTo: ((step + 1) as StepNumber) });

  // Menstrual leave (11 Dec 2026): she ticks it herself; HR clears a wrong one or records one on her request.
  const menstrual = useMutation({
    mutationFn: (declared: boolean) => api.put<HrPersonResponse>(`/hr/people/${id}/menstrual-leave`, { declared, reasonCategory: menstrualReason }),
    onSuccess: (data) => {
      refresh(data);
      toast.success('Saved');
    },
    onError,
  });

  const reveal = useMutation({
    mutationFn: (field: 'pan' | 'address' | 'emergency') => api.post<Revealed & { field: string; remainingThisHour: number }>(`/hr/people/${id}/reveal`, { field }),
    onSuccess: (res) => setRevealed((r) => ({ ...r, ...res })),
    onError,
  });

  // The bank account is Finance's to set: HR only sees whether it is set (the onboarding checklist's own step).
  const bankQuery = useQuery({ queryKey: ['hr', 'checklist', id, 'onboarding'], queryFn: () => api.get<HrChecklist>(`/hr/people/${id}/checklist/onboarding`), enabled: current === 3 && d !== undefined });
  const bankStep = bankQuery.data?.steps.find((s) => s.key === 'bank_account_set');

  if (query.isError) {
    return (
      <div className="lb-page">
        <TopBar eyebrow="HR" title="Person" back={{ to: to('HR-People'), label: 'People' }} showSearch={false} />
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      </div>
    );
  }
  const s = d?.staff;

  const nav = (step: 1 | 2 | 3 | 4 | 5 | 6) => (
    <div className="lb-journey__nav" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 16 }}>
      {step > 1 ? (
        <Button variant="secondary" onClick={() => requestGo((step - 1) as StepNumber)}>
          Back
        </Button>
      ) : null}
      {step <= 3 ? (
        <Button type="submit" variant="primary" loading={save.isPending}>
          Save and continue
        </Button>
      ) : step < 6 ? (
        <Button variant="primary" onClick={() => requestGo((step + 1) as StepNumber)}>
          Continue to the next step
        </Button>
      ) : (
        <ButtonLink variant="primary" to={to('HR-People')}>
          Back to people
        </ButtonLink>
      )}
    </div>
  );
  const stepForm = (step: 1 | 2 | 3, children: ReactNode) => (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        saveAndContinue(step);
      }}
    >
      {children}
      {nav(step)}
    </form>
  );
  const info = (n: StepNumber) => steps.find((x) => x.step === n);

  const renderStep = (data: HrPersonResponse) => {
    const joined = data.staff;
    const status = info(current === 'other' ? 1 : current);
    const head = current === 'other' ? null : <StepStatus done={status?.done ?? false} missing={status?.missing ?? []} />;
    switch (current) {
      case 1:
        return (
          <>
            <Card title="At Laboura">
              <dl>
                <dt>Joined</dt>
                <dd>{joined.joinedOn ?? 'Not set'}</dd>
                <dt>Reports to</dt>
                <dd>{joined.reportsToName ?? '—'}</dd>
                {joined.teamLeadName ? (
                  <>
                    <dt>Team lead</dt>
                    <dd>{joined.teamLeadName}</dd>
                  </>
                ) : null}
                <dt>Work email</dt>
                <dd>{joined.email ?? '—'}</dd>
              </dl>
            </Card>
            <Card title="Step 1: Basic details">
              {head}
              {stepForm(
                1,
                <>
                  <TextField label="Full name (as on Aadhaar / PAN)" value={form.legalName} onChange={set('legalName')} hint="Type it exactly as it is written on the card. Never type the Aadhaar number." />
                  <TextField label="Designation" value={form.designation} onChange={set('designation')} hint={data.profile.designation?.trim() ? undefined : 'Filled from the role. You can change it.'} />
                  <DateField label="Date of birth" mode="dob" value={form.dateOfBirth} onChange={set('dateOfBirth')} />
                  <BasicPre pre={pre} />
                  <SelectField label="Employment type" value={form.employmentType} onChange={set('employmentType')} options={EMPLOYMENT} placeholder="Not set" />
                  <p>Joining date: {joined.joinedOn ?? 'not set (set it on New joiners)'}</p>
                  <DateField label="Probation ends" value={form.probationEndsOn} onChange={set('probationEndsOn')} />
                  {data.defaults?.probationEndsOn ? (
                    <Button type="button" size="compact" onClick={() => set('probationEndsOn')(data.defaults?.probationEndsOn ?? '')}>
                      1 month from joining
                    </Button>
                  ) : null}
                  <TextField label="Notice days" value={form.noticeDays} onChange={set('noticeDays')} inputMode="numeric" />
                  <Button type="button" size="compact" onClick={() => set('noticeDays')(String(data.defaults?.noticeDays ?? 30))}>
                    30 days
                  </Button>
                  {joined.role === 'call_agent' ? <SelectField label="Call track" value={form.callTrack} onChange={set('callTrack')} placeholder="Not set" options={Object.entries(CALL_TRACK_NAME).map(([value, label]) => ({ value, label }))} hint="Which calls this agent was hired for." /> : null}
                </>,
              )}
            </Card>
          </>
        );
      case 2:
        return (
          <>
            <Card title="Step 2: Personal and family">
              {head}
              <p>HR types these in for now. Never ask for an Aadhaar number or copy, religion, caste or health details.</p>
              {stepForm(
                2,
                <>
                  <TextField label="Address" value={form.address} onChange={set('address')} placeholder={data.profile.address.set ? 'Saved' : undefined} hint="The current address. Kept encrypted. Leave empty to keep what is saved." />
                  <PersonalPre pre={pre} personId={joined.id} profile={data.profile} hasCurrentAddress={data.profile.address.set} />
                  <TextField label="Emergency contact name" value={form.emergencyName} onChange={set('emergencyName')} placeholder={data.profile.emergencyContact.set ? 'Saved' : undefined} />
                  <TextField
                    label="Emergency contact number"
                    value={form.emergencyPhone}
                    onChange={set('emergencyPhone')}
                    inputMode="tel"
                    placeholder={data.profile.emergencyContact.set ? `Saved, ends ${data.profile.emergencyContact.phoneLast4}` : undefined}
                  />
                  <TextField label="PAN" value={form.pan} onChange={set('pan')} placeholder={data.profile.pan.set ? `Saved, ends ${data.profile.pan.last4}` : 'ABCDE1234F'} hint="Kept encrypted. Leave empty to keep what is saved." />
                </>,
              )}
            </Card>
            <Card title="Saved details">
              <p>Every time you press Show it is written to the audit log, and you can open only a few an hour.</p>
              <ul aria-label="Saved details">
                <li>
                  PAN: {revealed.pan ?? (data.profile.pan.set ? `ends ${data.profile.pan.last4}` : 'not saved')}{' '}
                  {data.profile.pan.set && revealed.pan === undefined ? (
                    <Button size="compact" onClick={() => reveal.mutate('pan')} disabled={reveal.isPending}>
                      Show PAN
                    </Button>
                  ) : null}
                </li>
                <li>
                  Address: {revealed.address ?? (data.profile.address.set ? 'saved' : 'not saved')}{' '}
                  {data.profile.address.set && revealed.address === undefined ? (
                    <Button size="compact" onClick={() => reveal.mutate('address')} disabled={reveal.isPending}>
                      Show address
                    </Button>
                  ) : null}
                </li>
                <li>
                  Emergency contact: {revealed.emergencyName === undefined ? (data.profile.emergencyContact.set ? `saved, number ends ${data.profile.emergencyContact.phoneLast4}` : 'not saved') : `${revealed.emergencyName} · ${revealed.emergencyPhone ?? ''}`}{' '}
                  {data.profile.emergencyContact.set && revealed.emergencyName === undefined ? (
                    <Button size="compact" onClick={() => reveal.mutate('emergency')} disabled={reveal.isPending}>
                      Show emergency contact
                    </Button>
                  ) : null}
                </li>
              </ul>
            </Card>
          </>
        );
      case 3:
        return (
          <Card title="Step 3: Bank, PF and ESI">
            {head}
            <section aria-label="Bank">
              <h3>Bank account</h3>
              <p>
                {bankQuery.isPending
                  ? 'Checking…'
                  : bankStep
                    ? bankStep.state === 'done'
                      ? 'The salary account is set.'
                      : 'The salary account is not set yet. Finance sets it, so ask Finance to add it. HR never sees bank numbers. Collect the bank proof in step 4.'
                    : 'Finance sets the salary account. HR cannot see it here.'}
              </p>
            </section>
            {stepForm(
              3,
              <>
                <TextField label="UAN (PF number)" value={form.uan} onChange={set('uan')} inputMode="numeric" hint="The 12 digit PF number. Never type an Aadhaar number anywhere." />
                <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <input type="checkbox" checked={form.uanKycDone} onChange={(e) => setForm((f) => ({ ...f, uanKycDone: e.target.checked }))} />
                  UAN KYC done (the employee did it on UMANG)
                </label>
                <TextField label="ESI number" value={form.esiNumber} onChange={set('esiNumber')} inputMode="numeric" />
                <DateField label="ESI registered on" value={form.esiRegisteredOn} onChange={set('esiRegisteredOn')} />
                <PfPre pre={pre} personId={joined.id} profile={data.profile} />
              </>,
            )}
          </Card>
        );
      case 4:
        return (
          <>
            {head}
            <JoiningFileCard personId={id} data={data} onData={refresh} />
            {nav(4)}
          </>
        );
      case 5:
        return (
          <>
            {head}
            <PersonPolicyPanel staffId={id} />
            <PersonLetters staffId={id} mode="hr" />
            {nav(5)}
          </>
        );
      case 6:
        return (
          <>
            {head}
            <LoginStep personId={id} data={data} issued={issued} onIssued={setIssued} />
            {nav(6)}
          </>
        );
      default:
        return (
          <>
            {data.menstrualLeave ? (
              <Card title="Menstrual leave">
                <p>{data.menstrualLeave.declared ? `Menstrual leave: declared${data.menstrualLeave.declaredAt ? ` on ${formatDateIST(data.menstrualLeave.declaredAt)}` : ''}` : 'Menstrual leave: not declared'}</p>
                <SelectField label="Reason" value={menstrualReason} onChange={setMenstrualReason} options={MENSTRUAL_REASONS} />
                {data.menstrualLeave.declared ? (
                  <Button onClick={() => menstrual.mutate(false)} disabled={menstrual.isPending}>
                    Clear
                  </Button>
                ) : (
                  <Button onClick={() => menstrual.mutate(true)} disabled={menstrual.isPending}>
                    Record on request
                  </Button>
                )}
              </Card>
            ) : null}
            <ChecklistCard personId={joined.id} list="onboarding" />
            <ChecklistCard personId={joined.id} list="exit" />
            <Week1Panel staffId={joined.id} role={joined.role} />
            <InsurancePanel personId={joined.id} joinedOn={joined.joinedOn} />
          </>
        );
    }
  };

  return (
    <div className="lb-page">
      <TopBar
        eyebrow="HR"
        title={s?.name ?? 'Person'}
        subtitle={s ? `${s.code} · ${staffRoleLabel(s.role)} · ${STATUS_NAME[s.status] ?? s.status}` : undefined}
        back={{ to: to('HR-People'), label: 'People' }}
        showSearch={false}
      />
      {d && s ? (
        <>
          <div className="lb-journey__top">
            <p>
              <strong>
                {doneCount} of {STEP_NUMBERS.length} steps done
              </strong>
            </p>
            <div className="lb-journey__bar" role="progressbar" aria-label="Onboarding progress" aria-valuemin={0} aria-valuemax={STEP_NUMBERS.length} aria-valuenow={doneCount}>
              <span style={{ width: `${(doneCount / STEP_NUMBERS.length) * 100}%` }} />
            </div>
            {next !== null ? (
              <Button variant="primary" onClick={() => requestGo(next)}>
                Continue where you left off
              </Button>
            ) : (
              <p>All six steps are done.</p>
            )}
          </div>
          <div className="lb-journey">
            <nav aria-label="Onboarding steps" className="lb-journey__steps">
              <ol>
                {steps.map((st) => (
                  <li key={st.step}>
                    <button type="button" className="lb-journey__step" aria-current={current === st.step ? 'step' : undefined} onClick={() => requestGo(st.step)}>
                      <span className="lb-journey__num" aria-hidden="true">
                        {st.done ? '✓' : st.step}
                      </span>
                      <span>
                        {STEP_TITLE[st.step]}
                        <small style={{ display: 'block' }}>{st.done ? 'Done' : `${st.missing.length} missing`}</small>
                      </span>
                    </button>
                  </li>
                ))}
                <li>
                  <button type="button" className="lb-journey__step" aria-current={current === 'other' ? 'step' : undefined} onClick={() => requestGo('other')}>
                    <span className="lb-journey__num" aria-hidden="true">
                      +
                    </span>
                    <span>
                      Other
                      <small style={{ display: 'block' }}>Leave, checklists, week 1, insurance</small>
                    </span>
                  </button>
                </li>
              </ol>
            </nav>
            <div className="lb-journey__content">{renderStep(d)}</div>
          </div>
        </>
      ) : null}
      <Modal
        open={pendingStep !== null}
        onClose={() => setPendingStep(null)}
        title="You have changes you have not saved"
        footer={
          <>
            <Button onClick={() => setPendingStep(null)}>Stay here</Button>
            <Button
              onClick={() => {
                discard(current);
                if (pendingStep !== null) go(pendingStep);
              }}
            >
              Leave without saving
            </Button>
            <Button
              variant="primary"
              loading={save.isPending}
              onClick={() => {
                if ((current === 1 || current === 2 || current === 3) && pendingStep !== null) save.mutate({ step: current, goTo: pendingStep });
              }}
            >
              Save and go
            </Button>
          </>
        }
      >
        <p>Save this step before you go, or the changes are lost.</p>
      </Modal>
    </div>
  );
}
