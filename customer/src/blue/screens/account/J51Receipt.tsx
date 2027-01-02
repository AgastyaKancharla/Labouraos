import { Share, View } from 'react-native';
import { openReceiptPage } from '@/sheet/links';
import { say } from '../../data/core';
import { useMe } from '../../data/useMe';
import { paymentLine, usePayments } from '../../data/usePayments';
import { useSupport } from '../../data/useSupport';
import { t } from '../../i18n';
import { dayTime, money } from '../../i18n/format';
import { useParams } from '../../nav';
import { C } from '../../theme';
import { Btn, Card, Empty, Foot, Hero, Lift, Logo, Row, Screen, Tile, Txt } from '../../ui';
import { Loaded } from './parts';

const Fact = ({ label, value }: { label: string; value: string }) => (
  <Row between style={{ alignItems: 'flex-start', paddingVertical: 11, borderBottomWidth: 1, borderStyle: 'dashed', borderBottomColor: C.edge }}>
    <Txt v="small">{label}</Txt>
    <Txt v="b" raw style={{ flex: 1, textAlign: 'right', fontSize: 15 }}>
      {value}
    </Txt>
  </Row>
);

/** J51: one payment as the server keeps it. The paper with the numbers is the server's receipt page. */
export default function J51Receipt() {
  const me = useMe('job_seeker');
  const { payment } = useParams();
  const payments = usePayments(me.profileId);
  const { company, email } = useSupport();
  const p = payment ? payments.data?.paid.find((x) => x.id === payment) : payments.data?.paid[0];
  const page = p?.receiptUrl ?? p?.invoiceUrl ?? null;
  return (
    <Screen
      bg="#EEF3FC"
      foot={
        p ? (
          <Foot>
            {page ? <Btn label="Download PDF" icon="download" onPress={() => void openReceiptPage(page)} testID="j51-pdf" /> : null}
            <Btn
              label="Share"
              icon="share"
              kind="ghost"
              testID="j51-share"
              onPress={() => void Share.share({ message: [t('Paid to Laboura'), money(p.amountPaise), dayTime(p.paidAt), p.code].filter(Boolean).join('\n') }).catch(() => undefined)}
            />
          </Foot>
        ) : null
      }
    >
      <Hero title="Receipt" back="J50-Payments" />
      <Lift>
        <Loaded of={[me, payments]}>
          {p ? (
            <Card gap={0} style={{ paddingHorizontal: 20, paddingBottom: 22 }}>
              <View style={{ alignItems: 'center', gap: 4, paddingTop: 14, paddingBottom: 14 }}>
                <Tile n="check" tone="good" shape="round" size={58} />
                <Txt v="small" style={{ fontWeight: '700', color: C.good }}>
                  Paid to Laboura
                </Txt>
                <Txt v="pay" raw style={{ fontSize: 46 }}>
                  {money(p.amountPaise)}
                </Txt>
              </View>
              <Fact label="Date" value={dayTime(p.paidAt)} />
              {p.code ? <Fact label="Receipt number" value={p.code} /> : null}
              {p.referenceLast4 ? <Fact label="UPI number" value={`•••• ${p.referenceLast4}`} /> : null}
              <Fact label="Paid by" value={[me.profile?.displayName, me.profile?.code].filter(Boolean).join('\n')} />
              <Fact label="What for" value={say(paymentLine(p.kind))} />
              {company ? (
                <Row gap={12} style={{ paddingTop: 16, alignItems: 'flex-start' }}>
                  <Logo width={44} />
                  <View style={{ flex: 1 }}>
                    <Txt v="h3" raw>
                      {company.legalName}
                    </Txt>
                    <Txt v="small" raw>
                      {[company.registeredOffice, company.gstin ? `GSTIN ${company.gstin}` : null, email].filter(Boolean).join('\n')}
                    </Txt>
                  </View>
                </Row>
              ) : null}
            </Card>
          ) : (
            <Card>
              <Empty shape="paper" title="No receipt here" sub="A receipt shows after a payment is confirmed." action={<Btn label="See payments" to="J50-Payments" />} />
            </Card>
          )}
        </Loaded>
      </Lift>
    </Screen>
  );
}
