import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { errorText } from '@/api/errorText';
import { isApiError } from '@/api/errors';
import { queryKeys } from '@/api/queryClient';
import type { BusinessInterview, OtpProof, SalaryPeriod } from '@/api/types';
import { CLOSE_REASONS, v3bQueryKeys, type CloseReason, type PipelineItem, type PipelineStage, type VacancyEdit, type VacancyView as View3 } from '@/api/v3b';
import { useAuth } from '@/auth/AuthProvider';
import { AppHeader, Banner, Button, Card, EmptyState, ErrorState, ListRow, LoadingState, Screen, StatusChip, Text, TextField } from '@/components';
import { Checkbox, DateField, MoneyField, NumberField, RadioGroup, Segmented, SelectField, addDays, formatDateKey, todayKeyIst } from '@/components/form';
import { useI18n, type MessageKey } from '@/i18n';
import { formatDayIst, formatShiftTime, formatTimeIst } from '@/lib/format';
import { rupees } from '@/lib/money';
import { colors, type Tone } from '@/theme';
import { ShiftPicker } from '../AddVacancy';
import { Avatar, ChipRow, FilterChip, SegBar } from '../bp/kit';
import { BizCandidate, resultLabel } from '../biz/BizCandidate';
import { VACANCY_TONE, salaryLine } from '../Hiring';
import { OtpCodeCard } from '../shared/OtpCodeCard';
import { EXPERIENCE_NEEDED, experienceChoices, experienceYears } from '../shared/choices';

const STAGE_TONE: Record<PipelineStage, Tone> = {
  shown: 'neutral',
  interview_booked: 'cyan',
  came: 'blue',
  did_not_come: 'tomato',
  selected: 'green',
  not_selected: 'neutral',
  fee_paid: 'green',
  joined: 'green',
  left: 'amber',
};

type T = ReturnType<typeof useI18n>['t'];

/** Redesign (7 Dec 2026): the vacancy page's filters and each person's bar (shown · interview · result · joined). */
type PipeFilter = 'all' | 'interview' | 'hired' | 'not_selected';
const PIPE_FILTERS: PipeFilter[] = ['all', 'interview', 'hired', 'not_selected'];
export function filterOf(stage: PipelineStage): PipeFilter | null {
  if (stage === 'interview_booked' || stage === 'came') return 'interview';
  if (stage === 'selected' || stage === 'fee_paid' || stage === 'joined' || stage === 'left') return 'hired';
  if (stage === 'not_selected' || stage === 'did_not_come') return 'not_selected';
  return null;
}
export function progressOf(stage: PipelineStage): number {
  if (stage === 'shown') return 1;
  if (stage === 'interview_booked' || stage === 'came') return 2;
  if (stage === 'joined' || stage === 'left') return 4;
  return 3;
}

/** The experience choice value for a number of years ('0', '1', '2', '3', '5'). */
function experienceValue(years: number | null): string {
  if (years === null) return '';
  const pick = [...EXPERIENCE_NEEDED].reverse().find((x) => years >= x.years);
  return pick?.value ?? '0';
}

interface EditState {
  openings: number | null;
  salaryMinPaise: number | null;
  salaryMaxPaise: number | null;
  salaryPeriod: SalaryPeriod;
  shiftId: string;
  startDate: string;
  experience: string;
  description: string;
  ownerTold: boolean;
}

const editStateOf = (v: View3): EditState => ({
  openings: v.openings,
  salaryMinPaise: v.salaryMinPaise,
  salaryMaxPaise: v.salaryMaxPaise,
  salaryPeriod: v.salaryPeriod,
  shiftId: v.shiftId ?? '',
  startDate: v.startDate ?? '',
  experience: experienceValue(v.experienceYears),
  description: v.description ?? '',
  ownerTold: false,
});

/** Only what the owner changed, in the API's shape. */
export function editChanges(before: View3, e: EditState): VacancyEdit {
  const c: VacancyEdit = {};
  if (e.openings !== null && e.openings !== before.openings) c.openings = e.openings;
  if (e.salaryMinPaise !== null && e.salaryMinPaise !== before.salaryMinPaise) c.salaryMinPaise = e.salaryMinPaise;
  if (e.salaryMaxPaise !== before.salaryMaxPaise) c.salaryMaxPaise = e.salaryMaxPaise;
  if (e.salaryPeriod !== before.salaryPeriod) c.salaryPeriod = e.salaryPeriod;
  if (e.shiftId && e.shiftId !== (before.shiftId ?? '')) c.shiftId = e.shiftId;
  if (e.startDate && e.startDate !== (before.startDate ?? '')) c.startDate = e.startDate;
  if (e.experience && experienceYears(e.experience) !== before.experienceYears) c.experienceYears = experienceYears(e.experience);
  if (e.description.trim() !== (before.description ?? '')) c.description = e.description.trim();
  return c;
}

function candidateLine(t: T, p: PipelineItem): string {
  const facts = [
    p.candidate.age ? t('ivCard.age', { age: p.candidate.age }) : null,
    p.candidate.trade,
    p.candidate.years !== null ? t('ivCard.years', { years: p.candidate.years }) : null,
  ].filter(Boolean);
  return facts.length ? t('vacView.candidateFacts', { name: p.candidate.firstName, facts: facts.join(' · ') }) : p.candidate.firstName;
}

function pipelineSubtitle(t: T, p: PipelineItem): string {
  const bits: (string | null)[] = [];
  if (p.placement?.joinedOn) bits.push(t('vacView.joinedOn', { day: formatDateKey(p.placement.joinedOn) }));
  else if (p.interview) bits.push(t('vacView.interviewAt', { day: formatDayIst(p.interview.startsAt), time: formatTimeIst(p.interview.startsAt) }));
  else if (p.shownAt) bits.push(t('vacView.shownOn', { day: formatDayIst(p.shownAt) }));
  if (p.stage === 'not_selected' && p.interview?.reason) {
    const key = `ivResult.reason.${p.interview.reason}` as MessageKey;
    const text = t(key);
    if (text !== key) bits.push(text);
  }
  return bits.filter(Boolean).join(' · ');
}

/**
 * v3 (6 Dec 2026): one vacancy's own page — its details, everyone we showed for it and how far they
 * got (shown → interview → came → selected → fee paid → joined), upcoming and past interviews, and
 * for the owner: change it (then confirm by code, the server's M2 rules) or close it with a reason.
 * Candidates show by first name only (no surname, no phone).
 */
export default function VacancyViewScreen() {
  const { t } = useI18n();
  const api = useCustomerApi();
  const client = useQueryClient();
  const { activeProfile, account } = useAuth();
  const { vacancyId } = useLocalSearchParams<{ vacancyId?: string }>();
  const profileId = activeProfile?.kind === 'business' ? activeProfile.id : null;
  const key = v3bQueryKeys.vacancy(profileId ?? '', vacancyId ?? '');
  const view = useQuery({ queryKey: key, queryFn: () => api.vacancyView(profileId!, vacancyId!), enabled: Boolean(profileId && vacancyId) });

  const [mode, setMode] = useState<'view' | 'edit' | 'close'>('view');
  const [edit, setEdit] = useState<EditState | null>(null);
  const [reason, setReason] = useState<CloseReason | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tickFor, setTickFor] = useState<number | null>(null);
  const [ownerTold, setOwnerTold] = useState(false);
  const [filter, setFilter] = useState<PipeFilter>('all');
  const [openCand, setOpenCand] = useState<{ p: PipelineItem; iv: BusinessInterview | null } | null>(null);

  const refreshAll = async (next: View3) => {
    client.setQueryData(key, next);
    await client.invalidateQueries({ queryKey: v3bQueryKeys.hiring(profileId!) });
    await client.invalidateQueries({ queryKey: queryKeys.home(profileId!) });
  };

  const header = <AppHeader title={view.data ? `${view.data.trade}${view.data.code ? ` · ${view.data.code}` : ''}` : t('vacView.title')} onBack={() => (mode !== 'view' ? setMode('view') : router.back())} showAccountActions />;
  const frame = (body: ReactNode) => (
    <View style={styles.flex} testID="vacancy-view">
      {header}
      {body}
    </View>
  );
  if (!profileId) return frame(<Screen><EmptyState message={t('v3b.businessOnly')} /></Screen>);
  if (view.isLoading) return frame(<LoadingState />);
  if (view.isError || !view.data) return frame(<ErrorState error={view.error} onRetry={() => void view.refetch()} />);
  const v = view.data;

  const startEdit = () => {
    setEdit(editStateOf(v));
    setProblem(null);
    setNotice(null);
    setMode('edit');
  };

  const saveEdit = async () => {
    if (!edit) return;
    const changes = editChanges(v, edit);
    if (Object.keys(changes).length === 0) {
      setProblem(t('vacView.noChanges'));
      return;
    }
    if (edit.ownerTold) changes.ownerToldMinimumWage = true;
    setBusy(true);
    setProblem(null);
    try {
      const next = await api.editVacancy(profileId, v.id, changes);
      await refreshAll(next);
      setMode('view');
    } catch (e) {
      setProblem(errorText(t, e));
    } finally {
      setBusy(false);
    }
  };

  /** Confirm the changed vacancy. `otp` null = retry after the tick, with the code already checked. */
  const confirm = async (otp: OtpProof | null, told: boolean) => {
    try {
      const next = await api.confirmVacancyEdit(profileId, v.id, { otp, ownerToldMinimumWage: told });
      setTickFor(null);
      setNotice(t('vacView.confirmed'));
      await refreshAll(next);
    } catch (e) {
      if (isApiError(e) && e.code === 'BELOW_MINIMUM_WAGE_TICK_REQUIRED') {
        setTickFor(e.field<number>('legalMinimumPaise') ?? 0);
        return;
      }
      if (isApiError(e) && e.code === 'STEP_UP_REQUIRED') {
        setTickFor(null);
        setProblem(errorText(t, e));
        return;
      }
      throw e;
    }
  };

  const close = async () => {
    if (!reason) {
      setProblem(t('form.fixMarked'));
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      const next = await api.closeVacancy(profileId, v.id, { reason, note });
      await refreshAll(next);
      setNotice(t('vacView.closed'));
      setMode('view');
    } catch (e) {
      setProblem(isApiError(e) && e.status === 409 ? t('vacView.closeRefused') : errorText(t, e));
    } finally {
      setBusy(false);
    }
  };

  if (mode === 'edit' && edit) {
    const set = <K extends keyof EditState>(k: K, value: EditState[K]) => setEdit({ ...edit, [k]: value });
    const monthly = (edit.salaryMinPaise ?? 0) * (edit.salaryPeriod === 'daily' ? 26 : 1);
    const below = Boolean(v.legalMinimumPaise && edit.salaryMinPaise && monthly < v.legalMinimumPaise);
    const today = todayKeyIst();
    return frame(
      <Screen>
        <Card title={t('vacView.edit')} accent="royal" testID="vacancy-edit">
          <View style={styles.gap}>
            <Text variant="muted">{t('vacView.editIntro')}</Text>
            <NumberField label={t('vacView.openings')} value={edit.openings} onChange={(n) => set('openings', n)} required max={99} testID="vacancy-edit-openings" />
            <SelectField label={t('experience.label')} value={edit.experience} choices={experienceChoices(t)} onChange={(x) => set('experience', x)} required testID="vacancy-edit-experience" />
            <Segmented
              value={edit.salaryPeriod}
              options={[
                { value: 'monthly', label: t('form.perMonth') },
                { value: 'daily', label: t('form.perDay') },
              ]}
              onChange={(p) => set('salaryPeriod', p)}
              testID="vacancy-edit-period"
            />
            <MoneyField label={t('vacancy.salaryMin')} valuePaise={edit.salaryMinPaise} onChange={(n) => set('salaryMinPaise', n)} required testID="vacancy-edit-salary-min" />
            <MoneyField label={t('vacancy.salaryMax')} valuePaise={edit.salaryMaxPaise} onChange={(n) => set('salaryMaxPaise', n)} testID="vacancy-edit-salary-max" />
            {below ? (
              <View style={styles.gap}>
                <Banner tone="warn" title={t('vacancy.belowMinimumTitle')} message={t('vacancy.belowMinimum', { amount: rupees(v.legalMinimumPaise ?? 0) })} />
                <Checkbox label={t('vacancy.legalMinimumTick')} checked={edit.ownerTold} onChange={(x) => set('ownerTold', x)} testID="vacancy-edit-tick" />
              </View>
            ) : null}
            <ShiftPicker profileId={profileId} value={edit.shiftId} onChange={(id) => set('shiftId', id)} error={null} />
            <DateField label={t('vacancy.startDate')} value={edit.startDate} onChange={(d) => set('startDate', d)} min={today} max={addDays(today, 180)} required testID="vacancy-edit-start" />
            <TextField label={t('vacancy.description')} value={edit.description} onChangeText={(x) => set('description', x)} multiline numberOfLines={3} testID="vacancy-edit-description" />
            {problem ? <Banner tone="error" message={problem} testID="vacancy-edit-problem" /> : null}
            <Button label={t('vacView.save')} onPress={() => void saveEdit()} loading={busy} disabled={below && !edit.ownerTold} testID="vacancy-edit-save" />
            <Button label={t('vacView.cancelEdit')} variant="secondary" onPress={() => setMode('view')} testID="vacancy-edit-cancel" />
          </View>
        </Card>
      </Screen>,
    );
  }

  if (mode === 'close') {
    return frame(
      <Screen>
        <Card title={t('vacView.closeTitle')} accent="orange" testID="vacancy-close">
          <View style={styles.gap}>
            <Text variant="muted">{t('vacView.closeBody')}</Text>
            <RadioGroup label={t('vacView.closeTitle')} value={reason} onChange={setReason} options={CLOSE_REASONS.map((r) => ({ value: r, label: t(`closeReason.${r}`) }))} testID="vacancy-close-reason" />
            <TextField label={t('vacView.closeNote')} value={note} onChangeText={setNote} maxLength={200} multiline testID="vacancy-close-note" />
            {problem ? <Banner tone="error" message={problem} testID="vacancy-close-problem" /> : null}
            <Button label={t('vacView.closeConfirm')} variant="danger" onPress={() => void close()} loading={busy} testID="vacancy-close-confirm" />
            <Button label={t('vacView.cancelEdit')} variant="secondary" onPress={() => setMode('view')} testID="vacancy-close-cancel" />
          </View>
        </Card>
      </Screen>,
    );
  }

  const isOpenish = v.status !== 'closed' && v.status !== 'filled';
  const shift = v.shiftName ? `${v.shiftName}${v.shiftStart && v.shiftEnd ? ` · ${formatShiftTime(v.shiftStart)}–${formatShiftTime(v.shiftEnd)}` : ''}` : null;
  const experience = v.experienceYears !== null ? t(`experience.${experienceValue(v.experienceYears)}` as MessageKey) : null;
  const pastDone = v.past.filter((iv) => iv.state !== 'result_due');
  const counts: Record<PipeFilter, number> = {
    all: v.pipeline.length,
    interview: v.pipeline.filter((p) => filterOf(p.stage) === 'interview').length,
    hired: v.pipeline.filter((p) => filterOf(p.stage) === 'hired').length,
    not_selected: v.pipeline.filter((p) => filterOf(p.stage) === 'not_selected').length,
  };
  const shownRows = v.pipeline.filter((p) => filter === 'all' || filterOf(p.stage) === filter);
  const interviewOf = (id: string | undefined) => (id ? [...v.upcoming, ...v.past].find((iv) => iv.id === id) ?? null : null);

  return frame(
    <Screen onRefresh={() => void view.refetch()} refreshing={view.isRefetching}>
      {notice ? <Banner tone="ok" message={notice} testID="vacancy-notice" /> : null}
      {v.status === 'awaiting_otp' && !v.canConfirm && v.canEdit ? <Banner tone="info" message={t('bizHome.confirmBySms')} testID="vacancy-confirm-by-sms" /> : null}
      {v.status === 'awaiting_otp' && v.canConfirm ? (
        <Card title={t('vacView.confirmTitle')} accent="gold" testID="vacancy-confirm">
          <View style={styles.gap}>
            <Text variant="muted">{t('vacView.confirmWhy')}</Text>
            {tickFor !== null ? (
              <View style={styles.gap} testID="vacancy-confirm-tick">
                <Banner tone="warn" title={t('vacancy.belowMinimumTitle')} message={t('vacancy.belowMinimum', { amount: rupees(tickFor) })} />
                <Checkbox label={t('vacancy.legalMinimumTick')} checked={ownerTold} onChange={setOwnerTold} testID="vacancy-confirm-tick-box" />
                <Button
                  label={t('vacancy.confirm')}
                  disabled={!ownerTold || busy}
                  loading={busy}
                  onPress={async () => {
                    setBusy(true);
                    try {
                      await confirm(null, true);
                    } catch (e) {
                      setProblem(errorText(t, e));
                    } finally {
                      setBusy(false);
                    }
                  }}
                  testID="vacancy-confirm-after-tick"
                />
              </View>
            ) : (
              <OtpCodeCard
                testID="vacancy-confirm-otp"
                stepUp
                send={(resendOf) => api.sendStepUp('confirm_vacancy', resendOf)}
                submit={(otp) => confirm(otp, ownerTold)}
                sendLabel={t('vacancy.sendOtp', { last4: account?.phoneLast4 ?? '' })}
                submitLabel={t('vacancy.confirm')}
                codeSubmits
                sentText={t('otp.sentTo', { last4: account?.phoneLast4 ?? '' })}
              />
            )}
            {problem ? <Banner tone="error" message={problem} testID="vacancy-confirm-problem" /> : null}
          </View>
        </Card>
      ) : null}

      <Card testID="vacancy-details">
        <View style={styles.gap}>
          <View style={styles.headRow}>
            <Text variant="muted" style={styles.flex}>
              {v.code ?? ''}
            </Text>
            <StatusChip label={t(`vacancyStatus.${v.status}`)} tone={VACANCY_TONE[v.status]} testID="vacancy-status" />
          </View>
          <Text variant="h1">{`${v.trade}${v.role ? ` · ${v.role}` : ''}`}</Text>
          <Text variant="bodyStrong">{t('hiringTab.filled', { filled: v.filled, openings: v.openings })}</Text>
          <Text variant="muted">
            {[salaryLine(t, v), shift, v.startDate ? t('bp.vac.start', { day: formatDateKey(v.startDate) }) : null, experience].filter(Boolean).join(' · ')}
          </Text>
          {v.description ? <Text variant="muted">{v.description}</Text> : null}
          {!isOpenish ? <Text variant="muted" testID="vacancy-closed-note">{t('vacView.closedNote')}</Text> : null}
          {isOpenish && !v.canEdit && !v.canClose ? <Text variant="muted" testID="vacancy-owner-only">{t('vacView.ownerOnly')}</Text> : null}
          {isOpenish && (v.canEdit || v.canClose) ? (
            <View style={styles.pair}>
              {v.canEdit ? <Button label={t('vacView.edit')} variant="secondary" style={styles.flex} onPress={startEdit} testID="vacancy-edit-open" /> : null}
              {v.canClose ? (
                <Button
                  label={t('vacView.close')}
                  variant="secondary"
                  style={styles.flex}
                  onPress={() => {
                    setReason(null);
                    setNote('');
                    setProblem(null);
                    setMode('close');
                  }}
                  testID="vacancy-close-open"
                />
              ) : null}
            </View>
          ) : null}
        </View>
      </Card>

      <ChipRow>
        {PIPE_FILTERS.map((f) => (
          <FilterChip key={f} label={t(`bp.vac.filter.${f}` as MessageKey, { count: counts[f] })} selected={filter === f} onPress={() => setFilter(f)} testID={`vacancy-filter-${f}`} />
        ))}
      </ChipRow>

      <View style={styles.gap} testID="vacancy-pipeline">
        {v.pipeline.length === 0 ? (
          <Card>
            <EmptyState compact emoji="🧑‍🍳" message={t('vacView.pipelineNone')} />
          </Card>
        ) : null}
        {shownRows.map((p) => {
          const iv = interviewOf(p.interview?.id);
          const due = iv?.state === 'result_due';
          return (
            <Pressable
              key={p.key}
              onPress={() => setOpenCand({ p, iv })}
              accessibilityRole="button"
              accessibilityLabel={`${candidateLine(t, p)}. ${t(`pipeline.${p.stage}`)}`}
              testID={`vacancy-pipeline-${p.key}`}
            >
              <Card compact>
                <View style={styles.gap}>
                  <View style={styles.headRow}>
                    <Avatar name={p.candidate.firstName} photoUrl={p.candidate.photoUrl} size={40} tone={p.stage === 'joined' ? 'green' : 'blue'} />
                    <View style={styles.flex}>
                      <Text variant="bodyStrong">{candidateLine(t, p)}</Text>
                      <Text variant="muted">{pipelineSubtitle(t, p)}</Text>
                    </View>
                    {due ? null : <StatusChip label={t(`pipeline.${p.stage}`)} tone={STAGE_TONE[p.stage]} />}
                  </View>
                  <SegBar parts={4} filled={progressOf(p.stage)} color={p.stage === 'not_selected' || p.stage === 'did_not_come' ? colors.faint : colors.blue} label={t('bp.vac.bars')} />
                  {due && iv ? (
                    <Button label={t('ivCard.giveResult')} onPress={() => setOpenCand({ p, iv })} testID={`vacancy-give-result-${p.key}`} />
                  ) : null}
                </View>
              </Card>
            </Pressable>
          );
        })}
        <Text variant="tiny">{t('bp.vac.barsHint')}</Text>
      </View>

      {v.upcoming.length === 0 && !v.past.some((iv) => iv.state === 'result_due') ? (
        <Text variant="muted" testID="vacancy-upcoming-none">
          {t('vacView.noUpcoming')}
        </Text>
      ) : null}

      <Card title={t('vacView.past')} testID="vacancy-past">
        {pastDone.length === 0 ? <Text variant="muted">{t('vacView.noPast')}</Text> : null}
        {pastDone.map((iv, i) => (
          <ListRow
            key={iv.id}
            title={iv.candidate.firstName}
            subtitle={`${formatDayIst(iv.startsAt)}, ${formatTimeIst(iv.startsAt)} · ${resultLabel(t, iv)}`}
            last={i === pastDone.length - 1}
            testID={`vacancy-past-${iv.id}`}
          />
        ))}
        <Text variant="tiny" style={styles.top}>
          {t('bp.vac.keptForGood')}
        </Text>
      </Card>
      <BizCandidate
        visible={openCand !== null}
        onClose={() => setOpenCand(null)}
        profileId={profileId}
        interview={openCand?.iv ?? null}
        candidate={openCand ? openCand.p.candidate : null}
      />
    </Screen>,
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gap: { gap: 12 },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  pair: { flexDirection: 'row', gap: 10 },
  top: { marginTop: 8 },
});
