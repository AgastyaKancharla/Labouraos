import { useEffect, useState, type ReactNode } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import Svg, { Circle } from 'react-native-svg';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { Journey, JourneyEntry, JobSeekerHome, ProfileDetails, TradeYears } from '@/api/types';
import { Banner, Button, Icon, StepList, Text, type IconName, type StepItem } from '@/components';
import { formatDateKey } from '@/components/form';
import { useI18n, type MessageKey } from '@/i18n';
import { countdown } from '@/lib/countdown';
import { formatDayIst, formatTimeIst } from '@/lib/format';
import { rupees } from '@/lib/money';
import { secureStorage } from '@/lib/storage';
import { useNow } from '@/lib/useNow';
import { routes } from '@/navigation/routes';
import { colors, fonts, radius, shadow } from '@/theme';
import { HitSlots, HitsSheet } from '../Jobs/HitsSheet';
import { journeyDirections } from '../Jobs';
import { OfferSheet } from '../Jobs/OfferSheet';
import { journeyTitle } from '../Jobs/journeyText';
import { ContactSheet, type ContactTopic } from '../shared/ContactSheet';
import { TalkToLaboura } from '../shared/TalkToLaboura';
import { callUrl, openUrl, useSupport } from '../shared/useSupport';
import { AskTimeChange } from './AskTimeChange';

type T = (key: MessageKey, params?: Record<string, string | number>) => string;

/** Google Maps directions to the interview (opens the maps app or browser). */
export function directionsUrl(i: NonNullable<JobSeekerHome['interview']>): string {
  const destination = i.latitude !== null && i.longitude !== null ? `${i.latitude},${i.longitude}` : i.address;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`;
}

const ID_PROBLEM = ['failed', 'photo_expired', 'name_mismatch'];

/** The 30-day ring: day X of 30 (the server's day; never worked out here). */
function Ring({ day, total }: { day: number; total: number }) {
  const { t } = useI18n();
  const r = 42;
  const c = 2 * Math.PI * r;
  const done = Math.min(1, Math.max(0, day / total)) * c;
  return (
    <View style={styles.ring} accessible accessibilityRole="image" accessibilityLabel={t('jsh.ringLabel', { day, total })} testID="js-home-ring">
      <Svg width={104} height={104} viewBox="0 0 100 100">
        <Circle cx={50} cy={50} r={r} fill="none" stroke="#1B4A9C" strokeWidth={10} />
        <Circle cx={50} cy={50} r={r} fill="none" stroke={colors.cyanRaw} strokeWidth={10} strokeLinecap="round" strokeDasharray={`${done} ${c}`} transform="rotate(-90 50 50)" />
      </Svg>
      <View style={styles.ringText} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <Text style={styles.ringDay}>{day}</Text>
        <Text style={styles.ringOf}>{t('jsh.ofDays', { total })}</Text>
      </View>
    </View>
  );
}

/** The white card that sits over the navy hero: the one thing that matters now. */
function NowCard({ children, testID, tone = 'plain' }: { children: ReactNode; testID?: string; tone?: 'plain' | 'warn' | 'good' }) {
  return (
    <View style={[styles.nowCard, tone === 'warn' && styles.nowWarn, tone === 'good' && styles.nowGood]} testID={testID}>
      {children}
    </View>
  );
}

function Chip({ text, tone = 'gold' }: { text: string; tone?: 'gold' | 'blue' | 'green' | 'orange' }) {
  const look = { gold: [colors.amber100, colors.amber], blue: [colors.blue100, colors.blue], green: [colors.green100, colors.green], orange: [colors.crit100, colors.crit] }[tone];
  return (
    <View style={[styles.chip, { backgroundColor: look[0] }]}>
      <Icon name="clock" size={14} color={look[1]} />
      <Text style={[styles.chipText, { color: look[1] }]}>{text}</Text>
    </View>
  );
}

function Link({ label, onPress, testID }: { label: string; onPress: () => void; testID?: string }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={styles.link} hitSlop={4} testID={testID}>
      <Text style={styles.linkText}>{label}</Text>
    </Pressable>
  );
}

/** "Housekeeping · ₹16,000–18,000 · within 5 km · day shift" from his saved details. */
export function lookingForLine(details: ProfileDetails | undefined, t: T): string | null {
  if (!details) return null;
  const v = details.values;
  const trades = Array.isArray(v.trades) ? (v.trades as TradeYears[]).map((x) => x.trade).filter(Boolean) : [];
  const min = typeof v.minSalary === 'number' ? v.minSalary : null;
  const max = typeof v.maxSalary === 'number' ? v.maxSalary : null;
  const per = v.salaryPeriod === 'daily' ? t('form.perDayShort') : t('form.perMonthShort');
  const salary = min && max && max !== min ? `${rupees(min)}–${rupees(max).replace('₹', '')}${per}` : min || max ? `${rupees((min || max) as number)}${per}` : null;
  const km = typeof v.travelDistanceKm === 'number' ? t('jsh.withinKm', { km: v.travelDistanceKm }) : null;
  const shift = typeof v.shiftPreference === 'string' && ['day', 'night', 'rotational', 'any'].includes(v.shiftPreference) ? t('jsh.shift', { shift: t(`shift.${v.shiftPreference as 'day'}`) }) : null;
  const parts = [trades.join(', ') || null, salary, km, shift].filter(Boolean);
  return parts.length ? parts.join(' · ') : null;
}

/** The time chip on an interview: "Today · 3:00 PM · in 2 hours". */
function whenChip(iso: string, now: number, t: T): string {
  const day = formatDayIst(iso) === formatDayIst(now) ? t('jsh.today') : formatDayIst(iso);
  const left = countdown(iso, now);
  return [day, formatTimeIst(iso), left ? t(left.key, left.params) : null].filter(Boolean).join(' · ');
}

const CHECKIN_KEY = (id: string) => `laboura.checkin.${id}`;

/**
 * Job seeker Home (7 Dec 2026 redesign, prototypes Main, JsStart, JsStates, JsAfter): the navy top
 * with the 30-day ring, the offer date and the counts; one white card for what matters now (an
 * interview, an offer, a refund, the ID step, "we're finding you a job"…); the hits; the last steps;
 * good-to-know tips; "Talk to Laboura". Every date, count and amount is the server's (home, journey,
 * my details); the rules are the guide's and the app only shows them. Never a business name before an
 * interview is booked (no-bypass).
 */
export function JobSeekerHomeView({ profileId, home, code }: { profileId: string; home: JobSeekerHome; code: string }) {
  const { t, tn } = useI18n();
  const api = useCustomerApi();
  const support = useSupport();
  const now = useNow();
  const [hitsOpen, setHitsOpen] = useState(false);
  const [offerOpen, setOfferOpen] = useState(false);
  const [contact, setContact] = useState<ContactTopic | null>(null);
  const g = home.guarantee;
  const amount = rupees(home.payment.amountPaise);
  const waitingId = g.status === 'waiting_id';
  // After 3 hits his earlier ₹499 is spent and the server shows the payment as not done (pay again, 21 Dec 2026):
  // he is still registered, so Home keeps the "stopped after 3 hits" card, not the sign-up steps.
  const registrationDone = (home.payment.status !== 'not_paid' || g.status === 'deactivated') && !waitingId;
  const idWhileConfirming = home.payment.status === 'confirming' && home.steps.idCheck !== 'done';
  const showSteps = !registrationDone || idWhileConfirming;
  const started = ['running', 'placed', 'deactivated', 'ended'].includes(g.status);
  const journey = useQuery({ queryKey: queryKeys.journey(profileId), queryFn: () => api.journey(profileId), enabled: started });
  const j: Journey | undefined = journey.data;
  // 21 Dec 2026: a hit that ended the refund leaves his 30 days running — he is still being found a job.
  const refundEnded = g.status === 'running' && g.refundApplies === false;
  const finding = g.status === 'running' && !home.interview && !home.offer && !home.interviewAccepted && !home.interviewTimePassed && (!home.refund || refundEnded);
  const details = useQuery({ queryKey: ['details', profileId], queryFn: () => api.profileDetails(profileId), enabled: finding });

  const offerEntry: JourneyEntry | null = j?.entries.find((e) => e.kind === 'offer' && e.canReply && (!home.offer || e.startsAt === home.offer.startsAt)) ?? j?.entries.find((e) => e.kind === 'offer' && e.canReply) ?? null;
  const gotJob: JourneyEntry | null = g.status === 'placed' ? (j?.entries.find((e) => e.kind === 'joined' || (e.kind === 'interview_done' && e.result === 'selected')) ?? null) : null;
  const joined = g.status === 'placed' ? (j?.entries.find((e) => e.kind === 'joined') ?? null) : null;
  const [checkin, setCheckin] = useState<'ask' | 'thanks' | 'hidden'>('hidden');
  useEffect(() => {
    if (!joined) return;
    let live = true;
    void secureStorage.getItem(CHECKIN_KEY(joined.id)).then((v) => live && setCheckin(v ? 'hidden' : 'ask'));
    return () => {
      live = false;
    };
  }, [joined]);
  const idProblem = !!home.idCheckResult && ID_PROBLEM.includes(home.idCheckResult) && home.steps.idCheck !== 'done' && !home.idPartlyVerified && !home.idWaitingForTeamLead;

  // ---- the navy top
  const hero = (() => {
    if (g.status === 'running' && g.day !== null) {
      return (
        <View testID="js-home-running">
          <View style={styles.heroRow}>
            <Ring day={g.day} total={g.totalDays} />
            <View style={styles.flex}>
              <Text style={styles.heroTitle}>{refundEnded ? t('jsfix.stillFindingTitle') : t('jsh.guaranteeOn')}</Text>
              {refundEnded ? (
                <Text style={styles.heroSub} testID="js-home-refund-ended">
                  {g.endsOn ? t('jsfix.refundEnded', { date: formatDateKey(g.endsOn), amount }) : t('jsfix.refundEndedShort', { amount })}
                </Text>
              ) : g.endsOn ? (
                <Text style={styles.heroSub}>{t('jsh.offerBy', { date: formatDateKey(g.endsOn) })}</Text>
              ) : null}
            </View>
          </View>
          <View style={styles.stats}>
            <Pressable accessibilityRole="button" onPress={() => router.replace(routes.jobs)} style={styles.stat} testID="js-home-stat-offers">
              <Text style={styles.statValue}>{j ? j.counts.offers : '–'}</Text>
              <Text style={styles.statLabel}>{t('jsh.statOffers')}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => router.replace(routes.jobs)} style={styles.stat} testID="js-home-stat-interviews">
              <Text style={styles.statValue}>{j ? j.counts.interviews : '–'}</Text>
              <Text style={styles.statLabel}>{t('jsh.statInterviews')}</Text>
            </Pressable>
            <View style={styles.stat} testID="js-home-stat-left">
              <Text style={styles.statValue}>{Math.max(0, g.totalDays - g.day)}</Text>
              <Text style={styles.statLabel}>{t('jsh.statDaysLeft')}</Text>
            </View>
          </View>
        </View>
      );
    }
    const block = (title: string, body: string | null, testID: string) => (
      <View style={styles.heroBlock} testID={testID}>
        <Text style={styles.heroTitle}>{title}</Text>
        {body ? <Text style={styles.heroSub}>{body}</Text> : null}
      </View>
    );
    if (waitingId) return block(t('jsh.oneStepLeft'), t('jsHome.waitingId'), 'js-home-waiting-id');
    if (!registrationDone) return block(t('jsHome.finishTitle'), null, 'js-home-hero-next');
    // 21 Dec 2026: he says he paid (a UPI reference, or "I have paid"): "Checking your payment", never "pay ₹499".
    if (home.payment.status === 'confirming') return block(t('jsfix.checkingTitle'), t('jsfix.checkingBody'), 'js-home-confirming');
    if (g.status === 'placed') return block(t('jsHome.placedTitle'), t('jsHome.placed'), 'js-home-placed');
    if (g.status === 'deactivated') return block(t('jsHome.deactivatedTitle'), null, 'js-home-deactivated-hero');
    if (g.status === 'ended') return block(t('jsHome.ended'), null, 'js-home-ended');
    return block(t('jsh.findingTitle'), null, 'js-home-hero-other');
  })();

  // ---- the white card over it
  const steps: StepItem[] = [
    { key: 'phone', label: t('jsHome.stepPhone'), state: home.steps.phone, icon: 'phone', accent: 'royal' },
    { key: 'profile', label: t('jsHome.stepProfile'), state: home.steps.profile, icon: 'user', accent: 'navy' },
    { key: 'consent', label: t('jsHome.stepConsent'), state: home.steps.consent, icon: 'doc', accent: 'cyan' },
    { key: 'selfie', label: t('jsHome.stepSelfie'), state: home.steps.selfie, icon: 'camera', accent: 'gold' },
    { key: 'payment', label: t('jsHome.stepPayment', { amount }), state: home.steps.payment, icon: 'rupee', accent: 'good' },
    { key: 'idCheck', label: t('jsHome.stepId'), state: home.steps.idCheck, icon: 'id-card', accent: 'orange' },
  ];
  const onlyIdLeft = waitingId || idWhileConfirming;

  const now_ = (() => {
    if (idProblem) {
      return (
        <NowCard tone="warn" testID="js-home-id-failed">
          <Text variant="h2">{t('jsh.idFailedTitle')}</Text>
          <Text>{home.payment.status !== 'not_paid' ? `${t('jsh.idFailedBody')} ${t('jsh.idFailedRefund', { amount })}` : t('jsh.idFailedBody')}</Text>
          <View style={styles.row}>
            <Button label={t('jsh.tryAgain')} onPress={() => router.push(routes.verify('registration', profileId))} style={styles.flex} testID="js-home-id-retry" />
            <Button label={t('jsh.askUs')} variant="secondary" onPress={() => setContact('details')} style={styles.flex} testID="js-home-id-ask" />
          </View>
        </NowCard>
      );
    }
    if (showSteps) {
      return (
        <NowCard testID="js-home-steps">
          <Text variant="h2">{onlyIdLeft ? t('jsh.oneStepLeft') : t('jsHome.finishTitle')}</Text>
          <StepList testID="js-step" steps={steps} />
          <View style={styles.startRow}>
            <View style={styles.startNum}>
              <Text style={styles.startNumText}>{steps.length + 1}</Text>
            </View>
            <View style={styles.flex}>
              <Text variant="bodyStrong">{t('jsh.stepStart')}</Text>
              <Text variant="muted">{t('jsh.stepStartBody', { amount })}</Text>
            </View>
          </View>
          {home.stuckReason ? <Banner tone="warn" message={home.stuckReason} testID="js-home-stuck" /> : null}
          {home.idPartlyVerified ? (
            <Banner tone="ok" title={t('idPartly.title')} message={home.anotherIdRequested ? `${t('idPartly.body')} ${t('idPartly.anotherIdHome')}` : t('idPartly.body')} testID="js-home-id-partly" />
          ) : null}
          {home.idWaitingForTeamLead && !home.idPartlyVerified ? <Banner tone="ok" title={t('id.pendingTitle')} message={t('id.pendingBody')} testID="js-home-id-with-tl" /> : null}
          {onlyIdLeft ? <Banner tone="info" message={t('jsHome.waitingId')} testID="js-home-waiting-id-note" /> : <Text variant="muted">{t('jsHome.payLast')}</Text>}
          {home.idWaitingForTeamLead || home.idPartlyVerified ? null : (
            <Button label={onlyIdLeft ? t('jsh.checkIdNow') : t('jsHome.continue')} arrow onPress={() => router.push(routes.verify('registration', profileId))} testID="js-home-continue" />
          )}
        </NowCard>
      );
    }
    if (home.interview) {
      const iv = home.interview;
      const phone = iv.interviewType === 'phone';
      return (
        <NowCard testID="js-home-interview">
          <Chip text={whenChip(iv.startsAt, now, t)} />
          <Text variant="h1" testID="js-home-interview-business">
            {phone ? t('jsh.phoneInterviewAt', { day: formatDayIst(iv.startsAt), time: formatTimeIst(iv.startsAt) }) : t('jsh.interviewAt', { business: iv.businessName })}
          </Text>
          {phone ? (
            <Text variant="muted">{t('jsh.phoneNote', { trade: iv.trade ? `${iv.trade} · ` : '', time: formatTimeIst(iv.startsAt) })}</Text>
          ) : (
            <Text variant="muted">{[iv.trade, iv.address].filter(Boolean).join(' · ')}</Text>
          )}
          <View style={styles.row}>
            {!phone ? (
              <Button label={t('jsHome.directions')} icon={<Icon name="navigate" size={18} color={colors.white} />} onPress={() => void Linking.openURL(directionsUrl(iv))} style={styles.flex} testID="js-home-directions" />
            ) : null}
            {support.phone ? (
              <Pressable accessibilityRole="button" accessibilityLabel={t('jsh.callLaboura')} onPress={() => openUrl(callUrl(support.phone!))} style={styles.square} testID="js-home-call">
                <Icon name="phone" size={22} color={colors.navy} />
              </Pressable>
            ) : null}
          </View>
          <AskTimeChange profileId={profileId} interviewId={iv.id} canAsk={iv.canAskTimeChange} requested={iv.timeChangeRequested} label={t('jsh.cantGo')} link testID="js-home-ask-time" />
        </NowCard>
      );
    }
    if (home.offer) {
      const o = home.offer;
      return (
        <NowCard testID="js-home-offer">
          <Chip text={t('jsHome.replyBy', { day: formatDayIst(o.replyDueAt), time: formatTimeIst(o.replyDueAt) })} tone="orange" />
          <Text variant="h1">{t('offer.title')}</Text>
          <Text variant="bodyStrong">{t('jsh.offerInterview', { day: formatDayIst(o.startsAt), time: formatTimeIst(o.startsAt) })}</Text>
          <Text variant="bodyStrong" color={colors.crit} testID="js-home-offer-reply-by">
            {[t('jsHome.replyBy', { day: formatDayIst(o.replyDueAt), time: formatTimeIst(o.replyDueAt) }), countdown(o.replyDueAt, now) ? t(countdown(o.replyDueAt, now)!.key, countdown(o.replyDueAt, now)!.params) : null].filter(Boolean).join(' · ')}
          </Text>
          <Text variant="muted">{t('offer.afterYes')}</Text>
          <Button label={t('jsh.seeOffer')} arrow onPress={() => (offerEntry ? setOfferOpen(true) : router.replace(routes.jobs))} testID="js-home-offer-reply" />
        </NowCard>
      );
    }
    if (home.interviewAccepted) {
      return (
        <NowCard testID="js-home-accepted" tone="good">
          <Text variant="h2">{t('jsHome.acceptedTitle')}</Text>
          <Text variant="bodyStrong">{t('jsHome.offerAt', { day: formatDayIst(home.interviewAccepted.startsAt), time: formatTimeIst(home.interviewAccepted.startsAt) })}</Text>
          <Text variant="muted">{t('jsHome.acceptedBody')}</Text>
        </NowCard>
      );
    }
    if (home.interviewTimePassed) {
      return (
        <NowCard testID="js-home-time-passed">
          <Text variant="h2">{t('ivChange.timePassedTitle')}</Text>
          <Text>{t('ivChange.timePassed')}</Text>
          <Text variant="muted">{t('jsh.noHitForThis')}</Text>
        </NowCard>
      );
    }
    if (g.status === 'deactivated' && home.payment.status === 'confirming') {
      return (
        <NowCard testID="js-home-pay-again-checking">
          <Text variant="h2">{t('jsfix.checkingTitle')}</Text>
          <Text>{t('jsfix.checkingBody')}</Text>
          <Button label={t('jsfix.seePayment')} variant="secondary" onPress={() => router.push(routes.verify('registration', profileId))} testID="js-home-see-payment" />
        </NowCard>
      );
    }
    if (g.status === 'deactivated') {
      return (
        <NowCard tone="warn" testID="js-home-deactivated">
          <Text variant="h2">{t('jsh.stoppedTitle')}</Text>
          <Text>{t('jsh.stoppedBody', { amount })}</Text>
          <View style={styles.row}>
            <Button label={t('jsHome.payAgain', { amount })} onPress={() => router.push(routes.verify('registration', profileId))} style={styles.grow} testID="js-home-pay-again" />
            <Button label={t('jsh.seeHits')} variant="secondary" onPress={() => setHitsOpen(true)} style={styles.flex} testID="js-home-see-hits" />
          </View>
        </NowCard>
      );
    }
    if (home.refund && !refundEnded) {
      const r = home.refund;
      if (r.status === 'not_eligible') {
        return (
          <NowCard testID="js-home-refund-not_eligible">
            <Text>{t('jsh.refundNotOwed')}</Text>
          </NowCard>
        );
      }
      const at = r.status === 'due' ? 0 : r.status === 'with_finance' ? 1 : 2;
      const rows: { label: string; hint?: string }[] = [
        { label: r.dueOn ? t('jsh.refundStepDueOn', { date: formatDateKey(r.dueOn) }) : t('jsh.refundStepDue') },
        { label: t('jsh.refundStepFinance') },
        { label: r.status === 'paid' && r.upiRef ? t('jsh.refundStepPaidRef', { ref: r.upiRef }) : t('jsh.refundStepPaid'), hint: r.status === 'paid' ? undefined : t('jsh.refundStepPaidHint') },
      ];
      return (
        <NowCard testID={`js-home-refund-${r.status}`} tone={r.status === 'paid' ? 'good' : 'plain'}>
          <Text variant="h2">{r.status === 'paid' ? t('jsHome.refundPaid', { amount: rupees(r.amountPaise), ref: r.upiRef ?? '—' }) : t('jsh.refundComing', { amount: rupees(r.amountPaise) })}</Text>
          {r.status !== 'paid' ? <Text variant="muted">{t('jsh.refundBody')}</Text> : null}
          <View style={styles.track}>
            {rows.map((row, i) => (
              <View key={i} style={styles.trackRow} testID={`js-home-refund-step-${i + 1}${i <= at ? '-done' : ''}`}>
                <View style={[styles.trackDot, i <= at && styles.trackDotOn]}>{i < at || r.status === 'paid' ? <Icon name="check" size={14} color={colors.white} /> : <Text style={[styles.trackNum, i <= at && styles.trackNumOn]}>{i + 1}</Text>}</View>
                <View style={styles.flex}>
                  <Text variant={i <= at ? 'bodyStrong' : 'body'}>{row.label}</Text>
                  {row.hint ? <Text variant="muted">{row.hint}</Text> : null}
                </View>
              </View>
            ))}
          </View>
          {r.status === 'due' || r.status === 'with_finance' ? <Button label={t('jsh.refundAccount')} variant="secondary" onPress={() => router.push(routes.payout)} testID="js-home-payout" /> : null}
        </NowCard>
      );
    }
    if (g.status === 'placed') {
      const e = gotJob;
      const dir = e ? journeyDirections(e) : null;
      return (
        <NowCard tone="good" testID="js-home-got-job">
          <Text variant="h1">{t('jsh.gotJob')}</Text>
          {e ? <Text variant="muted">{[e.trade, e.businessName].filter(Boolean).join(' · ')}</Text> : null}
          {e && (e.joiningDate || e.selectedSalaryPaise) ? (
            <View style={styles.row}>
              {e.joiningDate ? (
                <View style={styles.factBox}>
                  <Text variant="tiny">{t('jsh.joining')}</Text>
                  <Text variant="bodyStrong">{formatDayIst(e.joiningDate)}</Text>
                </View>
              ) : null}
              {e.selectedSalaryPaise ? (
                <View style={styles.factBox}>
                  <Text variant="tiny">{t('jsh.salary')}</Text>
                  <Text variant="bodyStrong">{rupees(e.selectedSalaryPaise)}</Text>
                </View>
              ) : null}
            </View>
          ) : null}
          {dir ? <Button label={t('jsh.directionsWork')} icon={<Icon name="navigate" size={18} color={colors.white} />} onPress={() => void Linking.openURL(dir)} testID="js-home-work-directions" /> : null}
        </NowCard>
      );
    }
    if (finding) {
      const line = lookingForLine(details.data, t);
      const week = j ? j.entries.filter((e) => e.kind === 'shared' && now - new Date(e.at).getTime() < 7 * 86_400_000).length : 0;
      return (
        <NowCard testID="js-home-finding">
          <Text variant="h2">{t('jsh.findingTitle')}</Text>
          {line ? (
            <View style={styles.looking} testID="js-home-looking-for">
              <View style={styles.lookingHead}>
                <Text variant="label">{t('jsh.lookingFor')}</Text>
                <Link label={t('jsh.change')} onPress={() => router.push(routes.editDetails(profileId))} testID="js-home-looking-change" />
              </View>
              <Text variant="bodyStrong">{line}</Text>
            </View>
          ) : null}
          {week > 0 ? (
            <Text testID="js-home-shared-week">{tn('jsh.sharedWeek', week)}</Text>
          ) : null}
          <Text variant="muted">{t('jsh.findingNote')}</Text>
        </NowCard>
      );
    }
    return null;
  })();

  const recent = j?.entries.slice(0, 3) ?? [];
  const dotColor = (e: JourneyEntry) => (e.hit ? colors.orangeRaw : e.kind === 'joined' || e.result === 'selected' || e.kind === 'interview_booked' ? colors.green : e.kind === 'offer' ? colors.blue : '#8A97B3');
  const tips: { icon: IconName; color: string; bg: string; title: string; body: string; action?: { label: string; onPress: () => void } }[] = [
    { icon: 'clock', color: colors.cyan, bg: '#E3F7FC', title: t('jsh.tipEarly'), body: t('jsh.tipEarlyBody') },
    { icon: 'phone', color: colors.green, bg: '#E8F6EF', title: t('jsh.tipPhone'), body: t('jsh.tipPhoneBody') },
    {
      icon: 'phone',
      color: colors.blue,
      bg: '#E2EBFA',
      title: t('jsh.tipSave'),
      body: support.phone ? `${t('jsh.tipSaveBody')} ${support.phone}` : t('jsh.tipSaveBody'),
    },
    { icon: 'shield', color: colors.amber, bg: colors.amber100, title: t('jsh.tipPay'), body: t('jsh.tipPayBody', { amount }), action: { label: t('jsh.report'), onPress: () => setContact('fraud') } },
  ];

  return (
    <View testID="js-home">
      <View style={[styles.navy, now_ ? styles.navyOverlap : null]} testID="js-home-hero">
        {hero}
      </View>
      {now_ ? <View style={styles.nowWrap}>{now_}</View> : null}

      <View style={styles.sections}>
        {checkin !== 'hidden' && joined ? (
          <View style={styles.card} testID="js-home-checkin">
            <Text variant="h2">{t('jsh.checkinTitle')}</Text>
            {checkin === 'thanks' ? (
              <Text testID="js-home-checkin-thanks">{t('jsh.checkinThanks')}</Text>
            ) : (
              <View style={styles.row}>
                <Button
                  label={t('jsh.checkinGood')}
                  variant="success"
                  onPress={() => {
                    setCheckin('thanks');
                    void secureStorage.setItem(CHECKIN_KEY(joined.id), 'good');
                  }}
                  style={styles.flex}
                  testID="js-home-checkin-good"
                />
                <Button label={t('jsh.checkinProblem')} variant="secondary" onPress={() => setContact('other')} style={styles.flex} testID="js-home-checkin-problem" />
              </View>
            )}
          </View>
        ) : null}

        {showSteps ? (
          <View style={styles.card} testID="js-home-how">
            <Text variant="h2">{t('jsh.howTitle')}</Text>
            {(
              [
                ['jsh.how1', 'jsh.how1Body'],
                ['jsh.how2', 'jsh.how2Body'],
                ['jsh.how3', 'jsh.how3Body'],
              ] as const
            ).map(([h, b], i) => (
              <View key={h} style={styles.howRow}>
                <View style={styles.howNum}>
                  <Text style={styles.howNumText}>{i + 1}</Text>
                </View>
                <View style={styles.flex}>
                  <Text variant="bodyStrong">{t(h)}</Text>
                  <Text variant="muted">{t(b)}</Text>
                </View>
              </View>
            ))}
          </View>
        ) : null}

        {started ? (
          <Pressable accessibilityRole="button" onPress={() => setHitsOpen(true)} style={styles.card} testID="js-home-hits">
            <View style={styles.spread}>
              <Text variant="h2">
                {t('hits.card')} <Text style={styles.hitCount}>{t('hits.cardCount', { hits: g.hits, max: g.maxHits })}</Text>
              </Text>
              <Text style={styles.linkText}>{t('hits.details')}</Text>
            </View>
            <HitSlots hits={j?.hits ?? []} count={g.hits} max={g.maxHits} compact />
            <Text variant="muted">{t('hits.cardNote')}</Text>
          </Pressable>
        ) : null}

        {recent.length ? (
          <View style={styles.gap} testID="js-home-recent">
            <View style={styles.spread}>
              <Text variant="h2">{t('jsh.recent')}</Text>
              <Link label={t('jsh.seeAll')} onPress={() => router.replace(routes.jobs)} testID="js-home-see-all" />
            </View>
            <View>
              {recent.map((e, i) => (
                <View key={e.id} style={styles.timeRow}>
                  <View style={styles.timeRail}>
                    <View style={[styles.timeDot, { backgroundColor: dotColor(e) }]} />
                    {i < recent.length - 1 ? <View style={styles.timeLine} /> : null}
                  </View>
                  <View style={styles.timeBody}>
                    <Text variant="bodyStrong">{journeyTitle(e, t)}</Text>
                    <Text variant="muted">{`${formatDayIst(e.at)}, ${formatTimeIst(e.at)}`}</Text>
                  </View>
                </View>
              ))}
            </View>
          </View>
        ) : null}

        {registrationDone ? (
          <View style={styles.gap} testID="js-home-tips">
            <Text variant="h2">{t('jsh.goodToKnow')}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tips}>
              {tips.map((tip) => (
                <View key={tip.title} style={[styles.tip, { backgroundColor: tip.bg }]}>
                  <Icon name={tip.icon} size={32} color={tip.color} />
                  <Text style={styles.tipTitle}>{tip.title}</Text>
                  <Text variant="small">{tip.body}</Text>
                  {tip.action ? <Link label={tip.action.label} onPress={tip.action.onPress} testID="js-home-report" /> : null}
                </View>
              ))}
            </ScrollView>
          </View>
        ) : null}

        <TalkToLaboura code={code} />
      </View>

      <HitsSheet visible={hitsOpen} onClose={() => setHitsOpen(false)} hits={j?.hits ?? []} count={g.hits} max={g.maxHits} amountPaise={home.payment.amountPaise} code={code} />
      <OfferSheet visible={offerOpen} onClose={() => setOfferOpen(false)} profileId={profileId} entry={offerEntry} refundPaise={home.payment.amountPaise} />
      <ContactSheet visible={contact !== null} onClose={() => setContact(null)} code={code} topic={contact ?? undefined} />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  grow: { flex: 2 },
  gap: { gap: 12 },
  row: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  spread: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  navy: { backgroundColor: colors.navy, marginHorizontal: -16, marginTop: -16, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 24 },
  navyOverlap: { paddingBottom: 72 },
  heroRow: { flexDirection: 'row', alignItems: 'center', gap: 18 },
  heroBlock: { gap: 6, paddingVertical: 8 },
  heroTitle: { fontFamily: fonts.display700, fontSize: 20, lineHeight: 26, color: colors.white },
  heroSub: { fontFamily: fonts.body400, fontSize: 14, lineHeight: 20, color: '#BFD0F0' },
  ring: { width: 104, height: 104, alignItems: 'center', justifyContent: 'center' },
  ringText: { position: 'absolute', alignItems: 'center' },
  ringDay: { fontFamily: fonts.display800, fontSize: 26, color: colors.white, lineHeight: 30 },
  ringOf: { fontFamily: fonts.body400, fontSize: 11, color: '#BFD0F0' },
  stats: { flexDirection: 'row', gap: 10, marginTop: 20 },
  stat: { flex: 1, minHeight: 44, backgroundColor: '#0E3D8C', borderRadius: 14, paddingVertical: 10, paddingHorizontal: 12 },
  statValue: { fontFamily: fonts.display700, fontSize: 20, color: colors.white },
  statLabel: { fontFamily: fonts.body400, fontSize: 12, color: '#BFD0F0' },
  nowWrap: { marginTop: -48 },
  nowCard: { backgroundColor: colors.surface, borderRadius: radius.card, padding: 18, gap: 10, boxShadow: '0 10px 30px rgba(3,43,115,0.14)' },
  nowWarn: { borderWidth: 2, borderColor: colors.orangeRaw },
  nowGood: { borderWidth: 2, borderColor: colors.green },
  chip: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4 },
  chipText: { fontFamily: fonts.body600, fontSize: 13 },
  square: { width: 52, height: 52, borderRadius: 14, backgroundColor: colors.navy100, alignItems: 'center', justifyContent: 'center' },
  link: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  linkText: { fontFamily: fonts.body600, fontSize: 14, color: colors.blue },
  sections: { gap: 16, marginTop: 16 },
  card: { backgroundColor: colors.surface, borderRadius: 20, padding: 16, gap: 12, ...shadow.card },
  hitCount: { fontFamily: fonts.display700, fontSize: 17, color: colors.crit },
  looking: { backgroundColor: colors.neutral100, borderRadius: radius.md, padding: 12, gap: 2 },
  lookingHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  track: { gap: 10, marginTop: 4 },
  trackRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  trackDot: { width: 28, height: 28, borderRadius: 14, borderWidth: 2, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  trackDotOn: { backgroundColor: colors.green, borderColor: colors.green },
  trackNum: { fontFamily: fonts.body700, fontSize: 13, color: colors.soft },
  trackNumOn: { color: colors.white },
  factBox: { flex: 1, backgroundColor: colors.green100, borderRadius: radius.md, padding: 12 },
  startRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 4 },
  startNum: { width: 34, height: 34, borderRadius: 17, borderWidth: 2, borderStyle: 'dashed', borderColor: colors.green, alignItems: 'center', justifyContent: 'center' },
  startNumText: { fontFamily: fonts.body700, color: colors.green },
  howRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  howNum: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.blue100, alignItems: 'center', justifyContent: 'center' },
  howNumText: { fontFamily: fonts.display700, color: colors.blue },
  timeRow: { flexDirection: 'row', gap: 12 },
  timeRail: { alignItems: 'center', width: 12 },
  timeDot: { width: 12, height: 12, borderRadius: 6, marginTop: 5 },
  timeLine: { width: 2, flex: 1, backgroundColor: '#D5DEEE' },
  timeBody: { flex: 1, paddingBottom: 16 },
  tips: { gap: 12, paddingRight: 4 },
  tip: { width: 232, borderRadius: 18, padding: 16, gap: 8 },
  tipTitle: { fontFamily: fonts.display700, fontSize: 16, color: colors.ink },
});
