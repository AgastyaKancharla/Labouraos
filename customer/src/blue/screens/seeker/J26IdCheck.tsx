import { useState } from 'react';
import { View } from 'react-native';
import type { OtherIdType, PhotoFile } from '@/verify/types';
import { say } from '../../data/core';
import { idNumberOk, idResult, OTHER_IDS, useSeekerPay } from '../../data/useSeekerPay';
import { t } from '../../i18n';
import { day } from '../../i18n/format';
import { go, replace, useParams, useScreenName } from '../../nav';
import { useSupport } from '../../data/useSupport';
import { C, G } from '../../theme';
import { Body, Btn, Card, ErrorBox, Foot, Gold, Icon, Input, Loading, Note, Radio, Row, Screen, Stack, Tap, TextBtn, Tile, toast, Top, Txt, Wrong, type IconName } from '../../ui';
import { HELP, LinkCode, useMine } from './common';
import { Camera, QrCamera } from './camera';
import { hasAgreed } from './flow';
import { useSendHeld } from './parts';

/** "Step 1 of 2": the selfie before paying, the ID after (today's order). */
function Bar({ step, label }: { step: 1 | 2; label: string }) {
  return (
    <View style={{ gap: 6 }}>
      <Row gap={6}>
        {[1, 2].map((i) => (
          <View key={i} style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: i <= step ? C.royal : '#DCE6F8' }} />
        ))}
      </Row>
      <Txt v="small">{label}</Txt>
    </View>
  );
}

const ID_ICON: Record<OtherIdType, IconName> = { pan: 'id', driving_licence: 'doc', voter_id: 'user' };

/** J25 selfie, J26 Aadhaar QR, J27 another ID, J28 the result, J29 not clear. */
export default function J26IdCheck() {
  const name = useScreenName() ?? 'J26-IdCard';
  const { why, job } = useParams();
  const { profileId, home, apps } = useMine();
  const pay = useSeekerPay(profileId);
  const support = useSupport();
  const [scanning, setScanning] = useState(false);
  const [code, setCode] = useState('');
  const [type, setType] = useState<OtherIdType>('pan');
  const [number, setNumber] = useState('');
  const [tried, setTried] = useState(false);
  const jobId = job ?? apps.held?.jobId;
  useSendHeld(apps, home.data);
  const paid = home.data?.payment.status === 'paid' || home.data?.payment.status === 'confirming' || pay.paid !== null;
  const errors = (
    <>
      {pay.error ? <ErrorBox words={say(pay.error)} onRetry={pay.retry} /> : null}
      {pay.stage === 'code' ? <LinkCode pay={pay} typed={code} setTyped={setCode} /> : null}
      {pay.loading ? <Loading rows={2} /> : null}
    </>
  );

  if (name === 'J25-Selfie') {
    const done = home.data?.steps.selfie === 'done' || (pay.stage !== null && !['code', 'permission', 'selfie', 'new_terms', 'under_18'].includes(pay.stage));
    const after = () => replace(paid ? 'J26-IdCard' : hasAgreed(profileId) ? 'J20b-PayPopup' : 'J20d-BeforeYouPay', { job: jobId });
    const send = async (photo: PhotoFile) => {
      const out = await pay.selfie.run(photo);
      if (!out.ok) {
        if (out.problem) toast(say(out.problem), true);
        return 'retry' as const;
      }
      after();
      return 'done' as const;
    };
    return (
      <Screen top={<Top title="Take a selfie" back="J20-Pay499" right={HELP} />}>
        <Body gap={14}>
          <Bar step={1} label={paid ? 'Step 1 of 2: your selfie' : 'Step 1 of 2: before you pay'} />
          {errors}
          {pay.stage === 'permission' ? (
            <>
              <Note icon="info">Your permission comes first.</Note>
              <Btn label="Continue" onPress={() => replace('J20d-BeforeYouPay', { job: jobId })} />
            </>
          ) : done ? (
            <>
              <Note tone="good">We have your selfie.</Note>
              <Btn label="Continue" onPress={after} testID="j25-next" />
            </>
          ) : pay.stage === 'selfie' ? (
            <Camera kind="selfie" testID="j25" take="Take selfie" tips={t('Is your face clear inside the frame?')} saving={t('Sending your photo…')} send={send} />
          ) : null}
          <Row gap={10}>
            {(
              [
                ['sun', 'Good light'],
                ['user', 'No cap'],
                ['eye', 'No sunglasses'],
              ] as const
            ).map(([icon, words]) => (
              <View key={words} style={{ flex: 1, alignItems: 'center', gap: 6, padding: 10, borderRadius: 16, backgroundColor: C.sky }}>
                <Icon n={icon} size={20} color={C.royal} />
                <Txt center style={{ fontSize: 13, fontWeight: '800' }}>
                  {words}
                </Txt>
              </View>
            ))}
          </Row>
          <Note icon="shield">Why we ask: to check that the ID is yours. It keeps fake people out.</Note>
        </Body>
      </Screen>
    );
  }

  const idDone = home.data?.steps.idCheck === 'done' || pay.stage === 'done';
  const withTeam = pay.stage === 'id_with_team' || home.data?.idWaitingForTeamLead === true;

  if (name === 'J28-IdChecking') {
    const running = home.data?.guarantee.status === 'running' && home.data.guarantee.endsOn;
    return (
      <Screen
        top={<Top title="ID result" back="J10-Home" />}
        foot={
          <Foot>
            {idDone && jobId ? <Btn label="Continue" onPress={() => replace('J30-ApplicationSent', { job: jobId })} testID="j28-next" /> : idDone ? <Btn label="See jobs" to="J14-Jobs" /> : <Btn label="Go to Home" to="J10-Home" />}
            {idDone ? null : <TextBtn icon="chat" label="Message us" to="H04-Chat" />}
          </Foot>
        }
      >
        <Body center gap={14}>
          {errors}
          {idDone ? (
            <>
              <Tile n="shield" tone="good" shape="big" />
              <Txt v="h1" center>
                Your ID is checked
              </Txt>
              {running && home.data?.guarantee.endsOn ? (
                <Txt v="sub" center>
                  {t('Your {days} days run to {date}.', { days: home.data.guarantee.totalDays, date: day(home.data.guarantee.endsOn) })}
                </Txt>
              ) : null}
              {home.data ? (
                <View style={{ alignSelf: 'stretch', borderRadius: 20, padding: 18, gap: 10, backgroundImage: G.blue }}>
                  <Txt raw v="h2" style={{ color: C.white }}>
                    {home.data.firstName}
                  </Txt>
                  {home.data.code ? <Txt raw style={{ color: C.onBlue }}>{`Laboura ID ${home.data.code}`}</Txt> : null}
                  <Row>
                    <Gold />
                  </Row>
                </View>
              ) : null}
            </>
          ) : home.data && (withTeam || home.data.idPartlyVerified) ? (
            <>
              <Tile n="clock" tone="warn" shape="big" />
              <Txt v="h1" center>
                Our team is checking your ID
              </Txt>
              <Txt v="sub" center>
                Your application is not sent yet. Open the app when we tell you, and your application goes.
              </Txt>
              {home.data.anotherIdRequested || pay.data?.anotherId ? <Btn label="Use another ID" onPress={() => replace('J27-IdOther', { job: jobId })} /> : null}
            </>
          ) : pay.stage === 'id_check' ? (
            <>
              <Tile n="id" shape="big" />
              <Txt v="h1" center>
                Your ID check is not done
              </Txt>
              <Btn label="Check my ID" onPress={() => replace('J26-IdCard', { job: jobId })} />
            </>
          ) : null}
        </Body>
      </Screen>
    );
  }

  if (name === 'J29-IdNotClear') {
    const result = (why ?? pay.data?.lastId ?? 'unreadable') as Parameters<typeof idResult>[0]['result'] | 'photo_expired';
    const under = result === 'under_18';
    const words = result === 'photo_expired' ? t('The photo was too old. Take it again.') : result === 'verified' ? '' : say((idResult({ result, maskedReference: null, offerOtherId: true } as never) as { words: Parameters<typeof say>[0] }).words);
    return (
      <Screen
        top={<Top title="ID check" back="J26-IdCard" />}
        foot={
          <Foot>
            {under ? null : <Btn label="Try again" onPress={() => replace('J26-IdCard', { job: jobId })} />}
            {under ? null : <Btn label="Use another ID" kind="ghost" onPress={() => replace('J27-IdOther', { job: jobId })} />}
            <TextBtn icon="chat" label="Message us" to="H04-Chat" />
          </Foot>
        }
      >
        <Body center gap={14}>
          <Tile n="id" tone="warn" shape="big" />
          <Txt v="h1" center>
            {under ? 'Sorry, 18 or older only' : 'We could not check your ID'}
          </Txt>
          <Txt raw v="sub" center>
            {words}
          </Txt>
          {under ? (
            <Note icon="rupee">If you paid, your money comes back when you ask. Message us.</Note>
          ) : (
            <Card style={{ alignSelf: 'stretch' }} gap={10}>
              {(
                [
                  ['Photo is blurry', 'Hold the phone still.'],
                  ['Too dark', 'Go near a window or a light.'],
                  ['Name is different', 'Your name must match the ID.'],
                ] as const
              ).map(([title, sub]) => (
                <View key={title}>
                  <Txt v="b">{title}</Txt>
                  <Txt v="small">{sub}</Txt>
                </View>
              ))}
            </Card>
          )}
          {under && support.phone ? <TextBtn icon="phone" label="Call Laboura" onPress={() => void support.call()} /> : null}
        </Body>
      </Screen>
    );
  }

  const notYet = !paid ? (
    <>
      <Note icon="info">The payment comes before the ID check.</Note>
      <Btn label="Continue" onPress={() => replace('J20-Pay499', { job: jobId })} />
    </>
  ) : idDone || withTeam ? (
    <>
      <Note tone={idDone ? 'good' : 'warn'}>{idDone ? 'Your ID is checked' : 'Our team is checking your ID'}</Note>
      <Btn label="See the result" onPress={() => replace('J28-IdChecking', { job: jobId })} />
    </>
  ) : null;

  if (name === 'J27-IdOther') {
    const picked = OTHER_IDS.find((x) => x.type === type) ?? OTHER_IDS[0]!;
    const ok = idNumberOk(type, number);
    const send = async (photo: PhotoFile) => {
      if (!ok) {
        setTried(true);
        return 'retry' as const;
      }
      const out = await pay.otherId.run({ type, number, photo });
      if (!out.ok) {
        if (out.problem) toast(say(out.problem), true);
        return 'retry' as const;
      }
      replace('J28-IdChecking', { job: jobId });
      return 'done' as const;
    };
    return (
      <Screen top={<Top title="Another ID" back="J26-IdCard" right={HELP} />}>
        <Body gap={12}>
          {errors}
          {notYet ?? (
            <>
              <Txt v="h2">Which ID do you have?</Txt>
              {OTHER_IDS.map((x) => (
                <Card key={x.type} row gap={12} on={x.type === type} onPress={() => { setType(x.type); setNumber(''); }} style={{ padding: 14, borderWidth: x.type === type ? 2 : 1, borderColor: x.type === type ? C.royal : C.line }}>
                  <Tile n={ID_ICON[x.type]} shape="round" />
                  <Txt v="b" style={{ flex: 1 }}>
                    {x.label}
                  </Txt>
                  <Radio on={x.type === type} />
                </Card>
              ))}
              <Txt v="b">{picked.numberLabel}</Txt>
              <Input label={picked.numberLabel} value={number} onChange={setNumber} caps="characters" max={24} error={tried && !ok} testID="j27-number" />
              {tried && !ok ? <Wrong>Type the number as it is on the card.</Wrong> : null}
              <Txt v="small" center>
                All 4 corners inside, no shine
              </Txt>
              <Camera kind="card" testID="j27" take="Take photo" tips={t('All 4 corners inside, no shine')} saving={t('Sending your photo…')} send={send} />
            </>
          )}
        </Body>
      </Screen>
    );
  }

  const scanned = async (text: string) => {
    setScanning(false);
    const out = await pay.scan.run(text);
    if (!out.ok) {
      if (out.problem) toast(say(out.problem), true);
    } else if (out.value.ok) replace('J28-IdChecking', { job: jobId });
    else go('J29-IdNotClear', { job: jobId, why: out.value.why });
  };
  return (
    <Screen
      top={<Top title="Check your ID" back="J10-Home" right={HELP} />}
      foot={
        !notYet && !scanning && pay.stage === 'id_check' ? (
          <Foot>
            <Btn label="Scan Aadhaar QR" busy={pay.scan.pending} onPress={() => setScanning(true)} testID="j26-scan" />
            <TextBtn label="Use another ID" onPress={() => go('J27-IdOther', { job: jobId })} />
          </Foot>
        ) : null
      }
    >
      <Body gap={14}>
        <Bar step={2} label="Step 2 of 2: after you pay" />
        {errors}
        {notYet}
        {scanning ? (
          <QrCamera onText={(text) => void scanned(text)} onCancel={() => setScanning(false)} />
        ) : (
          <Tap onPress={() => (pay.stage === 'id_check' && !notYet ? setScanning(true) : undefined)} label="Scan Aadhaar QR" style={{ borderRadius: 20, padding: 28, alignItems: 'center', gap: 10, backgroundImage: G.blue }}>
            <Icon n="qr" size={112} color="#9CC2FF" />
            <Txt center style={{ color: C.white, fontWeight: '800', fontSize: 18 }}>
              Scan the QR code on your Aadhaar card
            </Txt>
            <Txt center style={{ color: C.onBlue }}>
              Hold the card flat and still
            </Txt>
          </Tap>
        )}
        <Stack gap={10}>
          <Note tone="good" icon="lock">We keep only the last 4 digits of your Aadhaar.</Note>
          <Note tone="warn">A fake or changed ID means a ban and no money back.</Note>
        </Stack>
      </Body>
    </Screen>
  );
}
