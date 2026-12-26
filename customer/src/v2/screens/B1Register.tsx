import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { fonts } from '@/theme';
import { ALL_BUSINESS_KINDS, ALL_WORK, type WorkGroup } from '../data/lists';
import { useNav, useParams } from '../nav';
import { B, Btn, C, Card, Chip, Col, Grid, Header, Icon, IdCard, Input, MapBox, NOTE_FG, Note, Pick, Pill, Row, Screen, Tick, Txt, ic, soon } from '../ui';
import { isV2Connected } from '../connected';
import LiveB1Register from '../live/LiveB1Register';

/**
 * Business sign-up (design component B1Register; artboards B1Register, B1b_Business, B1b2_BusinessList,
 * B1c_Where, B1d_Need, B1e_Permission, B1f_YouAreIn). Six steps: about you, the business and its kind,
 * where it is, who they need, permission, and the new Business ID. Sample data; nothing is sent.
 */

const TITLES = ['About you', 'Your business', 'Where is it?', 'Who do you need?', 'Your permission', 'Welcome'];
const ROLES = ['Owner', 'Manager', 'HR', 'Supervisor', 'Other'];

/** The picture tiles for the kind of business (the design's `tIcons`). The last one opens the full list. */
const TYPE_TILES: readonly (readonly [name: string, icon: string])[] = [
  ['Restaurant', 'M7 3v8M5 3v4a2 2 0 0 0 4 0V3M7 11v10M17 3c-2 2-2 6 0 8v10'],
  ['Hotel or lodge', 'M3 20V8l9-4 9 4v12M9 20v-6h6v6'],
  ['Bakery', 'M5 12a7 7 0 0 1 14 0v6H5z'],
  ['Supermarket or kirana', 'M4 5h2l2 10h10l2-7H7M9 20a1 1 0 1 0 0-.1M17 20a1 1 0 1 0 0-.1'],
  ['Hospital', 'M12 5v14M5 12h14'],
  ['Factory', 'M3 21V10l6 4V10l6 4V6h6v15z'],
  ['IT company', 'M4 5h16v11H4zM9 20h6M12 16v4'],
  ['School', 'M3 9l9-5 9 5-9 5zM7 12v5c3 2 7 2 10 0v-5'],
  ['All kinds', 'M4 6h16M4 12h16M4 18h16'],
];

/** The picture tiles for the staff they need (the design's `tr`). The last one opens the full list. */
const TRADE_TILES: readonly (readonly [name: string, icon: string])[] = [
  ['Cook', 'M6 13a6 6 0 1 1 12 0v6H6zM4 19h16M12 3v2'],
  ['Kitchen helper', 'M4 4l8 8M14 6l4-2-2 4M10 14l-6 6M14 14l6 6'],
  ['Waiter', 'M3 18h18M5 18a7 7 0 0 1 14 0M12 8V6'],
  ['Cleaner', 'M8 3h8l-1 6H9zM6 21l3-12h6l3 12z'],
  ['Car driver', 'M5 17h14l-1.5-6h-11zM7 17v2M17 17v2M7 11l2-4h6l2 4'],
  ['Security guard', 'M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z'],
  ['Delivery rider', 'M3 7h11v9H3zM14 10h4l3 3v3h-7'],
  ['Accountant', 'M5 3h14v18H5zM9 8h6M9 12h6M9 16h3'],
  ['All work', 'M4 6h16M4 12h16M4 18h16'],
];

/** The six permissions. The first five are needed. */
const PERMISSIONS = [
  'Use my business details (name, kind, exact place, my name and mobile number) to find people who fit.',
  'Show my kind of business and area to checked job seekers. They see the name and exact address only after we both say yes and Laboura fixes the interview.',
  'Record my calls made through Laboura, for safety and to settle complaints.',
  'I will not hire people Laboura shows me outside Laboura. If I do, the charges in the agreement apply.',
  'Send me updates on WhatsApp and by phone call.',
  'Send me offers and news (optional).',
];

/** The design's "Use my location" icon (a dot with four marks around it). */
const LOCATE = 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 2v4M12 18v4M2 12h4M18 12h4';

function startStep(text: string | undefined): number {
  const n = Number(text ?? 0);
  return Number.isFinite(n) ? Math.max(0, Math.min(5, Math.round(n))) : 0;
}

/** Pick or unpick one name; past `max` picks the oldest one drops out (the design's `togT` / `togN`). */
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

/** A picked name as a blue chip; a tap takes it away (the design's "Name ✕"). */
function PickedChip({ n, onPress }: { n: string; onPress: () => void }) {
  return (
    <Chip label={n} on onPress={onPress}>
      <Text accessibilityLabel={`${n}, remove`} style={st.pickedText}>
        {n}
      </Text>
      <Icon d={ic.x} size={14} color={C.blue} sw={2.6} />
    </Chip>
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

function SampleB1Register() {
  const nav = useNav();
  const p = useParams();
  const firstStep = startStep(p.step);
  const firstOpen = p.open === '1' || p.open === 'true';

  const [step, setStep] = useState(firstStep);
  const [name, setName] = useState('Suresh Gowda');
  const [role, setRole] = useState('Owner');
  const [bizName, setBizName] = useState('Sri Sai Tiffins');
  const [type, setType] = useState<readonly string[]>(['Restaurant']);
  const [need, setNeed] = useState<readonly string[]>(['Cook']);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(firstOpen);
  const [pk, setPk] = useState<'' | 'T' | 'N'>(firstOpen ? (firstStep === 3 ? 'N' : 'T') : '');
  const [door, setDoor] = useState('12, 2nd Main');
  const [landmark, setLandmark] = useState('Opposite RV College');
  const [ticks, setTicks] = useState<readonly boolean[]>([false, false, false, false, false, false]);
  const [tried, setTried] = useState(false);

  // Kind of business: one pick.
  const qqT = pk === 'T' ? q.trim().toLowerCase() : '';
  const showListT = (pk === 'T' && open) || qqT.length > 0;
  const togT = (n: string) => {
    setType(toggle(type, n, 1));
    setQ('');
    setOpen(false);
  };

  // Who they need: up to 20 picks.
  const qqN = pk === 'N' ? q.trim().toLowerCase() : '';
  const showListN = (pk === 'N' && open) || qqN.length > 0;
  const togN = (n: string) => {
    setNeed(toggle(need, n, 20));
    setQ('');
    setOpen(false);
  };

  const openList = (which: 'T' | 'N') => {
    setOpen(true);
    setPk(which);
  };
  const typeIn = (which: 'T' | 'N', text: string) => {
    setQ(text);
    setOpen(true);
    setPk(which);
  };
  const closeList = () => {
    setOpen(false);
    setQ('');
  };

  const ready = ticks.slice(0, 5).every(Boolean);
  const blocked = step === 4 && !ready;
  const bzNeed = need.length ? 'Needs: ' + need[0] + (need.length > 1 ? ' +' + (need.length - 1) : '') : 'No vacancy yet';

  const next = () => {
    setStep(Math.min(5, step + 1));
    setOpen(false);
    setQ('');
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
  const skip = () => {
    setNeed([]);
    setStep(4);
  };

  // The design's buttons at the bottom of every step.
  const footer =
    step < 5 ? (
      <Btn label={step === 4 ? 'Enter Laboura' : 'Continue'} variant={blocked ? 'dis' : 'primary'} onPress={blocked ? () => setTried(true) : next} testID="b1-next" />
    ) : (
      <>
        <Btn label="Take the shop photo now" to="B8Setup" testID="b1-setup" />
        <Btn variant="line" label="Look around first" to="B2Home" testID="b1-look" />
      </>
    );

  return (
    <Screen
      testID="b1-register"
      footer={footer}
      header={
        <Header
          back
          onBack={back}
          kicker={step < 5 ? `${step + 1} of 5` : 'You are in'}
          title={TITLES[step] ?? ''}
          progress={Math.round((Math.min(step + 1, 5) / 5) * 100)}
          right={
            <Txt v="tiny" w={600} color={C.white} onPress={() => nav.open('X2Help')} testID="b1-help">
              {"Need help? We'll call you"}
            </Txt>
          }
        />
      }
    >
      {step === 0 ? (
        <>
          <Input label="Your name" value={name} onChangeText={setName} testID="b1-name" />
          <Txt v="lbl">You are the</Txt>
          <Row wrap gap={8}>
            {ROLES.map((n) => (
              <Chip key={n} label={n} on={role === n} onPress={() => setRole(n)} />
            ))}
          </Row>
          <Note tone="info">If you are not the owner, we will ask the owner to confirm the business later. You can still look around today.</Note>
        </>
      ) : null}

      {step === 1 ? (
        <>
          <Input label="Business name (as on the board)" value={bizName} onChangeText={setBizName} testID="b1-biz-name" />
          <Txt v="lbl">What kind of business?</Txt>
          {type.length > 0 ? (
            <Row wrap gap={8}>
              <Txt v="small" muted w={600}>
                Kind:
              </Txt>
              {type.map((n) => (
                <PickedChip key={n} n={n} onPress={() => togT(n)} />
              ))}
            </Row>
          ) : null}
          <SearchField
            value={pk === 'T' ? q : ''}
            placeholder="Type it: restaurant, shop, hospital…"
            onChangeText={(text) => typeIn('T', text)}
            onFocus={() => openList('T')}
            testID="b1-search-kind"
          />
          {showListT ? (
            <PickList
              rows={buildRows(ALL_BUSINESS_KINDS, qqT, type)}
              q={q}
              canAdd={qqT.length > 1}
              onPick={togT}
              onAdd={() => togT(q.trim())}
              onClose={closeList}
              testID="b1-list-kind"
            />
          ) : (
            <>
              <Txt v="lbl">Or tap a picture</Txt>
              <Grid cols={3}>
                {TYPE_TILES.map(([n, d]) => (
                  <Pick key={n} label={n} d={d} on={type.includes(n)} onPress={n === 'All kinds' ? () => openList('T') : () => setType([n])} />
                ))}
              </Grid>
            </>
          )}
        </>
      ) : null}

      {step === 2 ? (
        <>
          <Btn label="Use my location" d={LOCATE} onPress={soon} testID="b1-locate" />
          <View>
            <MapBox height={170} />
            <View style={st.mapPill}>
              <Text style={st.mapPillText}>Move the pin to your exact door</Text>
            </View>
          </View>
          <Grid cols={2}>
            <Input label="Area" value="JP Nagar 8th Phase" readOnly />
            <Input label="PIN code" value="560076" readOnly />
          </Grid>
          <Input label="Door number and street" value={door} onChangeText={setDoor} testID="b1-door" />
          <Input label="Landmark (optional)" value={landmark} onChangeText={setLandmark} testID="b1-landmark" />
          <Note tone="info">
            <Txt v="note" color={NOTE_FG.info}>
              For a business we save the <B>exact place</B>, so the people you choose can reach you. Job seekers see only the area until an interview is fixed.
            </Txt>
          </Note>
        </>
      ) : null}

      {step === 3 ? (
        <>
          <Txt v="note">Which staff do you need? You add the full details inside the app.</Txt>
          {need.length > 0 ? (
            <Row wrap gap={8}>
              <Txt v="small" muted w={600}>
                You need:
              </Txt>
              {need.map((n) => (
                <PickedChip key={n} n={n} onPress={() => togN(n)} />
              ))}
            </Row>
          ) : null}
          <SearchField
            value={pk === 'N' ? q : ''}
            placeholder="Type the work: cook, driver, accountant…"
            onChangeText={(text) => typeIn('N', text)}
            onFocus={() => openList('N')}
            testID="b1-search-need"
          />
          {showListN ? (
            <PickList
              rows={buildRows(ALL_WORK, qqN, need)}
              q={q}
              canAdd={qqN.length > 1}
              onPick={togN}
              onAdd={() => togN(q.trim())}
              onClose={closeList}
              testID="b1-list-need"
            />
          ) : (
            <>
              <Txt v="lbl">
                Or tap a picture{' '}
                <Txt v="lbl" muted w={400}>
                  (as many as you need)
                </Txt>
              </Txt>
              <Grid cols={3}>
                {TRADE_TILES.map(([n, d]) => (
                  <Pick key={n} label={n} d={d} on={need.includes(n)} onPress={n === 'All work' ? () => openList('N') : () => togN(n)} />
                ))}
              </Grid>
            </>
          )}
          <Btn variant="line" size="sm" label="Not sure yet · skip" onPress={skip} testID="b1-skip" />
        </>
      ) : null}

      {step === 4 ? (
        <>
          <Txt v="lbl">
            Your permission{' '}
            <Txt v="lbl" muted w={400}>
              · the first 5 are needed
            </Txt>
          </Txt>
          {PERMISSIONS.map((t, i) => {
            const on = ticks[i] === true;
            return (
              <Tick key={t} on={on} warn={!on && tried && i < 5} onPress={() => setTicks(ticks.map((x, j) => (j === i ? !x : x)))}>
                {t}
              </Tick>
            );
          })}
          <Txt v="tiny" muted>
            Take back any permission, or delete your details, any time in Account › Privacy. Questions or complaints: hello@laboura.com.{' '}
            <Txt v="link" size={14} onPress={() => nav.open('X4Privacy')} testID="b1-privacy">
              Read the full notice and agreement
            </Txt>
          </Txt>
        </>
      ) : null}

      {step === 5 ? (
        <>
          <Col gap={4} style={st.centre}>
            <Txt v="big" center>
              Your Business ID is ready
            </Txt>
            <Txt v="note" center>
              <B>6 verified cooks</B> live near you.
            </Txt>
          </Col>
          <IdCard
            kind="BUSINESS ID"
            verified={false}
            name="Sri Sai Tiffins"
            line1="Restaurant"
            line2="JP Nagar 8th Phase, Bengaluru"
            chips={[bzNeed, 'Owner: Suresh']}
            foot={['ID BZ-00412', '12, 2nd Main', 'Since Dec 2026']}
            photoHint="Add shop photo"
          />
          <Card variant="focus" gap={6} style={st.focusPad}>
            <Pill tone="orange">3 steps left</Pill>
            <Txt v="h2">Shop photo, owner ID, then your vacancies</Txt>
            <Txt v="small" muted>
              After the first two, your card gets the gold <B>VERIFIED</B> badge and job seekers trust you. About 6 minutes.
            </Txt>
          </Card>
        </>
      ) : null}
    </Screen>
  );
}

const st = StyleSheet.create({
  centre: { alignItems: 'center' },
  focusPad: { padding: 12 },
  search: { height: 52, borderRadius: 14, borderWidth: 1.5, borderColor: C.blue, backgroundColor: C.white, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 8 },
  searchInput: { flex: 1, fontFamily: fonts.body500, fontSize: 16, color: C.navy, padding: 0 },
  pickedText: { fontFamily: fonts.body700, fontSize: 15, color: C.blue, flexShrink: 1 },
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
  mapPill: { position: 'absolute', left: 10, bottom: 10, minHeight: 26, justifyContent: 'center', paddingVertical: 2, paddingHorizontal: 10, borderRadius: 13, backgroundColor: C.white },
  mapPillText: { fontFamily: fonts.body700, fontSize: 13.5, color: C.navy },
});

/** The connected build draws the screen that works with Laboura's server; every other build draws the sample. */
export default function B1Register() {
  return isV2Connected() ? <LiveB1Register /> : <SampleB1Register />;
}
