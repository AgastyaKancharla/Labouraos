import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useEndpoints } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import { isApiError } from '@/api/errors';
import { errorCode, type BusinessHit } from '@/api/endpoints';
import { Banner, Button, Card, EmptyState, ErrorState, IconTile, ListRow, LoadingState, StatusChip, Text, TextField, type IconName } from '@/components';
import { isNeedsSignalError } from '@/device/offline-queue';
import { useI18n, type MessageKey } from '@/i18n';
import { routes } from '@/navigation/routes';
import { type Accent, accents, colors, fonts, radius, type Tone, toneAccent } from '@/theme';
import { shiftLabel12 } from '@/lib/format';

/** "₹17,000" from 1700000 paise (Indian grouping: 1,00,000). */
export function formatRupees(paise: number | null | undefined): string {
  if (paise === null || paise === undefined) return '—';
  const rupees = Math.round(paise / 100);
  const s = String(Math.abs(rupees));
  const last3 = s.slice(-3);
  const rest = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${rupees < 0 ? '-' : ''}₹${rest ? `${rest},${last3}` : last3}`;
}

/** "₹16–20k" for vacancy chips. */
export function formatRangeK(minPaise: number | null, maxPaise: number | null): string {
  if (minPaise === null) return '';
  const k = (p: number) => {
    const v = p / 100_000;
    return Number.isInteger(v) ? String(v) : v.toFixed(1);
  };
  return maxPaise && maxPaise !== minPaise ? `₹${k(minPaise)}–${k(maxPaise)}k` : `₹${k(minPaise)}k`;
}

/** Fee + GST from the percentages in Settings (integer paise, rounded like the server). */
export function feeBreakdown(salaryPaise: number, feePercent: number, gstPercent: number) {
  const fee = Math.round((salaryPaise * feePercent) / 100);
  const gst = Math.round((fee * gstPercent) / 100);
  return { fee, gst, total: fee + gst };
}

/** The current time, refreshed every `everyMs` (renders stay pure). */
export function useNow(everyMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return now;
}

/** One string route param (expo-router may give an array). */
export function useParam(name: string): string {
  const params = useLocalSearchParams() as Record<string, string | string[] | undefined>;
  const v = params[name];
  return Array.isArray(v) ? (v[0] ?? '') : (v ?? '');
}

export function useSellingSettings() {
  const { selling } = useEndpoints();
  return useQuery({ queryKey: queryKeys.sellingSettings, queryFn: () => selling.settings(), staleTime: 10 * 60_000 });
}

/** An error whose message is already a sentence for the agent (in his language). */
export class UserFacingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UserFacingError';
  }
}

/** Turns an error from a write into the sentence the agent sees. */
export function useErrorText() {
  const { t } = useI18n();
  return (error: unknown): string | null => {
    if (!error) return null;
    if (isNeedsSignalError(error)) return t('common.needsSignal');
    if (error instanceof UserFacingError) return error.message;
    // Codes come under details.code (errorCode reads it first): an SMS the server could not send (502).
    if (errorCode(error) === 'AGREEMENT_SMS_FAILED') return t('common.smsFailed');
    if (isApiError(error)) return error.isNetworkError ? t('common.networkError') : error.message;
    return t('common.error');
  };
}

export const SHIFT_KEYS: Record<string, MessageKey> = {
  day: 'selling.shift.day',
  night: 'selling.shift.night',
  rotational: 'selling.shift.rotational',
  any: 'selling.shift.any',
};

/**
 * A vacancy's shift as words: a day / night / rotational word translated, a
 * business shift's label ("Morning 07:00–15:00", 17 Nov) or older free text
 * as it was written.
 */
export function vacancyShiftText(shift: string | null | undefined, t: (key: MessageKey) => string): string | null {
  if (!shift) return null;
  return SHIFT_KEYS[shift] ? t(SHIFT_KEYS[shift]) : shiftLabel12(shift);
}

export const REASON_KEYS: Record<string, MessageKey> = {
  skills: 'selling.reason.skills',
  experience: 'selling.reason.experience',
  communication: 'selling.reason.communication',
  salary_expectation: 'selling.reason.salary_expectation',
  not_suitable: 'selling.reason.not_suitable',
  other: 'selling.reason.other',
};

/** Round letter avatar on candidate cards. */
const AVATAR_ACCENTS: Accent[] = ['cyan', 'gold', 'royal', 'navy'];

export function Avatar({ name, tone = 0, size = 48, label }: { name: string; tone?: number; size?: number; label?: string }) {
  // Mixed brand colours; the letter stays readable (white on royal and navy, navy on cyan and gold).
  const a = accents[AVATAR_ACCENTS[tone % AVATAR_ACCENTS.length]];
  return (
    <View style={[styles.avatar, { width: size, height: size, borderRadius: size / 2, backgroundColor: a.raw }]} accessibilityLabel={label}>
      <Text style={[styles.avatarText, { color: a.on }]}>{(name[0] ?? '?').toUpperCase()}</Text>
    </View>
  );
}

/** A small "label · value" line in a card (`.kv`). */
export function KeyValue({ label, value, strong, last, testID, trailing, icon, accent }: {
  label: string;
  value?: string;
  strong?: boolean;
  last?: boolean;
  testID?: string;
  trailing?: ReactNode;
  /** A small drawn icon in a coloured round tile before the label. */
  icon?: IconName;
  accent?: Accent;
}) {
  return (
    <View style={[styles.kv, !last && styles.kvLine]} testID={testID}>
      {icon ? <IconTile icon={icon} accent={accent} size={28} /> : null}
      <Text style={[styles.kvLabel, icon ? styles.kvLabelIcon : null]}>{label}</Text>
      {trailing ?? <Text style={strong ? styles.kvStrong : styles.kvValue}>{value}</Text>}
    </View>
  );
}

/** A step in a "what happens next" list: text on the left, a status chip on the right. */
/** A step's colour code: done green, waiting gold, problem red, current royal, not started grey-navy. */
const STEP_ICON: Record<'green' | 'amber' | 'neutral' | 'blue' | 'tomato', IconName> = {
  green: 'check',
  amber: 'clock',
  neutral: 'clock',
  blue: 'chevron-right',
  tomato: 'alert',
};

export function StepRow({ label, chip, tone = 'neutral', last, testID }: {
  label: string;
  chip: string;
  tone?: 'green' | 'amber' | 'neutral' | 'blue' | 'tomato';
  last?: boolean;
  testID?: string;
}) {
  return (
    <ListRow
      title={label}
      leading={<IconTile icon={STEP_ICON[tone]} accent={tone === 'neutral' ? 'navy' : toneAccent[tone]} size={30} />}
      trailing={<StatusChip label={chip} tone={tone} />}
      last={last}
      testID={testID}
    />
  );
}

/**
 * Shows a query's loading / error state, or the content. `ready` is for a
 * query the screen disables on purpose until a required id (vacancy,
 * candidate, business) arrives in the link: such a query never settles, so
 * without `ready={false}` the screen would show "Loading…" forever instead
 * of the plain `missing` state (field QA pass, 14 Dec 2026: /businesses/call,
 * /businesses/book, /businesses/call-owner opened with no context).
 */
export function QueryView<T>({ query, ready = true, missing, children }: {
  query: { isPending: boolean; isError: boolean; error: unknown; data: T | undefined; refetch: () => unknown };
  ready?: boolean;
  missing?: ReactNode;
  children: (data: T) => ReactNode;
}) {
  if (!ready) return <>{missing ?? <MissingContextState />}</>;
  if (query.isPending) return <LoadingState />;
  if (query.isError || query.data === undefined) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  return <>{children(query.data)}</>;
}

/** Shown by `QueryView` when `ready` is false: a plain message and a way back, in place
 * of the spinner that would otherwise never resolve. */
export function MissingContextState({ message }: { message?: string } = {}) {
  const { t } = useI18n();
  return (
    <View style={styles.missing} testID="missing-context">
      <EmptyState message={message ?? t('common.pickBusinessFirst')} />
      <Button label={t('fa09.title')} onPress={() => router.replace(routes.businesses)} testID="missing-context-back" />
    </View>
  );
}

export function ErrorBanner({ error }: { error: unknown }) {
  const text = useErrorText()(error);
  return text ? <Banner tone="error" message={text} testID="error-banner" /> : null;
}

/** Wait this long after the last letter before searching (the agent types fast, signal is slow). */
const SEARCH_DELAY_MS = 250;

/**
 * The business type-ahead (FA15, FA19): two letters show matching registered
 * businesses as he types; none → "Register this business".
 */
export function BusinessTypeAhead({ onPick, onRegister, hintKey, testID = 'business-search' }: {
  onPick: (business: BusinessHit) => void;
  onRegister: () => void;
  hintKey: MessageKey;
  testID?: string;
}) {
  const { t } = useI18n();
  const { selling } = useEndpoints();
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    const id = setTimeout(() => setQ(text.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(id);
  }, [text]);
  const search = useQuery({
    queryKey: queryKeys.sellingBusinesses(q),
    queryFn: () => selling.businesses(q),
    enabled: q.length >= 2,
  });
  return (
    <Card>
      <TextField
        label={t('selling.searchBusiness')}
        value={text}
        onChangeText={setText}
        placeholder={t('selling.searchPlaceholder')}
        autoCorrect={false}
        testID={testID}
      />
      {q.length >= 2 ? (
        <View style={styles.results} testID={`${testID}-results`}>
          {search.isPending ? <LoadingState compact /> : search.isError ? <ErrorState compact error={search.error} onRetry={() => void search.refetch()} /> : null}
          {search.data?.results.map((b) => (
            <BusinessRow key={b.id} business={b} query={q} onPress={() => onPick(b)} />
          ))}
          {search.data && search.data.results.length === 0 ? <Text variant="muted">{t('selling.noBusinessFound')}</Text> : null}
          <Pressable accessibilityRole="button" onPress={onRegister} style={styles.register} testID={`${testID}-register`}>
            <Text style={styles.registerText}>{t('selling.registerThisBusiness')}</Text>
          </Pressable>
        </View>
      ) : null}
      <Text variant="muted" style={styles.hint}>
        {t(hintKey)}
      </Text>
    </Card>
  );
}

/** One business in a list: bold matching letters, BZ- code, area, open vacancies. */
export function BusinessRow({ business, query, onPress, last, subtitle, chip }: {
  business: BusinessHit;
  query?: string;
  onPress: () => void;
  last?: boolean;
  subtitle?: string;
  chip?: { label: string; tone: 'green' | 'amber' | 'neutral' | 'blue' | 'tomato' };
}) {
  const { t, tn } = useI18n();
  const lower = business.name.toLowerCase();
  const at = query ? lower.indexOf(query.toLowerCase()) : -1;
  const defaultChip = business.openVacancies > 0
    ? { label: tn('selling.openCount', business.openVacancies), tone: 'green' as const }
    : { label: t('selling.noVacancy'), tone: 'neutral' as const };
  const c = chip ?? defaultChip;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.bizRow, !last && styles.bizLine, pressed && styles.pressed]}
      testID={`business-${business.code}`}
    >
      <IconTile icon="store" accent={bizAccent(c.tone)} size={36} />
      <View style={styles.flex}>
        <Text style={styles.bizName}>
          {at >= 0 && query ? (
            <>
              {business.name.slice(0, at)}
              <Text style={styles.bizMatch}>{business.name.slice(at, at + query.length)}</Text>
              {business.name.slice(at + query.length)}
            </>
          ) : (
            business.name
          )}
        </Text>
        <Text variant="muted">
          {subtitle ?? [business.code, business.locality, business.signedToday ? t('selling.signedToday') : null].filter(Boolean).join(' · ')}
        </Text>
      </View>
      <StatusChip label={c.label} tone={c.tone} />
    </Pressable>
  );
}

/** "Annapoorna Mess / BTM Layout · signed today / Change" header (FA15b, FA17). */
function bizAccent(tone: Tone): Accent {
  return tone === 'neutral' ? 'navy' : toneAccent[tone];
}

export function BusinessHeader({ name, sub, onChange, testID }: { name: string; sub: string; onChange?: () => void; testID?: string }) {
  const { t } = useI18n();
  return (
    <View style={styles.header} testID={testID}>
      <IconTile icon="store" accent="royal" size={40} />
      <View style={styles.flex}>
        <Text variant="h2" style={styles.headerName}>
          {name}
        </Text>
        <Text variant="muted">{sub}</Text>
      </View>
      {onChange ? (
        <Pressable accessibilityRole="button" onPress={onChange} style={styles.changeTap} testID="change-business">
          <Text style={styles.change}>{t('selling.change')}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function Empty({ message }: { message: string }) {
  return <EmptyState compact emoji="🔍" message={message} />;
}

/** The blue quoted script box (`.say`) agents read aloud. */
export function Script({ children, testID }: { children: string; testID?: string }) {
  return (
    <View style={styles.script} testID={testID}>
      <Text style={styles.scriptText}>{children}</Text>
    </View>
  );
}

/** Small note under a button. */
export function Note({ children, testID }: { children: ReactNode; testID?: string }) {
  return (
    <Text variant="muted" align="center" testID={testID}>
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  missing: { gap: 16, paddingHorizontal: 16, paddingTop: 8 },
  avatar: { alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontFamily: fonts.display700, color: colors.navy, fontSize: 15 },
  kv: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10, minHeight: 44, paddingVertical: 8 },
  kvLine: { borderBottomWidth: 1, borderBottomColor: colors.border },
  kvLabel: { color: colors.ink, flexShrink: 1 },
  kvLabelIcon: { flex: 1 },
  kvValue: { color: colors.ink, textAlign: 'right', flexShrink: 1 },
  kvStrong: { fontFamily: fonts.body700, color: colors.ink, textAlign: 'right', flexShrink: 1 },
  results: { marginTop: 8 },
  register: { minHeight: 44, justifyContent: 'center' },
  registerText: { color: colors.blue, fontFamily: fonts.body700 },
  hint: { marginTop: 8 },
  bizRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56, paddingVertical: 8 },
  bizLine: { borderBottomWidth: 1, borderBottomColor: colors.border },
  bizName: { fontFamily: fonts.body600, color: colors.ink },
  bizMatch: { fontFamily: fonts.body700, color: colors.blue },
  pressed: { opacity: 0.6 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  headerName: { fontSize: 17 },
  change: { color: colors.blue, fontFamily: fonts.body700 },
  /** At least 44 × 44 to tap (fix list A8), however short the word. */
  changeTap: { minHeight: 44, minWidth: 44, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' },
  script: { backgroundColor: colors.blue100, borderRadius: radius.lg, borderWidth: 1, borderColor: '#C7DAF5', borderLeftWidth: 4, borderLeftColor: colors.cyanRaw, padding: 14 },
  scriptText: { color: colors.ink, fontSize: 14, lineHeight: 21 },
});
