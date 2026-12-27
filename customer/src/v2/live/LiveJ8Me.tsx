import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import Constants from 'expo-constants';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { JobSeekerHome, ProfileDetails, TradeYears } from '@/api/types';
import { useAuth } from '@/auth/AuthProvider';
import { todayKeyIst } from '@/components/form';
import { useI18n } from '@/i18n';
import { rupees } from '@/lib/money';
import { routes } from '@/navigation/routes';
import { useUnreadCount } from '@/push/unread';
import { asTyped, t2, t2Join } from '../i18n';
import { formatDateKey, formatDayIst } from '../i18n/format';
import { useNav } from '../nav';
import { Rack, RateLink, Slat } from '../board';
import { Bar, Between, Btn, C, Col, Header, Li, List, Note, Pill, Row, Screen, Sec, Tabs, Txt, type Tone } from '../ui';
import { OtherProfiles, amountText } from './accountParts';
import { SeekerBoard, seekerFacts } from './designSeeker';
import { maskedPhone, plainError, useMyJobSeeker } from './jobSeekerForm';
import { stepsLeft } from './journeyParts';
import { LanguageRow } from './LanguageRow';
import { paymentWords } from './paymentWords';

/**
 * "Me", connected: the person's own name board with what the server says is done, the saved details as the lines of a
 * rate list, the last payments, and the ways on. Nothing is changed on this page itself: a detail is changed under Edit
 * my details. What the server does not send (a profile strength, the ID's last digits) is not drawn.
 */

const GENDER_WORDS: Readonly<Record<string, string>> = { male: 'Male', female: 'Female', other: 'Other' };
const SHIFT_WORDS: Readonly<Record<string, string>> = { day: 'Day', night: 'Night', rotational: 'Rotational', any: 'Any shift' };
const JOB_WORDS: Readonly<Record<string, string>> = { full_time: 'Full time', part_time: 'Part time', live_in: 'Stay at the workplace' };

/** A saved detail as text, or null when the server sent none. */
const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null);

/** "Cook · 5 years, Kitchen helper · new" from the saved work rows. */
export function workLine(details: ProfileDetails | undefined): string | null {
  const trades = details?.values.trades;
  if (!Array.isArray(trades)) return null;
  const parts = (trades as (string | TradeYears)[])
    .filter((row): row is TradeYears => typeof row === 'object' && row !== null && typeof row.trade === 'string')
    .map((row) => {
      const name = row.trade === 'other' ? (row.otherName ?? '').trim() || t2('Other work') : t2(row.trade);
      return `${name} · ${t2(row.years === 0 ? 'new' : row.years === 1 ? '1 year' : '{n} years', { n: row.years ?? '' })}`;
    });
  return parts.length > 0 ? parts.join(', ') : null;
}

/** "12 May 1998" from the server's date key. */
const dateWords = (key: string): string => formatDateKey(key).split(' ').slice(1).join(' ');

interface DetailRow {
  key: string;
  label: string;
  value: string;
}

/** The saved details as rows, in the design's order. A detail the server does not send has no row. */
export function detailRows(details: ProfileDetails | undefined, todayKey: string): DetailRow[] {
  const v: ProfileDetails['values'] = details?.values ?? {};
  const word = (words: Readonly<Record<string, string>>, value: unknown): string | null => {
    const found = text(value);
    return found ? t2(words[found] ?? found.replace(/_/g, ' ')) : null;
  };
  const born = text(v.dateOfBirth);
  const from = text(v.availableFrom);
  const km = typeof v.travelDistanceKm === 'number' && v.travelDistanceKm > 0 ? t2('up to {n} km', { n: v.travelDistanceKm }) : null;
  const spoken = Array.isArray(v.spokenLanguages) ? (v.spokenLanguages as unknown[]).filter((x): x is string => typeof x === 'string') : [];
  const rows: (Omit<DetailRow, 'value'> & { value: string | null })[] = [
    { key: 'name', label: 'Full name', value: text(v.name) ? asTyped(text(v.name) ?? '') : null },
    { key: 'dateOfBirth', label: 'Date of birth', value: born ? dateWords(born) : null },
    { key: 'gender', label: 'Gender', value: word(GENDER_WORDS, v.gender) },
    { key: 'trades', label: 'Work and years', value: workLine(details) },
    { key: 'locality', label: 'Area', value: [text(v.locality), text(v.pincode), km].filter(Boolean).join(' · ') || null },
    { key: 'shiftPreference', label: 'Shift and kind of job', value: [word(SHIFT_WORDS, v.shiftPreference), word(JOB_WORDS, v.jobType)].filter(Boolean).join(' · ') || null },
    { key: 'availableFrom', label: 'When you can start', value: from ? (from <= todayKey ? t2('Now') : dateWords(from)) : null },
    { key: 'spokenLanguages', label: 'Languages', value: t2Join(spoken) || null },
  ];
  return rows.filter((row): row is DetailRow => row.value !== null);
}

/** "₹15,000 – ₹18,000" as it was saved; null when no pay is saved. */
export function payWanted(details: ProfileDetails | undefined): string | null {
  const low = details?.values.minSalary;
  const high = details?.values.maxSalary;
  if (typeof low !== 'number' || low <= 0) return null;
  return typeof high === 'number' && high > low ? `${rupees(low)} – ${rupees(high)}` : rupees(low);
}

/** What the server says is done of the details, the permission, the photo and the ID check. Money is not a step here. */
export function stepsOf(home: JobSeekerHome): { done: number; of: number } {
  const s = home.steps;
  const all = [s.profile, s.consent, s.selfie, s.idCheck];
  return { done: all.filter((x) => x === 'done').length, of: all.length };
}

/** The way on for what is left, in the words of the check's own page. */
function checksLink(left: readonly string[]): string | null {
  if (left.length === 0) return null;
  return left.includes('permission') ? 'Do my permission, photo and ID check now' : left.includes('photo') ? 'Do my photo and ID check now' : 'Do my ID check';
}

/** One saved detail as a line of a rate list: its name, a dotted line, the answer. A long answer goes under its name. One read from the ID says so. */
function DetailLine({ label, value, checked = false, onPress, testID }: { label: string; value: string; checked?: boolean; onPress: () => void; testID: string }) {
  const long = value.length > 20;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={styles.line} testID={testID}>
      <View style={[styles.lineTop, long ? { flexWrap: 'wrap' } : null]}>
        <Txt v="small" muted style={{ flexShrink: 1 }}>{label}</Txt>
        <View style={styles.dots} />
        <Txt v={long ? 'small' : 'money'} w={long ? 700 : undefined} style={{ textAlign: 'right', flexShrink: 1, maxWidth: long ? '100%' : '70%' }}>{value}</Txt>
      </View>
      {checked ? <Txt v="tiny" muted>Checked from your ID</Txt> : null}
    </Pressable>
  );
}

const REFUND_PILL: Readonly<Record<string, { word: string; tone: Tone }>> = { paid: { word: 'Paid back', tone: 'green' }, approved: { word: 'Being sent', tone: 'blue' } };

export default function LiveJ8Me() {
  const router = useRouter();
  const nav = useNav();
  const { t } = useI18n();
  const api = useCustomerApi();
  const { signOut } = useAuth();
  const me = useMyJobSeeker();
  // The real number of messages not read yet (GET /me/inbox).
  const unread = useUnreadCount();
  const profileId = me.profile?.id ?? '';
  const details = useQuery({ queryKey: ['details', profileId], queryFn: () => api.profileDetails(profileId), enabled: profileId !== '' });
  // Both only add to the page: when one cannot be read, its part is left out and the rest stays.
  const homeQuery = useQuery({ queryKey: queryKeys.home(profileId), queryFn: () => api.home(profileId), enabled: profileId !== '' });
  const money = useQuery({ queryKey: queryKeys.payments(profileId), queryFn: () => api.payments(profileId), enabled: profileId !== '' });
  const [leaving, setLeaving] = useState(false);

  const profile = me.profile;
  const home = homeQuery.data?.kind === 'job_seeker' ? homeQuery.data : null;
  const name = text(details.data?.values.name) ?? profile?.displayName ?? '';
  const code = profile?.code ?? details.data?.code ?? null;
  const rows = detailRows(details.data, todayKeyIst());
  const pay = payWanted(details.data);
  const steps = home ? stepsOf(home) : null;
  const link = home ? checksLink(stepsLeft(home)) : null;
  const idDone = home?.steps.idCheck === 'done';
  const photoDone = home?.steps.selfie === 'done';
  // A Team Lead is looking at the ID: the person has done their part.
  const checking = home !== null && !idDone && (home.idWaitingForTeamLead === true || home.idPartlyVerified === true) && home.anotherIdRequested !== true;
  const paid = (money.data?.paid ?? []).slice(0, 2);
  const refunds = (money.data?.refunds ?? []).slice(0, 2);
  const payout = money.data?.payoutDetails ?? null;
  const version = Constants.expoConfig?.version;
  const edit = (first?: string) => nav.go('J2fSalaryNudge', first ? { first } : undefined);

  const logOut = async (): Promise<void> => {
    if (leaving) return;
    setLeaving(true);
    // The real sign-out: the server session ends and this phone forgets the account and any unsent form.
    await signOut();
    router.replace(routes.start);
  };

  return (
    <Screen testID="j8-me" header={<Header title="Me" logo={false} />} tabs={<Tabs kind="js" active="me" plain />}>
      {me.loading ? <Txt v="note" testID="j8-loading">Loading…</Txt> : null}

      {me.error !== null ? (
        <>
          <Note tone="bad">{plainError(t, me.error)}</Note>
          <Btn label="Try again" variant="line" onPress={me.retry} testID="j8-retry" />
        </>
      ) : null}

      {profile ? (
        <>
          <SeekerBoard
            name={name}
            code={code}
            facts={seekerFacts(details.data)}
            under={maskedPhone(me.account) || null}
            state={t2Join([idDone ? 'ID check done' : checking ? 'ID being checked' : null, photoDone ? 'Photo done' : null], ' · ')}
            photoUrl={home?.photoUrl}
            onPress={() => edit()}
            testID="j8-who"
          />
          {steps ? (
            <Col gap={8}>
              <Between>
                <Txt w={700}>Your profile steps</Txt>
                <Txt v="money" testID="j8-steps">{t2('{n} of {total}', { n: steps.done, total: steps.of })}</Txt>
              </Between>
              {steps.done < steps.of ? <Bar pct={(steps.done / steps.of) * 100} /> : null}
              {link ? <Btn label={link} onPress={() => nav.go('J9Verify')} testID="j8-do-checks" /> : null}
            </Col>
          ) : null}

          <Rack>
            <Slat title={t2('My jobs')} line={t2('Your interviews and results')} onPress={() => nav.go('J7MyJobs')} testID="j8-my-jobs" />
            <Slat title={t2('Payments')} line={t2('What you paid, and your receipts')} onPress={() => nav.go('Q1Payment')} testID="j8-payments" />
          </Rack>

          <Sec title="My details" link="Change" onLink={() => edit()} />
          {details.isLoading ? <Txt v="note">Loading your details…</Txt> : null}
          {details.isError ? (
            <>
              <Note tone="bad">{plainError(t, details.error)}</Note>
              <Btn label="Try again" variant="line" size="sm" onPress={() => void details.refetch()} testID="j8-details-retry" />
            </>
          ) : null}
          <View testID="j8-details">
            {pay ? (
              <View testID="j8-pay">
                <DetailLine label="Salary you want" value={`${pay} · ${t2(details.data?.values.salaryPeriod === 'daily' ? 'Each day' : 'Each month')}`} onPress={() => edit('minSalary')} testID="j8-pay-change" />
              </View>
            ) : null}
            {rows.map((row) => {
              const lock = details.data?.locked[row.key];
              return <DetailLine key={row.key} label={row.label} value={row.value} checked={lock === 'id_verified'} onPress={() => edit(row.key)} testID={`j8-detail-${row.key}`} />;
            })}
            <RateLink k="Edit my details" onPress={() => edit()} testID="j8-edit" />
          </View>
          {rows.length > 0 ? <Txt v="tiny" muted>If a detail is fixed, Edit my details says why and lets you ask us to change it.</Txt> : null}

          {paid.length > 0 || refunds.length > 0 || payout ? (
            <>
              <Sec title="Payments" />
              <List>
                {paid.map((p) => (
                  <Li key={p.id} title={paymentWords(p.kind)} sub={t2('Paid on {date}', { date: formatDayIst(p.paidAt) })} right={<Txt v="money">{amountText(p.amountPaise)}</Txt>} onPress={() => nav.go('Q1Payment')} testID={`j8-paid-${p.id}`} />
                ))}
                {refunds.map((r) => {
                  const pill = REFUND_PILL[r.status] ?? { word: 'Due to you', tone: 'amber' as const };
                  return <Li key={r.id} title="Refund" sub={amountText(r.amountPaise)} right={<Pill tone={pill.tone}>{pill.word}</Pill>} onPress={() => nav.go('Q1Payment')} testID={`j8-refund-${r.id}`} />;
                })}
                {payout ? <Li title="Where a refund is sent" sub={asTyped(payout.masked)} onPress={() => nav.go('Q1Payment')} testID="j8-payout" /> : null}
              </List>
            </>
          ) : null}

          <Sec title="App settings" />
          <View>
            <RateLink k="Alerts" v={unread > 0 ? t2('{n} new', { n: unread }) : undefined} onPress={() => nav.go('X1Alerts')} testID="j8-alerts" />
            <LanguageRow testID="j8-language" />
            <RateLink k="My photo and ID check" onPress={() => nav.go('J9Verify')} testID="j8-checks" />
            <RateLink k="Help and talk to Laboura" onPress={() => nav.go('X2Help')} testID="j8-help" />
            <RateLink k="Privacy and my data" onPress={() => nav.go('X4Privacy')} testID="j8-privacy" />
          </View>

          <OtherProfiles current={profile} />
          <Row wrap gap={12} style={{ justifyContent: 'space-between' }}>
            <Btn label={leaving ? 'Logging out…' : 'Log out'} variant="ghost" disabled={leaving} onPress={() => void logOut()} style={styles.bare} testID="j8-logout" />
            <Txt v="link" color={C.redText} onPress={() => nav.go('X3Delete')} style={{ paddingVertical: 14 }} testID="j8-delete">Delete my account</Txt>
          </Row>
          {version ? <Txt v="tiny" muted>{t2('Laboura · version {version}', { version })}</Txt> : null}
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  bare: { alignSelf: 'flex-start', paddingHorizontal: 0 },
  line: { minHeight: 48, paddingVertical: 6, gap: 2, justifyContent: 'center' },
  lineTop: { flexDirection: 'row', alignItems: 'center', columnGap: 8 },
  dots: { flex: 1, minWidth: 12, height: 0, borderBottomWidth: 2, borderStyle: 'dotted', borderColor: C.dots },
});
