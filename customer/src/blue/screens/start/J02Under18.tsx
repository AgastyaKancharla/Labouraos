import { View } from 'react-native';
import { replace, reset } from '../../nav';
import { useSession } from '../../state/session';
import { useSignUpDraft } from '../../state/drafts';
import { C } from '../../theme';
import { Body, Btn, Foot, Note, Screen, TextBtn, Txt, useRoom } from '../../ui';

/** J02: kind words, and nothing is kept. */
export default function J02Under18() {
  const { clear } = useSignUpDraft('job_seeker');
  const { signOut } = useSession();
  const room = useRoom();
  return (
    <Screen
      dark
      foot={
        <Foot>
          <Btn label="Fix my date of birth" onPress={() => replace('J01-AboutYou')} testID="j02-fix" />
          <TextBtn
            label="Close"
            testID="j02-close"
            onPress={async () => {
              await clear();
              await signOut();
              reset('S04-Mobile');
            }}
          />
        </Foot>
      }
    >
      <Body center gap={22} style={{ justifyContent: 'center', paddingTop: room.top }}>
        <View style={{ width: 184, height: 184, borderRadius: 92, backgroundColor: C.sky, alignItems: 'center', justifyContent: 'center' }}>
          <View style={{ width: 128, height: 128, borderRadius: 64, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center', boxShadow: '0px 14px 28px -16px rgba(7,27,77,.5)' }}>
            <Txt raw exact style={{ fontSize: 48, lineHeight: 1.3, fontWeight: '800', color: C.deep }}>
              18+
            </Txt>
          </View>
        </View>
        <Txt v="h1" center accessibilityRole="header">
          Sorry, 18 or older only
        </Txt>
        <Txt v="sub" center style={{ fontSize: 17 }}>
          Thank you for your interest. Please come back when you are 18. We will be happy to help you.
        </Txt>
        <Note tone="good" icon="shield" style={{ alignSelf: 'stretch' }}>
          {'<b>Nothing was saved.</b> We did not keep your name or date of birth.'}
        </Note>
      </Body>
    </Screen>
  );
}
