import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { errorText } from '@/api/errorText';
import { isApiError } from '@/api/errors';
import { queryKeys } from '@/api/queryClient';
import type { DetailsLockReason, FormOptions, Pin } from '@/api/types';
import { useAuth } from '@/auth/AuthProvider';
import { AppHeader, Banner, Button, Card, ErrorState, LoadingState, Screen, Text, TextField } from '@/components';
import {
  Checkbox, ChipPicker, DateField, MoneyField, NumberField, PinField, RadioGroup, Segmented, SelectField, TimeField,
  addDays, formatClock, formatDateKey, todayKeyIst, type Choice,
} from '@/components/form';
import { useI18n, type MessageKey } from '@/i18n';
import { areaFromLocation } from '@/lib/areaFromLocation';
import { rupees } from '@/lib/money';
import { businessTypeChoices, shiftChoices, spokenLanguageChoices } from '../shared/choices';
import { colors } from '@/theme';
import {
  OTHER_TRADE, askNote, changesOf, draftFrom, lockOf, validateDraft, visibleFields,
  type ChoiceSet, type DetailsErrors, type Draft, type FieldSpec, type TradeRow,
} from './fields';

type T = (key: MessageKey, params?: Record<string, string | number>) => string;

const MAX_TRADES = 3;
const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;

function choicesFor(set: ChoiceSet, t: T, options: FormOptions | undefined): Choice[] {
  switch (set) {
    case 'area':
      return (options?.areas ?? []).map((a) => ({ value: a.name, label: a.name }));
    case 'travel':
      return ['2', '5', '10', '15', '20', '30'].map((km) => ({ value: km, label: t('jobSeeker.km', { km }) }));
    case 'shift':
      return shiftChoices(t);
    case 'jobType':
      return (['full_time', 'part_time', 'live_in'] as const).map((v) => ({ value: v, label: t(`jobType.${v}`) }));
    case 'businessType':
      return businessTypeChoices(t);
    case 'employeeBand':
      return (['1-5', '6-20', '21-50', '51-200', '200+'] as const).map((v) => ({ value: v, label: t('business.peopleBand', { band: v }) }));
    case 'refKind':
      return (['auto_driver', 'shop_staff', 'shop_owner', 'security_guard', 'existing_worker', 'other'] as const).map((v) => ({ value: v, label: t(`refKind.${v}`) }));
    case 'spoken':
      return spokenLanguageChoices(t);
    case 'days':
      return DAYS.map((d) => ({ value: d, label: t(`day.${d}`) }));
  }
}

/** A locked (or read-only) detail as words. */
function shown(field: FieldSpec, value: unknown, t: T, options: FormOptions | undefined): string {
  const none = t('details.notGiven');
  if (field.type === 'pin') return value ? t('details.pinSet') : none;
  if (field.type === 'checkbox') return value ? t('details.yes') : t('details.no');
  if (value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0)) return none;
  switch (field.type) {
    case 'date':
      return formatDateKey(String(value));
    case 'gender':
      return t(`gender.${value as 'male' | 'female' | 'other'}`);
    case 'money':
      return rupees(Number(value));
    case 'period':
      return value === 'daily' ? t('form.perDay') : t('form.perMonth');
    case 'time':
      return formatClock(String(value));
    case 'trades':
      return (value as TradeRow[])
        .map((r) => t('details.tradeYears', { trade: r.trade === OTHER_TRADE ? r.otherName : r.trade, years: r.years ?? 0 }))
        .join(', ');
    case 'select':
    case 'chips': {
      const list = field.choices ? choicesFor(field.choices, t, options) : [];
      const label = (v: string) => list.find((c) => c.value === v)?.label ?? v;
      return Array.isArray(value) ? value.map((v) => label(String(v))).join(', ') : label(String(value));
    }
    default:
      return String(value);
  }
}

const LOCK_TEXT: Record<DetailsLockReason, MessageKey> = {
  id_verified: 'details.lock.id_verified',
  id_checking: 'details.lock.id_checking',
  paid: 'details.lock.paid',
  agreement_signed: 'details.lock.agreement_signed',
  owner_only: 'details.lock.owner_only',
};

/**
 * "My details" (owner, 6 Dec 2026): every detail of the profile, prefilled.
 * What the server still allows is changed here and saved (only what changed
 * is sent); a detail with a lock says why, and "Ask us to change" asks an
 * agent to call (callback topic profile_change, a note naming the details).
 * The server decides every lock again on save (409 FIELD_LOCKED).
 */
export default function EditDetails() {
  const { t } = useI18n();
  const api = useCustomerApi();
  const queryClient = useQueryClient();
  const { activeProfile, refreshAccount } = useAuth();
  const params = useLocalSearchParams<{ profileId?: string }>();
  const profileId = params.profileId || activeProfile?.id || '';
  const detailsKey = ['details', profileId] as const;
  const details = useQuery({ queryKey: detailsKey, queryFn: () => api.profileDetails(profileId), enabled: !!profileId });
  const options = useQuery({ queryKey: queryKeys.formOptions, queryFn: () => api.formOptions(), staleTime: 60 * 60_000 });
  // What he has typed; until then the form shows the server's details (trades need the trade list).
  const [edited, setEdited] = useState<Draft | null>(null);
  const base = useMemo(
    () => (details.data && (options.data || options.isError) ? draftFrom(details.data, options.data) : null),
    [details.data, options.data, options.isError],
  );
  const draft = edited ?? base;
  const setDraft = (change: (d: Draft) => Draft) => setEdited((d) => change(d ?? base ?? {}));
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error' | 'info'; text: string } | null>(null);
  const [serverErrors, setServerErrors] = useState<DetailsErrors>({});
  const [ask, setAsk] = useState<string[]>([]);
  const [askState, setAskState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [askError, setAskError] = useState<string | null>(null);
  const today = todayKeyIst();

  const header = <AppHeader title={t('details.title')} onBack={() => router.back()} showAccountActions />;
  const data = details.data;
  const fields = useMemo(() => (data ? visibleFields(data) : []), [data]);

  if (details.isError) {
    return (
      <View style={styles.flex}>
        {header}
        <ErrorState error={details.error} onRetry={() => void details.refetch()} />
      </View>
    );
  }
  if (!data || !draft) {
    return (
      <View style={styles.flex}>
        {header}
        <LoadingState />
      </View>
    );
  }

  const errors: DetailsErrors = { ...(tried ? validateDraft(data, draft, today) : {}), ...serverErrors };
  const err = (key: string) => (errors[key] ? t(errors[key]!) : null);
  const set = (key: string, value: Draft[string]) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setServerErrors((e) => {
      const { [key]: _gone, ...rest } = e;
      return rest;
    });
    setMessage(null);
  };
  const lockedFields = fields.filter((f) => !data.canEdit || lockOf(data, f.key));
  const editableCount = fields.length - lockedFields.length;
  const areas = options.data?.areas ?? [];

  const save = async () => {
    setTried(true);
    setMessage(null);
    if (Object.keys(validateDraft(data, draft, today)).length > 0) {
      setMessage({ tone: 'error', text: t('form.fixMarked') });
      return;
    }
    const changes = changesOf(data, draft);
    if (Object.keys(changes).length === 0) {
      setMessage({ tone: 'info', text: t('details.noChanges') });
      return;
    }
    setBusy(true);
    try {
      const saved = await api.updateProfileDetails(profileId, changes);
      queryClient.setQueryData(detailsKey, saved);
      setEdited(null);
      setTried(false);
      setServerErrors({});
      setMessage({ tone: 'ok', text: t('details.saved') });
      // Names and places show at once on My profiles and Home.
      await Promise.all([refreshAccount(), queryClient.invalidateQueries({ queryKey: queryKeys.homes })]);
    } catch (e) {
      if (isApiError(e) && e.code === 'FIELD_LOCKED') {
        setMessage({ tone: 'error', text: t('details.lockedError') });
        await details.refetch();
        setEdited(null);
      } else if (isApiError(e) && e.code === 'UNDER_18') {
        setServerErrors({ dateOfBirth: 'details.under18' });
        setMessage({ tone: 'error', text: t('details.under18') });
      } else if (isApiError(e) && e.code === 'VALIDATION_FAILED' && typeof e.field<string>('field') === 'string') {
        const field = e.field<string>('field') as string;
        setServerErrors({ [field === 'latitude' || field === 'longitude' ? 'pin' : field]: 'details.checkField' });
        setMessage({ tone: 'error', text: t('form.fixMarked') });
      } else {
        setMessage({ tone: 'error', text: errorText(t, e) });
      }
    } finally {
      setBusy(false);
    }
  };

  const sendAsk = async () => {
    setAskError(null);
    if (ask.length === 0) {
      setAskError(t('details.askPick'));
      return;
    }
    setAskState('sending');
    try {
      await api.requestCallback({ profileId, topic: 'profile_change', when: 'now', from: null, to: null, note: askNote(data, ask) });
      setAskState('sent');
    } catch (e) {
      setAskState('idle');
      setAskError(errorText(t, e));
    }
  };

  const editor = (f: FieldSpec) => {
    const id = `details-${f.key}`;
    const value = draft[f.key];
    switch (f.type) {
      case 'text':
        return <TextField label={t(f.label)} hint={f.hint ? t(f.hint) : undefined} value={(value as string | null) ?? ''} onChangeText={(v) => set(f.key, v)} required={f.required} error={err(f.key)} testID={id} />;
      case 'email':
        return <TextField label={t(f.label)} value={(value as string | null) ?? ''} onChangeText={(v) => set(f.key, v)} keyboardType="email-address" autoCapitalize="none" error={err(f.key)} testID={id} />;
      case 'pincode':
        return <TextField label={t(f.label)} value={(value as string | null) ?? ''} onChangeText={(v) => set(f.key, v.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" required={f.required} error={err(f.key)} testID={id} />;
      case 'date': {
        const current = (value as string | null) ?? '';
        const dob = f.key === 'dateOfBirth';
        // A start date already in the past stays choosable (it is what he has now).
        const min = dob ? '1946-01-01' : current && current < today ? current : today;
        return <DateField label={t(f.label)} value={current} onChange={(v) => set(f.key, v)} yearFirst={dob} min={min} max={dob ? today : addDays(today, 180)} required={f.required} error={err(f.key)} testID={id} />;
      }
      case 'gender':
        return (
          <View style={styles.gapSmall}>
            <RadioGroup
              label={t(f.label)}
              value={(value as 'male' | 'female' | 'other' | null) ?? null}
              onChange={(v) => set(f.key, v)}
              options={(['male', 'female', 'other'] as const).map((v) => ({ value: v, label: t(`gender.${v}`) }))}
              testID={id}
            />
            {err(f.key) ? <Text variant="small" style={styles.errorText}>{err(f.key)}</Text> : null}
          </View>
        );
      case 'select': {
        const choices = choicesFor(f.choices!, t, options.data);
        const str = value === null || value === undefined ? '' : String(value);
        // A saved value that is not in today's list still shows.
        const all = str && !choices.some((c) => c.value === str) ? [{ value: str, label: str }, ...choices] : choices;
        return (
          <SelectField
            label={t(f.label)}
            value={str}
            choices={all}
            onChange={(v) => {
              if (f.key === 'travelDistanceKm') return set(f.key, Number(v));
              if (f.key === 'locality') {
                const area = areas.find((a) => a.name === v);
                setDraft((d) => ({ ...d, locality: v, pincode: (d.pincode as string | null) || area?.pincode || '' }));
                return;
              }
              set(f.key, v);
            }}
            required={f.required}
            error={err(f.key)}
            testID={id}
          />
        );
      }
      case 'chips':
        return (
          <ChipPicker
            label={t(f.label)}
            values={((value as string[] | null) ?? []).map(String)}
            choices={choicesFor(f.choices!, t, options.data)}
            onChange={(v) => set(f.key, v)}
            addLabel={t('form.addChip')}
            required={f.required}
            error={err(f.key)}
            testID={id}
          />
        );
      case 'money':
        return <MoneyField label={t(f.label)} valuePaise={(value as number | null) ?? null} onChange={(v) => set(f.key, v)} required={f.required} error={err(f.key)} testID={id} />;
      case 'period':
        return (
          <View style={styles.gapSmall}>
            <Text variant="small" style={styles.label}>{t(f.label)}</Text>
            <Segmented
              value={value === 'daily' ? 'daily' : 'monthly'}
              options={[
                { value: 'monthly', label: t('form.perMonth') },
                { value: 'daily', label: t('form.perDay') },
              ]}
              onChange={(v) => set(f.key, v)}
              testID={id}
            />
          </View>
        );
      case 'time':
        return <TimeField label={t(f.label)} value={(value as string | null) ?? ''} onChange={(v) => set(f.key, v)} from={f.from} to={f.to} step={30} error={err(f.key)} testID={id} />;
      case 'checkbox':
        return <Checkbox label={t(f.label)} checked={Boolean(value)} onChange={(v) => set(f.key, v)} testID={id} />;
      case 'pin':
        return (
          <View>
            <PinField
              label={t(f.label)}
              value={(value as Pin | null) ?? null}
              onChange={(pin, found) => {
                if (!pin) return set('pin', null);
                const hasArea = fields.some((x) => x.key === 'locality' && !lockOf(data, 'locality'));
                const place = hasArea ? areaFromLocation(areas, pin, found?.postalCode) : { area: null, pincode: null };
                setDraft((d) => ({
                  ...d,
                  pin: { latitude: pin.latitude, longitude: pin.longitude },
                  ...(place.area ? { locality: place.area } : {}),
                  ...(place.pincode ? { pincode: place.pincode } : {}),
                }));
              }}
              testID={id}
            />
            {err('pin') ? <Text variant="small" style={styles.errorText}>{err('pin')}</Text> : null}
          </View>
        );
      case 'trades': {
        const rows = (value as TradeRow[]) ?? [];
        const tradeChoices: Choice[] = [...(options.data?.trades ?? []).map((tr) => ({ value: tr.name, label: tr.name })), { value: OTHER_TRADE, label: t('form.otherTrade') }];
        const setRows = (next: TradeRow[]) => set('trades', next);
        return (
          <View style={styles.gap}>
            {rows.map((row, i) => (
              <View key={i} style={styles.gapSmall}>
                <SelectField
                  label={i === 0 ? t('jobSeeker.trade') : t('jobSeeker.moreTrade')}
                  value={row.trade}
                  choices={tradeChoices}
                  onChange={(v) => setRows(rows.map((r, j) => (j === i ? { ...r, trade: v } : r)))}
                  required
                  error={err(`trade${i}`)}
                  testID={`details-trade-${i}`}
                />
                {row.trade === OTHER_TRADE ? (
                  <TextField label={t('form.otherTradeName')} value={row.otherName} onChangeText={(v) => setRows(rows.map((r, j) => (j === i ? { ...r, otherName: v } : r)))} error={err(`tradeOther${i}`)} testID={`details-trade-other-${i}`} />
                ) : null}
                <NumberField label={t('jobSeeker.years')} value={row.years} onChange={(v) => setRows(rows.map((r, j) => (j === i ? { ...r, years: v } : r)))} required max={60} error={err(`years${i}`)} testID={`details-years-${i}`} />
                {i > 0 ? <Button label={t('form.remove')} variant="danger" onPress={() => setRows(rows.filter((_, j) => j !== i))} testID={`details-trade-remove-${i}`} /> : null}
              </View>
            ))}
            {rows.length < MAX_TRADES ? (
              <Button label={t('jobSeeker.addTrade')} variant="secondary" onPress={() => setRows([...rows, { trade: '', otherName: '', years: null }])} testID="details-trade-add" />
            ) : null}
          </View>
        );
      }
    }
  };

  const readOnly = (f: FieldSpec) => {
    const reason: DetailsLockReason = data.canEdit ? lockOf(data, f.key)! : 'owner_only';
    return (
      <View style={styles.locked} testID={`details-${f.key}-locked`}>
        <Text variant="small" style={styles.label}>
          🔒 {t(f.label)}
        </Text>
        <Text testID={`details-${f.key}-value`}>{shown(f, draft[f.key], t, options.data)}</Text>
        <Text variant="muted" testID={`details-${f.key}-why`}>{t(LOCK_TEXT[reason])}</Text>
      </View>
    );
  };

  const sections: { title: MessageKey; fields: FieldSpec[] }[] = [];
  for (const f of fields) {
    const last = sections[sections.length - 1];
    if (last && last.title === f.section) last.fields.push(f);
    else sections.push({ title: f.section, fields: [f] });
  }

  return (
    <View style={styles.flex} testID="edit-details">
      {header}
      <Screen>
        <Text variant="muted">{t('details.intro', { code: data.code ?? '' })}</Text>
        {!data.canEdit ? <Banner tone="info" message={t('details.ownerOnly')} testID="details-owner-only" /> : null}
        {sections.map((s, i) => (
          <Card key={`${s.title}-${i}`} title={t(s.title)} accent={(['royal', 'cyan', 'orange', 'good', 'navy'] as const)[i % 5]}>
            <View style={styles.gap}>
              {s.fields.map((f) => (
                <View key={f.key}>{!data.canEdit || lockOf(data, f.key) ? readOnly(f) : editor(f)}</View>
              ))}
            </View>
          </Card>
        ))}
        {message ? <Banner tone={message.tone === 'ok' ? 'ok' : message.tone === 'error' ? 'error' : 'info'} message={message.text} testID="details-message" /> : null}
        {data.canEdit && editableCount > 0 ? <Button label={t('details.save')} onPress={() => void save()} loading={busy} testID="details-save" /> : null}

        {lockedFields.length > 0 ? (
          <Card title={t('details.askTitle')} accent="gold" testID="details-ask">
            {askState === 'sent' ? (
              <Banner tone="ok" message={t('details.askSent')} testID="details-ask-sent" />
            ) : (
              <View style={styles.gap}>
                <Text variant="muted">{t('details.askBody')}</Text>
                {lockedFields.map((f) => (
                  <Checkbox
                    key={f.key}
                    label={t(f.label)}
                    checked={ask.includes(f.key)}
                    onChange={(on) => setAsk((list) => (on ? [...list, f.key] : list.filter((k) => k !== f.key)))}
                    testID={`details-ask-${f.key}`}
                  />
                ))}
                {askError ? <Banner tone="error" message={askError} testID="details-ask-error" /> : null}
                <Button label={t('details.askSend')} variant="secondary" loading={askState === 'sending'} onPress={() => void sendAsk()} testID="details-ask-send" />
              </View>
            )}
          </Card>
        ) : null}
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gap: { gap: 14 },
  gapSmall: { gap: 6 },
  label: { fontWeight: '700' },
  locked: { gap: 4, paddingVertical: 4 },
  errorText: { color: colors.tomato },
});
