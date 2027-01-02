/** B40: the business's alerts, each one opening its page. B41: what it allowed. */
import { useState } from 'react';
import { View } from 'react-native';
import { useAlerts } from '../../data/useAlerts';
import { nextFixed, firstName, useMeetings } from '../../data/useMeetings';
import { usePermissions, type Permission } from '../../data/usePermissions';
import { useTeamMessage } from '../../data/useTeamMessage';
import { t } from '../../i18n';
import { dayTime } from '../../i18n/format';
import { go, useScreenName } from '../../nav';
import { useNow } from '@/lib/useNow';
import { Ask, Body, Btn, Card, Empty, Li, Screen, Stack, Switch, Tap, TextBtn, Top, Txt, toast } from '../../ui';
import { Loaded, Problems, useBizMe, useHelp } from './parts';

export default function B40Notifications() {
  return useScreenName() === 'B41-MyPermissions' ? <Permissions /> : <Alerts />;
}

function Alerts() {
  const me = useBizMe();
  const alerts = useAlerts('business');
  const meetings = useMeetings(me.profileId);
  const now = useNow();
  const next = nextFixed(meetings.matches, now);
  return (
    <Screen top={<Top title="Notifications" back="B10-Home" right={{ n: 'gear', label: 'Settings', to: 'H13-AlertSettings' }} />}>
      <Body gap={10}>
        {next?.meeting?.startsAt ? (
          <Tap to="B25-Interview" params={{ vacancy: next.vacancyId, ref: next.person?.ref, meeting: next.meeting.id }} label="Next interview">
            <Card kind="deep" gap={2}>
              <Txt v="small" style={{ color: '#fff' }}>
                Next interview
              </Txt>
              <Txt raw v="h2" style={{ color: '#fff' }}>
                {next.person?.fullName || firstName(next)}
              </Txt>
              <Txt raw style={{ color: '#fff' }}>
                {dayTime(next.meeting.startsAt)}
              </Txt>
            </Card>
          </Tap>
        ) : null}
        <Loaded load={alerts}>
          {(list) =>
            list.length === 0 ? (
              <Empty shape="paper" title="No notifications yet" sub="We tell you here when something happens." />
            ) : (
              <>
                {alerts.unread > 0 ? <TextBtn label="Mark all read" onPress={() => void alerts.readAll.run()} testID="b40-all" /> : null}
                <View>
                  {list.map((a, i) => (
                    <Tap
                      key={a.id}
                      onPress={() => {
                        if (!a.read) alerts.read(a.id);
                        go(a.page.name, a.page.params);
                      }}
                      label={a.title}
                    >
                      <View style={{ opacity: a.read ? 0.65 : 1 }}>
                        <Li raw icon="bell" title={a.title} sub={`${a.body}${a.body ? '\n' : ''}${dayTime(a.at)}`} last={i === list.length - 1} />
                      </View>
                    </Tap>
                  ))}
                </View>
                {alerts.more.has ? <Btn kind="ghost" label="Show more" busy={alerts.more.loading} onPress={alerts.more.load} /> : null}
              </>
            )
          }
        </Loaded>
      </Body>
    </Screen>
  );
}

function Permissions() {
  const me = useBizMe();
  const perms = usePermissions(me.profileId, 'business');
  const help = useHelp();
  const team = useTeamMessage(me.profileId);
  const [stopping, setStopping] = useState<Permission | null>(null);
  const usable = perms.data !== null && perms.canChange && !perms.needsProof;
  const ask = async () => {
    const out = await team.send.run('Stop one of my permissions');
    if (out.ok) toast('Sent. The answer comes in your messages.');
  };
  const confirm = async () => {
    if (!stopping) return;
    await perms.set.run(stopping.id, false);
    setStopping(null);
  };
  return (
    <Screen top={<Top title="My permissions" back="B34-Profile" right={help.right} />}>
      <Body gap={12}>
        {perms.loading || perms.error ? <Loaded load={perms}>{() => null}</Loaded> : null}
        {(perms.data ?? []).map((p) => (
          <Card key={p.id} gap={6}>
            <Txt raw v="h3">
              {p.title}
            </Txt>
            <Txt raw v="small">
              {p.what}
            </Txt>
            {usable ? <Switch on={p.given} label={p.title} onChange={(on: boolean) => (on ? void perms.set.run(p.id, true) : setStopping(p))} /> : null}
          </Card>
        ))}
        <Problems problem={perms.set.error ?? team.send.error} />
        {!usable && !perms.loading ? (
          <Stack gap={8}>
            <Txt v="sub">To stop one, message us.</Txt>
            <Btn kind="ghost" icon="chat" label="Message us" busy={team.send.pending} onPress={() => (team.available ? void ask() : go('H03-Contact'))} />
          </Stack>
        ) : null}
        <View>
          <Li icon="lock" title="Privacy" to="H08-Privacy" />
          <Li icon="doc" title="My agreement" to="B38-Agreement" />
          <Li icon="logout" title="Delete my account" to="H11-DeleteAccount" />
          <Li icon="help" title="Make a complaint" to="H05-Complaint" last />
        </View>
      </Body>
      <Ask open={stopping !== null} title="Stop this permission?" sub={stopping?.stop ?? undefined} yes="Stop it" no="Keep it" red busy={perms.set.pending} onYes={() => void confirm()} onNo={() => setStopping(null)} />
    </Screen>
  );
}
