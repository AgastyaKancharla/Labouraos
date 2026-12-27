import { useEffect, useState, type ReactNode } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { errorText } from '@/api/errorText';
import { isApiError } from '@/api/errors';
import { meetingQueryKeys } from '@/api/meetings';
import { queryKeys } from '@/api/queryClient';
import { useI18n } from '@/i18n';
import { isUpiUri } from '@/sheet/links';
import { useStepsApi } from '@/verify/StepsApiProvider';
import type { PaymentSummary } from '@/verify/types';
import { isPayOn, isV2Connected } from '../connected';
import { useTopOn } from '../fit';
import { t2 } from '../i18n';
import { BigIcon, Btn, C, Card, Icon, Input, Note, NOTE_FG, Side, Txt, ic } from '../ui';
import { AskForCall, ErrorBody, LoadingBody, amountText } from './accountParts';

/**
 * Paying by UPI in the connected app. The money goes straight to Laboura's company account, and Laboura's Finance team
 * finds it in the bank and matches it by hand. So the app never says "paid" by itself: it shows the server's request,
 * lets the person type the UPI reference number (UTR) that helps the team, and says plainly what is being checked.
 *
 * The server's switch decides (GET /config `appPayments`). Off: no request is made and no UPI link, UPI ID or QR code
 * shows. What still shows then is where an open request stands, and the box for the UTR of a payment already made
 * (for example on a link Laboura's team sent).
 */

export type PaySwitch = 'loading' | 'on' | 'off';

/** Is paying in this app switched on now? Read again after a minute, so it can be switched off without a new app. */
export function usePaySwitch(): PaySwitch {
  const api = useCustomerApi();
  const connected = isV2Connected();
  const config = useQuery({ queryKey: queryKeys.config, queryFn: () => api.config(), staleTime: 60_000, enabled: connected });
  if (isPayOn(config.data?.appPayments)) return 'on';
  return connected && config.isLoading ? 'loading' : 'off';
}

/** GET /config `appInterviews`: off or missing on an older server. */
export function useMeetingsOn(): boolean {
  const api = useCustomerApi();
  const config = useQuery({ queryKey: queryKeys.config, queryFn: () => api.config(), staleTime: 10 * 60_000 });
  return config.data?.appInterviews === true;
}

/** 409 PAYMENTS_OFF: the switch went off meanwhile. Nothing was asked and nothing was charged. */
export function isPaymentsOff(err: unknown): boolean {
  return isApiError(err) && err.code === 'PAYMENTS_OFF';
}

/** While a payment is not matched yet the page looks again by itself. */
export const LOOK_AGAIN_MS = 15_000;

// ------------------------------------------------------------------ the server's request, to pay

interface UpiCardProps {
  amountPaise: number;
  qrSvg: string;
  upiUri: string | null;
  /** Who the money goes to, as the server names it. */
  payee?: string | null;
  checking: boolean;
  onCheck: () => void;
}

/** The QR code and the link of the server's own request. Opening the UPI app changes nothing here: the bank does. */
export function UpiCard({ amountPaise, qrSvg, upiUri, payee, checking, onCheck }: UpiCardProps) {
  const [noUpiApp, setNoUpiApp] = useState(false);
  const open = async (uri: string) => {
    setNoUpiApp(false);
    try {
      if (!isUpiUri(uri)) throw new Error("not a UPI link");
      await Linking.openURL(uri);
    } catch {
      setNoUpiApp(true);
    }
  };
  const amount = amountText(amountPaise);
  return (
    <Card variant="focus" gap={12} testID="p1-qr">
      <Txt v="big" center>
        {t2('Scan to pay {amount}', { amount })}
      </Txt>
      <View style={styles.qr} accessible accessibilityLabel={t2('UPI QR code for {amount}', { amount })}>
        <SvgXml xml={qrSvg} width={220} height={220} />
      </View>
      {payee ? (
        <Txt v="note" center testID="p1-payee">
          {t2('The money goes to {payee}', { payee })}
        </Txt>
      ) : null}
      {upiUri ? <Btn label="Pay with a UPI app" size="lg" onPress={() => void open(upiUri)} testID="p1-upi" /> : null}
      {noUpiApp ? <Note tone="warn">No UPI app opened. Scan the QR code from another phone.</Note> : null}
      <Txt v="note" center>
        {t2('Pay {amount} exactly, and only once. A different amount cannot be matched.', { amount })}
      </Txt>
      <Txt v="note" center testID="p1-waiting">
        {"Our team checks Laboura's bank account by hand, so this can take time. If you have paid, do not pay again: it shows here once our team finds it in the bank."}
      </Txt>
      <Btn label={checking ? 'Checking…' : 'Check again'} variant="line" disabled={checking} onPress={onCheck} testID="p1-check" />
    </Card>
  );
}

// ------------------------------------------------------------------ "I have paid": the UPI reference number

/** Digits only, 12 at most: the UPI reference number (UTR). */
export function cleanUtr(text: string): string {
  return text.replace(/\D/g, '').slice(0, 12);
}

interface UtrFormProps {
  token: string;
  /** True: a number was given before, and this one takes its place. */
  again?: boolean;
  onSaved: () => void;
}

/** The person has paid: the 12-digit UPI reference number helps the team find the money. It is never proof of payment. */
export function UtrForm({ token, again = false, onSaved }: UtrFormProps) {
  const { t } = useI18n();
  const steps = useStepsApi();
  const [utr, setUtr] = useState('');
  const send = useMutation({ mutationFn: () => steps.utrHint(token, utr), onSuccess: onSaved });
  const gone = isApiError(send.error) && (send.error.status === 404 || send.error.status === 409);
  return (
    <Card gap={10} testID="pay-utr">
      <Txt v="h2">{again ? 'Correct the reference number' : 'Already paid?'}</Txt>
      <Txt v="note">
        {again
          ? 'Type the 12-digit UPI reference number (UTR) again, as your UPI app shows it for this payment.'
          : 'Do not pay again. Type the 12-digit UPI reference number (UTR) your UPI app shows for this payment. It helps our team find your money.'}
      </Txt>
      <Input label="UPI reference number (12 digits)" value={utr} onChangeText={(text) => setUtr(cleanUtr(text))} keyboardType="number-pad" maxLength={14} testID="pay-utr-input" />
      {send.isError ? (
        <Note tone="bad">
          <Txt v="note" color={NOTE_FG.bad} testID="pay-utr-error">
            {gone ? 'This payment is no longer waiting. Open this page again to see where it stands.' : errorText(t, send.error)}
          </Txt>
        </Note>
      ) : null}
      <Btn label={send.isPending ? 'Sending…' : 'I have paid. Send the number'} disabled={utr.length !== 12 || send.isPending} onPress={() => send.mutate()} testID="pay-utr-send" />
    </Card>
  );
}

// ------------------------------------------------------------------ one request, wherever it stands

/** The state of one payment request, from the pay page the server made for it. */
export function useAskedPayment(token: string | null) {
  const steps = useStepsApi();
  return useQuery({
    queryKey: ['verify', 'pay-summary', token],
    queryFn: () => steps.paymentSummary(token!),
    enabled: token !== null,
    retry: false,
    refetchOnMount: 'always',
    refetchInterval: (q) => (q.state.data?.state === 'pending' || q.state.data?.state === 'confirming' ? LOOK_AGAIN_MS : false),
  });
}

/** Everything that shows this profile's money is asked again. */
export function useRefreshMoney(profileId: string): () => void {
  const client = useQueryClient();
  return () => {
    void client.invalidateQueries({ queryKey: queryKeys.payments(profileId) });
    void client.invalidateQueries({ queryKey: queryKeys.home(profileId) });
    void client.invalidateQueries({ queryKey: queryKeys.firstHire(profileId) });
    void client.invalidateQueries({ queryKey: meetingQueryKeys.matches(profileId) });
  };
}

interface AskedPaymentProps {
  token: string;
  profileId: string;
  /** The request's own QR code and UPI link may show here (paying is on, and this person may pay). */
  canPay: boolean;
  /** Paying happens on another page (the job seeker's terms come first): what "pay" opens. */
  onPay?: () => void;
  /** Shown first once the answer has come (the amount and what it is for). */
  children?: (summary: PaymentSummary) => ReactNode;
}

/**
 * One payment request in every state the server knows: asked, being checked by Laboura's team, paid, or closed. The
 * server has no state for "wrong amount" or "not found" (a person at Laboura sorts those out), so while it is being
 * checked the page says what to do in both cases, and never asks for the money again by itself.
 */
export function AskedPayment({ token, profileId, canPay, onPay, children }: AskedPaymentProps) {
  const asked = useAskedPayment(token);
  const refreshMoney = useRefreshMoney(profileId);
  // Only after the person says Laboura's team asked for it: the way to pay shows again beside a payment being checked.
  const [payAgain, setPayAgain] = useState(false);
  const [correcting, setCorrecting] = useState(false);
  const s = asked.data;
  // The page gets much shorter once the number is sent: it opens at its top, where the state of the payment stands.
  useTopOn(s?.state ?? null, false);
  const received = s?.state === 'received';
  useEffect(() => {
    if (received) refreshMoney();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [received]);

  if (!s) {
    const gone = isApiError(asked.error) && asked.error.status === 404;
    if (gone) return <Closed profileId={profileId} />;
    return asked.isError ? <ErrorBody error={asked.error} onRetry={() => void asked.refetch()} /> : <LoadingBody />;
  }

  const again = () => void asked.refetch();
  const saved = () => {
    setCorrecting(false);
    setPayAgain(false);
    again();
    refreshMoney();
  };
  let body: ReactNode;
  if (received) {
    body = (
      <Card variant="focus" tone="good" gap={10}>
        <BigIcon bg={C.green100} d={ic.check} color={C.green} />
        <Txt v="h2" center testID="pay-received">
          {"Paid. The money is in Laboura's bank."}
        </Txt>
      </Card>
    );
  } else if (s.state === 'closed' || s.stopped) body = <Closed profileId={profileId} />;
  else if (s.underReview) {
    body = (
      <Note tone="info">
        <Txt v="note" color={NOTE_FG.info} testID="pay-review">
          Our team is checking your details first. Nothing needs to be paid now.
        </Txt>
      </Note>
    );
  } else {
    const checking = s.state === 'confirming';
    const showPay = canPay && s.pay !== null && (!checking || payAgain);
    body = (
      <>
        {checking ? (
          <Card variant="focus" gap={10} testID="pay-checking">
            <BigIcon bg={C.amber100} d={ic.clock} color={C.amberText} />
            <Txt v="big" center>Our team is checking your payment</Txt>
            <Txt v="note" center>
              {"We have your UPI reference number. Our team looks for the money in Laboura's bank account by hand, so this can take time. It shows as paid only when they find it."}
            </Txt>
            <Txt v="note" w={700} center color={C.navy}>
              Do not pay again.
            </Txt>
            <Txt v="tiny" muted center testID="pay-checking-help">
              If this still shows tomorrow, or you paid a different amount, ask us to call you.
            </Txt>
            <Side>
              <Btn label={asked.isFetching ? 'Checking…' : 'Check again'} variant="line" disabled={asked.isFetching} onPress={again} testID="pay-check" />
              {correcting ? null : <Btn label="Correct the reference number" variant="ghost" onPress={() => setCorrecting(true)} testID="pay-correct" />}
              {(canPay || onPay) && !payAgain ? <Btn label="Our team asked me to pay again" variant="ghost" onPress={onPay ?? (() => setPayAgain(true))} testID="pay-again" /> : null}
            </Side>
          </Card>
        ) : null}
        {showPay ? <UpiCard amountPaise={s.pay!.amountPaise} qrSvg={s.pay!.qrSvg} upiUri={s.pay!.upiUri} payee={s.pay!.payeeName} checking={asked.isFetching} onCheck={again} /> : null}
        {!checking || correcting || payAgain ? <UtrForm token={token} again={checking && !payAgain} onSaved={saved} /> : null}
        {checking ? <AskForCall profileId={profileId} topic="payment" note={null} variant="line" testID="pay-call" /> : null}
      </>
    );
  }
  return (
    <>
      {children?.(s)}
      {body}
    </>
  );
}

/** The request is closed (replaced, or stopped by Laboura): the one thing to do is not to pay on it. */
function Closed({ profileId }: { profileId: string }) {
  return (
    <>
      <Note tone="warn">
        <Txt v="note" color={NOTE_FG.warn} testID="pay-closed">
          This payment request is closed. Do not pay on it. If you have already paid, ask us to call you.
        </Txt>
      </Note>
      <AskForCall profileId={profileId} topic="payment" testID="pay-call" />
    </>
  );
}

/** "Paying for": which of the person's own profiles this money is for (one account can have more than one). */
export function PayingFor({ name, code }: { name: string; code?: string | null }) {
  return (
    <View style={styles.forRow} testID="pay-for">
      <Icon d={ic.user} size={16} color={C.grey} />
      <Txt v="small" muted style={{ flex: 1 }}>
        {t2('For {who}', { who: [name, code].filter(Boolean).join(' · ') })}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  qr: { alignItems: 'center', paddingVertical: 8 },
  forRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
