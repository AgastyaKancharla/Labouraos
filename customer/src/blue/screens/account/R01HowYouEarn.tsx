import { View } from 'react-native';
import { t } from '../../i18n';
import { money } from '../../i18n/format';
import { back } from '../../nav';
import { useRole } from '../../state/session';
import { C, G } from '../../theme';
import { Body, Btn, Foot, Icon, IconBtn, Note, Screen, Timeline, Txt, useRoom } from '../../ui';
import { useRewardPaise } from './parts';

/** R01: what a partner earns and how. The amount is the server's. */
export default function R01HowYouEarn() {
  const room = useRoom();
  const reward = useRewardPaise();
  const { all } = useRole();
  const already = all.some((p) => p.kind === 'referral_partner');
  const amount = reward ? money(reward) : null;
  return (
    <Screen
      fit
      foot={
        <Foot>
          <Btn label={already ? 'Go to Home' : 'Start'} to={already ? 'R10-Home' : 'R02-AboutYou'} testID="r01-start" />
        </Foot>
      }
    >
      <View style={{ alignItems: 'center', gap: 4, paddingTop: room.top, paddingBottom: 24, paddingHorizontal: 20, borderBottomLeftRadius: 28, borderBottomRightRadius: 28, backgroundImage: G.blue }}>
        <View style={{ alignSelf: 'flex-start', marginLeft: -12 }}>
          <IconBtn n="back" size={24} color={C.white} label="Back" onPress={() => back('S08-WhoAreYou')} testID="back" />
        </View>
        <View style={{ width: 76, height: 76, borderRadius: 38, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' }}>
          <Icon n="gift" size={38} color={C.royal} />
        </View>
        <Txt style={{ fontWeight: '700', color: C.onBlue, marginTop: 10 }}>Refer and earn</Txt>
        {amount ? (
          <Txt raw exact style={{ fontSize: 60, fontWeight: '800', lineHeight: 1.15, color: C.white }}>
            {amount}
          </Txt>
        ) : null}
        <Txt v="h3" center style={{ color: C.white, fontSize: 18 }}>
          when a person you send joins a job
        </Txt>
      </View>
      <Body gap={14}>
        <Txt v="h2">3 easy steps</Txt>
        <Timeline
          steps={[
            { title: 'Share your link', sub: 'Or send us their number, if they agree.', state: 'done' },
            { title: 'They join a job', sub: 'You can see how far they are.', state: 'done' },
            { title: amount ? t('You get {amount}', { amount }) : 'You get your reward', sub: 'Sent to your UPI.', state: 'done' },
          ]}
        />
        <Note tone="warn" icon="info">
          {'<b>Not when they only sign up.</b> The person must join a job.'}
        </Note>
      </Body>
    </Screen>
  );
}
