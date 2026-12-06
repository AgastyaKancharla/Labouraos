import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { errorText } from '@/api/errorText';
import { isApiError } from '@/api/errors';
import { queryKeys } from '@/api/queryClient';
import type { OtpProof, SalaryPeriod } from '@/api/types';
import { CLOSE_REASONS, v3bQueryKeys, type CloseReason, type PipelineItem, type PipelineStage, type VacancyEdit, type VacancyView as View3 } from '@/api/v3b';
import { useAuth } from '@/auth/AuthProvider';
import { AppHeader, Banner, Button, Card, EmptyState, ErrorState, IconTile, ListRow, LoadingState, Screen, StatusChip, Text, TextField } from '@/components';
import { Checkbox, DateField, MoneyField, NumberField, RadioGroup, Segmented, SelectField, addDays, formatDateKey, todayKeyIst } from '@/components/form';
import { useI18n, type MessageKey } from '@/i18n';
import { formatDayIst, formatShiftTime, formatTimeIst } from '@/lib/format';
import { rupees } from '@/lib/money';
import type { Tone } from '@/theme';
import { ShiftPicker } from '../AddVacancy';
import { BusinessInterviews } from '../Home/BusinessInterviews';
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
  const actionNeeded = v.past.filter((iv) => iv.state === 'result_due');
  const pastDone = v.past.filter((iv) => iv.state !== 'result_due');
  const shift = v.shiftName ? `${v.shiftName}${v.shiftStart && v.shiftEnd ? ` · ${formatShiftTime(v.shiftStart)}–${formatShiftTime(v.shiftEnd)}` : ''}` : null;
  const experience = v.experienceYears !== null ? t(`experience.${experienceValue(v.experienceYears)}` as MessageKey) : null;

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

      <Card title={t('vacView.details')} accent="royal" testID="vacancy-details">
        <View style={styles.row}>
          <StatusChip label={t(`vacancyStatus.${v.status}`)} tone={VACANCY_TONE[v.status]} testID="vacancy-status" />
        </View>
        <ListRow title={t('vacView.openings')} subtitle={t('hiringTab.filled', { filled: v.filled, openings: v.openings })} />
        {salaryLine(t, v) ? <ListRow title={t('vacView.salary')} subtitle={salaryLine(t, v) ?? ''} /> : null}
        {shift ? <ListRow title={t('vacView.shift')} subtitle={shift} /> : null}
        {v.startDate ? <ListRow title={t('vacView.start')} subtitle={formatDateKey(v.startDate)} /> : null}
        {experience ? <ListRow title={t('vacView.experience')} subtitle={experience} /> : null}
        {v.description ? <ListRow title={t('vacView.description')} subtitle={v.description} /> : null}
        <View style={styles.actions}>
          {!isOpenish ? <Text variant="muted" testID="vacancy-closed-note">{t('vacView.closedNote')}</Text> : null}
          {isOpenish && !v.canEdit && !v.canClose ? <Text variant="muted" testID="vacancy-owner-only">{t('vacView.ownerOnly')}</Text> : null}
          {isOpenish && v.canEdit ? <Button label={t('vacView.edit')} variant="secondary" onPress={startEdit} testID="vacancy-edit-open" /> : null}
          {isOpenish && v.canClose ? (
            <Button
              label={t('vacView.close')}
              variant="secondary"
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
      </Card>

      <Card title={t('vacView.pipeline')} accent="cyan" testID="vacancy-pipeline">
        <Text variant="muted">{t('vacView.pipelineIntro')}</Text>
        {v.pipeline.length === 0 ? <EmptyState compact emoji="🧑‍🍳" message={t('vacView.pipelineNone')} /> : null}
        {v.pipeline.map((p, i) => (
          <ListRow
            key={p.key}
            leading={<IconTile icon="user" accent={p.stage === 'joined' ? 'good' : 'navy'} size={34} round />}
            title={candidateLine(t, p)}
            subtitle={pipelineSubtitle(t, p)}
            trailing={<StatusChip label={t(`pipeline.${p.stage}`)} tone={STAGE_TONE[p.stage]} />}
            last={i === v.pipeline.length - 1}
            testID={`vacancy-pipeline-${p.key}`}
          />
        ))}
      </Card>

      {[...actionNeeded, ...v.upcoming].length > 0 ? (
        <BusinessInterviews profileId={profileId} interviews={[...actionNeeded, ...v.upcoming]} />
      ) : (
        <Card title={t('vacView.upcoming')} accent="cyan" testID="vacancy-upcoming-none">
          <Text variant="muted">{t('vacView.noUpcoming')}</Text>
        </Card>
      )}

      <Card title={t('vacView.past')} accent="navy" testID="vacancy-past">
        {pastDone.length === 0 ? <Text variant="muted">{t('vacView.noPast')}</Text> : null}
        {pastDone.map((iv, i) => {
          const label = iv.result === 'selected' ? t('pipeline.selected') : iv.result === 'candidate_no_show' ? t('pipeline.did_not_come') : iv.result === 'not_selected' ? t('pipeline.not_selected') : t('vacancyStatus.closed');
          const tone: Tone = iv.result === 'selected' ? 'green' : iv.result === 'candidate_no_show' ? 'tomato' : 'neutral';
          return (
            <ListRow
              key={iv.id}
              title={iv.candidate.firstName}
              subtitle={`${formatDayIst(iv.startsAt)}, ${formatTimeIst(iv.startsAt)}`}
              trailing={<StatusChip label={label} tone={tone} />}
              last={i === pastDone.length - 1}
              testID={`vacancy-past-${iv.id}`}
            />
          );
        })}
      </Card>
    </Screen>,
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gap: { gap: 12 },
  row: { flexDirection: 'row', marginBottom: 4 },
  actions: { gap: 10, marginTop: 10 },
});
