import { type ReactNode } from 'react';
import { View } from 'react-native';
import { useNav, useParams } from '../nav';
import { useV2 } from '../store';
import { Avatar, B, Between, Btn, C, Card, Col, Header, Icon, IconBtn, IdCard, Li, List, Pill, Row, Screen, Sec, Tabs, Tile, Txt, ic, tileFg, type Tone } from '../ui';
import { isV2Connected } from '../connected';
import LiveB2Home from '../live/LiveB2Home';

/** Design "B2Home" (artboards B2Home, B2b_HomePosted, B2c_HomeHiring, B2d_HomeJoined): the business home. */

type HomeState = 'Complete your profile' | 'Just posted' | 'Hiring' | 'Staff joined';

const STATES: readonly HomeState[] = ['Complete your profile', 'Just posted', 'Hiring', 'Staff joined'];

const FACES: readonly string[] = ['#7FA6DC', '#E2A36B', '#8CC5A6', '#B79AD8', '#E58F8F'];

const COOK = 'M6 13a6 6 0 1 1 12 0v6H6zM4 19h16';

interface Act {
  h: string;
  s: string;
  tone: Tone;
  i: string;
  /** The artboard it opens. */
  to: string;
}

const PROTECT: readonly { h: string; s: string; i: string }[] = [
  { h: 'Everyone is ID-checked', s: 'Government ID and live selfie for every person', i: 'M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6zM9 12l2 2 4-4' },
  { h: 'Not suitable?', s: 'See the next person. You get 3 for each vacancy', i: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5' },
  { h: 'None of the 3 work out?', s: 'Money back or 3 more people, one time', i: 'M12 2v20M17 6H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6' },
  { h: '60-day cover', s: '2 free replacements on the 15% option', i: 'M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z' },
];

/** The design's ring ("2/3 tried", "9/60"): a round bordered box with the words inside. */
function Ring({ size, edge, color, children }: { size: number; edge: number; color: string; children?: ReactNode }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, borderWidth: edge, borderColor: color, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' }}>
      {children}
    </View>
  );
}

function SampleB2Home() {
  const nav = useNav();
  const p = useParams();
  const { s } = useV2();

  const fromStore: HomeState = !s.bizVerified ? 'Complete your profile' : !s.bizPaid ? 'Just posted' : 'Hiring';
  const state: HomeState = STATES.find((x) => x === p.state) ?? fromStore;

  const isSetup = state === 'Complete your profile';
  const isNew = state === 'Just posted';
  const joined = state === 'Staff joined';
  const notNew = !isNew && !isSetup;
  const hasAct = state === 'Hiring';
  const hasInt = state === 'Hiring';
  const hasStaff = joined;

  const ns = joined
    ? { title: 'Is Ravi still working with you?', sub: 'Day 9 check. One tap keeps your 60-day cover active.', btn: 'Answer now', when: 'Joined 12 Dec' }
    : { title: 'Rahul said yes. We are fixing the interview.', sub: 'Cook · 6 yrs · asks ₹18,000. Our team calls you both today.', btn: 'See hiring', when: 'Said yes 20 min ago' };

  const acts: readonly Act[] = joined
    ? [{ h: 'Is Ravi still working with you?', s: 'Day 9 check · one tap', tone: 'blue', i: 'M5 12l5 5 9-10', to: 'B6Staff' }]
    : [{ h: 'How did the interview with Sunil go?', s: 'Tell us so we can show the next person', tone: 'amber', i: 'M12 8v5M12 16h.01M12 3l9 16H3z', to: 'B5Hiring' }];
  const actCount = '1';

  const plan = joined ? 'Hired' : '15% option · day 3 of 30';
  const planTone: Tone = joined ? 'green' : 'blue';
  const ringColor = joined ? C.green : C.blue;
  const ringBig = joined ? '1/1' : '2/3';
  const ringSmall = joined ? 'filled' : 'tried';
  const heroLine = joined ? 'Ravi joined on 12 Dec' : '2 of your 3 people used · 1 left';
  const heroSub = joined ? 'Replacement cover runs for 60 days from joining.' : 'You get 3 people for each person you need. Tell us what happened after each interview.';

  const vacTone: Tone = isNew ? 'blue' : joined ? 'green' : 'amber';
  const vacState = isNew ? 'Live' : joined ? 'Filled' : 'Hiring';

  return (
    <Screen
      testID="b2-home"
      header={
        <Header
          sub="Good morning, Suresh · tap your card to change details"
          left={
            <>
              <IconBtn d={ic.help} label="Help" to="X2Help" />
              <IconBtn d={ic.bell} label="Notifications" to="X1Alerts" dot />
            </>
          }
        >
          <IdCard
            kind="BUSINESS ID"
            verified={!isSetup}
            name="Sri Sai Tiffins"
            line1="Restaurant"
            line2="JP Nagar 8th Phase, Bengaluru"
            chips={[isSetup ? 'No vacancy yet' : 'Needs: 1 cook', 'Owner: Suresh']}
            foot={['ID BZ-00412', '12, 2nd Main', 'Edit ›']}
            photoHint="Add shop photo"
            onPress={() => nav.open('B7Account')}
          />
        </Header>
      }
      tabs={<Tabs kind="biz" active="home" />}
    >
      {isSetup ? (
        <Card variant="focus" gap={12}>
          <Between>
            <Pill tone="orange">Do this first</Pill>
            <Txt v="tiny" muted w={600}>3 steps</Txt>
          </Between>
          <Txt v="title">Complete your profile</Txt>
          <Txt v="small" muted>
            <B>6 verified cooks</B> live near you. Finish these to meet them.
          </Txt>
          <List>
            <Li left={<Tile small tone="blue">1</Tile>} title="Photo of your shop" sub="Taken at the shop" right={<Pill tone="blue">Next</Pill>} />
            <Li left={<Tile small tone="blue">2</Tile>} title="Owner ID and selfie" sub="Aadhaar or other ID" right={<Pill tone="grey">To do</Pill>} />
            <Li left={<Tile small tone="blue">3</Tile>} title="Add your vacancies" sub="As many as you need" right={<Pill tone="grey">To do</Pill>} last />
          </List>
          <Btn label="Take the shop photo" size="lg" to="B8Setup" testID="b2-setup" />
          <Txt v="tiny" muted center>Until these are done, people show without photos and your vacancies stay hidden.</Txt>
        </Card>
      ) : null}

      {isNew ? (
        <Card variant="focus" gap={14}>
          <Pill tone="blue">{"What's happening"}</Pill>
          <Row gap={12}>
            <Tile tone="blue">
              <Icon d="M9 4.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM3 20c.6-3.5 3-5.5 6-5.5s5.4 2 6 5.5M17 8v6M14 11h6" size={22} color={tileFg('blue')} sw={2} />
            </Tile>
            <Col gap={4} grow>
              <Txt v="title">5 cooks match your vacancy</Txt>
              <Txt v="small" muted>All ID-checked, near JP Nagar</Txt>
            </Col>
          </Row>
          <Row gap={0} style={{ paddingLeft: 4 }}>
            {FACES.map((f) => (
              <Avatar key={f} w={44} h={44} radius={22} bg={f} fg="rgba(255,255,255,0.75)" ring={C.white} style={{ marginRight: -10 }} />
            ))}
          </Row>
          <Btn label="See matching people" size="lg" to="B3People" testID="b2-people" />
          <Txt v="tiny" muted center>Free to look. You pay once for the vacancy before you say Interested.</Txt>
        </Card>
      ) : null}

      {notNew ? (
        <>
          <Card variant="focus" tone="good">
            <Between>
              <Pill tone="green">{"What's happening"}</Pill>
              <Txt v="tiny" muted w={600}>{ns.when}</Txt>
            </Between>
            <Txt v="title">{ns.title}</Txt>
            <Txt v="small" muted>{ns.sub}</Txt>
            <Btn label={ns.btn} size="lg" variant={joined ? 'primary' : 'green'} to={joined ? 'B6Staff' : 'B5Hiring'} testID="b2-next" />
          </Card>

          <Card gap={14}>
            <Between>
              <Txt v="h2" style={{ flexShrink: 1 }}>Cook · 1 person</Txt>
              <Pill tone={planTone}>{plan}</Pill>
            </Between>
            <Row gap={16}>
              <Ring size={92} edge={10} color={ringColor}>
                <Txt v="big" size={20}>{ringBig}</Txt>
                <Txt v="tiny" muted>{ringSmall}</Txt>
              </Ring>
              <Col gap={6} grow>
                <Txt v="small" w={700}>{heroLine}</Txt>
                <Txt v="tiny" muted>{heroSub}</Txt>
              </Col>
            </Row>
          </Card>
        </>
      ) : null}

      {hasAct ? (
        <>
          <Between style={{ marginTop: 8, minHeight: 28 }}>
            <Txt v="h2">Also needs you</Txt>
            <Pill tone="red">{actCount}</Pill>
          </Between>
          <List>
            {acts.map((a, i) => (
              <Li
                key={a.h}
                left={
                  <Tile small tone={a.tone}>
                    <Icon d={a.i} size={20} color={tileFg(a.tone)} sw={2} />
                  </Tile>
                }
                title={a.h}
                sub={a.s}
                chevron
                last={i === acts.length - 1}
                onPress={() => nav.open(a.to)}
              />
            ))}
          </List>
        </>
      ) : null}

      {hasInt ? (
        <>
          <Sec title="Interviews" link="All" onLink={() => nav.open('B5Hiring')} />
          <Card gap={12}>
            <Row gap={12}>
              <View style={{ width: 56, height: 62, borderRadius: 14, backgroundColor: C.blue100, alignItems: 'center', justifyContent: 'center' }}>
                <Txt v="cap" w={700} color={C.blue}>MON</Txt>
                <Txt v="big" size={22} color={C.blue}>21</Txt>
              </View>
              <Col gap={4} grow>
                <Txt w={700}>Ravi K. · Cook</Txt>
                <Txt v="small" muted>11:00 am · cooking trial at your shop</Txt>
                <Pill tone="green">Confirmed by Ravi</Pill>
              </Col>
            </Row>
            <Row gap={8}>
              <Btn label="See profile" size="sm" variant="line" flex to="B4Candidate" />
              <Btn label="Call Laboura" size="sm" variant="green" flex d={ic.phone} to="X2Help" />
            </Row>
          </Card>
        </>
      ) : null}

      {hasStaff ? (
        <>
          <Sec title="Your Laboura staff" link="All" onLink={() => nav.open('B6Staff')} />
          <Card row onPress={() => nav.open('B6Staff')}>
            <Ring size={52} edge={6} color={C.green}>
              <Txt v="cap" w={700}>9/60</Txt>
            </Ring>
            <Col gap={4} grow>
              <Txt v="small" w={700}>Ravi Kumar · Cook</Txt>
              <Txt v="tiny" muted>Joined 12 Dec · 51 days of replacement cover left</Txt>
            </Col>
            <Icon d={ic.chev} size={18} color="#7385A8" sw={2.4} />
          </Card>
        </>
      ) : null}

      <Sec title="Your vacancies" link="Manage" onLink={() => nav.open('B7Account')} />
      <List>
        <Li
          left={
            <Tile small tone="blue">
              <Icon d={COOK} size={18} color={tileFg('blue')} sw={2} />
            </Tile>
          }
        >
          <Between>
            <Txt v="small" w={700} style={{ flexShrink: 1 }}>Cook · 1 person</Txt>
            <Pill tone={vacTone}>{vacState}</Pill>
          </Between>
          <Txt v="tiny" muted>₹15,000 – 20,000 · day shift · food</Txt>
        </Li>
        <Li left={<Tile small tone="blue">+</Tile>} chevron last onPress={() => nav.open('B8d_Vacancy')} testID="b2-add-vacancy">
          <Txt v="small" w={700} color={C.blue}>Add another vacancy</Txt>
          <Txt v="tiny" muted>Free to post · pay once per vacancy: ₹499 + GST or 15% + GST</Txt>
        </Li>
      </List>

      <Sec title="How Laboura protects you" />
      <Card variant="soft" gap={14}>
        {PROTECT.map((item) => (
          <Row key={item.h} gap={12} align="flex-start">
            <Tile small tone="green">
              <Icon d={item.i} size={18} color={tileFg('green')} sw={2} />
            </Tile>
            <Col grow>
              <Txt v="small" w={700}>{item.h}</Txt>
              <Txt v="tiny" muted>{item.s}</Txt>
            </Col>
          </Row>
        ))}
      </Card>

      <List>
        <Li
          left={
            <Tile small tone="blue">
              <Icon d="M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v5H5a1 1 0 0 1-1-1zM20 14h-3v5h2a1 1 0 0 0 1-1z" size={20} color={tileFg('blue')} sw={2} />
            </Tile>
          }
          title="Talk to Laboura"
          sub="Mon–Sat 9 am – 7 pm · 080-4831 8000 · ID BZ-00412"
          chevron
          last
          to="X2Help"
        />
      </List>
    </Screen>
  );
}

/** The connected build draws the screen that works with Laboura's server; every other build draws the sample. */
export default function B2Home() {
  return isV2Connected() ? <LiveB2Home /> : <SampleB2Home />;
}
