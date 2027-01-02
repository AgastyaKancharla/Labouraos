import { View } from 'react-native';
import { all, box } from '../css';
import { blueLanguage } from '../i18n';
import { openTab, TABS, useScreenName, type Side, type TabKey } from '../nav';
import { C } from '../theme';
import { useRoom } from './context';
import { Icon } from './marks';
import { Tap } from './Tap';
import { Txt } from './Txt';

/** The bar at the bottom: js (job seeker), biz (business), ref (referral partner). Use `<Screen tabs={['js', 'home']}>`. */
export function TabBar({ side, on }: { side: Side; on: TabKey }) {
  const room = useRoom();
  const here = useScreenName();
  // Tamil and Malayalam words are long: as small as in the design's own pages.
  const long = ['ta', 'ml'].includes(blueLanguage());
  return (
    <View style={[box('.tabs'), { flexWrap: 'nowrap', height: 62 + room.tabs, paddingBottom: room.tabs }]} accessibilityRole="tablist">
      {TABS[side].map((tab) => {
        const now = tab.key === on;
        const color = now ? C.royal : '#5A6784';
        return (
          <Tap key={tab.key} role="tab" on={now} label={tab.label} onPress={() => openTab(side, tab.to, here)} style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3 }} testID={`tab-${tab.key}`}>
            <Icon n={tab.icon} size={23} sw={now ? 2.2 : 1.8} color={color} />
            <Txt lines={1} center exact={long} style={[all('.tabs a'), { color, lineHeight: 1.45 }, long ? { fontSize: 10.5, marginHorizontal: -4 } : null]}>
              {tab.label}
            </Txt>
          </Tap>
        );
      })}
    </View>
  );
}
