import { isV2Connected } from '../connected';
import LiveX4Privacy from '../live/LiveX4Privacy';
import { Btn, Card, Col, Header, Li, List, Note, Screen, Txt, soon } from '../ui';

const READ_IN_FULL: readonly { title: string; sub: string }[] = [
  { title: 'Privacy policy', sub: 'What we collect, why, and how long we keep it' },
  { title: 'Terms for job seekers', sub: 'The ₹499 fee, your 3 jobs, warnings and refunds' },
  { title: 'Terms for businesses', sub: 'The two fee options, your 3 people, replacements and refunds' },
  { title: 'Terms for referral partners', sub: 'How and when ₹150 is paid' },
  { title: 'Refund and cancellation', sub: 'When you get money back, and how to ask' },
];

const IN_SHORT: readonly { title: string; text: string }[] = [
  {
    title: 'What we collect',
    text: 'Mobile number, name, date of birth, gender, work, experience, salary, languages, a live selfie, and your area. Not your exact place. From your ID we keep only its type and last 4 digits.',
  },
  {
    title: 'Who sees it',
    text: "Checked businesses see a job seeker's photo, first name, work, experience, area and salary. Nobody sees your number. Laboura's team connects both sides.",
  },
  {
    title: 'Calls and messages',
    text: 'Calls with Laboura may be recorded for safety and complaints. We message you on WhatsApp about jobs, interviews and payments. Offers are optional.',
  },
  { title: 'Payments', text: 'We keep payment and invoice records for 8 years, because the law asks.' },
];

const CHOICES: readonly { title: string; sub: string }[] = [
  { title: 'Take back a permission', sub: 'Stop WhatsApp offers, or hide your profile' },
  { title: 'Get a copy of my data', sub: 'We send it within 30 days' },
  { title: 'Correct my details', sub: 'Name, date of birth and gender follow your ID' },
];

/** Privacy: the sample page, or in the connected build the page that says only what that build does. */
export default function X4Privacy() {
  return isV2Connected() ? <LiveX4Privacy /> : <SampleX4Privacy />;
}

/** Privacy, terms and company details: a page that opens without logging in. */
function SampleX4Privacy() {
  return (
    <Screen header={<Header back title="Privacy and terms" sub="You can read this before you sign up" />} testID="x4-privacy">
      <Note tone="info">This page opens without logging in, and shows in the language you chose.</Note>

      <Card>
        <Txt v="h2">Read in full</Txt>
        <List>
          {READ_IN_FULL.map((row, i) => (
            <Li key={row.title} title={row.title} sub={row.sub} chevron last={i === READ_IN_FULL.length - 1} onPress={soon} />
          ))}
        </List>
      </Card>

      <Card variant="soft">
        <Txt v="h2">In short</Txt>
        <Col gap={8}>
          {IN_SHORT.map((row) => (
            <Col key={row.title} gap={4}>
              <Txt v="small" w={700}>
                {row.title}
              </Txt>
              <Txt v="tiny" muted>
                {row.text}
              </Txt>
            </Col>
          ))}
        </Col>
      </Card>

      <Card>
        <Txt v="h2">Your choices</Txt>
        <List>
          {CHOICES.map((row) => (
            <Li key={row.title} title={row.title} sub={row.sub} chevron onPress={soon} />
          ))}
          <Li title="Delete my account" sub="Your details are removed within 30 days" chevron last to="X3Delete" testID="x4-delete" />
        </List>
      </Card>

      <Card variant="soft" gap={6}>
        <Txt v="h2">Who we are</Txt>
        <Txt v="small" w={700}>
          LABOURA PRIVATE LIMITED
        </Txt>
        <Txt v="tiny" muted>
          {'CIN U78100KA2026PTC232414\nOffice: FFK Tower, Tilak Nagar, Jayanagar, Bengaluru\nCall 080-4831 8000 · Monday to Saturday, 9 am – 7 pm\nhello@laboura.com'}
        </Txt>
        <Txt v="small" w={700} style={{ marginTop: 6 }}>
          Grievance Officer
        </Txt>
        <Txt v="tiny" muted>
          {'Kancharla Agastya Chowdary · hello@laboura.com\nWe reply within 1 working day. If you are not satisfied, you can write to the Data Protection Board.'}
        </Txt>
      </Card>

      <Btn label="Talk to Laboura" variant="line" to="X2Help" testID="x4-help" />
    </Screen>
  );
}
