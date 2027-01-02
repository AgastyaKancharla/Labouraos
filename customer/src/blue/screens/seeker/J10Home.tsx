import { useEffect } from 'react';
import { Image, ScrollView, View } from 'react-native';
import type { JobSeekerHome } from '@/api/types';
import { useUnreadCount } from '@/push/unread';
import { useNow } from '@/lib/useNow';
import { all, box } from '../../css';
import { say } from '../../data/core';
import type { Application } from '../../data/useApplications';
import { jobFound, nextMeeting, seekerHome, useDetails, type JobFound, type Meeting, type SeekerHomeName } from '../../data/useSeeker';
import { nextFixed } from '../../data/useMeetings';
import { useOpenJobs } from '../../data/useOpenJobs';
import { beforeApply } from '../../data/useSeekerPay';
import { amount } from '../../data/words';
import { t } from '../../i18n';
import { day, leaf, time } from '../../i18n/format';
import { images } from '../../images';
import { replace, type Params, type ScreenName } from '../../nav';
import { C, G, S } from '../../theme';
import { Btn, ErrorBox, IconBtn, IdCard, Icon, Li, Loading, Row, Screen, Stack, Tap, TextBtn, Tile, Txt, useRoom, Card, type IconName } from '../../ui';
import { workLook } from '../../work';
import { useFormOptions, useMine } from './common';
import { SeekerJob, useSendHeld } from './parts';

interface Now {
  tag: 'My interview' | 'My money' | 'My application';
  title: string;
  sub: string;
  to: ScreenName;
  params?: Params;
  button?: string;
  icon?: IconName;
  at?: string | null;
}

/** The one "now" card: what is nearest for this person, never more than the server said. */
function nowOf(stage: SeekerHomeName, { home, meeting, job, applications, held }: { home: JobSeekerHome; meeting: Meeting | null; job: JobFound | null; applications: readonly Application[]; held: Application | null }): Now {
  const first = (states: readonly Application['state'][]) => applications.find((a) => states.includes(a.state));
  if (stage === 'J10d-HomeInterview' && meeting) {
    const title = meeting.inDays === 0 ? 'Interview today' : meeting.inDays === 1 ? 'Interview tomorrow' : 'Your interview';
    return { tag: 'My interview', title, sub: [time(meeting.startsAt), meeting.business].filter(Boolean).join(', '), to: 'J35-Interview', button: 'See the way', at: meeting.startsAt };
  }
  if (stage === 'J10e-HomeGotTheJob') return { tag: 'My interview', title: 'You got the job!', sub: job?.joiningDate ? t('Your first day is {day}.', { day: day(job.joiningDate) }) : job?.business ?? '', to: 'J39-Selected', button: 'See my job', at: job?.joiningDate };
  if (stage === 'J10c-HomePicked') {
    const a = first(['invited', 'offer', 'pick_time']);
    const pick = a?.state !== 'invited';
    return { tag: 'My interview', title: pick ? 'Pick your interview time' : 'A business wants you', sub: pick ? 'The business gave you times.' : 'Please answer.', to: a?.to?.name ?? 'J31-Applications', params: a?.to?.params, button: 'Answer now' };
  }
  if (held) return { tag: 'My application', title: 'Your application is not sent yet', sub: 'Finish the steps and it goes to the business.', to: beforeApply(home) ?? 'J30-ApplicationSent', params: { job: held.jobId }, button: 'Finish and send', icon: 'doc' };
  if (stage === 'J10h-HomeChecking') return { tag: 'My money', title: 'We are checking your payment', sub: 'We tell you here and on WhatsApp.', to: 'J22b-PaySlow', button: 'See my payment', icon: 'rupee' };
  if (stage === 'J10i-HomePaid') {
    const withTeam = home.idWaitingForTeamLead === true;
    return { tag: 'My money', title: 'Payment received', sub: withTeam ? 'Our team is checking your ID.' : 'One step left: check your ID.', to: home.steps.selfie !== 'done' ? 'J25-Selfie' : withTeam ? 'J28-IdChecking' : 'J26-IdCard', button: withTeam ? 'See my ID check' : 'Check my ID', icon: 'id' };
  }
  if (stage === 'J10b-HomeApplied') {
    const a = applications.find((x) => x.group === 'waiting');
    return { tag: 'My interview', title: 'Waiting for the business to accept', sub: 'We tell you here when they answer.', to: a?.to?.name ?? 'J31-Applications', params: a?.to?.params };
  }
  return { tag: 'My interview', title: 'No interview yet', sub: 'It shows here when they say yes.', to: 'J31-Applications' };
}

function NowCard({ now }: { now: Now }) {
  const at = now.at ? leaf(now.at) : null;
  return (
    <View style={[box('.now10'), now.button ? { borderWidth: 2, borderColor: C.royal, gap: 10 } : null]}>
      <Tap to={now.to} params={now.params} style={{ flexDirection: 'row', alignItems: 'center', gap: 13 }} testID="j10-now">
        {now.icon ? (
          <Tile n={now.icon} size={56} />
        ) : (
          <View style={box('.leaf10')}>
            <View style={{ width: '100%', height: 20, backgroundColor: at ? C.royal : '#C5D4EF', alignItems: 'center', justifyContent: 'center' }}>
              <Txt raw style={{ fontSize: 12, fontWeight: '700', lineHeight: 1.3, color: C.white }}>
                {at?.mon ?? ''}
              </Txt>
            </View>
            <Txt raw style={[all('.leaf10 b'), { color: at ? C.navy : '#9AAACB' }, at ? null : { marginTop: 5 }]}>
              {at?.date ?? '–'}
            </Txt>
            {at ? (
              <Txt raw style={{ fontSize: 12, fontWeight: '700', lineHeight: 1.2, color: C.soft }}>
                {at.week}
              </Txt>
            ) : null}
          </View>
        )}
        <View style={{ flex: 1 }}>
          <Txt style={{ fontSize: 12.5, fontWeight: '700', color: C.royal }}>{now.tag}</Txt>
          <Txt style={{ fontSize: 18, lineHeight: 1.22, fontWeight: '800', letterSpacing: -0.4 }}>{now.title}</Txt>
          <Txt style={{ fontSize: 14, lineHeight: 1.38, color: C.soft }}>{now.sub}</Txt>
        </View>
        <Icon n="chev" size={20} color={C.arrow} />
      </Tap>
      {now.button ? <Btn label={now.button} to={now.to} params={now.params} testID="j10-now-button" /> : null}
    </View>
  );
}

/** The money-back days: they start with the payment and the ID check; after a job, nothing more to pay. */
function MoneyBack({ home }: { home: JobSeekerHome }) {
  const { status, day: onDay, totalDays, endsOn } = home.guarantee;
  const due = home.refund?.status === 'due';
  const placed = status === 'placed';
  const running = status === 'running' && onDay !== null;
  const left = due ? 0 : running ? Math.max(0, totalDays - onDay + 1) : totalDays;
  const fee = amount(home.payment.amountPaise);
  if (placed)
    return (
      <Tap to="J50-Payments" style={[box('.now10'), { gap: 4 }]}>
        <Row gap={8}>
          <Txt style={{ flex: 1, fontSize: 17, fontWeight: '800' }}>Nothing more to pay.</Txt>
          <Icon n="chev" size={20} color={C.arrow} />
        </Row>
        <Txt style={{ fontSize: 14, color: C.soft }}>Your salary is all yours.</Txt>
      </Tap>
    );
  return (
    <View style={[box('.now10'), { gap: 9 }, due ? { borderWidth: 2, borderColor: C.royal } : null]}>
      <Tap to={due ? 'J40-MoneyBack' : running ? 'J31-Applications' : 'H07-Terms'} style={{ gap: 9 }} testID="j10-money-back">
        <Row gap={8}>
          <View style={[box('.num10'), { flex: 1 }]}>
            <Txt raw style={all('.num10 b')}>
              {left}
            </Txt>
            <Txt style={all('.num10 span')}>{running || due ? 'days left' : 'days money back'}</Txt>
          </View>
          {running && endsOn ? (
            <Txt raw v="small">
              {day(endsOn)}
            </Txt>
          ) : null}
          <Icon n="chev" size={20} color={C.arrow} />
        </Row>
        <View aria-hidden style={{ flexDirection: 'row', gap: 3 }}>
          {Array.from({ length: totalDays }, (_, i) => (
            <View key={i} style={{ flex: 1, height: 16, borderRadius: 3, backgroundColor: '#DCE6F8', backgroundImage: running && i >= totalDays - left ? 'linear-gradient(180deg, #4C8BF8, #0B4FD8)' : 'none' }} />
          ))}
        </View>
        <Txt style={{ fontSize: 14, lineHeight: 1.38, color: C.soft }}>
          {due ? t('You can take {fee} back or keep looking.', { fee }) : running ? t('No suitable offer? {fee} comes back.', { fee }) : t('Starts after you pay {fee} and your ID is checked. No suitable offer? {fee} comes back.', { fee })}
        </Txt>
      </Tap>
      {due ? <Btn label={t('Take {fee} back', { fee })} raw to="J40-MoneyBack" /> : null}
    </View>
  );
}

const SHORTCUTS: readonly [RegExp, ScreenName][] = [
  [/driver/i, 'J14-Driver'], [/housekeep/i, 'J14-Housekeeping'], [/secur/i, 'J14-Security'], [/cook/i, 'J14-Cook'], [/helper/i, 'J14-Helper'], [/deliver/i, 'J14-Delivery'], [/sales/i, 'J14-Sales'],
];
export const workPage = (trade: string): { to: ScreenName; params?: Params } => {
  const found = SHORTCUTS.find(([re, name]) => re.test(trade) && name.toLowerCase().endsWith(trade.toLowerCase()));
  return found ? { to: found[1] } : { to: 'J14-Jobs', params: { work: trade } };
};

function OtherWork({ works }: { works: { trade: string; jobs: number | null }[] }) {
  const tile = { width: 110, borderRadius: 18, overflow: 'hidden' as const, backgroundColor: C.white, borderWidth: 1, borderColor: C.line, boxShadow: S.line };
  return (
    <Stack gap={12}>
      <Txt v="h2" style={{ fontSize: 21 }}>
        Other work
      </Txt>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingBottom: 4 }}>
        {works.map(({ trade, jobs }) => {
          const photo = workLook(trade).photo;
          return (
            <Tap key={trade} {...workPage(trade)} style={tile} testID={`work-${trade}`}>
              {photo ? <Image source={images.work[photo]} style={{ width: '100%', height: 92 }} resizeMode="cover" accessibilityIgnoresInvertColors /> : <View style={{ height: 92, alignItems: 'center', justifyContent: 'center', backgroundColor: C.sky }}><Icon n={workLook(trade).icon} size={32} color={C.royal} /></View>}
              <View style={{ paddingVertical: 8, alignItems: 'center' }}>
                <Txt center lines={2} style={{ fontSize: 13.5, fontWeight: '800' }}>
                  {trade}
                </Txt>
                {jobs ? <Txt v="small">{jobs === 1 ? '1 job' : t('{n} jobs', { n: jobs })}</Txt> : null}
              </View>
            </Tap>
          );
        })}
        <Tap to="J12-AllWork" style={[tile, { minHeight: 140, alignItems: 'center', justifyContent: 'center', gap: 8 }]}>
          <Icon n="grid" size={30} color={C.royal} />
          <Txt center style={{ fontSize: 13.5, fontWeight: '800' }}>
            All work
          </Txt>
        </Tap>
      </ScrollView>
    </Stack>
  );
}

const TILES: readonly [IconName, string, ScreenName][] = [
  ['doc', 'My Applications', 'J31-Applications'],
  ['rupee', 'My money', 'J50-Payments'],
  ['id', 'My Documents', 'J47-Documents'],
  ['chat', 'Help', 'H01-Help'],
];

/** J10 to J10i: Home of a job seeker. Which one shows is read from the server, never from the address. */
export default function J10Home() {
  const room = useRoom();
  const unread = useUnreadCount();
  const now = useNow(60_000);
  const { profileId, home, apps, profileError, retryProfile } = useMine();
  const details = useDetails(profileId);
  const open = useOpenJobs(profileId);
  const options = useFormOptions();
  const data = home.data;
  useSendHeld(apps, data);

  const first = data?.guarantee.status === 'deactivated' ? 'X05-OnHold' : data?.legal?.needsReconsent ? 'X06-NewTerms' : null;
  useEffect(() => {
    if (first) replace(first);
  }, [first]);

  const meeting = nextMeeting(data, nextFixed(apps.meetings.matches, now), now);
  const job = jobFound(apps.journey.data);
  const held = apps.all.find((a) => a.state === 'held') ?? null;
  const stage: SeekerHomeName = data ? seekerHome({ home: data, meeting, job, applications: apps.all }) : 'J10-Home';
  const values = details.data?.values ?? {};
  const trade = (values.trades as unknown as { trade: string; years: number }[] | null | undefined)?.[0];
  const years = trade?.years ?? null;
  const got = stage === 'J10e-HomeGotTheJob';
  const sent = apps.all.filter((a) => a.group !== 'done').length;
  const failed = profileError ? null : home.error;
  const mine = new Set(((values.trades as unknown as { trade: string }[] | null | undefined) ?? []).map((x) => x.trade));
  const others: { trade: string; jobs: number | null }[] = (open.available && open.works.length ? open.works.map((w) => ({ trade: w.trade, jobs: w.jobs })) : [...new Set(apps.jobs.otherOpenings.map((j) => j.trade))].map((x) => ({ trade: x, jobs: null }))).filter((w) => !mine.has(w.trade)).slice(0, 8);
  const reward = options.data?.referral?.rewardPaise ?? null;

  return (
    <Screen tabs={['js', 'home']} testID={stage}>
      <View style={[box('.top10'), { paddingTop: room.top - 2, paddingBottom: 50, backgroundImage: G.home }]}>
        <View style={[box('.hi10'), { marginBottom: 6 }]}>
          <Txt v="h1" lines={1} accessibilityRole="header" style={{ flex: 1, fontSize: 23, letterSpacing: -0.5, color: C.white }}>
            {data ? t('Hello, {name}', { name: data.firstName }) : ' '}
          </Txt>
          <IconBtn n="bell" size={23} glass dot={unread > 0} label={unread > 0 ? 'Notifications, new' : 'Notifications'} to="J48-Notifications" testID="j10-bell" />
        </View>
        <View style={{ marginHorizontal: 14, minHeight: 204 }}>
          {data ? (
            <IdCard
              to="J45-Profile"
              name={typeof values.name === 'string' && values.name ? values.name : data.firstName}
              work={trade?.trade ?? ''}
              chip={years === null ? null : years === 1 ? '1 year' : t('{n} years', { n: years })}
              area={typeof values.locality === 'string' ? values.locality : null}
              code={data.code}
              verified={data.steps.idCheck === 'done'}
              photoUri={data.photoUrl}
              shape={workLook(trade?.trade).shape}
            />
          ) : null}
        </View>
      </View>
      <View style={[box('.sheet10'), { flexGrow: 1 }]}>
        {profileError && !data ? <ErrorBox error={profileError} onRetry={retryProfile} /> : failed ? <ErrorBox words={say(failed)} onRetry={home.retry} /> : null}
        {data ? (
          <>
            <NowCard now={nowOf(stage, { home: data, meeting, job, applications: apps.all, held })} />
            <MoneyBack home={data} />
          </>
        ) : failed || profileError ? null : (
          <View style={box('.now10')}>
            <Loading rows={3} />
          </View>
        )}
        {!got && apps.jobs.jobs.length ? (
          <Stack gap={10}>
            <Row between style={{ marginTop: 4 }}>
              <Txt v="h2" style={{ fontSize: 20 }}>
                Jobs for you
              </Txt>
              <TextBtn label="See all" to="J14-Jobs" />
            </Row>
            {apps.jobs.jobs.slice(0, 4).map((j) => (
              <SeekerJob key={j.id} job={j} apps={apps} />
            ))}
          </Stack>
        ) : !got && apps.jobs.waiting ? (
          <Card kind="tint" to={apps.jobs.waiting.to} gap={4}>
            <Txt v="b">{say(apps.jobs.waiting.title)}</Txt>
            <Txt v="small">{say(apps.jobs.waiting.body)}</Txt>
          </Card>
        ) : !got && data && !apps.jobs.available ? (
          <Card kind="tint">
            <Txt v="b">Jobs open here soon</Txt>
          </Card>
        ) : null}
        <View style={{ flexDirection: 'row', backgroundColor: C.white, borderRadius: 22, borderWidth: 1, borderColor: C.line, paddingVertical: 14, boxShadow: S.line }}>
          {TILES.map(([icon, label, to]) => (
            <Tap key={to} to={to} style={{ flex: 1, alignItems: 'center', gap: 8, paddingHorizontal: 2 }}>
              <View>
                <Tile n={icon} size={52} />
                {to === 'J31-Applications' && sent > 0 ? (
                  <View style={{ position: 'absolute', right: -6, top: -6, minWidth: 22, height: 22, borderRadius: 11, backgroundColor: C.royal, alignItems: 'center', justifyContent: 'center' }}>
                    <Txt raw style={{ fontSize: 12, fontWeight: '800', color: C.white }}>
                      {sent}
                    </Txt>
                  </View>
                ) : null}
              </View>
              <Txt center style={{ fontSize: 13, fontWeight: '700', lineHeight: 1.25 }}>
                {label}
              </Txt>
            </Tap>
          ))}
        </View>
        {got || !others.length ? null : <OtherWork works={others} />}
        <Card kind="set">
          <Li icon="gift" title="Refer and earn" sub={reward ? t('{fee} for each friend', { fee: amount(reward) }) : undefined} to="R01-HowYouEarn" />
          <Li icon="shield" tone="good" title="Never pay anyone outside this app." last />
        </Card>
      </View>
    </Screen>
  );
}
