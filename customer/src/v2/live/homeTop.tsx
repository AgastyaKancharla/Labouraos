import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useUnreadCount } from '@/push/unread';
import { useNav } from '../nav';
import { C, Col, IconBtn, Logo, Row, Txt, ic } from '../ui';

/** The top of the three Homes: the Laboura mark, whose Home it is, help and the alerts. A long name takes two lines, it is never cut. */
export function HomeTop({ name, sub, onPress, testID }: { name: string; sub?: string | null; onPress?: () => void; testID?: string }) {
  const nav = useNav();
  const insets = useSafeAreaInsets();
  const unread = useUnreadCount();
  return (
    <View style={{ backgroundColor: C.white, paddingTop: insets.top + 6, paddingLeft: 16, paddingRight: 4, paddingBottom: 6 }}>
      <Row gap={4}>
        <Pressable onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? 'button' : undefined} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 }} testID={testID}>
          <Logo />
          <Col grow>
            <Txt v="title" size={20} accessibilityRole="header">{name}</Txt>
            {sub ? <Txt v="cap" muted>{sub}</Txt> : null}
          </Col>
        </Pressable>
        <IconBtn d={ic.help} label="Help" onPress={() => nav.go('X2Help')} />
        <IconBtn d={ic.bell} label="Alerts" dot={unread > 0} onPress={() => nav.go('X1Alerts')} />
      </Row>
    </View>
  );
}
