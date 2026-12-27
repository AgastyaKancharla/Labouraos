import { useState } from 'react';
import { View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { isApiError } from '@/api/errors';
import { queryKeys } from '@/api/queryClient';
import type { PlacedWorker, WorkerLeftReport, WorkerState } from '@/api/types';
import { v3bQueryKeys, type StaffClaim, type StaffMember } from '@/api/v3b';
import { addDays, formatTypedDate, todayKeyIst, typedToDateKey } from '@/components/form';
import { useI18n } from '@/i18n';
import { rupees } from '@/lib/money';
import { asTyped, t2 } from '../i18n';
import { formatDateKey, formatDayIst } from '../i18n/format';
import { Bar, Btn, C, Card, Chip, Col, Header, Input, Li, List, NOTE_FG, Note, Panel, Pill, Row, Screen, Sec, Stat, Step, Tabs, Txt, ic, type Tone } from '../ui';
import { AskForCall, ErrorBody, LoadingBody, useMyProfile } from './accountParts';
import { PaySoon, bizProblem, type Translate } from './bizParts';
import { CalmCard, Face, IconTile, Ring } from './designBusiness';
import { MonthCalendar } from './designForms';
import { usePaySwitch } from './payParts';

/**
 * "Your staff", connected to Laboura's server: the people placed with this business (GET …/staff) by first
 * name, with the state, the guarantee and any replacement claim exactly as the server reports them, and the
 * real "a worker left" report (GET …/workers, POST …/workers/:id/left) where the server offers it.
 * The report is not the claim: it brings a call from Laboura's team, who file the claim. A fee that is due is
 * only spoken of while paying is switched on, and is never paid on this page.
 */

const STATE_WORDS: Partial<Record<string, { pill: string; tone: Tone }>> = {
  fee_due: { pill: 'Fee due', tone: 'amber' },
  joining_soon: { pill: 'Joining soon', tone: 'blue' },
  working: { pill: 'Working', tone: 'green' },
  left: { pill: 'Left', tone: 'red' },
  replaced: { pill: 'Replaced', tone: 'grey' },
  completed: { pill: 'Guarantee done', tone: 'blue' },
};

/** The guarantee on a hire, only as the server reports it; null when it reports none. */
export function guaranteeLine(s: Pick<StaffMember, 'guarantee' | 'guaranteeEnded'>): string | null {
  if (s.guaranteeEnded) return t2('Guarantee over');
  const g = s.guarantee;
  if (!g) return null;
  if (g.plan === 'starter') return t2('First hire option: no free replacement');
  const bits = [
    g.day !== null ? t2('Guarantee day {n} of {total}', { n: Math.max(0, Math.min(g.day, g.of)), total: g.of }) : t2('Under guarantee'),
    g.replacementsLeft !== null ? t2(g.replacementsLeft === 1 ? '1 free replacement left' : '{n} free replacements left', { n: g.replacementsLeft }) : null,
    g.endsOn ? t2('ends {date}', { date: formatDateKey(g.endsOn) }) : null,
  ];
  return bits.filter(Boolean).join(' · ');
}

/** Where a replacement claim stands, from the server's own word for it. */
export function claimWords(claim: StaffClaim): string {
  switch (claim.state) {
    case 'reported':
      return claim.reportedAt ? t2("You told us on {day}. Laboura's team calls you to check.", { day: formatDayIst(claim.reportedAt) }) : t2("You told us. Laboura's team calls you to check.");
    case 'checking':
      return claim.decisionDueAt ? t2('Laboura is checking this. A decision comes by {day}.', { day: formatDayIst(claim.decisionDueAt) }) : t2('Laboura is checking this.');
    case 'rejected':
      return 'A free replacement was not accepted for this person.';
    case 'accepted':
      return claim.replacementDueAt
        ? t2('A free replacement is accepted. Laboura is looking for a person by {day}.', { day: formatDayIst(claim.replacementDueAt) })
        : t2('A free replacement is accepted. Laboura is looking for a person.');
    case 'replacing':
      return 'A replacement is on the way.';
    case 'replaced':
      return 'The replacement has joined.';
    case 'ended':
      return 'The guarantee has ended.';
    case 'refund_due':
      return 'No replacement came in time. Your fee is to come back to you.';
    case 'refunded':
      return 'Your fee was refunded.';
    default:
      return "This is with Laboura's team.";
  }
}

const CLAIM_ORDER: readonly string[] = ['reported', 'checking', 'accepted', 'replacing', 'replaced'];

/** A replacement as the design draws it, step by step. Only for a claim that goes on: a refused, ended or refunded one is said in words. */
export function claimSteps(claim: StaffClaim): { title: string; sub: string | null; done: boolean }[] {
  const at = CLAIM_ORDER.indexOf(claim.state);
  if (at < 0) return [];
  const by = (iso: string | null) => (iso ? t2('by {day}', { day: formatDayIst(iso) }) : null);
  return [
    { title: 'You told us', sub: claim.reportedAt ? formatDayIst(claim.reportedAt) : null, done: true },
    { title: 'Laboura checks with both of you', sub: at < 2 ? by(claim.decisionDueAt) : null, done: at >= 2 },
    { title: 'Laboura finds a new person', sub: at === 2 ? by(claim.replacementDueAt) : null, done: at >= 3 },
    { title: 'The new person joins', sub: null, done: at >= 4 },
  ];
}

/** The server's closed list of reasons (docs 8.2), in the old app's words. A new key is shown without its underscores. */
const REASON_WORDS: Partial<Record<string, string>> = {
  resigned: 'They resigned or left the job',
  absconded_3_days: 'Stopped coming for 3 days or more without telling',
  serious_misconduct: 'Let go for serious misconduct (with proof)',
  repeated_absence: 'Absent again and again without a reason',
  skill_gap_15_days: 'Could not do the agreed work (first 15 days)',
  misrepresentation: 'Lied about skills or experience',
  medically_unfit_or_relocated: 'Became medically unfit, or moved out of the city',
  business_closed: 'Our business closed or got smaller, or the job is gone',
  role_changed: 'We changed the job, salary, hours, shift or place',
  salary_unpaid: 'Salary was not paid, or paid late',
  unsafe_workplace: 'The workplace was unsafe or abusive',
  fired_without_reason: 'We let them go without a reason',
  hired_own_person: 'We hired a relative or our own person instead',
  never_joined: 'Selected, but never came to join',
};

export function reasonWords(reason: string): string {
  return REASON_WORDS[reason] ?? reason.replace(/_/g, ' ');
}

const WORKER_STATE_WORDS: Record<Exclude<WorkerState, 'can_report'>, string> = {
  reported: "You already told us about this person. Laboura's team will call you.",
  claim_open: "This is already with Laboura's team.",
  not_again: 'This was already decided, so it cannot be reported again here.',
  guarantee_over: 'The time to report this in the app is over.',
  not_started: 'This person has not started yet.',
  no_guarantee: 'This hire has no free replacement.',
};

export function reportStatus(r: Pick<WorkerLeftReport, 'status' | 'claimDecision'>): { pill: string; tone: Tone } {
  if (r.status === 'open') return { pill: 'We will call you', tone: 'amber' };
  if (r.status === 'claim_filed' && r.claimDecision === 'accepted') return { pill: 'Replacement accepted', tone: 'green' };
  if (r.status === 'claim_filed' && r.claimDecision === 'rejected') return { pill: 'Not accepted', tone: 'red' };
  if (r.status === 'claim_filed') return { pill: 'Being checked', tone: 'blue' };
  return { pill: 'Closed', tone: 'grey' };
}

/** Why a report was refused, in plain words. */
function reportProblem(t: Translate, err: unknown): string {
  if (isApiError(err) && !err.isNetworkError) {
    if (err.code === 'PROFILE_NOT_FOUND') return 'We could not find this person in your staff. Ask Laboura for a call.';
    if (err.code === 'NOT_IMPLEMENTED' || err.status === 501) return 'This cannot be reported in the app right now. Ask Laboura for a call.';
    if (err.code === 'NOT_ALLOWED' && err.status === 409) {
      const why = err.field<string>('reason');
      const words = why === 'reported' || why === 'claim_open' || why === 'not_again' || why === 'guarantee_over' || why === 'not_started' || why === 'no_guarantee' ? WORKER_STATE_WORDS[why] : null;
      return words ?? 'This cannot be reported here now. Ask Laboura for a call.';
    }
    if (err.code === 'VALIDATION_FAILED') return 'The day was not accepted. Check the last working day, or ask Laboura for a call.';
  }
  return bizProblem(t, err);
}

/** The day typed as DD/MM/YYYY, when it is a real day inside the days the server allows for this person. */
export function leftDay(typed: string, worker: Pick<PlacedWorker, 'leftOnEarliest' | 'leftOnLatest'>): { key: string | null; problem: string | null } {
  const key = typedToDateKey(typed);
  if (!key) return { key: null, problem: 'Type the day as DD/MM/YYYY.' };
  if ((worker.leftOnEarliest && key < worker.leftOnEarliest) || key > worker.leftOnLatest) {
    return {
      key: null,
      problem: worker.leftOnEarliest
        ? t2('The day must be from {from} to {to}.', { from: formatDateKey(worker.leftOnEarliest), to: formatDateKey(worker.leftOnLatest) })
        : t2('The day cannot be after {day}.', { day: formatDateKey(worker.leftOnLatest) }),
    };
  }
  return { key, problem: null };
}

const typedDay = (key: string) => `${key.slice(8, 10)}/${key.slice(5, 7)}/${key.slice(0, 4)}`;

export default function LiveB6Staff() {
  const api = useCustomerApi();
  const client = useQueryClient();
  const { t } = useI18n();
  const mine = useMyProfile('business');
  const profileId = mine.profile?.id ?? '';
  const staff = useQuery({ queryKey: v3bQueryKeys.staff(profileId), queryFn: () => api.staff(profileId), enabled: !!profileId });
  const workers = useQuery({ queryKey: queryKeys.workers(profileId), queryFn: () => api.workers(profileId), enabled: !!profileId, retry: false });

  /** The hire whose "left the job" report is open. */
  const [reportFor, setReportFor] = useState<StaffMember | null>(null);
  const [day, setDay] = useState('');
  const [calendar, setCalendar] = useState(false);
  const [reason, setReason] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  /** The first name the last report was about. */
  const [sent, setSent] = useState<string | null>(null);

  // Paying switched off: no fee is spoken of that nobody can pay here.
  const payOn = usePaySwitch() === 'on';
  const today = todayKeyIst();
  const list = staff.data ?? [];
  const failed = mine.error ?? (staff.isError ? staff.error : null);

  const openReport = (member: StaffMember) => {
    setReportFor(member);
    setDay('');
    setCalendar(false);
    setReason(null);
    setNote('');
    setTried(false);
    setProblem(null);
    setSent(null);
  };
  const closeReport = () => {
    setReportFor(null);
    setProblem(null);
  };

  // ---------------------------------------------------------------- "a worker left"

  if (reportFor) {
    const name = reportFor.firstName || t2('This person');
    const data = workers.data;
    const worker = data?.workers.find((w) => w.placementId === reportFor.placementId) ?? null;
    const header = <Header back onBack={closeReport} kicker="Your staff" title={t2('{name} left the job?', { name })} />;
    if (workers.isError) {
      return (
        <Screen testID="b6-staff" header={header}>
          <ErrorBody error={workers.error} onRetry={() => void workers.refetch()} />
        </Screen>
      );
    }
    if (!data) {
      return (
        <Screen testID="b6-staff" header={header}>
          <LoadingBody />
        </Screen>
      );
    }
    if (!data.open || !worker || worker.state !== 'can_report') {
      const words = !data.open ? 'This cannot be reported in the app right now.' : worker && worker.state !== 'can_report' ? WORKER_STATE_WORDS[worker.state] : 'This person cannot be reported here.';
      return (
        <Screen testID="b6-staff" header={header} footer={<Btn variant="line" label="Go back" onPress={closeReport} testID="b6-report-back" />}>
          <Note tone="info">
            <Txt v="note" color={NOTE_FG.info} testID="b6-report-closed">
              {t2('{problem} Ask Laboura for a call and we will help.', { problem: t2(words) })}
            </Txt>
          </Note>
          <AskForCall profileId={profileId} topic="business" testID="b6-report-call" />
        </Screen>
      );
    }

    const picked = leftDay(day, worker);
    const yesterday = addDays(today, -1);
    const quick = [
      { label: 'Today', key: today },
      { label: 'Yesterday', key: yesterday },
    ].filter((q) => leftDay(typedDay(q.key), worker).key !== null);
    const send = async () => {
      if (busy) return;
      setTried(true);
      if (!picked.key || !reason) return;
      setBusy(true);
      setProblem(null);
      try {
        await api.reportWorkerLeft(profileId, worker.placementId, { workerLeftOn: picked.key, reason, note: note.trim() || null });
        setSent(name);
        setReportFor(null);
        await Promise.all([
          client.invalidateQueries({ queryKey: queryKeys.workers(profileId) }),
          client.invalidateQueries({ queryKey: v3bQueryKeys.staff(profileId) }),
          client.invalidateQueries({ queryKey: queryKeys.home(profileId) }),
        ]);
      } catch (err) {
        setProblem(reportProblem(t, err));
      } finally {
        setBusy(false);
      }
    };
    const chips = (reasons: readonly string[]) => (
      <Col gap={8}>
        {reasons.map((r) => (
          <Chip key={r} label={reasonWords(r)} on={reason === r} onPress={() => setReason(r)} block />
        ))}
      </Col>
    );
    return (
      <Screen
        testID="b6-staff"
        header={header}
        footer={
          <>
            <Btn label={busy ? 'Sending…' : 'Tell Laboura'} variant={busy ? 'dis' : 'primary'} onPress={() => void send()} testID="b6-report-send" />
            <Btn variant="line" label="Go back" onPress={closeReport} testID="b6-report-back" />
          </>
        }
      >
        <Card row>
          <Face name={reportFor.firstName} w={52} h={52} radius={26} />
          <Col gap={2} grow>
            <Txt v="h2">{asTyped(name)}</Txt>
            <Txt v="tiny" muted>
              {[reportFor.trade ? t2(reportFor.trade) : null, reportFor.joinedOn ? t2('Joined {date}', { date: formatDateKey(reportFor.joinedOn) }) : null].filter(Boolean).join(' · ')}
            </Txt>
          </Col>
        </Card>
        <Note tone="info">
          <Txt v="note" color={NOTE_FG.info} testID="b6-report-how">
            {t2("Laboura's team will call you to confirm. They then decide about a replacement. Tell us within {n} days of the day the person left.", { n: data.reportWithinDays })}
          </Txt>
        </Note>
        <Input
          label={worker.neverJoined ? 'The day they did not come (DD/MM/YYYY)' : 'Last working day (DD/MM/YYYY)'}
          placeholder="DD/MM/YYYY"
          value={day}
          onChangeText={(text) => setDay(formatTypedDate(text))}
          keyboardType="number-pad"
          maxLength={10}
          testID="b6-report-day"
        />
        <Row wrap gap={8}>
          {quick.map((q) => (
            <Chip key={q.label} label={q.label} on={day === typedDay(q.key)} onPress={() => setDay(typedDay(q.key))} />
          ))}
          <Chip label="Pick a date" on={calendar} onPress={() => setCalendar((open) => !open)} />
        </Row>
        {calendar ? (
          <MonthCalendar
            value={picked.key ?? ''}
            min={worker.leftOnEarliest ?? addDays(worker.leftOnLatest, -90)}
            max={worker.leftOnLatest}
            onPick={(key) => {
              setDay(typedDay(key));
              setCalendar(false);
            }}
            testID="b6-report"
          />
        ) : null}
        {tried && picked.problem ? (
          <Txt v="tiny" w={600} color={NOTE_FG.bad} testID="b6-report-day-problem">
            {picked.problem}
          </Txt>
        ) : null}
        <Txt v="lbl">What happened?</Txt>
        {worker.neverJoined ? (
          chips(data.reasons.neverJoined)
        ) : (
          <>
            {data.reasons.covered.length > 0 ? (
              <Txt v="tiny" muted>
                A free replacement can be asked for these:
              </Txt>
            ) : null}
            {chips(data.reasons.covered)}
            {data.reasons.notCovered.length > 0 ? (
              <Txt v="tiny" muted>
                No free replacement for these:
              </Txt>
            ) : null}
            {chips(data.reasons.notCovered)}
          </>
        )}
        {tried && !reason ? (
          <Txt v="tiny" w={600} color={NOTE_FG.bad} testID="b6-report-reason-problem">
            Pick what happened.
          </Txt>
        ) : null}
        <Input label="Anything to add (optional)" placeholder="No phone or ID numbers" value={note} onChangeText={(text) => setNote(text.slice(0, 200))} maxLength={200} multiline testID="b6-report-note" />
        {problem ? (
          <Note tone="bad">
            <Txt v="note" color={NOTE_FG.bad} testID="b6-report-problem">
              {problem}
            </Txt>
          </Note>
        ) : null}
      </Screen>
    );
  }

  // ---------------------------------------------------------------- the staff

  const reports = workers.data?.reports ?? [];
  const guarded = list.filter((s) => s.guarantee?.plan === 'guarantee' && !s.guaranteeEnded && s.state !== 'left' && s.state !== 'replaced');
  const claims = list.filter((s) => s.claim !== null && claimSteps(s.claim).length > 0 && s.claim.state !== 'replaced');
  const days = list.find((s) => s.guarantee?.plan === 'guarantee')?.guarantee?.of ?? null;

  return (
    <Screen testID="b6-staff" header={<Header back title="Your staff" sub="People you hired through Laboura" />} tabs={<Tabs kind="biz" active="" plain />}>
      {failed ? <ErrorBody error={failed} onRetry={() => (mine.error ? mine.retry() : void staff.refetch())} /> : null}
      {!failed && !staff.data ? <LoadingBody /> : null}
      {!failed && staff.data ? (
        <>
          {sent ? (
            <Note tone="ok">
              <Txt v="note" color={NOTE_FG.ok} testID="b6-report-done">
                {t2("We have your report about {name}. Laboura's team will call you to confirm.", { name: sent })}
              </Txt>
            </Note>
          ) : null}
          {list.length === 0 ? (
            <CalmCard d={ic.users} title="No staff hired through Laboura yet. Once someone joins, they show here." testID="b6-none" />
          ) : (
            <View testID="b6-summary">
              <Row gap={10} align="stretch">
                <Stat value={String(list.length)} label="hired" />
                <Stat value={String(guarded.length)} label="under guarantee" />
                {claims.length > 0 ? <Stat value={String(claims.length)} label="to be replaced" /> : null}
              </Row>
            </View>
          )}
          {list.map((s) => {
            const words = s.state === 'fee_due' && !payOn ? { pill: 'Selected', tone: 'green' as const } : (STATE_WORDS[s.state] ?? { pill: 'Hired', tone: 'grey' as const });
            const name = s.firstName ? asTyped(s.firstName) : t2('A person');
            const guarantee = guaranteeLine(s);
            const g = s.guarantee?.plan === 'guarantee' && !s.guaranteeEnded ? s.guarantee : null;
            const day = g && g.day !== null ? Math.max(0, Math.min(g.day, g.of)) : null;
            const work = [s.trade ? t2(s.trade) : null, s.salaryPaise ? t2('Pay {amount}', { amount: rupees(s.salaryPaise) }) : null].filter(Boolean).join(' · ');
            const dates = [
              s.joinedOn ? t2('Joined {date}', { date: formatDateKey(s.joinedOn) }) : s.joiningOn ? t2('Joining {date}', { date: formatDateKey(s.joiningOn) }) : null,
              s.vacancyCode,
            ].filter(Boolean).join(' · ');
            const boxes = g
              ? [
                  ...(day !== null ? [{ k: 'days', v: `${day} / ${g.of}` }] : []),
                  ...(g.replacementsLeft !== null ? [{ k: g.replacementsLeft === 1 ? 'free replacement' : 'free replacements', v: String(g.replacementsLeft) }] : []),
                  ...(g.endsOn ? [{ k: 'last day', v: formatDateKey(g.endsOn) }] : []),
                ]
              : [];
            const steps = s.claim ? claimSteps(s.claim) : [];
            return (
              <Card key={s.placementId} gap={14} testID={`b6-staff-${s.placementId}`}>
                <Row gap={14} align="flex-start">
                  <Ring size={74} edge={5} color={s.claim ? C.orange : g ? C.green : C.inputLine}>
                    <Face name={s.firstName} w={52} h={52} radius={26} />
                  </Ring>
                  <Col gap={4} grow>
                    <Row wrap gap={6} style={{ justifyContent: 'space-between' }}>
                      <Txt v="h2" style={{ flexShrink: 1 }}>
                        {name}
                      </Txt>
                      <Pill tone={words.tone}>{words.pill}</Pill>
                    </Row>
                    {work ? (
                      <Txt v="small" muted>
                        {work}
                      </Txt>
                    ) : null}
                    {dates ? (
                      <Txt v="tiny" muted>
                        {dates}
                      </Txt>
                    ) : null}
                  </Col>
                </Row>
                {boxes.length > 0 ? (
                  <Col gap={8}>
                    <View style={{ flexDirection: 'row', alignItems: 'stretch', gap: 8 }} accessible accessibilityLabel={guarantee ?? undefined} testID={`b6-guarantee-${s.placementId}`}>
                      {boxes.map((box) => (
                        <Panel key={box.k} style={{ flex: 1, minWidth: 0, alignItems: 'center', gap: 2, paddingVertical: 8, paddingHorizontal: 4 }}>
                          <Txt v="small" w={700} center>
                            {box.v}
                          </Txt>
                          <Txt v="tiny" muted center>
                            {box.k}
                          </Txt>
                        </Panel>
                      ))}
                    </View>
                    {g && day !== null && g.of > 0 ? <Bar pct={(day / g.of) * 100} color={C.green} /> : null}
                  </Col>
                ) : guarantee ? (
                  <Txt v="tiny" w={600} testID={`b6-guarantee-${s.placementId}`}>
                    {guarantee}
                  </Txt>
                ) : null}
                {s.state === 'fee_due' && payOn ? (
                  <>
                    <Txt v="tiny" w={600} testID={`b6-fee-${s.placementId}`}>
                      The fee for this hire is not paid yet.
                    </Txt>
                    <PaySoon testID={`b6-pay-soon-${s.placementId}`} />
                  </>
                ) : null}
                {s.claim ? (
                  <Panel style={{ gap: 10 }}>
                    <Txt v="small" w={700} testID={`b6-claim-${s.placementId}`}>
                      {claimWords(s.claim)}
                    </Txt>
                    {steps.length > 0 ? (
                      <View testID={`b6-steps-${s.placementId}`}>
                        {steps.map((step, i) => (
                          <Step key={step.title} color={step.done ? C.green : i > 0 && steps[i - 1]?.done ? C.orange : C.inputLine} title={step.title} sub={step.sub ?? undefined} muted={!step.done && !steps[i - 1]?.done} last={i === steps.length - 1} />
                        ))}
                      </View>
                    ) : null}
                  </Panel>
                ) : null}
                {s.canReportLeft && !s.claim ? <Btn label={t2('{name} left the job', { name })} size="sm" variant="lineDanger" block onPress={() => openReport(s)} testID={`b6-left-${s.placementId}`} /> : null}
              </Card>
            );
          })}

          {days !== null ? (
            <Card variant="soft" row style={{ alignItems: 'flex-start' }} testID="b6-how">
              <IconTile d={ic.shield} />
              <Col gap={4} grow>
                <Txt v="small" w={700}>{t2('How the {n}-day guarantee works', { n: days })}</Txt>
                <Txt v="tiny" muted>{"If a person under guarantee leaves, tell us here. Laboura's team calls you to check, and then decides about a free replacement."}</Txt>
              </Col>
            </Card>
          ) : null}

          {reports.length > 0 ? (
            <>
              <Sec title="What you told us" />
              <List>
                {reports.map((r, i) => {
                  const status = reportStatus(r);
                  return (
                    <Li
                      key={r.id}
                      title={`${r.workerFirstName ? asTyped(r.workerFirstName) : t2('A person')}${r.placementCode ? ` · ${r.placementCode}` : ''}`}
                      sub={[r.workerLeftOn ? t2('Left {date}', { date: formatDateKey(r.workerLeftOn) }) : null, t2(reasonWords(r.reason))].filter(Boolean).join(' · ')}
                      right={<Pill tone={status.tone}>{status.pill}</Pill>}
                      last={i === reports.length - 1}
                      testID={`b6-told-${r.id}`}
                    />
                  );
                })}
              </List>
            </>
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}
