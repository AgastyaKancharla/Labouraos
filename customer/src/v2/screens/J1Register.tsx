import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { fonts } from '@/theme';
import { ALL_WORK } from '../data/lists';
import { useNav, useParams } from '../nav';
import { B, Between, Btn, C, Card, Chip, Col, Grid, Header, Icon, IdCard, Input, Note, NOTE_FG, Pick, Pill, Row, Screen, Seg, Select, Stepper, Tick, Txt, ic, soon } from '../ui';
import { isV2Connected } from '../connected';
import LiveJ1Register from '../live/LiveJ1Register';

/**
 * Job seeker sign-up (design component J1Register, artboards J1Register to J1k_YouAreIn): ten short
 * steps and the "Your Laboura ID is ready" end. Sample data only: nothing is sent or saved.
 */

const TITLES = ['How old are you?', 'What work do you do?', 'Your experience', 'Where do you stay?', 'Where can you work?', 'Salary you want', 'When can you work?', 'About you', 'Languages you speak', 'Your permission', 'Welcome'] as const;

const DAYS = ['12', '1', '15', '28'] as const;
const MONTHS = ['March', 'January', 'June', 'December'] as const;
const YEARS = ['1996', '2003', '2009'] as const;

/** The picture tiles of "What work do you do?": name and icon path. */
const TRADE_ICONS: readonly (readonly [name: string, d: string])[] = [
  ['Cook', 'M6 13a6 6 0 1 1 12 0v6H6zM4 19h16M12 3v2'],
  ['Kitchen helper', 'M4 4l8 8M14 6l4-2-2 4M10 14l-6 6M14 14l6 6'],
  ['Waiter', 'M3 18h18M5 18a7 7 0 0 1 14 0M12 8V6'],
  ['Cleaner', 'M8 3h8l-1 6H9zM6 21l3-12h6l3 12z'],
  ['Driver', 'M5 17h14l-1.5-6h-11zM7 17v2M17 17v2M7 11l2-4h6l2 4'],
  ['Security', 'M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z'],
  ['Delivery', 'M3 7h11v9H3zM14 10h4l3 3v3h-7M7 19a2 2 0 1 0 0-.1M17 19a2 2 0 1 0 0-.1'],
  ['House maid', 'M3 11l9-7 9 7M5 10v10h14V10'],
  ['All work', 'M4 6h16M4 12h16M4 18h16'],
];

const PERMISSIONS = [
  'Use my details (name, mobile number, date of birth, gender, work, experience, area, salary, languages) to find jobs that fit me.',
  'Record my calls with Laboura, and calls with businesses made through Laboura, for safety and to settle complaints.',
  'Send me job, interview and payment messages on WhatsApp and by phone call.',
  'Send me offers and news (optional).',
] as const;

const DISTANCES = ['3 km', '5 km', '8 km', '10 km', '15 km', '20 km'] as const;
const SUGGEST_BENGALURU = ['Jayanagar', 'BTM Layout', 'Banashankari', 'Bannerghatta Road', 'Electronic City', 'All of Bengaluru'];
const SUGGEST_TUMAKURU = ['Kyathasandra', 'Gubbi', 'Kunigal', 'Sira', 'All of Tumakuru district', 'Bengaluru (70 km)'];
const INDIA = ['Hyderabad, Telangana', 'Vijayawada, Andhra Pradesh', 'Visakhapatnam, Andhra Pradesh', 'Mysuru, Karnataka', 'Mangaluru, Karnataka', 'Udupi, Karnataka', 'Gokarna, Karnataka', 'Hubballi, Karnataka', 'Tumakuru, Karnataka', 'Chennai, Tamil Nadu', 'Coimbatore, Tamil Nadu', 'Kochi, Kerala', 'Pune, Maharashtra', 'Mumbai, Maharashtra', 'Delhi', 'Whitefield, Bengaluru', 'Yelahanka, Bengaluru', 'Hosur, Tamil Nadu'];

/** How many jobs pay a salary or more, in steps of ₹1,000 from ₹15,000. */
const FITS = [14, 14, 12, 12, 9, 7, 5, 3] as const;

const SHIFTS = ['Day', 'Night', 'Any shift'] as const;
const JOB_TYPES: readonly (readonly [name: string, sub: string])[] = [
  ['Full time', 'Work every day, go home after work'],
  ['Part time', 'A few hours a day, or some days a week'],
  ['Stay at the workplace', 'Hospital, home or hotel gives you a room. You live there.'],
];
const GENDERS = ['Male', 'Female', 'Other'] as const;
const LANGUAGES = ['Kannada', 'Hindi', 'English', 'Telugu', 'Tamil', 'Malayalam', 'Urdu', 'Marathi'] as const;

/** The colours of the salary bar: green where most jobs pay, then amber, then red. */
const SALARY_BAR: readonly (readonly [flex: number, color: string])[] = [
  [55, '#1C9A6C'],
  [12, '#8FA94B'],
  [11, '#F0B429'],
  [11, '#E37D37'],
  [11, '#D64545'],
];

const LOCATE_ICON = 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 2v4M12 18v4M2 12h4M18 12h4';

/** What Laboura's server asks for besides the design's questions: paid by month or day, and when they can start. */
const PAY_PERIODS = ['Each month', 'Each day'] as const;
const STARTS = ['Now', 'In 1 week', 'In 1 month'] as const;

type SelectKey = 'day' | 'month' | 'year';
type WorkRow = { head: true; n: string } | { head: false; n: string; aka: string; on: boolean };

function startStep(raw: string | undefined): number {
  const n = Number(raw ?? 0);
  return Number.isFinite(n) ? Math.min(10, Math.max(0, Math.round(n))) : 0;
}

/** ₹16,000 (amounts here stay under one lakh, so groups of three are right). */
function rupees(n: number): string {
  return '₹' + String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

interface SearchFieldProps {
  label: string;
  placeholder: string;
  value: string;
  onChangeText: (text: string) => void;
  onFocus?: () => void;
  /** The blue edge of the work search. */
  strong?: boolean;
  testID?: string;
}

/** The design's search field: `.inp` with the search icon inside (the kit's Input has no icon). */
function SearchField({ label, placeholder, value, onChangeText, onFocus, strong, testID }: SearchFieldProps) {
  return (
    <View style={[styles.search, strong ? { borderColor: C.blue } : null]}>
      <Icon d={ic.search} size={20} color={C.blue} sw={2} />
      <TextInput
        testID={testID}
        accessibilityLabel={label}
        value={value}
        onChangeText={onChangeText}
        onFocus={onFocus}
        placeholder={placeholder}
        placeholderTextColor="#6B7CA0"
        style={styles.searchInput}
      />
    </View>
  );
}

function SampleJ1Register() {
  const nav = useNav();
  const p = useParams();

  const [step, setStep] = useState(() => startStep(p.step));
  const [under, setUnder] = useState(false);
  const [day, setDay] = useState<string>(DAYS[0]);
  const [month, setMonth] = useState<string>(MONTHS[0]);
  const [year, setYear] = useState<string>(YEARS[0]);
  const [openSelect, setOpenSelect] = useState<SelectKey | null>(null);
  const [q, setQ] = useState(p.q ?? '');
  const [open, setOpen] = useState(p.open === '1' || p.open === 'true');
  const [areas, setAreas] = useState<string[] | null>(null);
  const [qa, setQa] = useState('');
  const [trades, setTrades] = useState<string[]>(['Cook']);
  const [years, setYears] = useState<Record<string, number | undefined>>({ Cook: 4 });
  const [located, setLocated] = useState(true);
  const [stayText, setStayText] = useState('');
  const [dist, setDist] = useState('5 km');
  const [move, setMove] = useState(false);
  const [sal, setSal] = useState(16000);
  const [hope, setHope] = useState(20000);
  const [per, setPer] = useState<string>(PAY_PERIODS[0]);
  const [daySal, setDaySal] = useState(600);
  const [dayHope, setDayHope] = useState(800);
  const [start, setStart] = useState<string>(STARTS[0]);
  const [shift, setShift] = useState('Day');
  const [jtype, setJtype] = useState('Full time');
  const [name, setName] = useState('Ravi Kumar');
  const [gender, setGender] = useState('Male');
  const [langs, setLangs] = useState<string[]>(['Kannada', 'Hindi']);
  const [partner, setPartner] = useState('');
  const [ticks, setTicks] = useState<boolean[]>([false, false, false, false]);
  const [tried, setTried] = useState(false);

  const toggleSelect = (key: SelectKey) => setOpenSelect((cur) => (cur === key ? null : key));

  // Step 1: the work. At most two; a third pick drops the first.
  const toggleTrade = (n: string) => setTrades((cur) => (cur.includes(n) ? cur.filter((x) => x !== n) : cur.length >= 2 ? [cur[1], n] : cur.concat(n)));
  const qLow = q.trim().toLowerCase();
  const showList = open || qLow.length > 0;
  const canAdd = qLow.length > 1;
  const rows: WorkRow[] = [];
  if (step === 1 && showList) {
    ALL_WORK.forEach(([group, entries]) => {
      const hit = entries.filter(([n, aka]) => !qLow || n.toLowerCase().includes(qLow) || aka.includes(qLow));
      if (hit.length) {
        rows.push({ head: true, n: group });
        hit.forEach(([n, aka]) => rows.push({ head: false, n, aka: qLow && !n.toLowerCase().includes(qLow) ? 'also called: ' + aka : '', on: trades.includes(n) }));
      }
    });
  }
  const headIndices: number[] = [];
  rows.forEach((r, i) => {
    if (r.head) headIndices.push(i);
  });
  const pickRow = (n: string) => {
    toggleTrade(n);
    setQ('');
    setOpen(false);
  };
  const addOwn = () => {
    const own = q.trim();
    setTrades((cur) => (cur.includes(own) ? cur : cur.length >= 2 ? [cur[1], own] : cur.concat(own)));
    setQ('');
    setOpen(false);
  };

  // Steps 3 and 4: home and the places to work.
  const tmk = (p.home ?? 'Bengaluru') === 'Tumakuru';
  const homeShort = tmk ? 'Tumakuru' : 'JP Nagar 8th Phase';
  const homeFull = tmk ? 'Tumakuru, Karnataka' : 'JP Nagar 8th Phase, Bengaluru';
  const homePin = tmk ? '572101' : '560076';
  const sugg = tmk ? SUGGEST_TUMAKURU : SUGGEST_BENGALURU;
  const myAreas = areas ?? (tmk ? [] : ['Jayanagar', 'BTM Layout']);
  const chipNames = sugg.concat(myAreas.filter((x) => !sugg.includes(x)));
  const qaLow = qa.trim().toLowerCase();
  const places = qaLow ? INDIA.filter((x) => x.toLowerCase().includes(qaLow)).slice(0, 4) : [];
  const near = tmk ? 0 : 6;
  const other = myAreas.length * 4;
  const jobsTotal = near + other;
  const jobsSplit = (near ? near + ' near your home' : 'None near your home yet') + (other ? ' · ' + other + ' in your other places' : '. Add other places to see more.');
  const main = trades[0] || 'Cook';
  const tradeLower = main.toLowerCase();

  // Step 5: the salary.
  const fits = sal > 22000 ? 0 : FITS[Math.min(7, Math.max(0, sal - 15000) / 1000)];
  const dotX = Math.max(2, Math.min(98, Math.round(((sal - 15000) / 9000) * 100)));
  const dotLeft = `${dotX}%` as const;
  const fitsLine = fits === 0 ? 'You will see 0 jobs.' : fits + ' jobs pay ' + rupees(sal) + ' or more.';
  const nudge = fits === 0 ? 'No business near you pays this much for a ' + tradeLower + '. Most pay ₹15,000 to ₹22,000.' : fits >= 9 ? 'Good. You will see most jobs.' : 'If you ask less, you see more jobs.';
  const nudgeTone = fits >= 9 ? 'ok' : 'warn';

  const byDay = per === 'Each day';
  // The hoped-for salary is never below the lowest one.
  const lowest = (next: number) => {
    setSal(next);
    setHope((cur) => Math.max(cur, next));
  };
  const lowerDay = (by: number) => {
    const next = Math.max(300, Math.min(5000, daySal + by));
    setDaySal(next);
    setDayHope((cur) => Math.max(cur, next));
  };

  // Step 9: the first three permissions are needed.
  const ready = ticks.slice(0, 3).every(Boolean);

  const kicker = step < 10 ? step + 1 + ' of 10' : 'You are in';
  const progress = Math.round((Math.min(step + 1, 10) / 10) * 100);

  const footer =
    step === 10 ? (
      <>
        <Btn label="Take my photo now" onPress={() => nav.open('J9Verify')} testID="j1-photo" />
        <Btn label="See my jobs first" variant="line" onPress={() => nav.open('J2Home')} testID="j1-jobs" />
      </>
    ) : step === 9 && !ready ? (
      <Btn label="Enter Laboura" variant="dis" onPress={() => setTried(true)} testID="j1-next" />
    ) : (
      <Btn label={step === 9 ? 'Enter Laboura' : 'Continue'} disabled={step === 0 && under} onPress={() => setStep(Math.min(10, step + 1))} testID="j1-next" />
    );

  return (
    <Screen
      testID="j1-register"
      header={
        <Header
          back
          onBack={() => (step > 0 ? setStep(step - 1) : nav.back())}
          kicker={kicker}
          title={TITLES[step]}
          progress={progress}
          right={
            <Txt v="tiny" w={600} color={C.white} onPress={() => nav.open('X2Help')}>
              {"Need help? We'll call you"}
            </Txt>
          }
        />
      }
      footer={footer}
    >
      {step === 0 ? (
        <>
          <Txt v="note" size={16}>Tell us your date of birth. You must be 18 or older to get a job here.</Txt>
          <Row gap={8} align="flex-start">
            <Col style={{ flex: 10 }}>
              <Select label="Day" options={DAYS} value={day} onChange={setDay} open={openSelect === 'day'} onToggle={() => toggleSelect('day')} />
            </Col>
            <Col style={{ flex: 18 }}>
              <Select label="Month" options={MONTHS} value={month} onChange={setMonth} open={openSelect === 'month'} onToggle={() => toggleSelect('month')} />
            </Col>
            <Col style={{ flex: 13 }}>
              <Select
                label="Year"
                options={YEARS}
                value={year}
                onChange={(next) => {
                  setYear(next);
                  setUnder(next === '2009');
                }}
                open={openSelect === 'year'}
                onToggle={() => toggleSelect('year')}
              />
            </Col>
          </Row>
          {under ? (
            <Note tone="warn">
              <Txt v="note" color={NOTE_FG.warn}>
                <B>You are under 18.</B> Laboura jobs are for people 18 and older. Please come back on your 18th birthday. We have not saved anything.
              </Txt>
            </Note>
          ) : null}
        </>
      ) : null}

      {step === 1 ? (
        <>
          {trades.length > 0 ? (
            <Row wrap gap={8}>
              <Txt v="small" muted w={600}>Your work:</Txt>
              {trades.map((n) => (
                <Chip key={n} label={n} on onPress={() => toggleTrade(n)}>
                  <Txt v="small" w={700} color={C.blue} style={{ flexShrink: 1 }}>{n}</Txt>
                  <Icon d={ic.x} size={14} color={C.blue} sw={2.6} />
                </Chip>
              ))}
              <Txt v="tiny" muted>(you can pick 2)</Txt>
            </Row>
          ) : null}
          <SearchField
            label="Search work"
            placeholder="Type your work: cook, driver, engineer…"
            value={q}
            onChangeText={(text) => {
              setQ(text);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            strong
            testID="j1-work-search"
          />
          {showList ? (
            <>
              <View style={styles.listBox}>
                <ScrollView style={{ maxHeight: 400 }} nestedScrollEnabled keyboardShouldPersistTaps="handled" stickyHeaderIndices={headIndices}>
                  {rows.map((r, i) =>
                    r.head ? (
                      <View key={`${i}-${r.n}`} style={styles.groupHead}>
                        <Txt v="cap" w={700} muted>{r.n}</Txt>
                      </View>
                    ) : (
                      <Pressable key={`${i}-${r.n}`} onPress={() => pickRow(r.n)} accessibilityRole="button" accessibilityState={{ selected: r.on }} style={[styles.workRow, r.on ? { backgroundColor: C.blue100 } : null]}>
                        <Col grow>
                          <Txt v="small" w={600} size={15.5}>{r.n}</Txt>
                          {r.aka ? <Txt v="cap" muted size={12}>{r.aka}</Txt> : null}
                        </Col>
                        {r.on ? <Icon d={ic.check} size={18} color={C.blue} sw={3} /> : null}
                      </Pressable>
                    ),
                  )}
                  {canAdd ? (
                    <Pressable onPress={addOwn} accessibilityRole="button" style={styles.addRow} testID="j1-add-own">
                      <Icon d={ic.plus} size={20} color={C.orangeText} />
                      <Col grow>
                        <Txt v="small" w={600} color={C.orangeText}>{`Add "${q}" as my work`}</Txt>
                        <Txt v="cap" color={C.orangeText} size={12}>Not in the list? We save it and add it for everyone.</Txt>
                      </Col>
                    </Pressable>
                  ) : null}
                </ScrollView>
              </View>
              <Btn
                label="Show the pictures"
                variant="line"
                size="sm"
                onPress={() => {
                  setOpen(false);
                  setQ('');
                }}
                testID="j1-pictures"
              />
            </>
          ) : (
            <>
              <Txt v="lbl">Or tap a picture</Txt>
              <Grid cols={3}>
                {TRADE_ICONS.map(([n, d]) => (
                  <Pick key={n} label={n} d={d} on={trades.includes(n)} onPress={n === 'All work' ? () => setOpen(true) : () => toggleTrade(n)} />
                ))}
              </Grid>
            </>
          )}
        </>
      ) : null}

      {step === 2 ? (
        <>
          {trades.map((t) => {
            const y = years[t] ?? 1;
            const setY = (v: number) => setYears((cur) => ({ ...cur, [t]: v }));
            return (
              <Card key={t} gap={12}>
                <Txt v="h2">{`How many years have you worked as a ${t.toLowerCase()}?`}</Txt>
                <Stepper
                  value={y === 0 ? 'New' : String(y)}
                  unit={y === 0 ? 'or less than 1 year' : y === 1 ? 'year' : 'years'}
                  onDown={() => setY(Math.max(0, y - 1))}
                  onUp={() => setY(Math.min(45, y + 1))}
                />
                {/* One choice: Laboura's server keeps whole years, so new and under a year are both 0. */}
                <Chip label="I am new, or less than 1 year" on={y === 0} onPress={() => setY(0)} center style={{ alignSelf: 'stretch' }} />
              </Card>
            );
          })}
          <Note tone="info">Tap + or − to set the years. Say the true number. The business will ask you at the interview.</Note>
        </>
      ) : null}

      {step === 3 ? (
        <>
          <Btn label="Use my location" d={LOCATE_ICON} onPress={() => setLocated(true)} testID="j1-locate" />
          {located ? (
            <Card gap={0} style={{ padding: 0, overflow: 'hidden' }}>
              <View style={styles.map}>
                <View style={styles.mapRing}>
                  <View style={styles.mapPill}>
                    <Txt v="cap" w={700} color={C.white} size={13.5} numberOfLines={1}>{homeShort}</Txt>
                  </View>
                </View>
              </View>
              <Col gap={4} style={{ paddingVertical: 12, paddingHorizontal: 14 }}>
                <Txt v="tiny" muted>We found your area</Txt>
                <Txt v="h2">{homeFull}</Txt>
                <Txt v="small" muted>{`PIN code ${homePin}`}</Txt>
                <Txt v="link" onPress={soon} testID="j1-change-area">Not right? Change area</Txt>
              </Col>
            </Card>
          ) : null}
          <SearchField label="Or type your area, village or town" placeholder="Or type your area, village or town" value={stayText} onChangeText={setStayText} testID="j1-stay-search" />
          <Note tone="ok">
            <Row gap={10}>
              <Icon d={ic.lock} size={20} color={NOTE_FG.ok} sw={2} />
              <Txt v="note" color={NOTE_FG.ok} style={{ flex: 1 }}>
                We save only your <B>area name</B>. Not your house, not your exact place.
              </Txt>
            </Row>
          </Note>
        </>
      ) : null}

      {step === 4 ? (
        <>
          <Row gap={8}>
            <Icon d={ic.pin} size={18} color={C.blue} sw={2} />
            <Txt v="small" style={{ flex: 1 }}>
              You stay in <B>{homeFull}</B>
            </Txt>
          </Row>
          <Txt v="lbl">How far from home can you go?</Txt>
          <Seg options={DISTANCES} value={dist} onChange={setDist} />
          <Txt v="lbl">
            Other places you can work <Txt v="lbl" muted w={400}>(tap as many as you like)</Txt>
          </Txt>
          <Row wrap gap={8}>
            {chipNames.map((n) => {
              const on = myAreas.includes(n);
              return <Chip key={n} label={n} on={on} onPress={() => setAreas(on ? myAreas.filter((x) => x !== n) : myAreas.concat(n))} />;
            })}
          </Row>
          <SearchField label="Search any place in India" placeholder="Type any area, town or city in India" value={qa} onChangeText={setQa} testID="j1-place-search" />
          {places.length > 0 ? (
            <View style={styles.placeBox}>
              {places.map((n) => (
                <Pressable
                  key={n}
                  onPress={() => {
                    setAreas(myAreas.includes(n) ? myAreas : myAreas.concat(n));
                    setQa('');
                  }}
                  accessibilityRole="button"
                  style={styles.placeRow}
                >
                  <Txt v="small" w={600}>{n}</Txt>
                </Pressable>
              ))}
            </View>
          ) : null}
          <Tick on={move} onPress={() => setMove(!move)}>
            <Col>
              <Txt v="small" w={700}>Anywhere in India, if a room is given</Txt>
              <Txt v="tiny" muted>I can move for a good job</Txt>
            </Col>
          </Tick>
          <Note tone="ok">
            <Col gap={4}>
              <Txt v="h2" color="#0B4F37">{`${jobsTotal} ${tradeLower} jobs for you`}</Txt>
              <Txt v="small" color={NOTE_FG.ok}>{jobsSplit}</Txt>
            </Col>
          </Note>
        </>
      ) : null}

      {step === 5 ? (
        <>
          <Txt v="lbl">How do you want to be paid?</Txt>
          <Seg options={PAY_PERIODS} value={per} onChange={setPer} />
          <Txt v="note" size={16}>
            What is the <B>lowest</B> salary you will take {byDay ? 'each day' : 'each month'}? Jobs that pay this or more will show.
          </Txt>
          {byDay ? (
            <Card gap={10}>
              <Stepper value={rupees(daySal)} unit="per day" onDown={() => lowerDay(-50)} onUp={() => lowerDay(50)} downLabel="Lower" upLabel="Raise" />
            </Card>
          ) : (
          <>
          <Card gap={10}>
            <Stepper value={rupees(sal)} unit="per month" onDown={() => lowest(Math.max(8000, sal - 1000))} onUp={() => lowest(Math.min(99000, sal + 1000))} downLabel="Lower" upLabel="Raise" />
            <View style={styles.salBar}>
              <View style={styles.salTrack}>
                {SALARY_BAR.map(([flex, color]) => (
                  <View key={color} style={{ flex, backgroundColor: color }} />
                ))}
              </View>
              <View style={[styles.salDot, { left: dotLeft }]} />
            </View>
            <Between>
              <Txt v="tiny" muted w={600}>₹15,000</Txt>
              <Txt v="tiny" muted w={600} center style={{ flex: 1 }}>{`Businesses near you pay ${tradeLower}s`}</Txt>
              <Txt v="tiny" muted w={600}>₹22,000</Txt>
            </Between>
          </Card>
          <Note tone={nudgeTone}>
            <Txt v="note" color={NOTE_FG[nudgeTone]}>
              <B>{fitsLine}</B> {nudge}
            </Txt>
          </Note>
          {fits === 0 ? <Btn label="Set to ₹22,000 and see jobs" variant="line" size="sm" onPress={() => lowest(22000)} testID="j1-set-top" /> : null}
          </>
          )}
          <Txt v="note" size={16}>And what salary do you <B>hope</B> for?</Txt>
          <Card gap={10} testID="j1-hope">
            {byDay ? (
              <Stepper value={rupees(dayHope)} unit="per day" onDown={() => setDayHope(Math.max(daySal, dayHope - 50))} onUp={() => setDayHope(Math.min(5000, dayHope + 50))} downLabel="Hope for less" upLabel="Hope for more" />
            ) : (
              <Stepper value={rupees(hope)} unit="per month" onDown={() => setHope(Math.max(sal, hope - 1000))} onUp={() => setHope(Math.min(99000, hope + 1000))} downLabel="Hope for less" upLabel="Hope for more" />
            )}
          </Card>
          <Txt v="tiny" muted center>You can change this any time. A business may still offer you more.</Txt>
        </>
      ) : null}

      {step === 6 ? (
        <>
          <Txt v="lbl">When can you work?</Txt>
          <Seg options={SHIFTS} value={shift} onChange={setShift} />
          <Txt v="lbl">When can you start?</Txt>
          <Seg options={STARTS} value={start} onChange={setStart} />
          <Txt v="lbl">What kind of job?</Txt>
          <Col gap={8}>
            {JOB_TYPES.map(([n, sub]) => (
              <Chip key={n} label={n} block on={jtype === n} onPress={() => setJtype(n)} style={{ minHeight: 60 }}>
                <Col grow>
                  <Txt v="small" w={600} size={16}>{n}</Txt>
                  <Txt v="cap" muted size={13}>{sub}</Txt>
                </Col>
              </Chip>
            ))}
          </Col>
        </>
      ) : null}

      {step === 7 ? (
        <>
          <Input label="Your full name (same as on your ID card)" value={name} onChangeText={setName} testID="j1-name" />
          <Txt v="lbl">Gender</Txt>
          <Seg options={GENDERS} value={gender} onChange={setGender} />
          <Note tone="info">Businesses do not see your full name or number until you both agree to talk.</Note>
        </>
      ) : null}

      {step === 8 ? (
        <>
          <Txt v="lbl">Tap every language you can speak</Txt>
          <Row wrap gap={8}>
            {LANGUAGES.map((n) => {
              const on = langs.includes(n);
              return <Chip key={n} label={n} on={on} onPress={() => setLangs(on ? langs.filter((x) => x !== n) : langs.concat(n))} />;
            })}
          </Row>
          <Txt v="link" onPress={soon} testID="j1-more-languages">More languages</Txt>
        </>
      ) : null}

      {step === 9 ? (
        <>
          <Card variant="dash" gap={6} style={{ padding: 12 }}>
            <Txt v="lbl">
              Did a Laboura partner send you? <Txt v="lbl" muted w={400}>(optional)</Txt>
            </Txt>
            <Input value={partner} onChangeText={setPartner} placeholder="Partner code, like RF-00482" testID="j1-partner" />
          </Card>
          <Txt v="lbl">
            Your permission <Txt v="lbl" muted w={400}>· first 3 are needed</Txt>
          </Txt>
          {PERMISSIONS.map((text, i) => (
            <Tick key={text} on={ticks[i]} warn={!ticks[i] && tried && i < 3} onPress={() => setTicks((cur) => cur.map((on, at) => (at === i ? !on : on)))}>
              {text}
            </Tick>
          ))}
          <Txt v="tiny" muted>
            {'Take back any permission, or delete your details, any time in Me › Privacy. Questions or complaints: hello@laboura.com, or the Data Protection Board. '}
            <Txt v="link" size={14} onPress={() => nav.open('X4Privacy')}>Read the full notice and terms in your language</Txt>
          </Txt>
        </>
      ) : null}

      {step === 10 ? (
        <>
          <Col gap={4}>
            <Txt v="big" center>Your Laboura ID is ready</Txt>
            <Txt v="note" center>{`${jobsTotal} ${tradeLower} jobs are waiting for you.`}</Txt>
          </Col>
          <IdCard
            kind="JOB SEEKER ID"
            verified={false}
            name="Ravi Kumar"
            line1="Cook · 4 years"
            line2="JP Nagar, Bengaluru + 2 areas"
            chips={['Wants ₹16,000', 'Day · Full time']}
            foot={['ID LB-20481', 'Kannada, Hindi', 'Since Dec 2026']}
          />
          <Card variant="focus" gap={6} style={{ padding: 12 }}>
            <Pill tone="orange">2 quick steps left</Pill>
            <Txt v="h2">Add your photo and show your ID</Txt>
            <Txt v="small" muted>
              Then your card gets the gold <B>VERIFIED</B> badge and businesses can choose you. 2 minutes.
            </Txt>
          </Card>
        </>
      ) : null}
    </Screen>
  );
}

/** The connected build draws the real screen; every other build draws the sample (no hooks here). */
export default function J1Register() {
  return isV2Connected() ? <LiveJ1Register /> : <SampleJ1Register />;
}

const styles = StyleSheet.create({
  search: { height: 52, borderRadius: 14, borderWidth: 1.5, borderColor: C.inputLine, backgroundColor: C.white, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 8 },
  searchInput: { flex: 1, fontFamily: fonts.body500, fontSize: 16, color: C.navy, padding: 0 },
  listBox: { borderWidth: 1.5, borderColor: C.blueLine, borderRadius: 16, backgroundColor: C.white, overflow: 'hidden' },
  groupHead: { backgroundColor: C.page, paddingVertical: 6, paddingHorizontal: 14 },
  workRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, minHeight: 48, paddingVertical: 6, paddingHorizontal: 14, borderBottomWidth: 1, borderBottomColor: C.page, backgroundColor: C.white },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingVertical: 8, paddingHorizontal: 14, backgroundColor: C.orange100 },
  map: { height: 150, backgroundColor: C.soft, alignItems: 'center', justifyContent: 'center' },
  mapRing: { width: 170, height: 120, borderRadius: 60, backgroundColor: 'rgba(0,85,192,0.18)', borderWidth: 2, borderStyle: 'dashed', borderColor: C.blue, alignItems: 'center', justifyContent: 'center' },
  mapPill: { backgroundColor: C.blue, borderRadius: 13, minHeight: 26, paddingVertical: 2, paddingHorizontal: 10, justifyContent: 'center', maxWidth: 160 },
  placeBox: { borderWidth: 1.5, borderColor: C.blueLine, borderRadius: 14, backgroundColor: C.white, overflow: 'hidden' },
  placeRow: { minHeight: 46, justifyContent: 'center', paddingVertical: 6, paddingHorizontal: 14, borderBottomWidth: 1, borderBottomColor: C.page, backgroundColor: C.white },
  salBar: { height: 14, justifyContent: 'center' },
  salTrack: { height: 14, borderRadius: 7, overflow: 'hidden', flexDirection: 'row' },
  salDot: { position: 'absolute', top: -5, width: 24, height: 24, borderRadius: 12, backgroundColor: C.white, borderWidth: 4, borderColor: C.navy, marginLeft: -12 },
});
