import { useNav, useParams } from '../nav';
import { BigIcon, Btn, C, Col, Header, Num, Row, Screen, Txt, soon } from '../ui';

interface Problem {
  title: string;
  sub: string;
  head: string;
  msg: string;
  bg: string;
  fg: string;
  icon: string;
  tips: readonly string[];
  /** The main button's words; empty when the case has none. */
  main: string;
  second: string;
}

const NO_NETWORK: Problem = {
  title: 'You are offline',
  sub: 'Your answers are saved on the phone',
  head: 'No internet right now',
  msg: 'We saved everything you typed. It sends by itself when the internet is back.',
  bg: C.soft,
  fg: C.blue,
  icon: 'M2 9a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M12 20h.01M3 3l18 18',
  tips: ['Move near a window or step outside', 'Check mobile data is on', 'Or connect to Wi-Fi'],
  main: 'Try again',
  second: 'Talk to Laboura',
};

const PROBLEMS: Partial<Record<string, Problem>> = {
  'No network': NO_NETWORK,
  'ID mismatch': {
    title: 'ID check',
    sub: 'Step 2 of 2',
    head: 'The name does not match',
    msg: 'Your Aadhaar says "Ravi Kumar S". You typed "Ravi Kumar". A Laboura team lead will check it today. You can keep filling your details.',
    bg: C.amber100,
    fg: C.amberText,
    icon: 'M12 8v5M12 16h.01M12 3l9 16H3z',
    tips: ['Use the name exactly as on Aadhaar', 'Or wait, we call you within 1 working day'],
    main: 'Use the Aadhaar name',
    second: 'Talk to Laboura',
  },
  'Selfie rejected': {
    title: 'Live selfie',
    sub: 'Step 1 of 2',
    head: 'Please take the selfie again',
    msg: 'We could not see your face clearly. Businesses need a clear photo to trust you.',
    bg: C.amber100,
    fg: C.amberText,
    icon: 'M4 8h3l2-3h6l2 3h3v12H4zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
    tips: ['Face the light, not a window behind you', 'Take off cap and sunglasses', 'Only you in the photo'],
    main: 'Take selfie again',
    second: 'Need help?',
  },
  'Under 18': {
    title: 'Registration',
    sub: 'Aadhaar checked',
    head: 'You must be 18 to use Laboura',
    msg: 'Your Aadhaar shows you are under 18. Laboura can only help adults find work. Nothing was charged.',
    bg: C.red100,
    fg: C.redText,
    icon: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM5.6 5.6l12.8 12.8',
    tips: [],
    main: '',
    second: 'Talk to Laboura',
  },
  'Duplicate account': {
    title: 'Registration',
    sub: 'Aadhaar checked',
    head: 'You already have an account',
    msg: 'This Aadhaar is already on Laboura with a number ending 4057. One person can have only one account.',
    bg: C.amber100,
    fg: C.amberText,
    icon: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21c1-4 4-6 7-6M16 13l5 5M21 13l-5 5',
    tips: ['Log in with your old number', 'Lost that SIM? We can move your account to this number after a check'],
    main: 'Log in with the old number',
    second: 'I lost that SIM',
  },
  'Account stopped': {
    title: 'Job search stopped',
    sub: '3 warnings',
    head: 'Your job search is stopped',
    msg: 'You missed 3 interviews without telling us, so this plan ended with no refund. You can appeal within 7 days. To start again, you pay ₹499.',
    bg: C.red100,
    fg: C.redText,
    icon: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8 12h8',
    tips: ['Missed interview on 18 Dec', 'Missed interview on 22 Dec', 'Missed interview on 28 Dec'],
    main: 'Appeal',
    second: 'Talk to Laboura',
  },
};

/** Sign-up problems: offline, ID mismatch, selfie rejected, under 18, duplicate account, account stopped. */
export default function Q2Problems() {
  const p = useParams();
  const nav = useNav();
  const d = PROBLEMS[p.problem ?? 'No network'] ?? NO_NETWORK;

  return (
    <Screen header={<Header back title={d.title} sub={d.sub} />} testID="q2-problems">
      <BigIcon bg={d.bg} d={d.icon} color={d.fg} />
      <Col gap={8}>
        <Txt v="big" center>
          {d.head}
        </Txt>
        <Txt v="note" center>
          {d.msg}
        </Txt>
      </Col>
      {d.tips.map((tip, i) => (
        <Row key={tip} gap={10}>
          <Num quiet>{String(i + 1)}</Num>
          <Txt v="small" style={{ flex: 1 }}>
            {tip}
          </Txt>
        </Row>
      ))}
      {d.main ? <Btn label={d.main} onPress={d.main === 'Appeal' ? () => nav.go('Q4Appeal') : soon} testID="q2-main" /> : null}
      <Btn label={d.second} variant="line" to="X2Help" testID="q2-second" />
    </Screen>
  );
}
