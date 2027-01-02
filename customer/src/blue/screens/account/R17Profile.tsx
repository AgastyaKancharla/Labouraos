import { View } from 'react-native';
import { useMe } from '../../data/useMe';
import { useReferral } from '../../data/useReferral';
import { useDetails } from '../../data/useSeeker';
import { t } from '../../i18n';
import { money } from '../../i18n/format';
import { Card, Grid, Li, Screen, TextBtn } from '../../ui';
import { BlueTag, cardSet, Loaded, MenuTile, ProfileHead, Stats, useRewardPaise } from './parts';
import { amountOf } from './partner';

/** R17: the partner's own page. */
export default function R17Profile() {
  const me = useMe('referral_partner');
  const ref = useReferral(me.profileId);
  const details = useDetails(me.profileId);
  const reward = useRewardPaise();
  const home = ref.home.data;
  const area = details.data?.values.locality;
  return (
    <Screen tabs={['ref', 'profile']}>
      <ProfileHead name={home?.name ?? me.profile?.displayName ?? ''} line={[t('Referral partner'), typeof area === 'string' && area ? t(area) : null].filter(Boolean).join(', ')} back="R10-Home" edit="R02-AboutYou">
        {home?.code ? <BlueTag text={t('Code {code}', { code: home.code })} /> : null}
      </ProfileHead>
      <View style={{ gap: 14, marginTop: -42, paddingHorizontal: 18, paddingBottom: 18 }}>
        <Loaded of={[me, ref.home]}>
          <Stats
            stats={[
              { value: ref.people.data ? String(ref.people.data.length) : '–', label: 'My People', to: 'R14-People' },
              { value: amountOf(home?.money.paidPaise ?? null), label: 'Paid', to: 'R15-Earnings' },
              { value: amountOf(ref.comingPaise), label: 'Coming', to: 'R15-Earnings' },
            ]}
          />
          <Grid cols={2}>
            <MenuTile icon="bank" tone="navy" title="Payout account" sub="Where money goes" to="R16-PayoutAccount" testID="r17-account" />
            <MenuTile icon="gift" tone="good" title="Refer someone" sub={reward ? t('Earn {amount}', { amount: money(reward) }) : t('Share your link')} raw to="R11-Refer" testID="r17-refer" />
          </Grid>
          <Card kind="set" style={cardSet}>
            <Li icon="user" title="My details" to="R02-AboutYou" testID="r17-details" />
            <Li icon="gear" title="Settings" to="J49-Settings" testID="r17-settings" />
            <Li icon="help" title="Help & Support" to="H01-Help" testID="r17-help" />
            <Li icon="info" title="About Laboura" to="H09-About" last testID="r17-about" />
          </Card>
        </Loaded>
        <TextBtn label="Logout" icon="logout" tone="red" to="H10-Logout" testID="r17-logout" />
      </View>
    </Screen>
  );
}
