/** B22: the money is found. */
import { View } from 'react-native';
import { firstName, stateOf, useMeetings } from '../../data/useMeetings';
import { amount } from '../../data/words';
import { t } from '../../i18n';
import { C, G } from '../../theme';
import { Body, Btn, Foot, Icon, Screen, Stack, TextBtn, Txt, useRoom } from '../../ui';
import { Who, useBizMe, useParam } from './parts';

export default function B22PaymentDone() {
  const room = useRoom();
  const me = useBizMe();
  const vacancy = useParam('vacancy');
  const ref = useParam('ref');
  const meetings = useMeetings(me.profileId);
  const match = vacancy && ref ? meetings.find({ vacancyId: vacancy, ref }) : null;
  const person = match ? firstName(match) : '';
  const needs = match ? stateOf(match) === 'needs_times' : false;
  const paid = match?.meeting?.position?.paid ? match.meeting.position.totalPaise : null;
  return (
    <Screen
      foot={
        <Foot>
          {needs ? <Btn label="Pick interview times" to="B23-InterviewTime" params={{ vacancy, ref }} testID="b22-next" /> : <Btn label="See interviews" to="B24-Interviews" testID="b22-next" />}
          <TextBtn label="See invoice" to="B36-Payments" />
        </Foot>
      }
    >
      <View style={{ paddingTop: room.top + 40, paddingBottom: 30, paddingHorizontal: 24, alignItems: 'center', gap: 12, backgroundImage: G.blue, borderBottomLeftRadius: 32, borderBottomRightRadius: 32 }}>
        <View style={{ width: 88, height: 88, borderRadius: 44, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' }}>
          <Icon n="check" size={48} color={C.good} />
        </View>
        <Txt v="h1" center style={{ color: C.white, fontSize: 28 }}>
          Payment received
        </Txt>
        {paid ? (
          <Txt raw center style={{ color: C.onBlue, fontSize: 18, fontWeight: '700' }}>
            {amount(paid)}
          </Txt>
        ) : null}
      </View>
      <Body gap={14}>
        {match ? <Who name={match.person?.fullName || person} sub={match.job.trade ? t(match.job.trade) : ''} clear={match.person?.photoUrl} /> : null}
        <Stack gap={6}>
          <Txt v="h3">{needs ? 'Now pick your interview times.' : 'Your times are sent. We tell you when there is an answer.'}</Txt>
        </Stack>
      </Body>
    </Screen>
  );
}
