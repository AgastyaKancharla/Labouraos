import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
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
import { workPic, type PicName } from '../pictures';
import { Avatar, Bar, Between, Btn, C, Card, Col, Header, Icon, Li, List, Note, Pill, Row, Screen, Sec, Tabs, TileIcon, Txt, ic, type Tone } from '../ui';
import { OtherProfiles, amountText } from './accountParts';
import { RowIcon } from './designVisits';
import { maskedPhone, plainError, useMyJobSeeker, wholeWords } from './jobSeekerForm';
import { stepsLeft } from './journeyParts';
import { LanguageRow } from './LanguageRow';
import { paymentWords } from './paymentWords';

/**
 * "Me", connected (the remade J8Me on Laboura's real server): the design's card with who is signed in and what the server
 * says is done, the saved details in rows, the last payments, settings and the ways on. Nothing is changed on this page
 * itself: a detail is changed under Edit my details, so there is no switch or stepper here. What the server does not send
 * (the photo itself, a profile strength, the ID's last digits) is not drawn.
 */

// The icons of the design's rows.
const I_COOK = 'M6 13a6 6 0 1 1 12 0v6H6zM4 19h16';
const I_TALK = 'M4 5h10M9 3v2M6 5c1 4 4 7 8 8M12 5c-1 4-4 7-8 8';
const I_CARD = 'M5 6h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2zM3 10h18';
const I_REFUND = 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5';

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
  d: string;
  /** A picture that the icon's path cannot say: the one of the person's work. */
  pic?: PicName;
}

/** The picture of the first saved work; a plain bag when it is not known. */
function firstWorkPic(details: ProfileDetails | undefined): PicName {
  const trades = details?.values.trades;
  const first: unknown = Array.isArray(trades) ? trades[0] : null;
  return workPic(typeof first === 'object' && first !== null && 'trade' in first && typeof first.trade === 'string' ? first.trade : null);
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
  const km = typeof v.travelDistanceKm === 'number' && v.travelDistanceKm > 0 ? (wholeWords(v.travelDistanceKm) ?? t2('up to {n} km', { n: v.travelDistanceKm })) : null;
  const spoken = Array.isArray(v.spokenLanguages) ? (v.spokenLanguages as unknown[]).filter((x): x is string => typeof x === 'string') : [];
  const rows: (Omit<DetailRow, 'value'> & { value: string | null })[] = [
    { key: 'name', label: 'Full name', value: text(v.name) ? asTyped(text(v.name) ?? '') : null, d: ic.user },
    { key: 'dateOfBirth', label: 'Date of birth', value: born ? dateWords(born) : null, d: ic.cal },
    { key: 'gender', label: 'Gender', value: word(GENDER_WORDS, v.gender), d: ic.user },
    { key: 'trades', label: 'Work and years', value: workLine(details), d: I_COOK, pic: firstWorkPic(details) },
    { key: 'locality', label: 'Area', value: [text(v.locality), text(v.pincode), km].filter(Boolean).join(' · ') || null, d: ic.pin },
    { key: 'shiftPreference', label: 'Shift and kind of job', value: [word(SHIFT_WORDS, v.shiftPreference), word(JOB_WORDS, v.jobType)].filter(Boolean).join(' · ') || null, d: ic.clock },
    { key: 'availableFrom', label: 'When you can start', value: from ? (from <= todayKey ? t2('Now') : dateWords(from)) : null, d: ic.cal },
    { key: 'spokenLanguages', label: 'Languages', value: t2Join(spoken) || null, d: I_TALK },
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

function DetailLi({ row, checked, locked, last, onPress }: { row: DetailRow; checked: boolean; locked: boolean; last: boolean; onPress: () => void }) {
  return (
    <Li
      left={<TileIcon d={row.d} pic={row.pic} size={38} />}
      right={locked ? <Icon d={ic.lock} size={18} color={C.grey} sw={2} /> : <Txt v="link">Change</Txt>}
      onPress={onPress}
      last={last}
      testID={`j8-detail-${row.key}`}
    >
      <Txt v="tiny" muted>{row.label}</Txt>
      <Txt v="small" w={700}>{row.value}</Txt>
      {checked ? <Txt v="tiny" color={C.greenText}>Checked from your ID</Txt> : null}
    </Li>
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
  const under = [maskedPhone(me.account), code ? t2('ID {code}', { code }) : null].filter(Boolean).join(' · ');
  const rows = detailRows(details.data, todayKeyIst());
  const pay = payWanted(details.data);
  const steps = home ? stepsOf(home) : null;
  const link = home ? checksLink(stepsLeft(home)) : null;
  const idDone = home?.steps.idCheck === 'done';
  const photoDone = home?.steps.selfie === 'done';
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
    <Screen testID="j8-me" header={<Header title="Me" />} tabs={<Tabs kind="js" active="me" plain />}>
      {me.loading ? <Txt v="note" testID="j8-loading">Loading…</Txt> : null}

      {me.error !== null ? (
        <>
          <Note tone="bad">{plainError(t, me.error)}</Note>
          <Btn label="Try again" variant="line" onPress={me.retry} testID="j8-retry" />
        </>
      ) : null}

      {profile ? (
        <>
          <Card variant="lift" gap={8} style={{ alignItems: 'center' }} testID="j8-who">
            <View>
              <Avatar w={92} h={92} radius={46} ring={C.white} uri={home?.photoUrl} />
              {idDone ? (
                <View style={styles.badge} accessible accessibilityLabel={t2('ID check done')}>
                  <Icon d="M7 12.5l3.2 3.2L17 9" size={20} color={C.white} sw={2.4} />
                </View>
              ) : null}
            </View>
            <Txt v="big" center testID="j8-name">{asTyped(name)}</Txt>
            {under ? <Txt v="small" muted center>{under}</Txt> : null}
            {idDone || photoDone ? (
              <Row wrap gap={6} style={{ justifyContent: 'center' }}>
                {idDone ? <Pill tone="green" d={ic.check}>ID check done</Pill> : null}
                {photoDone ? <Pill tone="green" d={ic.check}>Photo done</Pill> : null}
              </Row>
            ) : null}
            {steps ? (
              <Col gap={6} style={styles.steps}>
                <Between>
                  <Txt v="tiny" muted w={600}>Your profile steps</Txt>
                  <Txt v="tiny" muted w={600} testID="j8-steps">{t2('{n} of {total}', { n: steps.done, total: steps.of })}</Txt>
                </Between>
                <Bar pct={(steps.done / steps.of) * 100} color={C.green} />
                {link ? (
                  <Txt v="link" onPress={() => nav.go('J9Verify')} style={{ paddingVertical: 6 }} testID="j8-do-checks">{link}</Txt>
                ) : null}
              </Col>
            ) : null}
          </Card>

          <Sec title="My details" />
          {details.isLoading ? <Txt v="note">Loading your details…</Txt> : null}
          {details.isError ? (
            <>
              <Note tone="bad">{plainError(t, details.error)}</Note>
              <Btn label="Try again" variant="line" size="sm" onPress={() => void details.refetch()} testID="j8-details-retry" />
            </>
          ) : null}
          {pay ? (
            <Card gap={6} testID="j8-pay">
              <Txt v="small" muted w={600}>Salary you want</Txt>
              <Txt v="big" size={24} center>{pay}</Txt>
              <Txt v="tiny" muted center>{details.data?.values.salaryPeriod === 'daily' ? 'Each day' : 'Each month'}</Txt>
              <Btn label="Change the salary" variant="sec2" size="sm" block onPress={() => edit('minSalary')} testID="j8-pay-change" />
            </Card>
          ) : null}
          <View testID="j8-details">
            <List>
              {rows.map((row) => {
                const lock = details.data?.locked[row.key];
                return <DetailLi key={row.key} row={row} checked={lock === 'id_verified'} locked={lock !== undefined} last={false} onPress={() => edit(row.key)} />;
              })}
              <Li left={<RowIcon tone="blue" d={ic.doc} />} title="Edit my details" sub="Work, area, salary, languages" chevron last onPress={() => edit()} testID="j8-edit" />
            </List>
          </View>
          {rows.length > 0 ? <Note tone="info">If a detail is fixed, Edit my details says why and lets you ask us to change it.</Note> : null}

          <Sec title="Payments" />
          <List>
            {paid.map((p) => (
              <Li
                key={p.id}
                left={<TileIcon pic="receipt" size={38} />}
                title={paymentWords(p.kind)}
                sub={t2('Paid on {date}', { date: formatDayIst(p.paidAt) })}
                right={<Txt v="small" w={700}>{amountText(p.amountPaise)}</Txt>}
                onPress={() => nav.go('Q1Payment')}
                testID={`j8-paid-${p.id}`}
              />
            ))}
            {refunds.map((r) => {
              const pill = REFUND_PILL[r.status] ?? { word: 'Due to you', tone: 'amber' as const };
              return <Li key={r.id} left={<RowIcon tone="green" d={I_REFUND} />} title="Refund" sub={amountText(r.amountPaise)} right={<Pill tone={pill.tone}>{pill.word}</Pill>} onPress={() => nav.go('Q1Payment')} testID={`j8-refund-${r.id}`} />;
            })}
            {payout ? <Li left={<RowIcon tone="blue" d={I_CARD} />} title="Where a refund is sent" sub={asTyped(payout.masked)} onPress={() => nav.go('Q1Payment')} testID="j8-payout" /> : null}
            <Li left={<RowIcon tone="blue" d={ic.rupee} />} title="My payments" sub="What you paid, and your receipts" chevron last onPress={() => nav.go('Q1Payment')} testID="j8-payments" />
          </List>

          <Sec title="Settings" />
          <List>
            <LanguageRow testID="j8-language" />
            <Li left={<RowIcon tone="blue" d={ic.bell} />} title="Alerts" sub="Messages from Laboura" chevron last right={unread > 0 ? <Pill tone="red">{t2('{n} new', { n: unread })}</Pill> : undefined} onPress={() => nav.go('X1Alerts')} testID="j8-alerts" />
          </List>

          <Sec title="More" />
          <List>
            <Li left={<RowIcon tone="blue" d={ic.briefcase} />} title="My jobs" sub="Your offers, interviews and results" chevron onPress={() => nav.go('J7MyJobs')} testID="j8-my-jobs" />
            <Li left={<RowIcon tone="green" d={ic.shield} />} title="My photo and ID check" sub="What is done and what is left" chevron onPress={() => nav.go('J9Verify')} testID="j8-checks" />
            <Li left={<RowIcon tone="blue" d={ic.help} />} title="Help" sub="Talk to Laboura" chevron onPress={() => nav.go('X2Help')} testID="j8-help" />
            <Li left={<RowIcon tone="blue" d={ic.lock} />} title="Privacy" sub="How Laboura uses your details" chevron onPress={() => nav.go('X4Privacy')} testID="j8-privacy" />
            <Li left={<RowIcon tone="red" d={ic.trash} />} chevron last onPress={() => nav.go('X3Delete')} testID="j8-delete">
              <Txt v="small" w={700} color={C.redText}>Delete my account</Txt>
            </Li>
          </List>

          <OtherProfiles current={profile} />
          <Btn label={leaving ? 'Logging out…' : 'Log out'} variant="line" disabled={leaving} onPress={() => void logOut()} testID="j8-logout" />
          {version ? <Txt v="tiny" muted center>{t2('Laboura · version {version}', { version })}</Txt> : null}
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  badge: { position: 'absolute', right: -2, bottom: 2, width: 28, height: 28, borderRadius: 14, backgroundColor: '#1C9A6C', borderWidth: 2, borderColor: C.white, alignItems: 'center', justifyContent: 'center' },
  steps: { alignSelf: 'stretch', marginTop: 6 },
});
