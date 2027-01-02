import { View } from 'react-native';
import Constants from 'expo-constants';
import { LANGUAGES } from '@/i18n';
import { useLanguage, useMe, HOME } from '../../state/session';
import { t } from '../../i18n';
import { Avatar, Card, Hero, Icon, Li, Lift, Logo, Screen, Txt, Row } from '../../ui';
import { C } from '../../theme';
import { Cap, cardSet, EDIT_OF, ROLE_WORDS, useWho } from './parts';
import { useSupport } from '../../data/useSupport';

/** J49: settings of every side (job seeker, business, partner). */
export default function J49Settings() {
  const { role, name } = useWho();
  const { me } = useMe();
  const { language } = useLanguage();
  const { company } = useSupport();
  const version = Constants.expoConfig?.version ?? '';
  return (
    <Screen>
      <Hero title="Settings" back={role ? HOME[role] : null} />
      <Lift gap={14}>
        {role ? (
          <Card kind="up" row to={EDIT_OF[role]} gap={14} label="Edit my profile" testID="j49-edit">
            <Avatar name={name || '?'} size={56} />
            <View style={{ flex: 1 }}>
              <Txt v="b" raw>
                {name}
              </Txt>
              <Txt v="small">Edit my profile</Txt>
            </View>
            <Icon n="chev" size={18} color={C.arrow} />
          </Card>
        ) : null}
        <Cap>App</Cap>
        <Card kind="set" style={cardSet}>
          <Li icon="globe" title="Language" sub={LANGUAGES.find((l) => l.code === language)?.name} rawSub to="S02-Language" params={{ from: 'settings' }} testID="j49-language" />
          <Li icon="bell" tone="warn" title="Alerts" sub="Jobs, interviews, offers" to="H13-AlertSettings" last testID="j49-alerts" />
        </Card>
        <Cap>Account</Cap>
        <Card kind="set" style={cardSet}>
          <Li icon="phone" tone="navy" title="Mobile number" sub={me?.phoneLast4 ? `+91 ••••••${me.phoneLast4}` : ''} rawSub to="H12-ChangeNumber" testID="j49-number" />
          <Li icon="shield" tone="good" title="My permissions" sub="See, change or stop" to={role === 'business' ? 'B41-MyPermissions' : 'H15-MyPermissions'} testID="j49-permissions" />
          <Li icon="swap" title="Switch profile" sub={role ? t('Now: {who}', { who: t(ROLE_WORDS[role]) }) : ''} rawSub to="H14-SwitchProfile" testID="j49-switch" />
          <Li icon="trash" tone="bad" title="Delete account" to="H11-DeleteAccount" last testID="j49-delete" />
        </Card>
        <View style={{ marginTop: 'auto', paddingTop: 8, alignItems: 'center', gap: 4 }}>
          <Logo width={44} />
          <Row gap={4} wrap style={{ justifyContent: 'center' }}>
            {company?.legalName ? (
              <Txt v="small" raw>
                {`${company.legalName}, `}
              </Txt>
            ) : null}
            <Txt v="small">{t('version {n}', { n: version })}</Txt>
          </Row>
        </View>
      </Lift>
    </Screen>
  );
}
