import { useState } from 'react';
import { useNav } from '../nav';
import { useV2 } from '../store';
import { Between, Btn, C, Card, Col, Header, Icon, Li, List, Note, Pill, Row, Screen, Sec, Seg, Tabs, Tile, Toggle, Txt, ic, soon, tileFg, type Tone } from '../ui';
import { isV2Connected } from '../connected';
import LiveB7Account from '../live/LiveB7Account';

/** Design "B7Account": the Account tab of a business (vacancies, payments and invoices, business details, settings). */

type VTab = 'Active' | 'Filled' | 'Paused';

interface Vacancy {
  n: string;
  d: string;
  a: string;
  s: string;
  pill: Tone;
  tone: Tone;
  i: string;
}

const COOK = 'M6 13a6 6 0 1 1 12 0v6H6zM4 19h16';

const VACANCIES: Record<VTab, readonly Vacancy[]> = {
  Active: [
    { n: 'Cook · 1 person', d: '₹15,000 – 20,000 · day · food · posted 17 Dec', a: '15% option · 2 of 3 people used · day 3 of 30', s: 'Hiring', pill: 'amber', tone: 'blue', i: COOK },
    { n: 'Waiter · 1 person', d: '₹12,000 – 14,000 · replacement for Imran', a: 'Replacement 1 of 2 · free', s: 'Replacing', pill: 'blue', tone: 'blue', i: 'M4 12h16M6 12a6 6 0 0 1 12 0M12 6V4M3 16h18' },
  ],
  Filled: [{ n: 'Cook · 1 person', d: 'Ravi Kumar joined 12 Dec', a: 'Cover till 10 Feb', s: 'Filled', pill: 'green', tone: 'green', i: COOK }],
  Paused: [{ n: 'Kitchen helper · 2 people', d: 'Paused by you on 14 Dec · not paid yet', a: 'Turn on to show it again', s: 'Paused', pill: 'grey', tone: 'blue', i: 'M9 5v14M15 5v14' }],
};

const VTABS: readonly { id: VTab; n: string }[] = [
  { id: 'Active', n: 'Active · 2' },
  { id: 'Filled', n: 'Filled · 1' },
  { id: 'Paused', n: 'Paused · 1' },
];

const PAYS: readonly { n: string; d: string; amt: string; link: string; tone: Tone; i: string }[] = [
  { n: 'Cook · 15% option', d: '17 Dec · UPI · invoice LB-B-2612-00418', amt: '₹3,540', link: 'GST invoice', tone: 'green', i: 'M5 12l5 5 9-10' },
  { n: 'Waiter · 15% option', d: '30 Nov · UPI · invoice LB-B-2611-00377', amt: '₹2,478', link: 'GST invoice', tone: 'green', i: 'M5 12l5 5 9-10' },
  { n: 'Cook · ₹499 option', d: '5 Dec · refunded 4 Jan (example)', amt: '₹588.82', link: 'Credit note', tone: 'blue', i: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5' },
];

const DETAILS: readonly { k: string; v: string }[] = [
  { k: 'Business name', v: 'Sri Sai Tiffins' },
  { k: 'Address', v: '[Shop address], JP Nagar 8th Phase' },
  { k: 'GST number', v: '29ABCDE1234F1Z5' },
  { k: 'Your mobile', v: '+91 98450 ••••• (WhatsApp)' },
  { k: 'Other people who can log in', v: 'None · add a manager' },
];

const TOGGLES: readonly { n: string; s: string }[] = [
  { n: 'WhatsApp updates', s: 'Accepts, interviews, receipts' },
  { n: 'Alert me about new people', s: 'When someone matching registers' },
  { n: 'Offers and news', s: 'Optional' },
];

function SampleB7Account() {
  const nav = useNav();
  const { reset } = useV2();
  const [v, setV] = useState<VTab>('Active');
  const [t, setT] = useState<readonly boolean[]>([true, true, false]);

  const vacs = VACANCIES[v];
  const vLabel = VTABS.find((x) => x.id === v)?.n ?? 'Active · 2';
  const pickV = (label: string) => {
    const next = VTABS.find((x) => x.n === label);
    if (next) setV(next.id);
  };
  const flip = (index: number) => setT((old) => old.map((on, i) => (i === index ? !on : on)));
  // Logging out forgets the sample state, then shows the first screen.
  const logOut = () => {
    reset();
    nav.go('S1Welcome');
  };

  return (
    <Screen testID="b7-account" header={<Header title="Account" />} tabs={<Tabs kind="biz" active="account" />}>
      <Card variant="lift" gap={12}>
        <Row gap={14}>
          <Tile tone="blue" size={60}>
            <Icon d="M3 9l1.5-5h15L21 9M4 9v11h16V9M3 9h18M10 20v-5h4v5" size={28} color={tileFg('blue')} sw={2} />
          </Tile>
          <Col gap={4} grow>
            <Txt v="title">Sri Sai Tiffins</Txt>
            <Txt v="small" muted>Restaurant · JP Nagar 8th Phase</Txt>
            <Txt v="tiny" muted>Suresh (Owner) · ID BZ-00412</Txt>
          </Col>
        </Row>
        <Row wrap gap={6}>
          <Pill tone="green" d={ic.check}>Shop checked</Pill>
          <Pill tone="green" d={ic.check}>GST invoices on</Pill>
          <Pill tone="grey">Shop photo is private</Pill>
        </Row>
      </Card>

      <Sec title="Vacancies" link="+ Add" onLink={() => nav.open('B8d_Vacancy')} />
      <Seg options={VTABS.map((x) => x.n)} value={vLabel} onChange={pickV} />
      <List>
        {vacs.map((x, i) => (
          <Li
            key={x.n}
            last={i === vacs.length - 1}
            left={
              <Tile small tone={x.tone}>
                <Icon d={x.i} size={18} color={tileFg(x.tone)} sw={2} />
              </Tile>
            }
          >
            <Between>
              <Txt v="small" w={700} style={{ flexShrink: 1 }}>{x.n}</Txt>
              <Pill tone={x.pill}>{x.s}</Pill>
            </Between>
            <Txt v="tiny" muted>{x.d}</Txt>
            <Txt v="tiny" color="#24345A" w={600}>{x.a}</Txt>
          </Li>
        ))}
      </List>
      <Note tone="warn">After you say Interested in someone, you can only raise the salary of that vacancy, not lower it. The extra 15% is paid on the difference.</Note>

      <Sec title="Payments and invoices" link="All" onLink={soon} />
      <List>
        {PAYS.map((pay, i) => (
          <Li
            key={pay.d}
            last={i === PAYS.length - 1}
            left={
              <Tile small tone={pay.tone}>
                <Icon d={pay.i} size={18} color={tileFg(pay.tone)} sw={2.2} />
              </Tile>
            }
            title={pay.n}
            sub={pay.d}
            right={
              <Col style={{ alignItems: 'flex-end' }}>
                <Txt v="small" w={700}>{pay.amt}</Txt>
                <Txt v="link" size={14} onPress={soon}>{pay.link}</Txt>
              </Col>
            }
          />
        ))}
      </List>
      <Card variant="soft" gap={8}>
        <Between>
          <Txt v="small" w={700} style={{ flexShrink: 1 }}>Money back or 3 more people</Txt>
          <Pill tone="grey">Not due</Pill>
        </Between>
        <Txt v="tiny" muted>Cook vacancy · if none of your 3 people work out, you choose. A refund goes back to the UPI you paid from.</Txt>
      </Card>

      <Sec title="Business details" />
      <List>
        {DETAILS.map((d, i) => (
          <Li key={d.k} last={i === DETAILS.length - 1} right={<Txt v="link">Change</Txt>} onPress={soon}>
            <Txt v="tiny" muted>{d.k}</Txt>
            <Txt v="small" w={700}>{d.v}</Txt>
          </Li>
        ))}
      </List>

      <Sec title="Settings" />
      <List>
        {TOGGLES.map((x, i) => (
          <Li key={x.n} title={x.n} sub={x.s} right={<Toggle on={t[i] === true} onChange={() => flip(i)} label={x.n} />} />
        ))}
        <Li title="App language · English" chevron onPress={soon} testID="b7-language" />
        <Li title="Change PIN" chevron onPress={soon} testID="b7-pin" />
        <Li title="Help and talk to Laboura" chevron to="X2Help" testID="b7-help" />
        <Li title="Terms, privacy and my data" chevron to="X4Privacy" testID="b7-privacy" />
        <Li chevron last to="X3Delete" params={{ who: 'Business' }} testID="b7-delete">
          <Txt v="small" w={700} color={C.redText}>Delete my account</Txt>
        </Li>
      </List>
      <Btn label="Log out" variant="line" onPress={logOut} testID="b7-logout" />
    </Screen>
  );
}

/** The connected build draws the screen that works with Laboura's server; every other build draws the sample. */
export default function B7Account() {
  return isV2Connected() ? <LiveB7Account /> : <SampleB7Account />;
}
