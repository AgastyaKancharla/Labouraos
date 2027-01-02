/** B36: what is due and what was paid. B37: one invoice. Only the owner sees money. */
import { Share, View } from 'react-native';
import type { PaymentsView } from '@/api/types';
import { openReceiptPage } from '@/sheet/links';
import { paymentLine, usePayments } from '../../data/usePayments';
import { useTeamMessage } from '../../data/useTeamMessage';
import { useFlags } from '../../data/useFlags';
import { amount } from '../../data/words';
import { say } from '../../data/core';
import { t } from '../../i18n';
import { day } from '../../i18n/format';
import { useScreenName } from '../../nav';
import { Body, Btn, Card, Empty, Foot, Li, Note, Screen, Stack, Top, Txt, toast } from '../../ui';
import { Loaded, Pair, Plain, Problems, useBizMe, useParam } from './parts';

export default function B36Payments() {
  const me = useBizMe();
  const name = useScreenName();
  const payments = usePayments(me.owner ? me.profileId : '');
  const id = useParam('payment');
  const title = name === 'B37-Invoice' ? 'Invoice' : 'Payments and invoices';
  if (me.data && !me.owner) return <Plain title={title} head="Only the owner of the business can see this." back="B34-Profile" />;
  if (name === 'B37-Invoice') {
    const paid = payments.data?.paid.find((p) => p.id === id) ?? null;
    if (paid) return <Invoice p={paid} />;
    if (payments.data) return <Plain title="Invoice" head="This payment is not on your list." button="See payments" to="B36-Payments" back="B36-Payments" />;
  }
  return (
    <Screen top={<Top title={title} back={name === 'B37-Invoice' ? 'B36-Payments' : 'B34-Profile'} />}>
      <Body gap={14}>
        <Loaded load={payments}>{(data) => <List data={data} />}</Loaded>
      </Body>
    </Screen>
  );
}

const when = (iso: string) => day(iso);

function List({ data }: { data: PaymentsView }) {
  if (data.due.length === 0 && data.paid.length === 0 && data.refunds.length === 0) return <Empty shape="paper" title="No payments yet" sub="What you pay shows here, with its invoice." />;
  return (
    <>
      {data.due.map((d) => (
        <Card key={d.id} kind="tint" gap={8}>
          <Pair label={say(paymentLine(d.kind))} value={amount(d.amountPaise)} />
          {d.payPageToken ? <Btn label="Pay now" to="B21-Pay" params={{ due: d.id }} testID={`b36-pay-${d.id}`} /> : <Btn kind="ghost" label="Message us" to="H04-Chat" />}
        </Card>
      ))}
      {data.paid.length ? (
        <View>
          <Txt v="h3">Paid</Txt>
          {data.paid.map((p, i) => (
            <Li key={p.id} raw title={say(paymentLine(p.kind))} sub={`${when(p.paidAt)}, ${amount(p.amountPaise)}`} to="B37-Invoice" params={{ payment: p.id }} last={i === data.paid.length - 1} />
          ))}
        </View>
      ) : null}
      {data.refunds.map((r) => (
        <Note key={r.id} icon="rupee">
          {r.status === 'paid' ? t('{amount} was sent back to you.', { amount: amount(r.amountPaise) }) : t('{amount} is coming back to you.', { amount: amount(r.amountPaise) })}
        </Note>
      ))}
    </>
  );
}

function Invoice({ p }: { p: PaymentsView['paid'][number] }) {
  const me = useBizMe();
  const team = useTeamMessage(me.profileId);
  const company = useFlags().company?.legalName ?? '';
  const url = p.invoiceUrl ?? p.receiptUrl;
  const share = () => {
    const words = [say(paymentLine(p.kind)), amount(p.amountPaise), when(p.paidAt), p.code].filter(Boolean).join(', ');
    void Share.share({ message: words }).catch(() => undefined);
  };
  const ask = async () => {
    const out = await team.send.run(`Send the invoice of payment ${p.code ?? p.id}`);
    if (out.ok) toast('Sent. The answer comes in your messages.');
  };
  return (
    <Screen
      top={<Top title="Invoice" back="B36-Payments" />}
      foot={
        <Foot>
          {url ? <Btn label={p.invoiceUrl ? 'Download PDF' : 'See the receipt'} onPress={() => void openReceiptPage(url)} testID="b37-open" /> : null}
          {!p.invoiceUrl && team.available ? <Btn kind="ghost" label="Ask us for the invoice" busy={team.send.pending} onPress={() => void ask()} /> : null}
          <Btn kind="ghost" icon="share" label="Share" onPress={share} />
        </Foot>
      }
    >
      <Body gap={10}>
        <Stack gap={2}>
          <Txt raw v="h1">
            {amount(p.amountPaise)}
          </Txt>
          <Txt raw v="sub">
            {say(paymentLine(p.kind))}
          </Txt>
        </Stack>
        <Card gap={2}>
          {p.code ? <Pair label={t('Number')} value={p.code} /> : null}
          <Pair label={t('Date')} value={when(p.paidAt)} />
          {p.method ? <Pair label={t('Paid by')} value={p.method.toUpperCase()} /> : null}
          {p.referenceLast4 ? <Pair label={t('Reference ends in')} value={p.referenceLast4} /> : null}
        </Card>
        {company ? (
          <Txt raw v="small">
            {company}
          </Txt>
        ) : null}
        <Problems problem={team.send.error} />
      </Body>
    </Screen>
  );
}
