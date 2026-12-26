import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { fonts } from '@/theme';
import { ALL_WORK, type WorkGroup } from '../data/lists';
import { useNav, useParams } from '../nav';
import { useV2 } from '../store';
import { B, Between, BigIcon, Btn, C, Card, Chip, Col, Grid, Header, Icon, IdCard, Input, Li, List, NOTE_FG, Note, Pill, Row, Screen, Seg, Stepper, Tile, Txt, ic, soon, tileFg } from '../ui';
import { isV2Connected } from '../connected';
import LiveB8Setup from '../live/LiveB8Setup';

/**
 * Business profile set-up (design component B8Setup; artboards B8Setup, B8b_ShopPhoto, B8c_Owner,
 * B8d_Vacancy, B8e_Review, B8f_Result, B8h_TeamLead). Three steps: the shop photo, the owner's ID and
 * selfie, and the vacancies (add one on a single page, then check them all). Sample data; nothing is sent.
 */

const TITLES = ['Complete your profile', 'Photo of your shop', 'Owner check', 'Add a vacancy', 'Check your vacancies', 'Result'];
const KICKERS = ['3 steps', 'Step 1 of 3', 'Step 2 of 3', 'Step 3 of 3 · vacancies', 'Step 3 of 3 · check', 'Done'];
const PCT = [0, 25, 55, 75, 90, 100];
const QUICK_WORK = ['Cook', 'Kitchen helper', 'Waiter', 'Cleaner', 'Car driver'];
const JOB_TYPES = ['Full time', 'Part time', 'Stay at work'];
const SHIFTS = ['Day', 'Night', 'Any shift'];
/** What Laboura's server also needs for a vacancy: paid by month or day, and when the person should start. */
const PAY_PERIODS = ['Each month', 'Each day'];
const STARTS = ['Now', 'In 1 week', 'In 1 month'];
const GIVES = ['Food', 'Stay', 'Uniform'];
const VAC_COLORS = [C.blue, '#E85D00', '#0E7A55', '#7A3FC0', C.red];
/** What a saved vacancy says where a field was left empty. */
const NO_TIMING = 'Timing not set';
const NO_PAY = 'Not set';
const NO_OFF = 'No weekly';
const GIVEN = ' given';

/** One saved vacancy: work, how many people, kind of job, shift, timing, salary, weekly off, what they give, paid by month or day, start, years of experience needed. */
type Vac = readonly [work: string, n: number, kind: string, shift: string, time: string, pay: string, off: string, gives: string, per: string, start: string, years: number];

const START_VACS: readonly Vac[] = [
  ['Cook', 2, 'Full time', 'Day', '7 am – 4 pm', '₹15,000–18,000', 'Sunday', 'Food given', 'Each month', 'Now', 2],
  ['Kitchen helper', 1, 'Full time', 'Day', '7 am – 4 pm', '₹12,000–14,000', 'Sunday', 'Food given', 'Each month', 'In 1 week', 0],
  ['Waiter', 3, 'Part time', 'Night', '6 pm – 11 pm', '₹9,000–11,000', 'Monday', 'Food given', 'Each month', 'Now', 0],
];

/** The shop front, as drawn on the camera box. */
const SHOP = 'M3 9l1.500-5h15L21 9M4 9v11h16V9M10 20v-5h4v5';
/** The pin of "Location checked". */
const PIN = 'M12 21s-7-6.200-7-11.500A7 7 0 0 1 19 9.500C19 14.800 12 21 12 21z';
const DOWN = 'M6 9l6 6 6-6';

function startStep(text: string | undefined): number {
  const n = Number(text ?? 0);
  return Number.isFinite(n) ? Math.max(0, Math.min(5, Math.round(n))) : 0;
}

/** An amount as typed ("₹15,000", "15000") without the rupee sign, with the commas of the sample rows ("15,000"). */
function amount(text: string): string {
  const typed = text.replace(/[₹\s]/g, '');
  const digits = typed.replace(/,/g, '');
  if (!/^\d+$/.test(digits)) return typed;
  const last3 = digits.slice(-3);
  const rest = digits.slice(0, -3);
  return rest ? rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3 : last3;
}

/** The salary of a vacancy from the two fields, in the format of the sample rows: "₹15,000–18,000". */
function payRange(from: string, to: string): string {
  const a = amount(from);
  const b = amount(to);
  if (a && b) return `₹${a}–${b}`;
  if (a || b) return `₹${a || b}`;
  return NO_PAY;
}

/** "1 vacancy", "3 vacancies". */
function vacWord(n: number): string {
  return n === 1 ? 'vacancy' : 'vacancies';
}

/** "1 person", "6 people". */
function peopleWord(n: number): string {
  return n === 1 ? 'person' : 'people';
}

/** Pick or unpick one name; past `max` picks the oldest one drops out (the design's `togW`). */
function toggle(cur: readonly string[], n: string, max: number): readonly string[] {
  if (cur.includes(n)) return cur.filter((x) => x !== n);
  return cur.length >= max ? cur.slice(1).concat(n) : cur.concat(n);
}

interface ListRow {
  head: boolean;
  n: string;
  aka: string;
  on: boolean;
}

/** The rows of the searchable list: each group's name, then its entries that fit what was typed. */
function buildRows(all: readonly WorkGroup[], qq: string, cur: readonly string[]): ListRow[] {
  const rows: ListRow[] = [];
  all.forEach((g) => {
    const hit = g[1].filter((x) => !qq || x[0].toLowerCase().includes(qq) || x[1].includes(qq));
    if (hit.length) {
      rows.push({ head: true, n: g[0], aka: '', on: false });
      hit.forEach((x) => {
        rows.push({ head: false, n: x[0], aka: qq && !x[0].toLowerCase().includes(qq) ? 'also called: ' + x[1] : '', on: cur.includes(x[0]) });
      });
    }
  });
  return rows;
}

/** The search field of the design: a blue line and a magnifier in front (the kit's Input has neither). */
function SearchField({ value, placeholder, onChangeText, onFocus, testID }: { value: string; placeholder: string; onChangeText: (text: string) => void; onFocus: () => void; testID?: string }) {
  return (
    <View style={st.search}>
      <Icon d={ic.search} size={20} color={C.blue} sw={2} />
      <TextInput
        testID={testID}
        accessibilityLabel="Search"
        value={value}
        placeholder={placeholder}
        placeholderTextColor="#6B7CA0"
        onChangeText={onChangeText}
        onFocus={onFocus}
        style={st.searchInput}
      />
    </View>
  );
}

interface PickListProps {
  rows: readonly ListRow[];
  /** What was typed, as typed (shown in `Add "…"`). */
  q: string;
  canAdd: boolean;
  onPick: (n: string) => void;
  onAdd: () => void;
  onClose: () => void;
  testID?: string;
}

/** The open list: group names, entries to tap, `+ Add "…"` for something that is not in it, and "Close the list". */
function PickList({ rows, q, canAdd, onPick, onAdd, onClose, testID }: PickListProps) {
  return (
    <>
      <View style={st.listBox} testID={testID}>
        <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled" style={st.listScroll}>
          {rows.map((r, i) =>
            r.head ? (
              <View key={`h-${i}-${r.n}`} style={st.listHead}>
                <Text style={st.listHeadText}>{r.n}</Text>
              </View>
            ) : (
              <Pressable
                key={`i-${i}-${r.n}`}
                onPress={() => onPick(r.n)}
                accessibilityRole="button"
                accessibilityLabel={r.n}
                accessibilityState={{ selected: r.on }}
                style={[st.listRow, r.on ? { backgroundColor: C.blue100 } : null]}
              >
                <View style={st.listWords}>
                  <Text style={st.listRowText}>{r.n}</Text>
                  {r.aka ? <Text style={st.listAka}>{r.aka}</Text> : null}
                </View>
                {r.on ? <Icon d={ic.check} size={18} color={C.blue} sw={3} /> : null}
              </Pressable>
            ),
          )}
          {canAdd ? (
            <Pressable onPress={onAdd} accessibilityRole="button" style={st.listAdd} testID={testID ? `${testID}-add` : undefined}>
              <Text style={st.listAddPlus}>+</Text>
              <View style={st.listWords}>
                <Text style={st.listAddText}>{`Add "${q}"`}</Text>
                <Text style={st.listAddSub}>Not in the list? We save it and add it for everyone.</Text>
              </View>
            </Pressable>
          ) : null}
        </ScrollView>
      </View>
      <Btn variant="line" size="sm" label="Close the list" onPress={onClose} testID={testID ? `${testID}-close` : undefined} />
    </>
  );
}

/** `.tag` on the green salary band: white, not the kit's grey. */
function WhiteTag({ children }: { children: string }) {
  return (
    <View style={st.tag}>
      <Text numberOfLines={1} style={st.tagText}>
        {children}
      </Text>
    </View>
  );
}

function SampleB8Setup() {
  const nav = useNav();
  const p = useParams();
  const { set } = useV2();
  const res = p.result ?? 'Verified';

  const [step, setStep] = useState(() => startStep(p.step));
  const [work, setWork] = useState<readonly string[]>(['Cook']);
  const [count, setCount] = useState(1);
  const [jt, setJt] = useState('Full time');
  const [shift, setShift] = useState('Day');
  const [gives, setGives] = useState<readonly string[]>(['Food']);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [vacs, setVacs] = useState<readonly Vac[]>(START_VACS);
  const [payFrom, setPayFrom] = useState('₹15,000');
  const [payTo, setPayTo] = useState('₹18,000');
  const [timing, setTiming] = useState('7 am – 4 pm');
  const [weeklyOff, setWeeklyOff] = useState('Sunday');
  const [about, setAbout] = useState('');
  const [per, setPer] = useState('Each month');
  const [start, setStart] = useState('Now');
  const [years, setYears] = useState(0);

  // The business check is done once the result shown is "Verified" (the sample store remembers it).
  useEffect(() => {
    if (step === 5 && res === 'Verified') set({ bizVerified: true });
  }, [step, res, set]);

  // Which work: one pick, from the quick chips or the full list.
  const qq = q.trim().toLowerCase();
  const showList = open || qq.length > 0;
  const togW = (n: string) => {
    setWork(toggle(work, n, 1));
    setQ('');
    setOpen(false);
  };
  const closeList = () => {
    setOpen(false);
    setQ('');
  };

  const people = vacs.reduce((a, v) => a + v[1], 0);
  const steps = [
    { n: 'Photo of your shop', s: 'Taken at the shop. Job seekers never see it.', done: step > 1 },
    { n: 'Owner ID and selfie', s: 'Aadhaar QR or other ID', done: step > 2 },
    { n: 'Add your vacancies', s: 'As many as you need, on one page each', done: step > 4 },
  ];
  const noVacs = step === 4 && vacs.length === 0;
  const send = vacs.length === 0 ? 'Add a vacancy first' : vacs.length === 1 ? 'Send my 1 vacancy' : 'Send all ' + vacs.length + ' vacancies';
  const cta = ['Start with the shop photo', 'Take the photo', 'Check the owner', 'Save this vacancy', send][step] ?? 'Continue';

  const save = () => {
    // What was typed is what is saved: the timing, the salary from / up to and the weekly off.
    const row: Vac = [work[0] || 'Cook', count, jt, shift, timing.trim() || NO_TIMING, payRange(payFrom, payTo), weeklyOff.trim() || NO_OFF, gives.length ? gives.join(' + ') + GIVEN : 'No food or stay', per, start, years];
    const list = vacs.slice();
    if (editing !== null) list[editing] = row;
    else list.push(row);
    setVacs(list);
    setStep(4);
    setEditing(null);
    setOpen(false);
    setQ('');
  };
  const next = () => {
    if (step === 3) save();
    else setStep(Math.min(5, step + 1));
  };
  const back = () => {
    if (step === 0) {
      nav.back();
      return;
    }
    setStep(step - 1);
    setOpen(false);
    setQ('');
  };
  const edit = (v: Vac, i: number) => {
    setStep(3);
    setWork([v[0]]);
    setCount(v[1]);
    setJt(v[2]);
    setShift(v[3]);
    // The fields show this vacancy's own timing, salary, weekly off and what it gives, so saving keeps them.
    setTiming(v[4] === NO_TIMING ? '' : v[4]);
    const [from = '', to = ''] = v[5] === NO_PAY ? [] : v[5].split('–');
    setPayFrom(from);
    setPayTo(to ? '₹' + to : '');
    setWeeklyOff(v[6] === NO_OFF ? '' : v[6]);
    setGives(v[7].endsWith(GIVEN) ? v[7].slice(0, v[7].length - GIVEN.length).split(' + ') : []);
    setPer(v[8]);
    setStart(v[9]);
    setYears(v[10]);
    setEditing(i);
  };
  const addMore = () => {
    setStep(3);
    setWork([]);
    setCount(1);
    setPer('Each month');
    setStart('Now');
    setYears(0);
    setEditing(null);
  };

  // The design's buttons at the bottom of every step.
  const footer = (
    <>
      {step < 5 ? <Btn label={cta} onPress={next} disabled={noVacs} testID="b8-next" /> : null}
      {step === 5 && res === 'Verified' ? <Btn label="See people for my vacancies" to="B3People" testID="b8-people" /> : null}
      {step === 0 || (step === 5 && res !== 'Verified') ? <Btn variant="line" label="Do it later" to="B2Home" testID="b8-later" /> : null}
    </>
  );

  return (
    <Screen
      testID="b8-setup"
      footer={footer}
      header={
        <Header
          back
          onBack={back}
          kicker={KICKERS[step] ?? ''}
          title={TITLES[step] ?? ''}
          progress={PCT[step] ?? 0}
          right={
            <Txt v="tiny" w={600} color={C.white} onPress={() => nav.open('X2Help')} testID="b8-help">
              Need help?
            </Txt>
          }
        />
      }
    >
      {step === 0 ? (
        <>
          <Card variant="focus" gap={8}>
            <Pill tone="orange">3 steps to start hiring</Pill>
            <Txt v="h2">Complete your profile</Txt>
            <Txt v="small" muted>
              Do them in this order. Stop any time, we save every step.
            </Txt>
          </Card>
          <List>
            {steps.map((t, i) => (
              <Li
                key={t.n}
                last={i === steps.length - 1}
                left={
                  <Tile small tone={t.done ? 'green' : 'blue'}>
                    {t.done ? <Icon d={ic.check} size={18} color={tileFg('green')} sw={3} /> : String(i + 1)}
                  </Tile>
                }
                title={t.n}
                sub={t.s}
                right={<Pill tone={t.done ? 'green' : 'grey'}>{t.done ? 'Done' : i === 0 && step === 0 ? 'Next' : 'To do'}</Pill>}
              />
            ))}
          </List>
          <Note tone="info">After steps 1 and 2 your Business ID gets the gold VERIFIED badge. Your vacancies go live when all 3 are done.</Note>
        </>
      ) : null}

      {step === 1 ? (
        <>
          <View style={st.cam}>
            <View style={st.camFrame}>
              <Icon d={SHOP} size={80} color="rgba(255,255,255,0.45)" sw={1.3} />
            </View>
            <View style={st.camPill}>
              <Pill tone="white">Show the front and the name board</Pill>
            </View>
          </View>
          <Note tone="info">
            <Txt v="note" color={NOTE_FG.info}>
              <B>Why this photo?</B> It proves your shop is real. It goes on your Business ID. Job seekers trust verified shops.
            </Txt>
          </Note>
          <Note tone="ok">
            <Row gap={10}>
              <Icon d={PIN} size={18} color={NOTE_FG.ok} sw={2} />
              <Txt v="note" color={NOTE_FG.ok} style={st.grow}>
                Location checked: you are at the shop.
              </Txt>
            </Row>
          </Note>
          <Txt v="tiny" muted center>
            Not at the shop now? Do this step later.
          </Txt>
        </>
      ) : null}

      {step === 2 ? (
        <>
          <Note tone="info">
            <Txt v="note" color={NOTE_FG.info}>
              <B>{"Why the owner's ID?"}</B> So job seekers know a real, checked person runs this business. We keep only the last 4 digits.
            </Txt>
          </Note>
          <List>
            <Li left={<Tile small tone="blue">1</Tile>} title={"Scan the owner's Aadhaar QR"} sub="Or PAN, driving licence or voter ID" />
            <Li last left={<Tile small tone="blue">2</Tile>} title={"Owner's live selfie"} sub="We match it with the ID" />
          </List>
          <Card variant="dash" gap={8}>
            <Txt v="small" w={700}>
              You are the manager?
            </Txt>
            <Txt v="tiny" muted>
              Send this step to the owner on WhatsApp, or hand over the phone.
            </Txt>
            <Btn variant="line" size="sm" label="Send to the owner on WhatsApp" onPress={soon} testID="b8-send-owner" />
          </Card>
        </>
      ) : null}

      {step === 3 ? (
        <>
          <Between>
            <Txt v="h2">{`Vacancy ${editing !== null ? editing + 1 : vacs.length + 1}`}</Txt>
            <Txt v="tiny" muted>
              everything on one page
            </Txt>
          </Between>
          <Txt v="lbl">1. Which work?</Txt>
          {work.length > 0 ? (
            <Row wrap gap={8}>
              <Txt v="small" muted w={600}>
                Work:
              </Txt>
              {work.map((n) => (
                <Chip key={n} label={n} on onPress={() => togW(n)}>
                  <Text accessibilityLabel={`${n}, remove`} style={st.pickedText}>
                    {n}
                  </Text>
                  <Icon d={ic.x} size={14} color={C.blue} sw={2.6} />
                </Chip>
              ))}
            </Row>
          ) : null}
          <SearchField
            value={q}
            placeholder="Type the work: cook, driver, accountant…"
            onChangeText={(text) => {
              setQ(text);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            testID="b8-search-work"
          />
          {showList ? (
            <PickList rows={buildRows(ALL_WORK, qq, work)} q={q} canAdd={qq.length > 1} onPick={togW} onAdd={() => togW(q.trim())} onClose={closeList} testID="b8-list-work" />
          ) : (
            <Row wrap gap={8}>
              {QUICK_WORK.map((n) => (
                <Chip key={n} label={n} on={work.includes(n)} onPress={() => setWork([n])} />
              ))}
              <Chip label="All work" onPress={() => setOpen(true)}>
                <Text style={st.chipText}>All work</Text>
                <Icon d={DOWN} size={16} color={C.navy} />
              </Chip>
            </Row>
          )}
          <Grid cols={2}>
            <Card gap={4} style={st.countCard}>
              <Txt v="small" muted w={600}>
                2. How many people?
              </Txt>
              <Stepper value={String(count)} onDown={() => setCount(Math.max(1, count - 1))} onUp={() => setCount(count + 1)} downLabel="Fewer" upLabel="More" />
            </Card>
            <Col gap={8}>
              <Txt v="lbl">3. Kind of job</Txt>
              <Col gap={6}>
                {JOB_TYPES.map((n) => (
                  <Chip key={n} label={n} on={jt === n} onPress={() => setJt(n)} center style={st.stretch} />
                ))}
              </Col>
            </Col>
          </Grid>
          <Txt v="lbl">4. Salary</Txt>
          <Seg options={PAY_PERIODS} value={per} onChange={setPer} />
          <Grid cols={2}>
            <Col gap={4}>
              <Txt v="tiny" muted>
                From
              </Txt>
              <Input value={payFrom} onChangeText={setPayFrom} placeholder="Salary from" testID="b8-pay-from" />
            </Col>
            <Col gap={4}>
              <Txt v="tiny" muted>
                Up to
              </Txt>
              <Input value={payTo} onChangeText={setPayTo} placeholder="Salary up to" testID="b8-pay-to" />
            </Col>
          </Grid>
          {per === 'Each month' ? <Note tone="ok">5 cooks near you ask for up to ₹18,000. Good range.</Note> : null}
          <Txt v="lbl">5. Shift and timing</Txt>
          <Seg options={SHIFTS} value={shift} onChange={setShift} />
          <Grid cols={2}>
            <Col gap={4}>
              <Txt v="tiny" muted>
                Timing
              </Txt>
              <Input value={timing} onChangeText={setTiming} placeholder="Timing" testID="b8-timing" />
            </Col>
            <Col gap={4}>
              <Txt v="tiny" muted>
                Weekly off
              </Txt>
              <Input value={weeklyOff} onChangeText={setWeeklyOff} placeholder="Weekly off" testID="b8-weekly-off" />
            </Col>
          </Grid>
          <Txt v="lbl">6. When should they start?</Txt>
          <Seg options={STARTS} value={start} onChange={setStart} />
          <Txt v="lbl">7. Experience needed</Txt>
          <Stepper value={years === 0 ? 'New is OK' : String(years)} unit={years === 0 ? 'no experience needed' : years === 1 ? 'year' : 'years'} onDown={() => setYears(Math.max(0, years - 1))} onUp={() => setYears(Math.min(30, years + 1))} downLabel="Less experience" upLabel="More experience" />
          <Txt v="lbl">8. What do you give?</Txt>
          <Row wrap gap={8}>
            {GIVES.map((n) => (
              <Chip key={n} label={n} on={gives.includes(n)} onPress={() => setGives(toggle(gives, n, Number.MAX_SAFE_INTEGER))} />
            ))}
          </Row>
          <Input value={about} onChangeText={setAbout} placeholder="Anything else the person should know (optional)" testID="b8-about" />
        </>
      ) : null}

      {step === 4 ? (
        <>
          <Between>
            <Txt v="h2" style={st.grow}>{`${vacs.length} ${vacWord(vacs.length)} · ${people} ${peopleWord(people)}`}</Txt>
            <Pill tone="amber">Check before sending</Pill>
          </Between>
          {vacs.map((v, i) => {
            const c = VAC_COLORS[i % 5] ?? C.blue;
            return (
              <Card key={`${i}-${v[0]}`} gap={0} style={[st.vac, { borderLeftColor: c }]} testID={`b8-vac-${i}`}>
                <Between style={st.vacTop}>
                  <Col gap={4} grow>
                    <Txt v="big" size={20}>
                      {v[0]}
                    </Txt>
                    <Txt v="small" muted>{`${v[2]} · ${v[3] === 'Any shift' ? v[3] : `${v[3]} shift`} · ${v[4]}`}</Txt>
                    <Txt v="tiny" muted>{`Start: ${v[9].toLowerCase()} · ${v[10] === 0 ? 'new is OK' : `${v[10]}+ ${v[10] === 1 ? 'year' : 'years'}`}`}</Txt>
                  </Col>
                  <View style={[st.vacCount, { backgroundColor: c }]}>
                    <Text style={st.vacCountN}>{v[1]}</Text>
                    <Text style={st.vacCountL}>{peopleWord(v[1])}</Text>
                  </View>
                </Between>
                <Between style={st.vacPay}>
                  <Col grow>
                    <Text style={st.payCap}>{v[8] === 'Each day' ? 'SALARY / DAY' : 'SALARY / MONTH'}</Text>
                    <Text style={st.pay}>{v[5]}</Text>
                  </Col>
                  <Col gap={4} style={st.end}>
                    <WhiteTag>{`${v[6]} off`}</WhiteTag>
                    <WhiteTag>{v[7]}</WhiteTag>
                  </Col>
                </Between>
                <Row gap={8} style={st.vacActs}>
                  <Btn variant="line" size="sm" flex label="Edit" onPress={() => edit(v, i)} testID={`b8-edit-${i}`} />
                  <Btn variant="lineDanger" size="sm" flex label="Remove" onPress={() => setVacs(vacs.filter((_, j) => j !== i))} testID={`b8-remove-${i}`} />
                </Row>
              </Card>
            );
          })}
          <Btn variant="line" label="+ Add another vacancy" onPress={addMore} testID="b8-add-more" />
        </>
      ) : null}

      {step === 5 && res === 'Verified' ? (
        <>
          <Col gap={4} style={st.centre}>
            <Txt v="big" center>
              Your business is verified
            </Txt>
            <Txt v="note" center>{`Your ${vacs.length} ${vacWord(vacs.length)} ${vacs.length === 1 ? 'is' : 'are'} live. Job seekers near you can see them.`}</Txt>
          </Col>
          <IdCard
            kind="BUSINESS ID"
            verified
            name="Sri Sai Tiffins"
            line1="Restaurant"
            line2="JP Nagar 8th Phase, Bengaluru"
            chips={['Needs: ' + people + ' ' + peopleWord(people), 'Owner: Suresh']}
            foot={['ID BZ-00412', '12, 2nd Main', 'Owner checked']}
            photoHint="Add shop photo"
          />
          <Note tone="info">{"Looking is free. You pay once for each vacancy, before you say Interested in a person. Two choices: ₹499 + GST with no replacement, or 15% of one month's salary + GST with 2 free replacements."}</Note>
        </>
      ) : null}

      {step === 5 && res === 'Team lead check' ? (
        <>
          <BigIcon bg={C.blue100} d={ic.clock} color={C.blue} />
          <Col gap={8} style={st.centre}>
            <Txt v="big" center>
              {"We're checking your details"}
            </Txt>
            <Txt v="note" center>
              A Laboura team lead checks the shop photo and owner ID. Usually the same day. Your vacancies are saved and go live after the check.
            </Txt>
          </Col>
        </>
      ) : null}
    </Screen>
  );
}

const st = StyleSheet.create({
  centre: { alignItems: 'center' },
  grow: { flex: 1 },
  end: { alignItems: 'flex-end' },
  stretch: { alignSelf: 'stretch' },
  countCard: { padding: 10 },
  search: { height: 52, borderRadius: 14, borderWidth: 1.5, borderColor: C.blue, backgroundColor: C.white, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 8 },
  searchInput: { flex: 1, fontFamily: fonts.body500, fontSize: 16, color: C.navy, padding: 0 },
  pickedText: { fontFamily: fonts.body700, fontSize: 15, color: C.blue, flexShrink: 1 },
  chipText: { fontFamily: fonts.body600, fontSize: 15, color: C.navy, flexShrink: 1 },
  listBox: { borderWidth: 1.5, borderColor: '#9DB7E6', borderRadius: 16, backgroundColor: C.white, overflow: 'hidden' },
  listScroll: { maxHeight: 380 },
  listHead: { backgroundColor: C.page, paddingVertical: 6, paddingHorizontal: 14 },
  listHeadText: { fontFamily: fonts.body700, fontSize: 12.5, color: '#55678C' },
  listRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, minHeight: 48, paddingVertical: 6, paddingHorizontal: 14, borderBottomWidth: 1, borderBottomColor: C.page, backgroundColor: C.white },
  listWords: { flex: 1, minWidth: 0 },
  listRowText: { fontFamily: fonts.body600, fontSize: 15.5, color: C.navy },
  listAka: { fontFamily: fonts.body400, fontSize: 12, color: '#7385A8' },
  listAdd: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingVertical: 8, paddingHorizontal: 14, backgroundColor: '#FFF6E8' },
  listAddPlus: { fontFamily: fonts.body600, fontSize: 20, color: '#8A4B00' },
  listAddText: { fontFamily: fonts.body600, fontSize: 15, color: '#8A4B00' },
  listAddSub: { fontFamily: fonts.body400, fontSize: 12, color: '#8A4B00' },
  cam: { height: 300, borderRadius: 26, backgroundColor: '#0B1E4A', alignItems: 'center', justifyContent: 'center' },
  camFrame: { width: 270, maxWidth: '86%', height: 180, borderWidth: 3, borderColor: C.white, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  camPill: { position: 'absolute', left: 0, right: 0, bottom: 14, alignItems: 'center' },
  tag: { flexDirection: 'row', alignItems: 'center', minHeight: 28, paddingVertical: 3, paddingHorizontal: 10, borderRadius: 14, backgroundColor: C.white, maxWidth: '100%' },
  tagText: { fontFamily: fonts.body600, fontSize: 14, color: C.greyDark },
  vac: { padding: 0, overflow: 'hidden', borderLeftWidth: 6 },
  vacTop: { paddingTop: 12, paddingHorizontal: 14, paddingBottom: 8 },
  vacCount: { borderRadius: 14, paddingVertical: 6, paddingHorizontal: 12, alignItems: 'center' },
  vacCountN: { fontFamily: fonts.display800, fontSize: 20, lineHeight: 22, color: C.white },
  vacCountL: { fontFamily: fonts.body700, fontSize: 11, lineHeight: 13, color: C.white },
  vacPay: { backgroundColor: C.green100, paddingVertical: 8, paddingHorizontal: 14 },
  payCap: { fontFamily: fonts.body700, fontSize: 11.5, letterSpacing: 0.4, color: C.greenText },
  pay: { fontFamily: fonts.display700, fontSize: 19, lineHeight: 25, color: '#0B5F42' },
  vacActs: { paddingVertical: 8, paddingHorizontal: 14 },
});

/** The connected build draws the screen that works with Laboura's server; every other build draws the sample. */
export default function B8Setup() {
  return isV2Connected() ? <LiveB8Setup /> : <SampleB8Setup />;
}
