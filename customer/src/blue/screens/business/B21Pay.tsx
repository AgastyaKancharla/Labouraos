/** B21: pay. B21b: scan the QR code. B21c: we look for the money. The address never carries the payment's token. */
import { useState } from 'react';
import { View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { useMeetingPlans, useMeetings, stateOf, firstName } from '../../data/useMeetings';
import { cleanUtr, usePayRequest, type PayNow, type PayRequest } from '../../data/usePayRequest';
import { usePayments, paymentLine } from '../../data/usePayments';
import { say } from '../../data/core';
import { useFlags } from '../../data/useFlags';
import { amount } from '../../data/words';
import { t } from '../../i18n';
import { replace, useScreenName } from '../../nav';
import { C } from '../../theme';
import { Body, Btn, Card, Field, Foot, Input, Loading, Note, Screen, Stack, TextBtn, Top, Txt, ErrorBox } from '../../ui';
import { Pair, Plain, Problems, Safety, useBizMe, useHelp, useParam } from './parts';

export default function B21Pay() {
  const name = useScreenName();
  const me = useBizMe();
  const pid = me.profileId;
  const due = useParam('due');
  const vacancyId = useParam('vacancy');
  const ref = useParam('ref');
  const help = useHelp();
  const { flags } = useFlags();
  const meetings = useMeetings(pid);
  const match = vacancyId && ref ? meetings.find({ vacancyId, ref }) : null;
  const picked = match ? stateOf(match) === 'waiting_payment' : false;
  const plans = useMeetingPlans(pid, vacancyId, ref, { picked });
  const payments = usePayments(due ? pid : '');
  const owed = payments.data?.due.find((d) => d.id === due) ?? null;
  const token = due ? (owed?.payPageToken ?? null) : (plans.payment.data?.payPageToken ?? null);
  const request = usePayRequest(token, { profileId: pid, payOn: flags.pay });
  const offer = plans.data?.plans.find((p) => p.plan === match?.meeting?.position?.plan) ?? null;
  const args = { vacancy: vacancyId || undefined, ref: ref || undefined, due: due || undefined };
  const source = due ? payments : plans.payment.data || plans.payment.loading || plans.payment.error ? plans.payment : meetings;
  const back = due ? 'B36-Payments' : 'B24-Interviews';
  const state = request.data?.state;
  const about = due ? (owed ? say(paymentLine(owed.kind)) : '') : match ? t('Interview with {name}', { name: firstName(match) }) : '';
  const total = request.data ? amount(request.data.amountPaise) : '';

  if (!due && match && !picked && state !== 'paid' && stateOf(match) !== 'none') {
    return <Plain title="Payment" head="There is nothing to pay now." button="See interviews" to="B24-Interviews" back={back} />;
  }
  return (
    <Screen
      top={<Top title={name === 'B21b-ScanToPay' ? 'Scan to pay' : name === 'B21c-PayChecking' || state === 'checking' ? 'Checking your payment' : 'Payment'} back={back} right={help.right} />}
      foot={<PayFoot request={request} name={name ?? 'B21-Pay'} args={args} total={total} />}
    >
      <Body gap={14}>
        {!token ? (
          source.error ? (
            <ErrorBox words={say(source.error)} onRetry={source.retry} />
          ) : source.loading || (!due && !meetings.data) ? (
            <Loading rows={4} />
          ) : (
            <Stack gap={10}>
              <Note icon="info">There is nothing to pay now.</Note>
              <Btn kind="ghost" label="See payments" to="B36-Payments" />
            </Stack>
          )
        ) : !request.data ? (
          request.error ? (
            <ErrorBox words={say(request.error)} onRetry={request.retry} />
          ) : (
            <Loading rows={4} />
          )
        ) : state === 'paid' ? (
          <Stack gap={12}>
            <Note tone="good" icon="check">
              We have your money. Thank you.
            </Note>
          </Stack>
        ) : state === 'closed' ? (
          <Stack gap={10}>
            <Note tone="warn">This payment request is closed. Do not pay on it. If you have already paid, message us.</Note>
            <Btn kind="ghost" icon="chat" label="Message us" to={help.to} />
          </Stack>
        ) : state === 'review' ? (
          <Note icon="clock">Our team is checking something first. There is nothing to pay now.</Note>
        ) : name === 'B21c-PayChecking' || state === 'checking' ? (
          <Checking request={request} total={total} />
        ) : name === 'B21b-ScanToPay' ? (
          <Scan request={request} total={total} />
        ) : (
          <>
            <Card kind="deep" gap={4}>
              <Txt raw style={{ color: C.onBlue }}>
                {about}
              </Txt>
              <Txt raw style={{ fontSize: 36, fontWeight: '800', color: C.white }}>
                {total}
              </Txt>
            </Card>
            {offer && offer.gstPaise > 0 && offer.totalPaise === request.data.amountPaise ? (
              <View>
                <Pair label={t('Fee')} value={amount(offer.feePaise)} />
                <Pair label={t('GST, {percent}%', { percent: offer.gstPercent })} value={amount(offer.gstPaise)} />
              </View>
            ) : null}
            <Txt v="sub">Paid to Laboura, one time. Pay only once.</Txt>
            {!request.data.pay ? <Note icon="info">Paying in the app is not open yet. Nothing is charged.</Note> : null}
            <TextBtn label="Read the terms" to="B38-Agreement" />
            <Safety />
          </>
        )}
      </Body>
    </Screen>
  );
}

interface FootProps {
  request: PayNow;
  name: string;
  args: { vacancy?: string; ref?: string; due?: string };
  total: string;
}

function PayFoot({ request, name, args, total }: FootProps) {
  const state = request.data?.state;
  if (state === 'paid') {
    return (
      <Foot>
        <Btn label="Continue" onPress={() => replace(args.due ? 'B36-Payments' : 'B22-PaymentDone', args.due ? undefined : args)} testID="b21-done" />
      </Foot>
    );
  }
  if (!request.data?.pay || name === 'B21c-PayChecking' || state === 'checking') return null;
  const upi = async () => {
    if (await request.openUpi()) replace('B21c-PayChecking', args);
  };
  return (
    <Foot>
      {request.noUpiApp ? <Note tone="warn">No UPI app opened. Scan the QR code from another phone.</Note> : null}
      {request.data.pay.upiUri ? <Btn raw label={name === 'B21b-ScanToPay' ? t('Pay with UPI app') : t('Pay {amount} with UPI app', { amount: total })} onPress={() => void upi()} testID="b21-upi" /> : null}
      {name === 'B21b-ScanToPay' ? <Btn kind="ghost" label="I have paid" onPress={() => replace('B21c-PayChecking', args)} /> : <Btn kind="ghost" label="Show QR code instead" onPress={() => replace('B21b-ScanToPay', args)} />}
    </Foot>
  );
}

function Scan({ request, total }: { request: PayNow; total: string }) {
  const pay: PayRequest['pay'] = request.data?.pay ?? null;
  if (!pay) return <Note icon="info">Paying in the app is not open yet. Nothing is charged.</Note>;
  return (
    <Stack gap={12} style={{ alignItems: 'center' }}>
      <Txt raw style={{ fontSize: 32, fontWeight: '800', color: C.deep }}>
        {total}
      </Txt>
      <View style={{ padding: 14, borderRadius: 18, borderWidth: 1.5, borderColor: C.line, backgroundColor: C.white }}>
        <SvgXml xml={pay.qrSvg} width={220} height={220} />
      </View>
      <Txt raw v="b" center>
        {t('Paid to {name}', { name: pay.payee })}
      </Txt>
      <Txt raw v="small" center>
        {pay.reference}
      </Txt>
      <Note tone="warn">Pay only once.</Note>
    </Stack>
  );
}

function Checking({ request, total }: { request: PayNow; total: string }) {
  const help = useHelp();
  const [utr, setUtr] = useState('');
  return (
    <Stack gap={14}>
      <Txt raw style={{ fontSize: 32, fontWeight: '800', color: C.deep }}>
        {total}
      </Txt>
      <Note tone="warn">Do not pay again.</Note>
      <Txt v="sub">{request.note ? say(request.note) : "Our team looks for your money in Laboura's bank account by hand, so this can take some hours. Do not pay again."}</Txt>
      <Field label="12-digit UPI number" hint="Your UPI app shows it for this payment">
        <Input value={utr} onChange={(v) => setUtr(cleanUtr(v))} label="12-digit UPI number" keyboard="number-pad" max={12} testID="b21c-utr" />
      </Field>
      <Btn label="Send number" disabled={utr.length !== 12} busy={request.sendUtr.pending} onPress={() => void request.sendUtr.run(utr)} testID="b21c-send" />
      {request.utrSaved ? (
        <Note tone="good" icon="check">
          We got the number.
        </Note>
      ) : null}
      <Problems problem={request.sendUtr.error} />
      <Txt v="small">You can close the app. We tell you when we find the money.</Txt>
      <TextBtn icon="chat" label="Message us" to={help.to} />
    </Stack>
  );
}
