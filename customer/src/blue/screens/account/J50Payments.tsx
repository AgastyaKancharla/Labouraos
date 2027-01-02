import { View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { openReceiptPage } from '@/sheet/links';
import { useMe } from '../../data/useMe';
import { paymentLine, usePayments } from '../../data/usePayments';
import { useHome } from '../../data/useSeeker';
import { say } from '../../data/core';
import { t } from '../../i18n';
import { day, dayTime, money } from '../../i18n/format';
import { C } from '../../theme';
import { Btn, Card, Hero, Icon, Li, Lift, Note, Row, Screen, Tag, Txt } from '../../ui';
import { Cap, cardSet, Loaded } from './parts';

function Ring({ left, total }: { left: number; total: number }) {
  const around = 2 * Math.PI * 47;
  return (
    <View style={{ width: 112, height: 112 }} accessible accessibilityRole="image" accessibilityLabel={t('{n} of {max} days left', { n: left, max: total })}>
      <Svg width={112} height={112}>
        <Circle cx={56} cy={56} r={47} fill="none" stroke="#E2EAF9" strokeWidth={11} />
        <Circle cx={56} cy={56} r={47} fill="none" stroke={C.royal} strokeWidth={11} strokeLinecap="round" strokeDasharray={`${total ? (around * left) / total : 0} ${around}`} transform="rotate(-90 56 56)" />
      </Svg>
      <View style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' }}>
        <Txt raw exact style={{ fontSize: 32, fontWeight: '800', lineHeight: 1.1, color: C.navy }}>
          {left}
        </Txt>
        <Txt v="small" style={{ fontWeight: '700' }}>
          days left
        </Txt>
      </View>
    </View>
  );
}

/** J50: what was paid, what is due and the money back. Every amount is the server's. */
export default function J50Payments() {
  const me = useMe('job_seeker');
  const payments = usePayments(me.profileId);
  const home = useHome(me.profileId, 'job_seeker');
  const h = home.data;
  const view = payments.data;
  const g = h?.guarantee;
  const left = g?.status === 'running' && g.day !== null ? Math.max(0, g.totalDays - g.day + 1) : null;
  const fee = view?.paid.find((p) => p.kind === 'job_seeker_fee');
  const full = h?.money ? h.money.state === 'full' : h?.payment.status === 'paid';
  return (
    <Screen>
      <Hero title="Payments" back="J45-Profile" />
      <Lift gap={14}>
        <Loaded of={[me, payments, home]}>
          <Card kind="up" gap={14} style={{ padding: 18 }}>
            <Row gap={18}>
              {left !== null && g ? <Ring left={left} total={g.totalDays} /> : null}
              <View style={{ flex: 1, gap: 4 }}>
                {fee ? (
                  <>
                    <Tag tone="good" icon="check" style={{ alignSelf: 'flex-start' }}>
                      Paid
                    </Tag>
                    <Txt v="pay" raw style={{ fontSize: 36 }}>
                      {money(fee.amountPaise)}
                    </Txt>
                    {full ? <Txt v="small">One time. Nothing more to pay.</Txt> : null}
                  </>
                ) : (
                  <>
                    <Txt v="b">{h?.payment.status === 'confirming' ? 'We are checking your payment' : 'Nothing paid yet'}</Txt>
                    <Txt v="small">{h?.payment.status === 'confirming' ? 'Do not pay again.' : 'You pay one time, at your first Apply.'}</Txt>
                  </>
                )}
              </View>
            </Row>
            {fee && left !== null && g?.endsOn ? <Note tone="good" icon="refresh">{t('No suitable offer by {date}? You can get {fee} back.', { date: day(g.endsOn), fee: money(fee.amountPaise) })}</Note> : null}
          </Card>
          {view?.due.map((due) => (
            <Card key={due.id} kind="hot">
              <Row between>
                <Txt v="b" raw>
                  {say(paymentLine(due.kind))}
                </Txt>
                <Txt v="b" raw>
                  {money(due.amountPaise)}
                </Txt>
              </Row>
              <Btn label="See how to pay" to="J20b-PayPopup" testID="j50-due" />
            </Card>
          ))}
          {view?.paid.length ? (
            <>
              <Cap>Your payments</Cap>
              <Card kind="set" style={cardSet}>
                {view.paid.map((p, i) => (
                  <Li
                    key={p.id}
                    icon="rupee"
                    tone="navy"
                    title={say(paymentLine(p.kind))}
                    raw
                    sub={dayTime(p.paidAt)}
                    right={
                      <Row gap={8}>
                        <Txt v="b" raw>
                          {money(p.amountPaise)}
                        </Txt>
                        <Icon n="chev" size={18} color={C.arrow} />
                      </Row>
                    }
                    to="J51-Receipt"
                    params={{ payment: p.id }}
                    last={i === view.paid.length - 1}
                    testID={`pay-${p.id}`}
                  />
                ))}
              </Card>
            </>
          ) : null}
          <Cap>Money back</Cap>
          <Card kind="set" style={cardSet}>
            <Li icon="bank" title="Money back account" sub={view?.payoutDetails ? view.payoutDetails.masked : t('UPI ID or bank, in your name')} rawSub to="J52-MoneyBackAccount" last={!view?.refunds.length && !h?.refund} testID="j50-account" />
            {view?.refunds.length || h?.refund ? <Li icon="refresh" tone="good" title="Money back status" sub="See where it is" to="J41-MoneyBackStatus" last testID="j50-status" /> : null}
          </Card>
          {view?.paid.some((p) => p.invoiceUrl) ? <Btn label="See invoice" kind="ghost" onPress={() => void openReceiptPage(view.paid.find((p) => p.invoiceUrl)!.invoiceUrl!)} /> : null}
          <Note icon="shield" style={{ marginTop: 'auto' }}>
            Never pay anyone outside this app.
          </Note>
        </Loaded>
      </Lift>
    </Screen>
  );
}
