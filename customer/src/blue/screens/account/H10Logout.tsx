import { View } from 'react-native';
import { useAct } from '../../data/core';
import { HOME, useSession } from '../../state/session';
import { back, reset } from '../../nav';
import { G } from '../../theme';
import { Btn, Screen, Sheet, Skyline, Tile, Txt } from '../../ui';
import { useWho } from './parts';

/** H10: "Log out?" as a sheet over the page it came from. */
export default function H10Logout() {
  const { signOut } = useSession();
  const { role } = useWho();
  const out = useAct(async () => {
    await signOut();
    reset('S04-Mobile');
  });
  const stay = () => back(role ? HOME[role] : undefined);
  return (
    <Screen>
      <View style={{ height: 300, backgroundImage: G.blue }}>
        <Skyline />
      </View>
      <Sheet open onClose={stay}>
        <Tile n="logout" shape="big" size={76} />
        <Txt v="h1" center>
          Log out?
        </Txt>
        <Txt v="sub" center>
          Your profile stays safe. Log in again with your mobile number.
        </Txt>
        <Btn label="Log out" busy={out.pending} onPress={() => void out.run()} testID="h10-out" />
        <Btn label="Stay" kind="ghost" disabled={out.pending} onPress={stay} testID="h10-stay" />
      </Sheet>
    </Screen>
  );
}
