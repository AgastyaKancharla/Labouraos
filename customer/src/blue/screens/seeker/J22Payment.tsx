import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { say } from '../../data/core';
import { usePayments } from '../../data/usePayments';
import { cleanUtr } from '../../data/usePayRequest';
import { useSeekerPay } from '../../data/useSeekerPay';
import { amount } from '../../data/words';
import { t } from '../../i18n';
import { dayTime } from '../../i18n/format';
import { go, replace, useParams, useScreenName } from '../../nav';
import { useConfig } from '../../state';
import { C, G } from '../../theme';
import { Body, Btn, Card, ErrorBox, Foot, Icon, Input, Loading, Note, Row, Screen, Stack, Tag, TextBtn, Tile, Top, Txt, useRoom, Wrong } from '../../ui';
import { HELP, LinkCode, useMine } from './common';

const message = <TextBtn icon="chat" label="Message us" to="H04-Chat" />;

function Line({ name, value }: { name: string; value: string }) {
  return (
    <Row between>
      <Txt v="small">{name}</Txt>
      <Txt raw v="b" style={{ flexShrink: 1, textAlign: 'right' }}>
        {value}
      </Txt>
    </Row>
  );
}

/** J21 the QR code, J22 and J22b while our team looks for the money, J23 not done, J24 received. The server says which. */
export default function J22Payment() {
  const name = useScreenName() ?? 'J22-PayChecking';
  const { open } = useParams();
  const room = useRoom();
  const { company } = useConfig();
  const { profileId, home, apps } = useMine();
  const pay = useSeekerPay(profileId);
  const jobId = useParams().job ?? apps.held?.jobId;
  const payments = usePayments(name === 'J24-PaySuccess' ? profileId : '');
  const [utr, setUtr] = useState('');
  const [code, setCode] = useState('');
  const request = pay.pay.data;
  const paid = request?.state === 'paid' || pay.paid !== null || home.data?.payment.status === 'paid';
  const closed = request?.state === 'closed';
  const fee = request?.amountPaise ?? pay.feePaise ?? home.data?.payment.amountPaise ?? null;
  const idNext = pay.stage === 'id_check' || pay.stage === 'id_with_team';

  useEffect(() => {
    if (paid && name !== 'J24-PaySuccess') replace('J24-PaySuccess', { job: jobId });
    else if (closed && name !== 'J23-PayFailed') replace('J23-PayFailed', { job: jobId });
  }, [paid, closed, name, jobId]);

  const opened = useRef(false);
  const uri = request?.pay?.upiUri;
  const openUpi = pay.pay.openUpi;
  useEffect(() => {
    if (open !== 'upi' || !uri || opened.current) return;
    opened.current = true;
    void openUpi().then((ok) => {
      if (ok) replace('J22-PayChecking', { job: jobId });
    });
  }, [open, uri, openUpi, jobId]);

  const waiting = pay.loading || (pay.pay.loading && !request);
  const problem = pay.error ?? pay.pay.error;
  const errors = (
    <>
      {problem ? <ErrorBox words={say(problem)} onRetry={pay.error ? pay.retry : pay.pay.retry} /> : null}
      {pay.stage === 'code' ? <LinkCode pay={pay} typed={code} setTyped={setCode} /> : null}
      {!pay.payOn && pay.payOffWords ? <Note tone="warn">{say(pay.payOffWords)}</Note> : null}
    </>
  );
  const ring = (
    <View style={{ width: 112, height: 112, borderRadius: 56, borderWidth: 9, borderColor: '#DCE6F8', alignItems: 'center', justifyContent: 'center', alignSelf: 'center' }}>
      <Txt raw style={{ fontSize: 22, fontWeight: '800', color: C.deep }}>
        {fee === null ? '' : amount(fee)}
      </Txt>
    </View>
  );

  if (name === 'J24-PaySuccess') {
    const row = payments.data?.paid.find((p) => p.kind === 'job_seeker_fee');
    const at = pay.paid?.at ?? row?.paidAt ?? null;
    const checked = home.data?.steps.idCheck === 'done';
    if (!paid && !waiting && home.data) {
      return (
        <Screen top={<Top title="Payment" back="J10-Home" />} foot={<Foot><Btn label="See my payment" to="J22b-PaySlow" /></Foot>}>
          <Body>{errors}<Note icon="clock">We are checking your payment. We tell you here and on WhatsApp.</Note></Body>
        </Screen>
      );
    }
    return (
      <Screen
        foot={
          <Foot>
            {checked ? <Btn label="Continue" onPress={() => replace('J30-ApplicationSent', { job: jobId })} /> : <Btn label="Check my ID" onPress={() => replace(home.data?.idWaitingForTeamLead ? 'J28-IdChecking' : 'J26-IdCard', { job: jobId })} testID="j24-id" />}
            <TextBtn label="See receipt" to="J51-Receipt" />
          </Foot>
        }
      >
        <View style={{ paddingTop: room.top + 16, paddingBottom: 26, alignItems: 'center', gap: 10, backgroundImage: G.blue, borderBottomLeftRadius: 28, borderBottomRightRadius: 28 }}>
          <View style={{ width: 92, height: 92, borderRadius: 46, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' }}>
            <Icon n="check" size={44} color={C.good} sw={2.6} />
          </View>
          <Txt v="h1" center style={{ color: C.white }}>
            Payment received
          </Txt>
          {home.data ? <Txt center style={{ color: C.onBlue }}>{t('Well done, {name}. One more step.', { name: home.data.firstName })}</Txt> : null}
        </View>
        <Body gap={14}>
          {errors}
          {waiting ? <Loading rows={2} /> : null}
          <Card gap={12}>
            <Row between>
              <Txt raw style={{ fontSize: 36, fontWeight: '800', color: C.deep }}>
                {fee === null ? '' : amount(pay.paid?.amountPaise ?? fee)}
              </Txt>
              <Tag tone="good" icon="check">
                Paid
              </Tag>
            </Row>
            {at ? <Line name="Date" value={dayTime(at)} /> : null}
            {row?.referenceLast4 ? <Line name="UPI number" value={`•••• ${row.referenceLast4}`} /> : null}
            {company?.legalName ? <Line name="Paid to" value={company.legalName} /> : null}
          </Card>
          {checked ? null : (
            <Card kind="tint" row gap={12}>
              <Tile n="id" shape="round" />
              <View style={{ flex: 1 }}>
                <Txt v="b">Last step: check your ID</Txt>
                <Txt v="small">2 minutes. Then your application goes to the business.</Txt>
              </View>
            </Card>
          )}
        </Body>
      </Screen>
    );
  }

  if (name === 'J23-PayFailed' && closed) {
    return (
      <Screen
        top={<Top title="Payment" back="J20-Pay499" right={HELP} />}
        foot={
          <Foot>
            <Btn label="Try again" onPress={() => replace('J20b-PayPopup', { job: jobId })} />
            {message}
          </Foot>
        }
      >
        <Body center gap={14}>
          <Tile n="refresh" tone="warn" shape="big" />
          <Txt v="h1" center>
            Payment not done
          </Txt>
          <Txt v="sub" center>
            This payment request is closed. Do not pay on it.
          </Txt>
          <Note icon="bank">Did money leave your account? Message us. Do not pay again.</Note>
        </Body>
      </Screen>
    );
  }

  if (name === 'J21-PayScan') {
    return (
      <Screen
        top={<Top title="Scan to pay" back="J20-Pay499" right={HELP} />}
        foot={
          <Foot>
            <Btn label="I have paid" disabled={!request?.pay} onPress={() => go('J22-PayChecking', { job: jobId })} testID="j21-paid" />
          </Foot>
        }
      >
        <Body gap={14}>
          {errors}
          {waiting ? <Loading kind="card" rows={2} /> : null}
          {request?.pay ? (
            <>
              <Note tone="warn" icon="info">
                {t('Pay exactly {fee}, only once.', { fee: amount(request.pay.amountPaise) })}
              </Note>
              <Card center gap={10}>
                <Txt raw style={{ fontSize: 40, fontWeight: '800', color: C.deep }}>
                  {amount(request.pay.amountPaise)}
                </Txt>
                <Txt v="small" center>
                  {t('Paid to {name}', { name: request.pay.payee })}
                </Txt>
                <View style={{ padding: 10, borderRadius: 16, borderWidth: 1.5, borderColor: C.edge }} accessible accessibilityLabel={t('QR code to pay')}>
                  <SvgXml xml={request.pay.qrSvg} width={220} height={220} />
                </View>
                <Txt v="small" raw center>
                  {request.pay.reference}
                </Txt>
                {pay.pay.noUpiApp ? <Txt v="small" center>No UPI app opened. Scan this code from another phone.</Txt> : null}
                {request.pay.upiUri ? <TextBtn label="Pay with UPI app" onPress={() => void pay.pay.openUpi()} /> : null}
              </Card>
            </>
          ) : !waiting && !problem && pay.payOn && pay.stage !== 'code' ? (
            <>
              <Note icon="info">There is no payment to make here now.</Note>
              <Btn kind="ghost" label="Continue" onPress={() => replace('J20-Pay499', { job: jobId })} />
            </>
          ) : null}
        </Body>
      </Screen>
    );
  }

  return (
    <Screen
      top={<Top title="Payment" back="J10-Home" right={HELP} />}
      foot={
        <Foot>
          {idNext ? <Btn label="Continue to ID check" onPress={() => replace(pay.stage === 'id_with_team' ? 'J28-IdChecking' : 'J26-IdCard', { job: jobId })} testID="j22-id" /> : <Btn kind="ghost" label="Go to Home" to="J10-Home" />}
          {message}
        </Foot>
      }
    >
      <Body gap={14}>
        {errors}
        {ring}
        <Txt v="h1" center>
          Checking your payment
        </Txt>
        <Txt v="sub" center>
          Our team looks for your money in the bank. You can close the app.
        </Txt>
        <Note tone="warn">Do not pay again.</Note>
        <Note icon="bell">We tell you here and on WhatsApp.</Note>
        {waiting ? <ActivityIndicator color={C.royal} /> : null}
        {request && request.state !== 'review' ? (
          <Stack gap={8}>
            <Txt v="b">UPI number of your payment</Txt>
            <Txt v="small">12 digits, shown in your UPI app after you pay.</Txt>
            <Input label="UPI number" value={utr} onChange={(v) => setUtr(cleanUtr(v))} keyboard="number-pad" max={12} testID="j22-utr" />
            {pay.pay.sendUtr.error ? <Wrong raw>{say(pay.pay.sendUtr.error)}</Wrong> : null}
            {pay.pay.utrSaved ? <Note tone="good">We have your UPI number.</Note> : null}
            <Btn label="Send number" kind="ghost" disabled={utr.length !== 12} busy={pay.pay.sendUtr.pending} onPress={() => void pay.pay.sendUtr.run(utr)} testID="j22-send" />
          </Stack>
        ) : null}
      </Body>
    </Screen>
  );
}
