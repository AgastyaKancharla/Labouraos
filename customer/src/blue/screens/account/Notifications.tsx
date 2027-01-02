import { View } from 'react-native';
import { useAlerts, type Alert } from '../../data/useAlerts';
import { useMe } from '../../data/useMe';
import { dayKey, addDays } from '../../data/when';
import { day, time } from '../../i18n/format';
import { go, useScreenName } from '../../nav';
import { C } from '../../theme';
import { Btn, Card, Empty, Hero, Icon, Lift, Row, Screen, Tap, TextBtn, Tile, Txt, type IconName, type Tone } from '../../ui';
import { Loaded } from './parts';

function lookOf(kind: string): { icon: IconName; tone: Tone } {
  if (/payment|fee|refund|payout/.test(kind)) return { icon: 'rupee', tone: 'sky' };
  if (/match|interest/.test(kind)) return { icon: /job_match/.test(kind) ? 'bag' : 'heart', tone: 'navy' };
  if (/meeting|interview|offer/.test(kind)) return { icon: 'cal', tone: 'warn' };
  if (/hit/.test(kind)) return { icon: 'flag', tone: 'bad' };
  if (/chat/.test(kind)) return { icon: 'chat', tone: 'sky' };
  if (/referral/.test(kind)) return { icon: 'user', tone: 'sky' };
  return { icon: 'bell', tone: 'sky' };
}

/** Today, Yesterday, then by date; the newest first, as the server sends them. */
function groups(alerts: readonly Alert[]): [string, Alert[]][] {
  const today = dayKey();
  const out: [string, Alert[]][] = [];
  for (const a of alerts) {
    const key = dayKey(Date.parse(a.at));
    const label = key === today ? 'Today' : key === addDays(today, -1) ? 'Yesterday' : day(a.at);
    const last = out[out.length - 1];
    if (last?.[0] === label) last[1].push(a);
    else out.push([label, [a]]);
  }
  return out;
}

/** J48 and R18: the same list; each row opens its own page. */
export default function Notifications() {
  const partner = useScreenName() === 'R18-Notifications';
  const me = useMe(partner ? 'referral_partner' : 'job_seeker');
  const alerts = useAlerts(partner ? 'referral_partner' : 'job_seeker');
  const open = (a: Alert) => {
    if (!a.read) alerts.read(a.id);
    go(a.page.name, a.page.params);
  };
  return (
    <Screen>
      <Hero title="Notifications" back={partner ? 'R10-Home' : 'J45-Profile'} right={{ n: 'gear', label: 'Alert settings', to: 'H13-AlertSettings' }} />
      <Lift style={{ marginTop: 0, paddingTop: 16 }}>
        <Loaded of={[me, alerts]}>
          {alerts.data?.length === 0 ? (
            <Card kind="up">
              <Empty shape="paper" title="No alerts yet" sub="When something happens, it shows here." />
            </Card>
          ) : null}
          {groups(alerts.data ?? []).map(([label, rows], g) => (
            <View key={label} style={{ gap: 8 }}>
              <Row between>
                <Txt v="h2">
                  {label}
                </Txt>
                {g === 0 && alerts.unread > 0 ? <TextBtn label="Mark all read" disabled={alerts.readAll.pending} onPress={() => void alerts.readAll.run()} testID="read-all" /> : null}
              </Row>
              <Card kind="set" style={{ paddingHorizontal: 14 }}>
                {rows.map((a, i) => (
                  <Tap key={a.id} onPress={() => open(a)} testID={`alert-${a.id}`} style={{ flexDirection: 'row', gap: 14, paddingVertical: 14, borderBottomWidth: i === rows.length - 1 ? 0 : 1, borderBottomColor: C.line }}>
                    <Tile n={lookOf(a.kind).icon} tone={lookOf(a.kind).tone} />
                    <View style={{ flex: 1 }}>
                      <Txt v="b" raw>
                        {a.title}
                      </Txt>
                      <Txt v="small" raw>
                        {a.body}
                      </Txt>
                      <Txt v="small" raw style={{ fontWeight: '700' }}>
                        {time(a.at)}
                      </Txt>
                    </View>
                    {a.read ? <Icon n="chev" size={18} color={C.arrow} /> : <View accessibilityLabel="new" style={{ width: 10, height: 10, borderRadius: 5, marginTop: 6, backgroundColor: C.royal }} />}
                  </Tap>
                ))}
              </Card>
            </View>
          ))}
          {alerts.more.has ? <Btn label="See older" kind="ghost" busy={alerts.more.loading} onPress={alerts.more.load} testID="alerts-more" /> : alerts.data?.length ? <Txt v="small" center>No more alerts</Txt> : null}
        </Loaded>
      </Lift>
    </Screen>
  );
}
