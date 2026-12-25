import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { isApiError } from '@/api/errors';
import { queryKeys } from '@/api/queryClient';
import type { OtpProof } from '@/api/types';
import { CLOSE_REASONS, v3bQueryKeys, type CloseReason, type PipelineItem, type VacancyView } from '@/api/v3b';
import { todayKeyIst } from '@/components/form';
import { useI18n } from '@/i18n';
import { rupees } from '@/lib/money';
import { asTyped, t2, t2Join } from '../i18n';
import { formatDateKey, formatDayIst } from '../i18n/format';
import { useNav, useParams } from '../nav';
import { Btn, Card, Chip, Col, DL, Header, Input, Li, List, NOTE_FG, Note, Pill, Row, Screen, Sec, Tick, Txt, type Tone } from '../ui';
import { ErrorBody, LoadingBody, useMyProfile } from './accountParts';
import {
  PaySoon,
  PinConfirm,
  STAGE_WORDS,
  VACANCY_WORDS,
  VacancyFieldsForm,
  belowMinimum,
  bizProblem,
  dayAndTime,
  editMissing,
  experienceWords,
  fieldsOf,
  interviewWords,
  payLine,
  peopleWord,
  personLine,
  shiftWords,
  shownStatus,
  vacancyChanges,
  type VacancyFields,
} from './bizParts';
import { shiftName, useJobsAndPeople } from './interestParts';
import { useMeetingsOn } from './payParts';

/**
 * One vacancy, connected to Laboura's server (GET …/vacancies/:id): its real details, the people Laboura's
 * team has shown for it and how far each got, and its interviews. The owner changes what the server allows
 * (PATCH, only what changed), then confirms the changed vacancy with the PIN as the proof, and closes it
 * with a reason after a clear question first. It follows the old vacancy page call for call.
 * Nothing is paid here: a selected person's fee is only shown as not paid yet.
 */

const CLOSE_WORDS: Record<CloseReason, string> = {
  filled_elsewhere: 'I found someone myself',
  not_needed: 'I do not need staff any more',
  other: 'Another reason',
};

const STAGE_TONE: Record<PipelineItem['stage'], Tone> = {
  shown: 'grey',
  interview_booked: 'blue',
  came: 'blue',
  did_not_come: 'red',
  selected: 'green',
  not_selected: 'grey',
  fee_paid: 'green',
  joined: 'green',
  left: 'amber',
};

/** Why a person was not selected, as the old app words the server's reasons. */
const REASON_WORDS: Record<string, string> = {
  skills: 'Skills',
  experience: 'Experience',
  communication: 'Communication',
  salary_expectation: 'Salary expectation',
  not_suitable: 'Not suitable',
  other: 'Other',
};

/** When a person was shown, met or joined, from the server's own dates. */
export function pipelineSub(item: PipelineItem): string {
  const bits: string[] = [];
  if (item.placement?.joinedOn) bits.push(t2('Joined {date}', { date: formatDateKey(item.placement.joinedOn) }));
  else if (item.interview) bits.push(t2('Interview {when}', { when: dayAndTime(item.interview.startsAt) }));
  else if (item.shownAt) bits.push(t2('Shown {date}', { date: formatDayIst(item.shownAt) }));
  const reason = item.stage === 'not_selected' && item.interview?.reason ? REASON_WORDS[item.interview.reason] : undefined;
  if (reason) bits.push(t2(reason));
  return bits.join(' · ');
}

type Mode = 'view' | 'edit' | 'close';

export default function LiveQ6Vacancy() {
  const nav = useNav();
  const meetings = useMeetingsOn();
  const p = useParams();
  const api = useCustomerApi();
  const client = useQueryClient();
  const { t } = useI18n();
  const mine = useMyProfile('business');
  const profileId = mine.profile?.id ?? '';
  const vacancyId = p.vacancyId ?? '';
  const view = useQuery({ queryKey: v3bQueryKeys.vacancy(profileId, vacancyId), queryFn: () => api.vacancyView(profileId, vacancyId), enabled: !!profileId && !!vacancyId });
  // Only to say "waiting for approval" while the business is not approved; the page works without it.
  const home = useQuery({ queryKey: queryKeys.home(profileId), queryFn: () => api.home(profileId), enabled: !!profileId && !!vacancyId });

  const [mode, setMode] = useState<Mode>('view');
  const [fields, setFields] = useState<VacancyFields | null>(null);
  const [tried, setTried] = useState(false);
  /** The legal minimum the server gave when it refused a change without the tick. */
  const [serverMinimum, setServerMinimum] = useState<number | null>(null);
  const [reason, setReason] = useState<CloseReason | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /** The tick "I know the legal minimum wage", as it goes with the confirmation. */
  const [told, setTold] = useState(false);
  /** The server wants the tick: the legal minimum to show with it (0 = it gave no figure). */
  const [tickFor, setTickFor] = useState<number | null>(null);
  /** The PIN was accepted for this confirmation; only the tick is missing. */
  const [proved, setProved] = useState(false);

  const people = useJobsAndPeople();
  const v = view.data ?? null;
  const today = todayKeyIst();

  const back = () => {
    if (mode !== 'view') {
      setMode('view');
      setProblem(null);
    } else nav.back();
  };
  const header = <Header back onBack={back} kicker="Vacancy" title={v ? `${t2(v.trade)} · ${v.openings} ${peopleWord(v.openings)}` : 'Vacancy'} sub={v?.code ? t2('Vacancy {code}', { code: v.code }) : undefined} />;

  if (!vacancyId) {
    return (
      <Screen testID="q6-vacancy" header={header} footer={<Btn label="Go to Hiring" to="B5Hiring" testID="q6-to-hiring" />}>
        <Txt v="note" testID="q6-no-vacancy">
          Open a vacancy from Hiring to see it here.
        </Txt>
      </Screen>
    );
  }
  if (!mine.error && isApiError(view.error) && view.error.status === 404) {
    return (
      <Screen testID="q6-vacancy" header={header} footer={<Btn label="Go to Hiring" to="B5Hiring" testID="q6-to-hiring" />}>
        <Txt v="note" testID="q6-not-found">
          We could not find this vacancy in your business.
        </Txt>
      </Screen>
    );
  }
  if (mine.error || view.isError) {
    return (
      <Screen testID="q6-vacancy" header={header}>
        <ErrorBody error={mine.error ?? view.error} onRetry={() => (mine.error ? mine.retry() : void view.refetch())} />
      </Screen>
    );
  }
  if (!v) {
    return (
      <Screen testID="q6-vacancy" header={header}>
        <LoadingBody />
      </Screen>
    );
  }

  const legalMinimum = serverMinimum ?? v.legalMinimumPaise;

  /** The server's answer is the vacancy from now on; Hiring and Home are read again. */
  const refreshAll = async (next: VacancyView) => {
    client.setQueryData(v3bQueryKeys.vacancy(profileId, vacancyId), next);
    await Promise.all([client.invalidateQueries({ queryKey: v3bQueryKeys.hiring(profileId) }), client.invalidateQueries({ queryKey: queryKeys.home(profileId) })]);
  };

  const startEdit = () => {
    setFields(fieldsOf(v));
    setTried(false);
    setServerMinimum(null);
    setProblem(null);
    setNotice(null);
    setMode('edit');
  };

  const saveEdit = async () => {
    if (busy || !fields) return;
    setTried(true);
    if (editMissing(fields, legalMinimum).length > 0) return;
    const changes = vacancyChanges(v, fields);
    if (Object.keys(changes).length === 0) {
      setProblem('Nothing has changed yet.');
      return;
    }
    const knows = fields.ownerTold && belowMinimum(fields, legalMinimum);
    if (knows) changes.ownerToldMinimumWage = true;
    setBusy(true);
    setProblem(null);
    try {
      const next = await api.editVacancy(profileId, v.id, changes);
      setTold(knows);
      setTickFor(null);
      setProved(false);
      setNotice(next.status === 'awaiting_otp' ? null : 'Your changes are saved.');
      setMode('view');
      await refreshAll(next);
    } catch (err) {
      // The server's own check of the pay: its figure brings the warning and the tick on this form.
      const minimum = isApiError(err) && err.code === 'BELOW_MINIMUM_WAGE_TICK_REQUIRED' ? err.field<number>('legalMinimumPaise') : undefined;
      if (typeof minimum === 'number') setServerMinimum(minimum);
      setProblem(bizProblem(t, err));
    } finally {
      setBusy(false);
    }
  };

  /** Confirm the changed vacancy. `proof` null = again after the tick, with the PIN already accepted (as the old page does). */
  const confirm = async (proof: OtpProof | null, knows: boolean) => {
    try {
      const next = await api.confirmVacancyEdit(profileId, v.id, { otp: proof, ownerToldMinimumWage: knows });
      setTickFor(null);
      setProved(false);
      setProblem(null);
      setNotice('Your vacancy is confirmed.');
      await refreshAll(next);
    } catch (err) {
      if (isApiError(err) && err.code === 'BELOW_MINIMUM_WAGE_TICK_REQUIRED') {
        const minimum = err.field<number>('legalMinimumPaise');
        setTickFor(typeof minimum === 'number' ? minimum : 0);
        setProved(true);
        return;
      }
      // The accepted PIN was used up or ran out: it is asked again.
      if (isApiError(err) && err.code === 'STEP_UP_REQUIRED') setProved(false);
      throw err;
    }
  };

  const confirmAfterTick = async () => {
    if (busy || !told) return;
    setBusy(true);
    setProblem(null);
    try {
      await confirm(null, true);
    } catch (err) {
      setProblem(bizProblem(t, err));
    } finally {
      setBusy(false);
    }
  };

  const askToClose = () => {
    setReason(null);
    setNote('');
    setProblem(null);
    setNotice(null);
    setMode('close');
  };

  const close = async () => {
    if (busy) return;
    if (!reason) {
      setProblem('Pick why you are closing it.');
      return;
    }
    const words = note.trim();
    setBusy(true);
    setProblem(null);
    try {
      const next = await api.closeVacancy(profileId, v.id, words ? { reason, note: words } : { reason });
      setNotice('This vacancy is closed.');
      setMode('view');
      await refreshAll(next);
    } catch (err) {
      if (isApiError(err) && (err.code === 'VACANCY_NOT_CLOSABLE' || (err.code === 'NOT_ALLOWED' && err.status === 409))) {
        setProblem(
          err.field<string>('why') === 'status'
            ? 'This vacancy is already closed or filled.'
            : 'It cannot be closed now: someone you selected is waiting for the fee or the joining day. Ask Laboura for a call if you need help.',
        );
      } else setProblem(bizProblem(t, err));
    } finally {
      setBusy(false);
    }
  };

  const problemNote = problem ? (
    <Note tone="bad">
      <Txt v="note" color={NOTE_FG.bad} testID="q6-problem">
        {problem}
      </Txt>
    </Note>
  ) : null;

  // ---------------------------------------------------------------- change it

  if (mode === 'edit' && fields) {
    const missing = editMissing(fields, legalMinimum);
    return (
      <Screen
        testID="q6-vacancy"
        header={header}
        footer={
          <>
            {tried && missing.length > 0 ? (
              <Note tone="bad">
                <Txt v="note" color={NOTE_FG.bad} testID="q6-missing">
                  {t2('Please add: {things}.', { things: t2Join(missing) })}
                </Txt>
              </Note>
            ) : null}
            <Btn label={busy ? 'Saving…' : 'Save changes'} variant={busy ? 'dis' : 'primary'} onPress={() => void saveEdit()} testID="q6-save" />
            <Btn variant="line" label="Do not change" onPress={back} testID="q6-edit-cancel" />
          </>
        }
      >
        <Note tone="info">After you save, you confirm the changes with your PIN. Interviews already fixed stay as they are.</Note>
        <Txt v="small" muted testID="q6-edit-work">
          {t2('Work: {work}. The work itself cannot be changed here.', { work: t2(v.trade) })}
        </Txt>
        <VacancyFieldsForm profileId={profileId} value={fields} onChange={(patch) => setFields((f) => (f ? { ...f, ...patch } : f))} legalMinimumPaise={legalMinimum} today={today} testID="q6" />
        {problemNote}
      </Screen>
    );
  }

  // ---------------------------------------------------------------- close it: asked first

  if (mode === 'close') {
    return (
      <Screen
        testID="q6-vacancy"
        header={header}
        footer={
          <>
            <Btn label={busy ? 'Closing…' : 'Yes, close this vacancy'} variant={busy ? 'dis' : 'danger'} onPress={() => void close()} testID="q6-close-yes" />
            <Btn variant="line" label="No, keep it open" onPress={back} testID="q6-close-no" />
          </>
        }
      >
        <Txt v="big" testID="q6-close-ask">
          Close this vacancy?
        </Txt>
        <Txt v="note">Laboura stops looking for people for it. Interviews that are fixed for it are cancelled and the people are told. A closed vacancy cannot be opened again here.</Txt>
        <Txt v="lbl">Why are you closing it?</Txt>
        <Col gap={8}>
          {CLOSE_REASONS.map((r) => (
            <Chip key={r} label={CLOSE_WORDS[r]} on={reason === r} onPress={() => setReason(r)} block />
          ))}
        </Col>
        <Input label="Anything to add (optional)" value={note} onChangeText={(text) => setNote(text.slice(0, 200))} maxLength={200} multiline testID="q6-close-note" />
        {problemNote}
      </Screen>
    );
  }

  // ---------------------------------------------------------------- the vacancy

  const status = shownStatus(v.status, home.data?.kind === 'business' ? home.data : null, meetings);
  const openish = v.status !== 'closed' && v.status !== 'filled';
  const pay = payLine(v);
  const shift = v.shiftName ? (v.shiftStart && v.shiftEnd ? shiftWords({ name: v.shiftName, startTime: v.shiftStart, endTime: v.shiftEnd }) : shiftName(v.shiftName)) : null;
  const experience = experienceWords(v.experienceYears);
  const facts: { k: string; v: string }[] = [
    { k: 'People', v: t2('{n} of {total} filled', { n: v.filled, total: v.openings }) },
    ...(pay ? [{ k: 'Pay', v: pay }] : []),
    ...(shift ? [{ k: 'Shift', v: shift }] : []),
    ...(v.startDate ? [{ k: 'Start', v: formatDateKey(v.startDate) }] : []),
    ...(experience ? [{ k: 'Experience', v: experience }] : []),
  ];
  const feeDue = v.pipeline.some((item) => item.stage === 'selected');

  return (
    <Screen testID="q6-vacancy" header={header}>
      {notice ? (
        <Note tone="ok">
          <Txt v="note" color={NOTE_FG.ok} testID="q6-notice">
            {notice}
          </Txt>
        </Note>
      ) : null}

      {v.status === 'awaiting_otp' && v.canConfirm ? (
        <Card variant="focus" tone="due" gap={10} testID="q6-confirm-card">
          <Txt v="title">Confirm this vacancy</Txt>
          <Txt v="small" muted>
            This vacancy waits for your confirmation. Confirm it with your PIN so Laboura works with these details.
          </Txt>
          {tickFor !== null ? (
            <Col gap={8}>
              <Note tone="warn">
                <Txt v="note" color={NOTE_FG.warn} testID="q6-tick-note">
                  {tickFor > 0
                    ? t2('The pay is below the legal minimum wage. The legal minimum for this work is about {amount} a month. You are the employer and must pay at least the legal minimum wage, PF and ESI.', { amount: rupees(tickFor) })
                    : 'The pay is below the legal minimum wage. You are the employer and must pay at least the legal minimum wage, PF and ESI.'}
                </Txt>
              </Note>
              <Tick on={told} onPress={() => setTold(!told)}>
                I know the legal minimum wage
              </Tick>
            </Col>
          ) : null}
          {proved ? (
            <Btn label={busy ? 'Confirming…' : 'Confirm this vacancy'} variant={busy || !told ? 'dis' : 'primary'} onPress={() => void confirmAfterTick()} testID="q6-confirm-ticked" />
          ) : (
            <PinConfirm label="Confirm with my PIN" disabled={tickFor !== null && !told} onConfirm={(proof) => confirm(proof, told)} testID="q6-confirm" />
          )}
        </Card>
      ) : null}
      {v.status === 'awaiting_otp' && !v.canConfirm ? (
        <Note tone="info">
          <Txt v="note" color={NOTE_FG.info} testID="q6-confirm-other">
            This vacancy waits for its contact person to confirm it.
          </Txt>
        </Note>
      ) : null}
      {v.status === 'draft' ? (
        <Card variant="focus" tone="due" gap={6} testID="q6-draft">
          <Txt v="title">{t2('Your {work} vacancy is not open yet', { work: t2(v.trade) })}</Txt>
          <Txt v="small" muted>
            Open it with your PIN. Then you see the people who suit it.
          </Txt>
          <Btn label="Open my vacancy" size="sm" style={{ marginTop: 6 }} onPress={() => nav.go('B8Setup', { open: '1' })} testID="q6-draft-go" />
        </Card>
      ) : null}
      {problemNote}

      <Card gap={6} testID="q6-details">
        <Row>
          <Pill tone={VACANCY_WORDS[status].tone}>{VACANCY_WORDS[status].pill}</Pill>
        </Row>
        <Txt v="title">{t2Join([v.trade, v.role], ' · ')}</Txt>
        <Col>
          {facts.map((fact, i) => (
            <DL key={fact.k} k={fact.k} v={fact.v} last={i === facts.length - 1} />
          ))}
        </Col>
        {v.description ? (
          <Txt v="small" muted testID="q6-about">
            {asTyped(v.description)}
          </Txt>
        ) : null}
      </Card>
      {!openish ? (
        <Txt v="tiny" muted testID="q6-closed-note">
          This vacancy is not open any more, so it cannot be changed.
        </Txt>
      ) : null}
      {openish && !v.canEdit && !v.canClose ? (
        <Txt v="tiny" muted testID="q6-owner-only">
          Only the owner can change or close this vacancy.
        </Txt>
      ) : null}
      {openish && v.canEdit ? <Btn label="Change this vacancy" variant="line" onPress={startEdit} testID="q6-edit-open" /> : null}
      {openish && v.canClose ? <Btn label="Close this vacancy" variant="lineDanger" onPress={askToClose} testID="q6-close-open" /> : null}

      <Sec title="People for this vacancy" />
      {status === 'open' && people === 'on' ? <Btn label="See people who suit this vacancy" onPress={() => nav.go('B3People', { vacancyId: v.id })} testID="q6-people" /> : null}
      {v.pipeline.length === 0 ? (
        <Txt v="note" testID="q6-no-people">
          No one shown yet. People who fit show under People.
        </Txt>
      ) : (
        <List>
          {v.pipeline.map((item, i) => (
            <Li
              key={item.key}
              title={personLine(item.candidate)}
              sub={pipelineSub(item) || undefined}
              right={<Pill tone={STAGE_TONE[item.stage]}>{STAGE_WORDS[item.stage]}</Pill>}
              last={i === v.pipeline.length - 1}
              testID={`q6-person-${item.key}`}
            />
          ))}
        </List>
      )}
      {feeDue ? (
        <Col gap={8}>
          <Note tone="warn">
            <Txt v="note" color={NOTE_FG.warn} testID="q6-fee-due">
              You selected a person. The fee for them is not paid yet.
            </Txt>
          </Note>
          <PaySoon testID="q6-pay-soon" />
        </Col>
      ) : null}

      <Sec title="Interviews" />
      {v.upcoming.length === 0 && v.past.length === 0 ? (
        <Txt v="note" testID="q6-no-interviews">
          No interviews for this vacancy yet.
        </Txt>
      ) : (
        <List>
          {[...v.upcoming, ...v.past].map((iv, i, all) => {
            const words = interviewWords(iv, i >= v.upcoming.length);
            return (
              <Li
                key={iv.id}
                title={iv.candidate.firstName ? asTyped(iv.candidate.firstName) : 'A person'}
                sub={dayAndTime(iv.startsAt)}
                right={<Pill tone={words.tone}>{words.pill}</Pill>}
                last={i === all.length - 1}
                testID={`q6-interview-${iv.id}`}
              />
            );
          })}
        </List>
      )}
    </Screen>
  );
}
