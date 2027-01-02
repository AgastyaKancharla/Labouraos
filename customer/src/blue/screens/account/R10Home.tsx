import { View } from 'react-native';
import { useUnreadCount } from '@/push/unread';
import { useMe } from '../../data/useMe';
import { personStage, useReferral } from '../../data/useReferral';
import { say } from '../../data/core';
import { t } from '../../i18n';
import { day } from '../../i18n/format';
import { C, G } from '../../theme';
import { Avatar, Body, Btn, Card, IconBtn, Li, Note, Photo, Row, Screen, Stack, Tag, Tap, TextBtn, Txt, useRoom } from '../../ui';
import { Loaded } from './parts';
import { amountOf, Initial } from './partner';

/** R10: what was earned, what is coming, and the people on the way. */
export default function R10Home() {
  const room = useRoom();
  const me = useMe('referral_partner');
  const ref = useReferral(me.profileId);
  const unread = useUnreadCount();
  const home = ref.home.data;
  const people = ref.people.data ?? [];
  const going = people.filter((p) => p.stage !== 'joined' && p.stage !== 'not_joined').slice(0, 3);
  const joined = people.filter((p) => p.stage === 'joined').length;
  const name = home?.name ?? me.profile?.displayName ?? '';
  return (
    <Screen tabs={['ref', 'home']}>
      <Row between style={{ paddingTop: room.top + 8, paddingBottom: 20, paddingLeft: 20, paddingRight: 12, borderBottomLeftRadius: 28, borderBottomRightRadius: 28, backgroundImage: G.blue }}>
        <Stack gap={4} style={{ flex: 1 }}>
          <Txt v="h1" raw accessibilityRole="header" style={{ color: C.white }}>
            {name ? t('Hello, {name}', { name: name.split(' ')[0] ?? name }) : ' '}
          </Txt>
          <Txt v="small" style={{ color: C.onBlue }}>
            {home?.code ?? ' '}
          </Txt>
        </Stack>
        <IconBtn n="bell" size={24} color={C.white} label={unread > 0 ? 'Notifications, new' : 'Notifications'} dot={unread > 0} to="R18-Notifications" testID="r10-bell" />
        <Tap to="R17-Profile" label="My profile" testID="r10-me">
          <Avatar name={name || '?'} size={44} />
        </Tap>
      </Row>
      <Body>
        <Loaded of={[me, ref.home]}>
          {ref.paused ? <Note tone="warn">Your partner account is paused. New people are not taken now. Money you already earned is still paid.</Note> : null}
          {ref.checksLeft ? (
            <Card kind="hot" testID="r10-checks">
              <Txt v="b">{t('Finish {n} short checks to get your money.', { n: ref.checksLeft })}</Txt>
              <Btn label="Do the checks" to="R16-PayoutAccount" testID="r10-do-checks" />
            </Card>
          ) : null}
          <Card kind="deep" gap={12} style={{ padding: 20 }}>
            <Row between style={{ alignItems: 'flex-end' }}>
              <View>
                <Txt style={{ fontWeight: '700', color: C.onBlue }}>You earned</Txt>
                <Txt raw exact style={{ fontSize: 46, fontWeight: '800', lineHeight: 1.15, color: C.white }}>
                  {amountOf(home?.money.paidPaise ?? null)}
                </Txt>
              </View>
              <View style={{ backgroundColor: 'rgba(255,255,255,.16)', borderRadius: 14, paddingHorizontal: 14, paddingVertical: 8 }}>
                <Txt v="small" style={{ color: C.onBlue }}>
                  Coming
                </Txt>
                <Txt raw style={{ fontSize: 22, fontWeight: '800', color: C.white }}>
                  {amountOf(ref.comingPaise)}
                </Txt>
              </View>
            </Row>
            {ref.people.data ? (
              <Txt v="small" style={{ color: C.onBlue }}>
                {joined === 1 ? '1 person joined a job.' : t('{n} people joined a job.', { n: joined })}
              </Txt>
            ) : null}
          </Card>
          <Card kind="tint" row gap={12}>
            <View style={{ flex: 1, gap: 10, alignItems: 'flex-start' }}>
              <Txt v="h2">Know someone who needs work?</Txt>
              <Btn sm label="Refer someone" to="R11-Refer" testID="r10-refer" />
            </View>
            <Photo name="waiter" width={104} height={128} />
          </Card>
          <Row between>
            <Txt v="h2">In progress</Txt>
            <TextBtn label="See all" to="R14-People" testID="r10-all" />
          </Row>
          <Loaded of={[ref.people]} rows={2}>
            {going.length ? (
              <View>
                {going.map((p, i) => (
                  <Li key={p.id} left={<Initial name={p.firstName} />} title={p.firstName} raw sub={p.referredAt ? day(p.referredAt) : undefined} right={<Tag tone={p.stage === 'interview' ? 'good' : 'sky'}>{say(personStage(p.stage))}</Tag>} last={i === going.length - 1} />
                ))}
              </View>
            ) : (
              <Txt v="sub">Nobody is on the way now. Share your link.</Txt>
            )}
          </Loaded>
        </Loaded>
      </Body>
    </Screen>
  );
}
