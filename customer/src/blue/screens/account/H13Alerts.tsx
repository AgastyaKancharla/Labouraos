import { Linking, View } from 'react-native';
import { say } from '../../data/core';
import { useAlertSettings } from '../../data/useAlerts';
import { allowAlerts, phoneAlertsPossible } from '../../state';
import { t } from '../../i18n';
import { C } from '../../theme';
import { Btn, Card, Hero, Icon, Li, Lift, Note, Screen, Switch, Tile, Txt, Wrong } from '../../ui';
import { usePhoneAlerts } from './hooks';
import { Cap, cardSet, Loaded, useWho } from './parts';

/** H13: which alerts come, and whether this phone really lets them through. */
export default function H13Alerts() {
  const { role } = useWho();
  const settings = useAlertSettings();
  const phone = usePhoneAlerts();
  const s = settings.data;
  const turnOn = async () => {
    if (!(await allowAlerts())) await Linking.openSettings().catch(() => undefined);
    phone.look();
  };
  const lock = <Icon n="lock" size={20} color={C.soft} />;
  return (
    <Screen>
      <Hero title="Alerts" back="J49-Settings" />
      <Lift gap={14}>
        <Card kind="up" row gap={16} style={{ padding: 18 }}>
          <Tile n="bell" tone="warn" shape="round" size={60} />
          <View style={{ flex: 1 }}>
            <Txt v="h2">Never miss an interview</Txt>
            <Txt v="small">{phone.allowed ? 'Your phone allows alerts.' : 'Keep alerts on in your phone too'}</Txt>
          </View>
        </Card>
        {phone.allowed === false ? (
          <>
            <Note tone="warn">Your phone is not letting alerts through now.</Note>
            {phoneAlertsPossible() ? <Btn label="Turn on alerts" onPress={() => void turnOn()} testID="h13-allow" /> : null}
          </>
        ) : null}
        <Loaded of={[settings]}>
          <Cap>Important, always on</Cap>
          <Card kind="set" style={cardSet}>
            <Li icon="cal" title="Interviews" sub="Times and changes" right={lock} />
            <Li icon="rupee" title="Payments" sub="Receipts and money back" right={lock} last />
          </Card>
          <Cap>You choose</Cap>
          <Card kind="set" style={cardSet}>
            {role === 'job_seeker' ? <Li icon="bag" tone="good" title="New jobs" sub="Jobs near you" right={<Switch label={t('New jobs')} on={s?.jobUpdates ?? false} disabled={settings.set.pending} onChange={(jobUpdates) => void settings.set.run({ jobUpdates })} testID="h13-jobs" />} /> : null}
            <Li icon="gift" title="Offers and news" sub="From Laboura" right={<Switch label={t('Offers and news')} on={s?.promotions ?? false} disabled={settings.set.pending} onChange={(promotions) => void settings.set.run({ promotions })} testID="h13-offers" />} last />
          </Card>
          {settings.set.error ? <Wrong raw>{say(settings.set.error)}</Wrong> : null}
          <Note icon="info">Changes are saved at once.</Note>
        </Loaded>
      </Lift>
    </Screen>
  );
}
