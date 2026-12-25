import { Linking } from 'react-native';
import { PRIVACY_URL } from '@/screens/Privacy';
import { Btn, Card, Col, Header, Note, Screen, Txt } from '../ui';

/**
 * Privacy, in the connected build: opens without signing in. It says only what this build really does and
 * sends the person to Laboura's public privacy policy (the same address the present app opens). The sample
 * page's summary of the new terms is not shown here: those terms are not in force yet.
 */
const IN_THIS_APP: readonly { title: string; text: string }[] = [
  { title: 'What this app takes', text: 'Your mobile number, and the answers you type when you sign up: your name, date of birth, gender, work, area, salary and languages, or your business details.' },
  { title: 'For your checks', text: 'With your permission: a selfie and your government ID. A business may be asked for a photo of the shop and its place on the map. The camera and your location are used only when you tap for them.' },
  { title: 'What it is used for', text: 'To register you with Laboura, to check that it is really you, and to let our team call you about jobs or staff.' },
  { title: 'Payments', text: 'If you pay Laboura, you pay by UPI from your own UPI app. This app never asks for your UPI PIN, card number or bank password.' },
  { title: 'Your choices', text: 'You can ask us to delete your account from the Me or Account page, or by calling Laboura.' },
];

export default function LiveX4Privacy() {
  return (
    <Screen header={<Header back title="Privacy" sub="You can read this before you sign up" />} testID="x4-privacy-live">
      <Card variant="soft">
        <Txt v="h2">In this app</Txt>
        <Col gap={8}>
          {IN_THIS_APP.map((row) => (
            <Col key={row.title} gap={4}>
              <Txt v="small" w={700}>{row.title}</Txt>
              <Txt v="tiny" muted>{row.text}</Txt>
            </Col>
          ))}
        </Col>
      </Card>
      <Note tone="info">{"The full privacy policy is on Laboura's website. It opens in your browser."}</Note>
      <Btn label="Read the privacy policy" onPress={() => void Linking.openURL(PRIVACY_URL)} testID="x4-privacy-open" />
    </Screen>
  );
}
