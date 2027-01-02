import { View } from 'react-native';
import type { ReferralTrack } from '@/api/v3b';
import { say } from '../../data/core';
import { useMe } from '../../data/useMe';
import { personStage, useReferral } from '../../data/useReferral';
import { t } from '../../i18n';
import { day, money } from '../../i18n/format';
import { C } from '../../theme';
import { Body, Btn, Card, Empty, Row, Screen, Tag, Top, Txt } from '../../ui';
import { Loaded } from './parts';
import { Initial } from './partner';

const STEP: Record<ReferralTrack['stage'], number> = { lead_sent: 0, registered: 1, paid: 2, interview: 3, joined: 4, not_joined: 0 };

function Person({ p }: { p: ReferralTrack }) {
  const e = p.earning;
  const line = e ? t(e.status === 'paid' ? '{amount} paid' : '{amount} coming', { amount: money(e.amountPaise) }) : p.referredAt ? day(p.referredAt) : '';
  const step = STEP[p.stage];
  return (
    <Card style={{ padding: 14 }} gap={10}>
      <Row gap={12}>
        <Initial name={p.firstName} />
        <View style={{ flex: 1 }}>
          <Txt v="h3" raw>
            {p.firstName}
          </Txt>
          <Txt v="small" raw>
            {line}
          </Txt>
        </View>
        <Tag tone={p.stage === 'joined' ? 'good' : p.stage === 'not_joined' ? 'warn' : 'sky'}>{say(personStage(p.stage))}</Tag>
      </Row>
      <View accessible accessibilityRole="image" accessibilityLabel={t('Step {n} of {max}', { n: step, max: 4 })} style={{ flexDirection: 'row', gap: 6 }}>
        {[1, 2, 3, 4].map((i) => (
          <View key={i} style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: i <= step ? C.royal : '#DCE5F5' }} />
        ))}
      </View>
    </Card>
  );
}

/** R14: first names and how far each person is. */
export default function R14People() {
  const me = useMe('referral_partner');
  const ref = useReferral(me.profileId);
  return (
    <Screen top={<Top title="My People" back={null} />} tabs={['ref', 'people']}>
      <Body gap={12}>
        <Txt v="small">The steps: Signed up, Applied, Interview, Joined.</Txt>
        <Loaded of={[me, ref.people]}>
          {ref.people.data?.length ? (
            ref.people.data.map((p) => <Person key={p.id} p={p} />)
          ) : (
            <Empty shape="paper" title="Nobody yet" sub="People who use your link show here." action={<Btn label="Refer someone" to="R11-Refer" testID="r14-refer" />} />
          )}
        </Loaded>
      </Body>
    </Screen>
  );
}
