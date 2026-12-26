import { useState } from 'react';
import { View } from 'react-native';
import { isV2Connected } from '../connected';
import LiveJ5Requests from '../live/LiveJ5Requests';
import { useNav, useParams } from '../nav';
import { useV2 } from '../store';
import { B, Between, Btn, C, Card, Chip, Col, Header, Icon, Li, List, NOTE_FG, Note, Panel, Pill, Row, Screen, Seg, Sheet, Tabs, Tile, Txt, ic, tileFg, type Tone } from '../ui';

const TABS: readonly { key: 'New' | 'Accepted' | 'Past'; label: string }[] = [
  { key: 'New', label: 'New · 1' },
  { key: 'Accepted', label: 'Accepted · 2' },
  { key: 'Past', label: 'Past · 3' },
];
const TAB_LABELS: readonly string[] = TABS.map((t) => t.label);

const REQUEST: readonly { k: string; v: string; pay?: boolean }[] = [
  { k: 'Job', v: 'Cook' },
  { k: 'Salary', v: '₹15,000 – 18,000 / month', pay: true },
  { k: 'Distance', v: '2.1 km · 9 min by bike' },
  { k: 'Shift', v: 'Day, 9am – 9pm · food given' },
  { k: 'They suggest', v: 'Tomorrow, 11:00 am' },
];

interface Entry {
  status: string;
  tone: Tone;
  when: string;
  title: string;
  sub: string;
}

const ACCEPTED: readonly Entry[] = [
  { status: 'Interview tomorrow 11:00 am', tone: 'blue', when: 'Accepted yesterday', title: 'Cook · [Shop name]', sub: 'JP Nagar · ₹15,000–18,000 · walk-in' },
  { status: 'Laboura is fixing the time', tone: 'amber', when: 'Accepted 18 Dec', title: 'Cook · Mess, Puttenahalli', sub: '₹16,000–20,000 · food + stay' },
];

const PAST: readonly Entry[] = [
  { status: 'Not selected', tone: 'grey', when: '17 Dec', title: 'Cook · Hotel, Jayanagar', sub: 'No warning. You can go for another interview.' },
  { status: 'Business hired someone else', tone: 'grey', when: '14 Dec', title: 'Cook · Canteen, Bannerghatta Rd', sub: 'You can go for another interview.' },
  { status: 'You said no', tone: 'grey', when: '12 Dec', title: 'Cook helper · Cloud kitchen', sub: 'Reason: salary too low. No warning for saying no.' },
];

const REASONS = ['Too far', 'Salary too low', 'Timing does not suit', 'Already got a job', 'Other'] as const;

const SHOP = 'M3 9l1.5-5h15L21 9M4 9v11h16V9M3 9h18M10 20v-5h4v5';

type Reply = 'waiting' | 'accepted' | 'declined';

/** Interviews tab: businesses interested in you (design J5Requests). */
function SampleJ5Requests() {
  const nav = useNav();
  const p = useParams();
  const { s, set } = useV2();
  const [tab, setTab] = useState<'New' | 'Accepted' | 'Past'>('New');
  const [reply, setReply] = useState<Reply>('waiting');
  const [sheet, setSheet] = useState(false);
  const [reason, setReason] = useState<string>('Too far');

  const pass = p.alreadyPaid === '1' || p.alreadyPaid === 'true' || s.jsPaid;
  const tabLabel = TABS.find((t) => t.key === tab)?.label ?? TABS[0].label;
  const acceptLabel = pass ? "Yes, I'm interested" : "Yes, I'm interested · pay ₹499 once";

  const pickTab = (label: string) => {
    const next = TABS.find((t) => t.label === label);
    if (next) setTab(next.key);
  };
  const accept = () => {
    setReply('accepted');
    // Saying yes uses one of the 3 jobs (never more than 3), the same as Interested on a job.
    set({ jsPaid: true, jsUsed: Math.min(3, s.jsUsed + 1) });
  };
  const closeSheet = () => setSheet(false);
  const decline = () => {
    setSheet(false);
    setReply('declined');
  };

  return (
    <Screen
      testID="j5-requests"
      header={
        <Header title="Requests" sub="Businesses that want to interview you">
          <View style={{ marginTop: 14 }}>
            <Seg options={TAB_LABELS} value={tabLabel} onChange={pickTab} onDark />
          </View>
        </Header>
      }
      tabs={<Tabs kind="js" active="interviews" />}
      sheet={
        <Sheet
          visible={sheet}
          title="Why not this job?"
          onClose={closeSheet}
          actions={
            <>
              <Btn label="Send" onPress={decline} testID="j5-send" />
              <Btn variant="ghost" label="Go back" onPress={closeSheet} />
            </>
          }
        >
          <Txt v="note">{"This helps us show you better jobs. The business won't see your reason."}</Txt>
          <Note tone="warn">If this job fits the work, area, salary and shift you gave us, saying no ends your money-back choice.</Note>
          <Col gap={8}>
            {REASONS.map((name) => (
              <Chip key={name} label={name} on={reason === name} onPress={() => setReason(name)} block />
            ))}
          </Col>
        </Sheet>
      }
    >
      {tab === 'New' ? (
        <>
          {reply === 'waiting' ? (
            <Card variant="focus" tone="due" gap={12}>
              <Between>
                <Pill tone="orange" d={ic.clock}>
                  Reply in 23h 41m
                </Pill>
                <Txt v="tiny" muted>
                  Sent 9:12 am
                </Txt>
              </Between>
              <Row gap={12}>
                <Tile tone="blue" size={52}>
                  <Icon d={SHOP} size={26} color={tileFg('blue')} sw={2} />
                </Tile>
                <Txt v="title" style={{ flex: 1 }}>
                  A restaurant in JP Nagar is interested in you
                </Txt>
              </Row>
              <List>
                {REQUEST.map((row, i) => (
                  <Li
                    key={row.k}
                    last={i === REQUEST.length - 1}
                    right={
                      <Txt v="small" w={700} color={row.pay ? C.greenText : undefined} style={{ flexShrink: 1, textAlign: 'right', maxWidth: '68%' }}>
                        {row.v}
                      </Txt>
                    }
                  >
                    <Txt v="small" muted>
                      {row.k}
                    </Txt>
                  </Li>
                ))}
              </List>
              <Panel>
                <Txt v="tiny" muted w={700}>
                  Message from the business
                </Txt>
                <Txt v="small" style={{ marginTop: 4 }}>
                  {'"We liked your profile. Can you come for a cooking trial?"'}
                </Txt>
              </Panel>
              {pass ? (
                <Note tone="ok">
                  <Txt v="note" color={NOTE_FG.ok}>
                    <B>You already paid the Placement service fee.</B> Nothing to pay now.
                  </Txt>
                </Note>
              ) : (
                <Note tone="info">
                  <Txt v="note" color={NOTE_FG.info}>
                    To say yes, you pay the one-time <B>Placement service fee of ₹499</B> (GST included). It covers up to 3 jobs, and our team fixes each interview.{' '}
                    <Txt v="link" onPress={() => nav.open('P1Pay')}>
                      See all you get
                    </Txt>
                  </Txt>
                </Note>
              )}
              <Btn size="lg" label={acceptLabel} onPress={accept} testID="j5-accept" />
              <Btn variant="ghost" label="Not interested" onPress={() => setSheet(true)} testID="j5-decline" />
            </Card>
          ) : null}

          {reply === 'accepted' ? (
            <Card variant="focus" tone="good">
              <Note tone="ok">
                <Row gap={10}>
                  <Icon d={ic.check} size={20} color={NOTE_FG.ok} sw={2.6} />
                  <Txt v="note" w={700} color={NOTE_FG.ok} style={{ flex: 1 }}>
                    You both said yes · Laboura is fixing the interview
                  </Txt>
                </Row>
              </Note>
              <Txt v="title">Restaurant · JP Nagar 8th Phase</Txt>
              <Txt v="small" muted>
                Our team calls you and the shop today to fix the time. Then the shop name and address show here.
              </Txt>
              <Row gap={8} wrap>
                <Pill tone="blue">They suggest tomorrow · 11:00 am</Pill>
                <Pill tone="grey">Cooking trial</Pill>
              </Row>
              <Btn label="See interview details" to="J6Interview" testID="j5-details" />
              <Btn variant="green" d={ic.phone} label="Call Laboura" onPress={() => nav.go('X2Help')} testID="j5-call" />
            </Card>
          ) : null}

          {reply === 'declined' ? (
            <Card>
              <Txt w={700}>You said no to this one.</Txt>
              <Txt v="small" muted>
                {"We told the business you're not available. Saying no gives no warning. If this job fits what you gave us, it ends your money-back choice. Your reason helps us show you better jobs: "}
                <B>{reason}</B>.
              </Txt>
              <Btn variant="sec2" label="Back to jobs" to="J3Jobs" />
            </Card>
          ) : null}

          <Note tone="warn">
            <Row gap={12} align="flex-start">
              <Icon d={ic.warn} size={22} color="#7A5A06" sw={2} />
              <Txt v="note" color={NOTE_FG.warn} style={{ flex: 1 }}>
                Reply within 48 hours. If you do not reply, the request closes and the business sees the next person. No warning, but your money-back choice ends.
              </Txt>
            </Row>
          </Note>
        </>
      ) : null}

      {tab === 'Accepted'
        ? ACCEPTED.map((a) => (
            <Card key={a.title} onPress={() => nav.open('J6Interview')}>
              <Between style={{ flexWrap: 'wrap' }}>
                <Pill tone={a.tone}>{a.status}</Pill>
                <Txt v="tiny" muted>
                  {a.when}
                </Txt>
              </Between>
              <Txt v="h2">{a.title}</Txt>
              <Txt v="small" muted>
                {a.sub}
              </Txt>
            </Card>
          ))
        : null}

      {tab === 'Past'
        ? PAST.map((item) => (
            <Card key={item.title} variant="flat">
              <Between style={{ flexWrap: 'wrap' }}>
                <Pill tone={item.tone}>{item.status}</Pill>
                <Txt v="tiny" muted>
                  {item.when}
                </Txt>
              </Between>
              <Txt v="small" w={700}>
                {item.title}
              </Txt>
              <Txt v="small" muted>
                {item.sub}
              </Txt>
            </Card>
          ))
        : null}
    </Screen>
  );
}

/** The connected build draws the real screen; every other build draws the sample (no hooks here). */
export default function J5Requests() {
  return isV2Connected() ? <LiveJ5Requests /> : <SampleJ5Requests />;
}
