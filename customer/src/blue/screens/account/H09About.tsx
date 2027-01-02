import { Linking, View } from 'react-native';
import Constants from 'expo-constants';
import { useSupport } from '../../data/useSupport';
import { useSession } from '../../state/session';
import { t } from '../../i18n';
import { back } from '../../nav';
import { C, G } from '../../theme';
import { Body, Btn, Card, Foot, Icon, IconBtn, Logo, Row, Screen, Skyline, TextBtn, Txt, useRoom, Wordmark } from '../../ui';

const STEPS = [
  ['Tell us about you', 'Your work or your business, and your area.'],
  ['Find each other', 'Apply for jobs, or see people for your job.'],
  ['Meet at an interview', 'Fixed in the app. The business decides.'],
] as const;

/** H09: what Laboura is, and the company as the server names it. */
export default function H09About() {
  const room = useRoom();
  const { company, email, phone } = useSupport();
  const { status } = useSession();
  return (
    <Screen
      foot={
        <Foot>
          <Btn label="Website: laboura.com" icon="globe" onPress={() => void Linking.openURL('https://laboura.com').catch(() => undefined)} testID="h09-web" />
        </Foot>
      }
    >
      <View style={{ alignItems: 'center', paddingTop: room.top, paddingBottom: 64, borderBottomLeftRadius: 28, borderBottomRightRadius: 28, overflow: 'hidden', backgroundImage: G.blue }}>
        <Skyline />
        <View style={{ alignSelf: 'flex-start', paddingLeft: 12 }}>
          <IconBtn n="back" size={24} color={C.white} label="Back" onPress={() => back(status === 'signed_in' ? 'H01-Help' : undefined)} testID="back" />
        </View>
        <Logo width={92} />
        <View style={{ marginTop: 12 }}>
          <Wordmark width={170} color={C.white} />
        </View>
        <Txt center style={{ width: 260, fontWeight: '600', marginTop: 8, color: C.onBlue }}>
          The right people, right when you need them.
        </Txt>
      </View>
      <Body gap={16}>
        <Txt v="h2">How it works</Txt>
        {STEPS.map(([title, sub], i) => (
          <Row key={title} gap={14}>
            <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: C.royal, alignItems: 'center', justifyContent: 'center' }}>
              <Txt raw style={{ color: C.white, fontWeight: '800' }}>
                {i + 1}
              </Txt>
            </View>
            <View style={{ flex: 1 }}>
              <Txt v="h3">{title}</Txt>
              <Txt v="small">{sub}</Txt>
            </View>
          </Row>
        ))}
        {company ? (
          <Card kind="tint" gap={8}>
            <Txt v="h3" raw>
              {company.legalName}
            </Txt>
            {(
              [
                ['pin', company.registeredOffice],
                ['mail', email],
                ['phone', phone],
                ['doc', company.cin ? `CIN ${company.cin}` : null],
              ] as const
            ).map(([icon, text]) =>
              text ? (
                <Row key={icon} style={{ alignItems: 'flex-start' }}>
                  <Icon n={icon} size={18} color={C.soft} />
                  <Txt v="small" raw style={{ flex: 1 }}>
                    {text}
                  </Txt>
                </Row>
              ) : null,
            )}
          </Card>
        ) : null}
        <Row between>
          <TextBtn label="Terms" to="H07-Terms" testID="h09-terms" />
          <TextBtn label="Privacy" to="H08-Privacy" testID="h09-privacy" />
          <Txt v="small">{t('version {n}', { n: Constants.expoConfig?.version ?? '' })}</Txt>
        </Row>
      </Body>
    </Screen>
  );
}
