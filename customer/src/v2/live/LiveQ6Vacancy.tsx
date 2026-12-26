import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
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
import { Bar, Btn, C, Card, Chip, Col, Header, Icon, Input, Li, List, NOTE_FG, Note, Pill, Row, Screen, Sec, Tick, Tile, Txt, ic, tileFg, type Tone } from '../ui';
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
  payLine,
  peopleWord,
  personLine,
  shiftWords,
  shownStatus,
  vacancyChanges,
  type VacancyFields,
} from './bizParts';
import { CalmCard, Face, IconTile, InterviewCard, workIcon } from './designBusiness';
import { shiftName, useJobsAndPeople } from './interestParts';
import { useMeetingsOn, usePaySwitch } from './payParts';

/**
 * One vacancy, connected to Laboura's server (GET …/vacancies/:id): its real details, the people Laboura's
 * team has shown for it and how far each got, and its interviews. The owner changes what the server allows
 * (PATCH, only what changed), then confirms the changed vacancy with the PIN as the proof, and closes it
 * with a reason after a clear question first. It follows the old vacancy page call for call.
 * Nothing is paid here: a selected person's fee is only spoken of while paying is switched on.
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
  // Only so that a vacancy is not called open before Laboura has checked the business; the page works without it.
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
  const payOn = usePaySwitch() === 'on';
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
        <CalmCard d={ic.briefcase} title="Open a vacancy from Hiring to see it here." testID="q6-no-vacancy" />
      </Screen>
    );
  }
  if (!mine.error && isApiError(view.error) && view.error.status === 404) {
    return (
      <Screen testID="q6-vacancy" header={header} footer={<Btn label="Go to Hiring" to="B5Hiring" testID="q6-to-hiring" />}>
        <CalmCard d={ic.briefcase} title="We could not find this vacancy in your business." testID="q6-not-found" />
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
        <Card row>
          <IconTile d={workIcon(v.trade)} />
          <Txt v="small" muted style={{ flex: 1 }} testID="q6-edit-work">
            {t2('Work: {work}. The work itself cannot be changed here.', { work: t2(v.trade) })}
          </Txt>
        </Card>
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
        <Row gap={12}>
          <Tile tone="red">
            <Icon d={ic.warn} size={22} color={tileFg('red')} sw={2} />
          </Tile>
          <Txt v="big" style={{ flex: 1 }} testID="q6-close-ask">
            Close this vacancy?
          </Txt>
        </Row>
        <Note tone="warn">Laboura stops looking for people for it. Interviews that are fixed for it are cancelled and the people are told. A closed vacancy cannot be opened again here.</Note>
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
    ...(shift ? [{ k: 'Shift', v: shift }] : []),
    ...(v.startDate ? [{ k: 'Start', v: formatDateKey(v.startDate) }] : []),
    ...(experience ? [{ k: 'Experience', v: experience }] : []),
  ];
  const feeDue = payOn && v.pipeline.some((item) => item.stage === 'selected');
  const canChange = openish && v.canEdit;

  return (
    <Screen
      testID="q6-vacancy"
      header={header}
      footer={status === 'open' && people === 'on' ? <Btn label="See people who suit this vacancy" onPress={() => nav.go('B3People', { vacancyId: v.id })} testID="q6-people" /> : undefined}
    >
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
            {meetings ? 'Open it with your PIN. Then you see the people who suit it.' : 'Open it with your PIN. Then Laboura looks for people who suit it.'}
          </Txt>
          <Btn label="Open my vacancy" size="lg" style={{ marginTop: 6 }} onPress={() => nav.go('B8Setup', { open: '1' })} testID="q6-draft-go" />
        </Card>
      ) : null}
      {problemNote}

      <View style={st.details} testID="q6-details">
        <Card gap={12}>
          <Row gap={12} align="flex-start">
            <IconTile d={workIcon(v.trade)} />
            <Col gap={6} grow>
              <Txt v="title">{t2Join([v.trade, v.role], ' · ')}</Txt>
              <Pill tone={VACANCY_WORDS[status].tone}>{VACANCY_WORDS[status].pill}</Pill>
            </Col>
          </Row>
          {v.openings > 0 ? (
            <Col gap={6}>
              <Txt v="tiny" muted w={600}>
                {t2('{n} of {total} filled', { n: v.filled, total: v.openings })}
              </Txt>
              <Bar pct={(v.filled / v.openings) * 100} color={v.filled >= v.openings ? C.green : undefined} />
            </Col>
          ) : null}
        </Card>
        {pay ? (
          <Card gap={4} style={st.pay} onPress={canChange ? startEdit : undefined}>
            <Row gap={10} style={{ justifyContent: 'space-between' }}>
              <Txt v="small" w={600} color={C.greenText}>
                Pay
              </Txt>
              {canChange ? <Txt v="link">Change</Txt> : null}
            </Row>
            <Txt v="title" color="#0B5F42">
              {pay}
            </Txt>
          </Card>
        ) : null}
        {facts.length > 0 || v.description ? (
          <List>
            {facts.map((fact, i) => (
              <Li key={fact.k} last={!v.description && i === facts.length - 1} right={canChange ? <Txt v="link">Change</Txt> : undefined} onPress={canChange ? startEdit : undefined}>
                <Txt v="tiny" muted>
                  {fact.k}
                </Txt>
                <Txt v="small" w={700}>
                  {fact.v}
                </Txt>
              </Li>
            ))}
            {v.description ? (
              <Li last>
                <Txt v="small" muted testID="q6-about">
                  {asTyped(v.description)}
                </Txt>
              </Li>
            ) : null}
          </List>
        ) : null}
      </View>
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
      {canChange ? <Btn label="Change this vacancy" variant="line" onPress={startEdit} testID="q6-edit-open" /> : null}
      {openish && v.canClose ? <Btn label="Close this vacancy" variant="lineDanger" onPress={askToClose} testID="q6-close-open" /> : null}

      <Sec title="People for this vacancy" />
      {v.pipeline.length === 0 ? (
        <CalmCard d={ic.users} title="No one shown yet. People who fit show under People." testID="q6-no-people" />
      ) : (
        <List>
          {v.pipeline.map((item, i) => (
            <Li
              key={item.key}
              left={<Face name={item.candidate.firstName} photoUrl={item.candidate.photoUrl} w={44} h={50} radius={12} />}
              last={i === v.pipeline.length - 1}
              testID={`q6-person-${item.key}`}
            >
              <Txt v="small" w={700}>
                {personLine(item.candidate)}
              </Txt>
              {pipelineSub(item) ? (
                <Txt v="tiny" muted>
                  {pipelineSub(item)}
                </Txt>
              ) : null}
              <Pill tone={STAGE_TONE[item.stage]}>{item.stage === 'fee_paid' && !payOn ? STAGE_WORDS.selected : STAGE_WORDS[item.stage]}</Pill>
            </Li>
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
        <CalmCard d={ic.cal} title="No interviews for this vacancy yet." testID="q6-no-interviews" />
      ) : (
        <>
          {[...v.upcoming, ...v.past].map((iv, i) => (
            <InterviewCard key={iv.id} iv={iv} past={i >= v.upcoming.length} testID={`q6-interview-${iv.id}`} />
          ))}
        </>
      )}
    </Screen>
  );
}

const st = StyleSheet.create({
  details: { gap: 14 },
  pay: { backgroundColor: C.green100, borderColor: C.greenLine },
});
