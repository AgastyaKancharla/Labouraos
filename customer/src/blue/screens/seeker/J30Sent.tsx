import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { secureStorage } from '@/lib/storage';
import { say } from '../../data/core';
import { useJob } from '../../data/useJobs';
import { beforeApply } from '../../data/useSeekerPay';
import { go, replace, useScreenName } from '../../nav';
import { alertsLater, allowAlerts, phoneAlertsPossible } from '../../state/BluePush';
import { C, G } from '../../theme';
import { Body, Btn, ErrorBox, Foot, Icon, Loading, Note, Row, Screen, Skyline, Stack, TextBtn, Tile, Timeline, Txt, useRoom } from '../../ui';
import { JobRow, useJobId, useMine } from './common';
import { useSendHeld } from './parts';

const ASKED = 'laboura_alerts_asked';

/** J30 says "sent" only when the server does; S10 asks for alerts after the first application. */
export default function J30Sent() {
  const name = useScreenName() ?? 'J30-ApplicationSent';
  if (name === 'S10-AllowAlerts') return <Alerts />;
  return <Sent />;
}

function Sent() {
  const room = useRoom();
  const { profileId, home, apps } = useMine();
  const jobId = useJobId(apps);
  const listed = useJob(profileId, jobId);
  useSendHeld(apps, home.data);
  const [asked, setAsked] = useState(true);
  useEffect(() => {
    void secureStorage.getItem(ASKED).then((v) => setAsked(v !== null), () => undefined);
  }, []);
  const row = apps.all.find((a) => a.jobId === jobId) ?? null;
  const job = listed.job ?? (row ? { ...row.job, distanceKm: null } : null);
  const sent = (row !== null && row.state !== 'held') || listed.job?.interest === 'you' || listed.job?.interest === 'both';
  const next = home.data ? beforeApply(home.data) : null;
  const loading = !sent && (apps.loading || listed.loading || home.loading || apps.sendHeld.pending);
  const moreJobs = () => {
    if (!asked && phoneAlertsPossible()) replace('S10-AllowAlerts');
    else go('J14-Jobs');
  };

  return (
    <Screen
      foot={
        <Foot>
          {sent ? (
            <>
              <Btn label="See more jobs" onPress={moreJobs} testID="j30-more" />
              <TextBtn label="My Applications" to="J31-Applications" />
            </>
          ) : loading ? null : (
            <>
              {next ? <Btn label="Finish and send" to={next} params={{ job: jobId }} /> : jobId ? <Btn label="Send my application" busy={apps.applyTo.pending} onPress={() => void apps.applyTo.run(jobId)} testID="j30-send" /> : <Btn label="See jobs" to="J14-Jobs" />}
              <TextBtn label="Go to Home" to="J10-Home" />
            </>
          )}
        </Foot>
      }
    >
      <View style={{ paddingTop: room.top + 18, paddingBottom: 42, alignItems: 'center', backgroundImage: G.blue, borderBottomLeftRadius: 28, borderBottomRightRadius: 28 }}>
        <Row gap={12} style={{ paddingHorizontal: 20 }}>
          <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' }}>
            <Icon n={sent ? 'check' : 'clock'} size={28} color={sent ? C.good : C.warn} sw={2.6} />
          </View>
          <Txt v="h1" style={{ color: C.white, flexShrink: 1 }}>
            {sent ? 'Application sent' : loading ? 'One moment…' : 'Your application is not sent yet'}
          </Txt>
        </Row>
      </View>
      <Body gap={16} style={{ marginTop: -40 }}>
        {job ? <JobRow job={job} /> : null}
        {loading ? <Loading rows={2} /> : null}
        {apps.sendHeld.error ?? apps.applyTo.error ? <ErrorBox words={say(apps.sendHeld.error ?? apps.applyTo.error)} /> : null}
        {sent ? (
          <Timeline
            steps={[
              { title: 'You applied', state: 'done' },
              { title: 'Business accepts you', sub: 'Waiting for their answer', state: 'now' },
              { title: 'Interview booked', state: 'todo' },
              { title: 'Result', state: 'todo' },
            ]}
          />
        ) : loading ? null : (
          <Note tone="warn">{next ? 'Finish the steps and it goes to the business.' : 'Tap the button to send it.'}</Note>
        )}
      </Body>
    </Screen>
  );
}

function Alerts() {
  const room = useRoom();
  const [busy, setBusy] = useState(false);
  const done = async (allow: boolean) => {
    setBusy(true);
    await secureStorage.setItem(ASKED, '1').catch(() => undefined);
    await (allow ? allowAlerts() : alertsLater()).catch(() => undefined);
    replace('J14-Jobs');
  };
  return (
    <Screen
      bg={G.blue}
      scroll={false}
      behind={<Skyline opacity={0.5} bottom={150} />}
      foot={
        <Foot clear>
          <Btn label="Allow" kind="white" busy={busy} onPress={() => void done(true)} />
          <TextBtn label="Not now" tone="white" disabled={busy} onPress={() => void done(false)} />
        </Foot>
      }
    >
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 20, paddingTop: room.top, paddingHorizontal: 20 }}>
        <Tile n="bell" shape="big" />
        <Stack gap={8} center>
          <Txt v="h1" center style={{ color: C.white }}>
            Allow alerts?
          </Txt>
          <Txt center style={{ color: C.onBlue }}>
            So you do not miss an interview or a new job
          </Txt>
        </Stack>
      </View>
    </Screen>
  );
}
