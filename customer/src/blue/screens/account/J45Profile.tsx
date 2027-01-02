import { useState } from 'react';
import { View } from 'react-native';
import { useUnreadCount } from '@/push/unread';
import { LiveCapture } from '@/verify/LiveCapture';
import { say } from '../../data/core';
import { useApplications } from '../../data/useApplications';
import { useMe } from '../../data/useMe';
import { usePayments } from '../../data/usePayments';
import { usePhoto } from '../../data/usePhoto';
import { useSeeker } from '../../data/useSeeker';
import { shiftWords, yearsWords } from '../../data/words';
import { box } from '../../css';
import { t } from '../../i18n';
import { money } from '../../i18n/format';
import { C, G } from '../../theme';
import { Avatar, Btn, Card, ErrorBox, FactGrid, Gold, Grid, Icon, Li, NotYetVerified, Row, Screen, Sheet, Tap, TextBtn, Tile, Txt, toast } from '../../ui';
import { BlueTag, cardSet, Loaded, MenuTile, ProfileHead, Stats, useRewardPaise, type Stat } from './parts';

/** J45: the job seeker's own page. */
export default function J45Profile() {
  const me = useMe('job_seeker');
  const id = me.profileId;
  const seeker = useSeeker(id);
  const home = seeker.home.data;
  const f = seeker.facts;
  const apps = useApplications(id, { home });
  const payments = usePayments(id);
  const photo = usePhoto(id);
  const unread = useUnreadCount();
  const reward = useRewardPaise();
  const [see, setSee] = useState(false);
  const [camera, setCamera] = useState(false);
  const name = f.name ?? home?.firstName ?? me.profile?.displayName ?? '';
  const work = f.works[0]?.name;
  const line = [work ? t('{work} work', { work: t(work) }) : null, f.area ? t(f.area) : null].filter(Boolean).join(', ');
  const verified = home ? home.payment.status === 'paid' && home.steps.idCheck === 'done' : false;
  const sent = (apps.data ?? []).filter((a) => a.state !== 'held');
  const answer = sent.filter((a) => a.group === 'now').length;
  const g = home?.guarantee;
  const left = g?.status === 'running' && g.day !== null ? Math.max(0, g.totalDays - g.day + 1) : null;
  const paid = payments.data?.paid.reduce((sum, p) => sum + p.amountPaise, 0) ?? 0;
  const stats: Stat[] = [
    { value: apps.data ? String(sent.length) : '–', label: 'Applied', to: 'J31-Applications' },
    { value: seeker.journey.data ? String(seeker.journey.data.counts.interviews) : '–', label: seeker.journey.data?.counts.interviews === 1 ? 'Interview' : 'Interviews', to: 'J31-Applications' },
    ...(left === null ? [] : [{ value: String(left), label: 'Days left', to: 'J50-Payments' as const }]),
  ];
  const facts = [
    ...f.works.map((w) => ({ n: 'bag' as const, text: [t(w.name), yearsWords(w.years)].filter(Boolean).join(', '), raw: true })),
    ...(f.payMinPaise ? [{ n: 'rupee' as const, text: t('{amount} or more', { amount: money(f.payMinPaise) }), raw: true }] : []),
    ...(f.travelKm ? [{ n: 'pin' as const, text: t('Within {n} km', { n: f.travelKm }), raw: true }] : []),
    ...(shiftWords(f.shift) ? [{ n: 'sun' as const, text: shiftWords(f.shift)!, raw: true }] : []),
    ...(f.languages.length ? [{ n: 'chat' as const, text: f.languages.map((l) => t(l)).join(', '), raw: true }] : []),
  ];
  return (
    <Screen tabs={['js', 'profile']}>
      <ProfileHead name={name} line={line} photo={photo.data?.url ?? home?.photoUrl} back="J10-Home" edit="J46-EditProfile" onPhoto={photo.data ? () => setCamera(true) : undefined}>
        {home ? verified ? <Gold /> : <NotYetVerified /> : null}
        {home?.code ? <BlueTag text={`ID ${home.code}`} /> : null}
      </ProfileHead>
      <View style={{ gap: 14, marginTop: -42, paddingHorizontal: 18, paddingBottom: 18 }}>
        <Loaded of={[me, seeker.home, seeker.details]}>
          <Stats stats={stats} />
          <Card to="J46-EditProfile" gap={10} label="My work" testID="j45-work">
            <Row between>
              <Txt v="b">My work</Txt>
              <Row gap={5}>
                <Icon n="edit" size={16} color={C.royal} />
                <Txt style={{ color: C.royal, fontSize: 14.5, fontWeight: '700' }}>Change</Txt>
              </Row>
            </Row>
            <FactGrid facts={facts} big />
          </Card>
          <Card row onPress={() => setSee(true)} gap={14} style={{ paddingHorizontal: 16, backgroundImage: 'linear-gradient(120deg, #EAF2FF, #FFFFFF)', borderColor: C.sky2 }} testID="j45-see">
            <Tile n="eye" tone="navy" />
            <View style={{ flex: 1 }}>
              <Txt v="b">How a business sees me</Txt>
              <Txt v="small">Look at my page with their eyes</Txt>
            </View>
            <Icon n="chev" size={18} color={C.arrow} />
          </Card>
          <Grid cols={2}>
            <MenuTile icon="doc" title="My Applications" sub={answer === 1 ? t('1 needs your answer') : answer ? t('{n} need your answer', { n: answer }) : t('{n} sent', { n: sent.length })} raw to="J31-Applications" testID="j45-apps" />
            <MenuTile icon="id" tone="good" title="My Documents" sub={home?.steps.idCheck === 'done' ? 'ID checked' : 'ID not checked yet'} to="J47-Documents" testID="j45-docs" />
            <MenuTile icon="rupee" tone="navy" title="Payments" sub={payments.data ? (paid ? t('{amount} paid', { amount: money(paid) }) : t('Nothing paid yet')) : ' '} raw to="J50-Payments" testID="j45-pay" />
            <MenuTile icon="bell" tone="warn" title="Notifications" sub={unread ? t('{n} new', { n: unread }) : t('No new ones')} raw to="J48-Notifications" testID="j45-alerts" />
          </Grid>
          <Card kind="set" style={cardSet}>
            <Li icon="gear" title="Settings" sub="Language, alerts, number" to="J49-Settings" testID="j45-settings" />
            <Li icon="help" title="Help & Support" sub="Message us any time" to="H01-Help" testID="j45-help" />
            <Li icon="info" title="About Laboura" to="H09-About" last testID="j45-about" />
          </Card>
          <Tap to="R01-HowYouEarn" testID="j45-refer" style={[box('.card'), box('.card.deep'), { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 92, backgroundImage: G.cardb }]}>
            <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: 'rgba(255,255,255,.16)', alignItems: 'center', justifyContent: 'center' }}>
              <Icon n="gift" size={27} color={C.white} />
            </View>
            <View style={{ flex: 1 }}>
              <Txt style={{ fontSize: 17, fontWeight: '800', color: C.white }}>{reward ? t('Refer a friend, earn {amount}', { amount: money(reward) }) : 'Refer a friend'}</Txt>
              <Txt style={{ fontSize: 13.5, color: C.onBlue2 }}>When your friend joins a job</Txt>
            </View>
            <Icon n="chev" size={20} color={C.white} />
          </Tap>
        </Loaded>
        <TextBtn label="Logout" icon="logout" tone="red" to="H10-Logout" testID="j45-logout" />
      </View>
      <Sheet open={see} onClose={() => setSee(false)} title="How a business sees me" foot={<Btn label="Close" kind="ghost" onPress={() => setSee(false)} />}>
        <Row gap={14}>
          <Avatar name={(home?.firstName ?? name) || '?'} uri={photo.data?.blurred} hidden size={72} />
          <View style={{ flex: 1 }}>
            <Txt v="h3" raw>
              {home?.firstName ?? ''}
            </Txt>
            <Txt v="small" raw>
              {line}
            </Txt>
          </View>
        </Row>
        <FactGrid facts={facts} big />
        <Txt v="sub">They do not see your phone number or your ID. Your full name and photo show only after they pay.</Txt>
      </Sheet>
      <Sheet open={camera} onClose={() => setCamera(false)} title="Change photo">
        {camera ? (
          <LiveCapture
            kind="selfie"
            tips={t('Look at the camera, in good light.')}
            takeLabel={t('Take photo')}
            savingLabel={t('Saving')}
            testID="j45-photo"
            onCapture={async (shot) => {
              const done = await photo.save.run(shot);
              if (!done.ok) return 'retry';
              setCamera(false);
              toast('Saved');
              return 'done';
            }}
          />
        ) : null}
        {photo.save.error ? <ErrorBox words={say(photo.save.error)} /> : null}
      </Sheet>
    </Screen>
  );
}
