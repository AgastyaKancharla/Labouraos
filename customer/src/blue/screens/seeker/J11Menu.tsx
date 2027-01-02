import { View } from 'react-native';
import { back, reset, type ScreenName } from '../../nav';
import { t } from '../../i18n';
import { C, G } from '../../theme';
import { useDetails, useHome } from '../../data/useSeeker';
import { useProfile } from '../../state';
import { Avatar, IconBtn, Li, Screen, Tap, TextBtn, Txt, useRoom, type IconName } from '../../ui';

const ROWS: readonly [IconName, string, ScreenName][] = [
  ['user', 'My profile', 'J45-Profile'],
  ['globe', 'Language', 'S02-Language'],
  ['gift', 'Refer and earn', 'R01-HowYouEarn'],
  ['shop', 'I need staff', 'B01-AboutYou'],
  ['gear', 'Settings', 'J49-Settings'],
  ['help', 'Help & Support', 'H01-Help'],
];

/** J11 the side menu: a tap outside closes it. */
export default function J11Menu() {
  const room = useRoom();
  const { id } = useProfile('job_seeker');
  const home = useHome(id ?? '', 'job_seeker').data;
  const values = useDetails(id ?? '').data?.values ?? {};
  const name = typeof values.name === 'string' && values.name ? values.name : (home?.firstName ?? '');
  const trade = (values.trades as unknown as { trade: string }[] | null | undefined)?.[0]?.trade;
  const area = typeof values.locality === 'string' ? values.locality : null;
  return (
    <Screen scroll={false} bg="#0A1740">
      <View style={{ flex: 1, flexDirection: 'row', backgroundColor: 'rgba(3,12,38,.55)' }}>
        <View style={{ width: '80%', maxWidth: 312, backgroundColor: C.white, borderTopRightRadius: 28, borderBottomRightRadius: 28, overflow: 'hidden' }}>
          <View style={{ paddingTop: room.top + 12, paddingHorizontal: 20, paddingBottom: 22, gap: 12, backgroundImage: G.blue }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <Avatar name={name} uri={home?.photoUrl} size={72} />
              <IconBtn n="close" size={24} color={C.white} label="Close menu" onPress={() => back('J10-Home')} />
            </View>
            <View style={{ gap: 2 }}>
              <Txt raw v="h2" style={{ color: C.white }}>
                {name}
              </Txt>
              <Txt raw style={{ color: C.onBlue }}>
                {[trade ? t(trade) : null, area].filter(Boolean).join(', ')}
              </Txt>
              {home?.code ? <Txt raw style={{ color: C.onBlue, fontSize: 13 }}>{`Laboura ID ${home.code}`}</Txt> : null}
            </View>
          </View>
          <View style={{ paddingHorizontal: 18, paddingTop: 8 }}>
            {ROWS.map(([icon, title, to], i) => (
              <Li key={to} icon={icon} title={title} to={to} last={i === ROWS.length - 1} />
            ))}
          </View>
          <View style={{ marginTop: 'auto', paddingHorizontal: 18, paddingTop: 8, paddingBottom: room.foot, borderTopWidth: 1, borderTopColor: C.line, alignItems: 'flex-start' }}>
            <TextBtn tone="red" icon="logout" label="Logout" to="H10-Logout" />
          </View>
        </View>
        <Tap onPress={() => reset('J10-Home')} label="Close menu, go back to Home" style={{ flex: 1 }} />
      </View>
    </Screen>
  );
}
