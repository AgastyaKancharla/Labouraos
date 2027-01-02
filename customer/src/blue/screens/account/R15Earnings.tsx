import { View } from 'react-native';
import { useMe } from '../../data/useMe';
import { useReferral } from '../../data/useReferral';
import { t } from '../../i18n';
import { day, money } from '../../i18n/format';
import { C } from '../../theme';
import { Body, Card, Grid, Icon, Li, Note, Screen, Tag, Tile, Top, Txt } from '../../ui';
import { Loaded } from './parts';
import { amountOf } from './partner';

/** R15: every reward, from the server. */
export default function R15Earnings() {
  const me = useMe('referral_partner');
  const ref = useReferral(me.profileId);
  const view = ref.earnings.data;
  return (
    <Screen top={<Top title="Earnings" back={null} />} tabs={['ref', 'earn']}>
      <Body>
        <Loaded of={[me, ref.earnings, ref.home]}>
          <Grid cols={2}>
            <Card kind="deep" gap={2} style={{ flexGrow: 1 }}>
              <Txt v="small" style={{ color: C.onBlue }}>
                Paid to you
              </Txt>
              <Txt raw exact style={{ fontSize: 32, fontWeight: '800', color: C.white }}>
                {amountOf(ref.home.data?.money.paidPaise ?? null)}
              </Txt>
            </Card>
            <Card kind="tint" gap={2} style={{ flexGrow: 1 }}>
              <Txt v="small">Coming</Txt>
              <Txt raw exact style={{ fontSize: 32, fontWeight: '800', color: C.deep }}>
                {amountOf(ref.comingPaise)}
              </Txt>
            </Card>
          </Grid>
          {view?.lines.length ? (
            <View>
              {view.lines.map((l, i) => (
                <Li
                  key={`${l.firstName}-${i}`}
                  left={<Tile n={l.status === 'paid' ? 'check' : 'clock'} tone={l.status === 'paid' ? 'good' : 'warn'} shape="round" />}
                  title={t('{name} joined', { name: l.firstName })}
                  raw
                  sub={l.joinedOn ? day(l.joinedOn) : undefined}
                  right={
                    <View style={{ alignItems: 'flex-end', gap: 3 }}>
                      <Txt v="b" raw>
                        {money(l.amountPaise)}
                      </Txt>
                      <Tag tone={l.status === 'paid' ? 'good' : 'warn'}>{l.status === 'paid' ? 'Paid' : 'Coming'}</Tag>
                    </View>
                  }
                  last={i === view.lines.length - 1}
                />
              ))}
            </View>
          ) : (
            <Note icon="info">No rewards yet. One comes when a person you sent joins a job.</Note>
          )}
          <Card row to="R16-PayoutAccount" gap={12} label="Payout account" testID="r15-account">
            <Tile n="bank" shape="round" />
            <View style={{ flex: 1 }}>
              <Txt v="b">Payout account</Txt>
              <Txt v="small" raw={Boolean(view?.payoutDetails)}>
                {view?.payoutDetails ? view.payoutDetails.masked : 'Where your money goes'}
              </Txt>
            </View>
            <Icon n="chev" size={20} color={C.arrow} />
          </Card>
        </Loaded>
      </Body>
    </Screen>
  );
}
