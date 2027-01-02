import { View } from 'react-native';
import { useFlags } from '../../data/useFlags';
import { useSupport } from '../../data/useSupport';
import { useSession } from '../../state/session';
import { t } from '../../i18n';
import { C } from '../../theme';
import { Body, Btn, Card, Foot, Icon, Line, Row, Screen, TextBtn, Tile, Top, Txt, type IconName } from '../../ui';

type Part = readonly [icon: IconName, title: string, text: string];

/** H08: the privacy page in short, with only what is true today. */
export default function H08Privacy() {
  const { flags } = useFlags();
  const { company, email } = useSupport();
  const { status } = useSession();
  const write = company?.grievanceOfficer.email ?? email;
  const sections: readonly [string, Part[]][] = [
    [
      'What we take',
      [
        ['user', 'About you', 'Name, date of birth, gender and mobile number.'],
        ['bag', 'About your work', 'Work, experience, languages, area, distance, pay and shift you want.'],
        ['id', 'To check your ID', 'Your selfie and your ID check.'],
        ['rupee', 'About payments', 'Amount, date and UPI number.'],
        ['shop', 'About a business', 'Your name, role, business name, kind, address, map pin and photo.'],
      ],
    ],
    ['Why we take it', [['search', 'To run the app', 'To find jobs or staff, fix interviews, check who you are, handle money and keep people safe.']]],
    [
      'Who sees it',
      [
        ['shop', 'Businesses', flags.blurredPhotos ? 'Before paying, they see your first name, age, work and distance. Your photo is blurred. Full name and clear photo after they pay.' : 'Before paying, they see your first name, age, work and distance, and no photo. Full name and photo after they pay.'],
        ['users', 'Laboura team', 'To help you and check complaints.'],
        ['link', 'Companies that help us', 'Payment, call, SMS and WhatsApp companies get only what they need to help us.'],
        ['eye', 'Job seekers', 'Before the interview is booked, they see the kind of business, area, pay and work. Then the name, address and who to ask for.'],
      ],
    ],
    ['What we do not keep', [['lock', 'Your full Aadhaar number', 'We keep only the last 4 digits, never the full number.']]],
    [
      'Your choices',
      [
        ['check', 'You decide', 'See or stop your permissions in Settings, then My permissions. Location is used only while the app is open.'],
        ['trash', 'Delete or ask', 'Ask for a copy, correct your details, or delete your account. The law may make us keep some records.'],
        ['help', 'Question or complaint?', write ? t('Write to {email}. Not solved? You can complain to the Data Protection Board of India.', { email: write }) : 'Message us. Not solved? You can complain to the Data Protection Board of India.'],
      ],
    ],
  ];
  const inside = status === 'signed_in';
  return (
    <Screen
      top={<Top title="Privacy Policy" back={inside ? 'H01-Help' : null} />}
      foot={
        inside ? (
          <Foot>
            <Btn label="My permissions" to="H15-MyPermissions" testID="h08-permissions" />
            <TextBtn label="Delete my account" tone="red" to="H11-DeleteAccount" testID="h08-delete" />
          </Foot>
        ) : null
      }
    >
      <Body gap={18}>
        <Card kind="deep" row gap={14}>
          <Icon n="shield" size={36} color={C.white} />
          <Txt v="h2" style={{ flex: 1, fontSize: 19, color: C.white }}>
            Your phone number is never shown to others.
          </Txt>
        </Card>
        <Btn label="Full data notice" icon="doc" kind="soft" to="L01-DataNotice" testID="h08-notice" />
        {sections.map(([title, parts], i) => (
          <View key={title} style={{ gap: 18 }}>
            {i ? <Line /> : null}
            <Txt v="h2">{title}</Txt>
            {parts.map(([icon, head, text]) => (
              <Row key={head} gap={14} style={{ alignItems: 'flex-start' }}>
                <Tile n={icon} tone={icon === 'lock' ? 'good' : 'sky'} shape="round" />
                <View style={{ flex: 1 }}>
                  <Txt v="h3">{head}</Txt>
                  <Txt v="small" style={{ fontSize: 14 }}>
                    {text}
                  </Txt>
                </View>
              </Row>
            ))}
          </View>
        ))}
      </Body>
    </Screen>
  );
}
