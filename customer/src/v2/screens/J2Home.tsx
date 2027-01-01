import { View } from 'react-native';
import { fonts } from '@/theme';
import { useNav, useParams, type V2Route } from '../nav';
import { useV2 } from '../store';
import { B, Between, Btn, C, Card, Col, Glass, Grid, Header, Hero, Icon, IconBtn, IdCard, Li, List, MapBox, Pill, Row, Screen, Sec, Slots, Step, Tabs, Tile, Txt, ic, soon, tileFg, type Tone } from '../ui';
import { isV2Connected } from '../connected';
import LiveJ2Home from '../live/LiveJ2Home';

const STATES = ['Complete your profile', 'Verified', 'Search active', 'Joined', 'Refund due'] as const;
type HomeState = (typeof STATES)[number];

function isHomeState(value: string | undefined): value is HomeState {
  return STATES.some((state) => state === value);
}

interface NextStep {
  title: string;
  sub: string;
  btn: string;
  to: V2Route | null;
  when: string;
  edge: 'good' | 'due' | undefined;
  pill: Tone;
  one: boolean;
  two: boolean;
}

const NEXT: Record<HomeState, NextStep> = {
  'Complete your profile': { title: 'Take a selfie and show your ID', sub: '2 steps, 2 minutes. Then businesses can see you and choose you.', btn: 'Complete my profile', to: 'J9Verify', when: '2 steps', edge: undefined, pill: 'orange', one: true, two: false },
  Verified: { title: 'Find a job and tap Interested', sub: '14 cook jobs near you pay ₹16,000 or more. Looking is free.', btn: 'See 14 jobs', to: 'J3Jobs', when: '', edge: undefined, pill: 'blue', one: true, two: false },
  'Search active': { title: 'A restaurant in JP Nagar is interested in you', sub: 'Cook · ₹15,000–18,000 · about 2 km away', btn: 'Reply now', to: 'J5Requests', when: '23 hours left', edge: 'due', pill: 'orange', one: true, two: false },
  Joined: { title: 'Are you still working at Hotel, Jayanagar?', sub: 'Day 7 check. One tap keeps your 60-day cover active.', btn: '', to: null, when: 'Joined 13 Dec', edge: 'good', pill: 'green', one: false, two: true },
  'Refund due': { title: 'We are checking your refund', sub: 'Our team calls the businesses you met, then sends ₹499 to ravi@okaxis within 3 working days.', btn: 'See refund status', to: 'J8Me', when: 'Asked 15 Jan', edge: undefined, pill: 'amber', one: true, two: false },
};

interface HomeJob {
  role: string;
  kind: string;
  area: string;
  km: string;
  pay: string;
  shift: string;
  food: string;
  badge: string;
  tone: Tone;
}

const JOBS: readonly HomeJob[] = [
  { role: 'Cook', kind: 'Restaurant', area: 'JP Nagar', km: '2.1 km', pay: '₹15,000–18,000', shift: 'Day', food: 'Food given', badge: 'Best match', tone: 'green' },
  { role: 'Cook', kind: 'Mess', area: 'Puttenahalli', km: '3.4 km', pay: '₹16,000–20,000', shift: 'Day', food: 'Food + stay', badge: 'New today', tone: 'blue' },
  { role: 'Cook', kind: 'Hotel', area: 'Jayanagar', km: '4.0 km', pay: '₹17,000–20,000', shift: 'Day', food: 'Food given', badge: 'Needs people now', tone: 'orange' },
  { role: 'Cook', kind: 'Canteen', area: 'BTM Layout', km: '5.1 km', pay: '₹16,000–18,000', shift: 'Day', food: 'Food given', badge: 'Your other area', tone: 'blue' },
  { role: 'Cook', kind: 'PG kitchen', area: 'Banashankari', km: '5.8 km', pay: '₹16,000–19,000', shift: 'Any', food: 'Food + stay', badge: 'Stay given', tone: 'grey' },
  { role: 'Tandoor cook', kind: 'Restaurant', area: 'BTM Layout', km: '6.2 km', pay: '₹18,000–22,000', shift: 'Evening', food: 'Food given', badge: 'Higher pay', tone: 'amber' },
];

interface HomeEvent {
  t: string;
  s: string;
  when: string;
  c: string;
}

const EVENTS: readonly HomeEvent[] = [
  { t: 'Restaurant in JP Nagar wants you', s: 'Reply within 24 hours.', when: '9:12 am', c: '#FB6800' },
  { t: 'Interview fixed by Laboura', s: 'Cook at [Shop name], tomorrow 11:00 am.', when: 'Yesterday', c: '#0055C0' },
  { t: 'Not selected at Hotel, Jayanagar', s: 'No warning. You can go for another interview.', when: '17 Dec', c: '#7385A8' },
];

/** The design shows no warning on any artboard of Home; the row is kept for when there is one. */
const SAMPLE: { hasWarning: boolean } = { hasWarning: false };

const HEADSET = 'M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v5H5a1 1 0 0 1-1-1zM20 14h-3v5h2a1 1 0 0 0 1-1z';

/** The ring of the design's "6 of 30 days": a faint circle with a gold arc from the top (kit has no ring). */
function DaysRing({ day, of }: { day: number; of: number }) {
  const angle = Math.max(0, Math.min(90, (day / of) * 360));
  return (
    <View style={{ width: 96, height: 96 }}>
      <View style={{ position: 'absolute', left: 0, top: 0, width: 96, height: 96, borderRadius: 48, borderWidth: 10, borderColor: 'rgba(255,255,255,0.2)' }} />
      <View style={{ position: 'absolute', left: 48, top: 0, width: 48, height: 96, overflow: 'hidden' }}>
        <View
          style={{
            position: 'absolute',
            left: -48,
            top: 0,
            width: 96,
            height: 96,
            borderRadius: 48,
            borderWidth: 10,
            borderTopColor: C.gold,
            borderRightColor: 'transparent',
            borderBottomColor: 'transparent',
            borderLeftColor: 'transparent',
            transform: [{ rotate: `${angle - 45}deg` }],
          }}
        />
      </View>
      <View style={{ position: 'absolute', left: 0, top: 0, width: 96, height: 96, alignItems: 'center', justifyContent: 'center' }}>
        <Txt color={C.white} size={26} style={{ fontFamily: fonts.display800, lineHeight: 28 }}>
          {day}
        </Txt>
        <Txt v="tiny" color={C.onHeader}>{`of ${of} days`}</Txt>
      </View>
    </View>
  );
}

/** Job seeker home (design J2Home and its four other starting states). */
function SampleJ2Home() {
  const nav = useNav();
  const p = useParams();
  const { s } = useV2();
  const st: HomeState = isHomeState(p.state) ? p.state : !s.jsVerified ? 'Complete your profile' : s.jsPaid ? 'Search active' : 'Verified';
  const ns = NEXT[st];
  const unverified = st === 'Complete your profile';
  const nsShow = st !== 'Verified';
  const stNew = st === 'Verified';
  const hasEvents = !unverified;
  const stPass = st === 'Search active';
  const stJoined = st === 'Joined';
  const stRefund = st === 'Refund due';
  const showActive = st === 'Search active';
  const showJobs = st === 'Complete your profile' || st === 'Verified' || st === 'Search active';
  // "Your 3 jobs": drawn from the sample store it follows the store; an artboard (a `state` given) keeps the design's 2 used.
  const jobsUsed = isHomeState(p.state) ? 2 : Math.max(0, Math.min(3, s.jsUsed));

  return (
    <Screen
      testID="j2-home"
      header={
        <Header
          sub="Good morning, Ravi · tap your card to change details"
          left={
            <>
              <IconBtn d={ic.help} label="Help" to="X2Help" />
              <IconBtn d={ic.bell} label="Notifications" to="X1Alerts" dot />
            </>
          }
        >
          <IdCard
            kind="JOB SEEKER ID"
            verified={!unverified}
            name="Ravi Kumar"
            line1="Cook · 4 years"
            line2="JP Nagar, Bengaluru + 2 areas"
            chips={['Wants ₹16,000', 'Day · Full time']}
            foot={['ID LB-20481', 'Kannada, Hindi', 'Edit ›']}
            onPress={() => nav.open('J8Me')}
          />
        </Header>
      }
      tabs={<Tabs kind="js" active="home" />}
    >
      {nsShow ? (
        <Card variant="focus" tone={ns.edge}>
          <Between>
            <Pill tone={ns.pill}>{unverified ? 'Do this first' : "What's happening"}</Pill>
            <Txt v="tiny" muted w={600}>
              {ns.when}
            </Txt>
          </Between>
          <Txt v="title">{ns.title}</Txt>
          <Txt v="small" muted>
            {ns.sub}
          </Txt>
          {ns.one && ns.to ? <Btn size="lg" label={ns.btn} to={ns.to} testID="j2-next" /> : null}
          {ns.two ? (
            <Row gap={8}>
              <Btn label="Yes, still working" flex onPress={soon} testID="j2-still-working" />
              <Btn variant="line" label="No, I left" to="X2Help" flex />
            </Row>
          ) : null}
        </Card>
      ) : null}

      {stNew ? (
        <Card variant="focus">
          <Between>
            <Pill tone="blue">Next step</Pill>
            <Txt v="tiny" muted>
              Pay once
            </Txt>
          </Between>
          <Txt v="title">Start your job search · ₹499</Txt>
          <Txt v="small" muted>
            GST included. Say Interested on up to 3 jobs and our team fixes each interview. If the 3 do not work out, you choose: ₹499 back or 3 more jobs.
          </Txt>
          <Btn label="See what you get and pay" to="P1Pay" testID="j2-pay" />
          <Txt v="tiny" muted center>
            Looking at jobs stays free.
          </Txt>
        </Card>
      ) : null}

      {showActive ? (
        <>
          <Sec title="Next interview" link="All" onLink={() => nav.open('J7MyJobs')} />
          <Card onPress={() => nav.open('J6Interview')} gap={0} style={{ padding: 0, overflow: 'hidden' }}>
            <View>
              <MapBox height={88} />
              <View style={{ position: 'absolute', right: 10, bottom: 10, backgroundColor: C.white, borderRadius: 13, minHeight: 26, paddingVertical: 2, paddingHorizontal: 10, justifyContent: 'center' }}>
                <Txt v="cap" w={700} size={13.5}>
                  2.1 km · 9 min by bike
                </Txt>
              </View>
            </View>
            <Col gap={8} style={{ paddingTop: 14, paddingHorizontal: 16, paddingBottom: 16 }}>
              <Between>
                <Pill tone="blue">Tomorrow · 11:00 am</Pill>
                <Txt v="tiny" muted>
                  Walk-in at the shop
                </Txt>
              </Between>
              <Txt v="h2">Cook · [Shop name]</Txt>
              <Txt v="small" muted>
                [Shop address], JP Nagar 8th Phase
              </Txt>
              <Row gap={8}>
                <Btn size="sm" variant="sec2" d={ic.pin} label="Directions" to="J6Interview" flex />
                <Btn size="sm" variant="line" d={ic.phone} label="Call Laboura" to="J6Interview" flex />
              </Row>
              <Txt v="tiny" muted>
                {"Can't go? Change the time before it starts, so you get no warning."}
              </Txt>
            </Col>
          </Card>
        </>
      ) : null}

      {hasEvents ? (
        <>
          <Sec title="Latest" link="All" onLink={() => nav.open('X1Alerts')} />
          <Card gap={0}>
            {EVENTS.map((e, i) => (
              <Step key={e.t} color={e.c} last={i === EVENTS.length - 1}>
                <Between align="flex-start">
                  <Txt v="small" w={700} style={{ flex: 1 }}>
                    {e.t}
                  </Txt>
                  <Txt v="tiny" muted>
                    {e.when}
                  </Txt>
                </Between>
                <Txt v="tiny" muted>
                  {e.s}
                </Txt>
              </Step>
            ))}
          </Card>
        </>
      ) : null}

      {stPass ? (
        <Hero gap={12}>
          <Row gap={16}>
            <DaysRing day={6} of={30} />
            <Col grow gap={6}>
              <Txt color={C.white} size={18} style={{ fontFamily: fonts.display700 }}>
                Your job search is on
              </Txt>
              <Txt v="hs">
                24 days left, till <B color={C.white}>15 Jan</B>. If your 3 jobs do not work out, you choose: ₹499 back or 3 more jobs.
              </Txt>
            </Col>
          </Row>
          <Col gap={6}>
            <Between>
              <Txt v="tiny" w={600} color={C.onHeader}>
                Your 3 jobs
              </Txt>
              <Txt v="tiny" w={600} color={C.onHeader} testID="j2-jobs-used">
                {`${jobsUsed} used · ${3 - jobsUsed} left`}
              </Txt>
            </Between>
            <Slots used={jobsUsed} />
          </Col>
        </Hero>
      ) : null}

      {stJoined ? (
        <Hero tone="good" gap={12}>
          <Pill tone="white">You got the job</Pill>
          <Txt color={C.white} size={22} style={{ fontFamily: fonts.display800 }}>
            Cook at [Shop name]
          </Txt>
          <Row gap={10} align="stretch">
            <Glass label="Joining" value="Tue, 22 Dec" />
            <Glass label="Salary" value="₹16,000 / month" />
          </Row>
          <Txt v="hs">If this job ends within 60 days, your next job through Laboura is free.</Txt>
          <Btn variant="white" label="Directions to work" to="J6Interview" />
        </Hero>
      ) : null}

      {stRefund ? (
        <>
          <Hero tone="calm" gap={12}>
            <Pill tone="white">Your 3 jobs did not work out</Pill>
            <Txt color={C.white} size={21} style={{ fontFamily: fonts.display800 }}>
              You chose your ₹499 back
            </Txt>
            <Txt v="hs">We check once, then our finance team sends it to your UPI.</Txt>
          </Hero>
          <Card gap={0}>
            <Step color={C.green} title="You asked" sub="15 Jan · you could also take 3 more jobs instead" />
            <Step color={C.blue} title="Quick check" sub="We confirm you missed no interview and took no job through Laboura" />
            <Step color={C.line} last muted title="Paid to ravi@okaxis" sub={"You'll see the UPI reference here"} />
          </Card>
        </>
      ) : null}

      {showJobs ? (
        <>
          <Sec title="Jobs for you" link="See all 14" onLink={() => nav.open('J3Jobs')} />
          <Grid cols={2} gap={10}>
            {JOBS.map((j) => (
              <Card key={`${j.kind}-${j.area}`} onPress={() => nav.open('J4Job')} gap={6} style={{ padding: 12 }}>
                <Between gap={6}>
                  <View style={{ flexShrink: 1 }}>
                    <Pill tone={j.tone}>{j.badge}</Pill>
                  </View>
                  <Txt v="tiny" muted>
                    {j.km}
                  </Txt>
                </Between>
                <Txt v="h2" size={16}>
                  {j.role}
                </Txt>
                <Txt v="tiny" muted>{`${j.kind} · ${j.area}`}</Txt>
                <Txt v="money" size={15} color={C.greenText}>
                  {j.pay}
                </Txt>
                <Txt v="tiny" w={700} color={C.green}>
                  ✓ Verified business
                </Txt>
                <Txt v="tiny" muted>{`${j.shift} · ${j.food}`}</Txt>
              </Card>
            ))}
          </Grid>
        </>
      ) : null}

      <List>
        {SAMPLE.hasWarning ? (
          <Li
            left={
              <Tile small tone="green">
                <Icon d={ic.shield} size={20} color={tileFg('green')} sw={2} />
              </Tile>
            }
            title="Warnings: 0 of 3"
            sub="All clear. 3 missed interviews end your plan, and you pay ₹499 again."
            chevron
            to="J7MyJobs"
          />
        ) : null}
        <Li
          left={
            <Tile small tone="blue">
              <Icon d={HEADSET} size={20} color={tileFg('blue')} sw={2} />
            </Tile>
          }
          title="Talk to Laboura"
          sub="Mon–Sat 9 am – 7 pm · 080-4831 8000 · ID LB-20481"
          chevron
          to="X2Help"
          last
          testID="j2-talk"
        />
      </List>
    </Screen>
  );
}

/** The connected build draws the real screen; every other build draws the sample (no hooks here). */
export default function J2Home() {
  return isV2Connected() ? <LiveJ2Home /> : <SampleJ2Home />;
}
