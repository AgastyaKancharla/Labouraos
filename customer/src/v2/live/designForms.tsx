import { AadhaarScanner } from '@/verify/AadhaarScanner';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Image, Linking, Pressable, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { LinearGradient } from 'expo-linear-gradient';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { apiBaseUrl } from '@/api/config';
import type { ProfileDetails, Trade } from '@/api/types';
import { todayKeyIst } from '@/components/form';
import { useI18n, type MessageKey } from '@/i18n';
import { isUpiUri } from '@/sheet/links';
import { rupees } from '@/lib/money';
import { LinkCode } from '@/screens/Verify/LinkCode';
import { useCompany } from '@/screens/shared/useCompany';
import { fonts } from '@/theme';
import { stepErrorText } from '@/verify/errors';
import { OTHER_IDS, formatDob } from '@/verify/IdCheckPanel';
import { LegalBox } from '@/verify/LegalBox';
import { ConsentNotice, PermissionTick, useReadGate } from './consentParts';
import { discardPhoto, preparePhoto, type PhotoKind } from '@/verify/photo';
import { isCodeExpired, openWithoutCode, PAGE_PASS_REQUEST_ID, receiptUrl } from '@/verify/stepsApi';
import { useStepsApi } from '@/verify/StepsApiProvider';
import type { AadhaarQrResult, OtherIdResult, OtherIdType, PhotoFile, RegistrationOpen, RegistrationStep } from '@/verify/types';
import { useRun } from '@/verify/useRun';
import { asTyped, t2, tallScript } from '../i18n';
import { formatDateKey, formatDayIst, formatStampIst } from '../i18n/format';
import { permissionReading } from '../i18n/reading';
import { rich } from '../i18n/rich';
import { useNav } from '../nav';
import { MONTHS, TRAVEL_SLIDER_MAX, TRAVEL_START_KM, WHOLE_BENGALURU_KM, WHOLE_KARNATAKA_KM, distanceWords, lastStartDay, wholeWords } from './jobSeekerForm';
import { Pic, kindPic, workPic, type PicName } from '../pictures';
import { Between, BigIcon, Btn, C, Card, Chip, Col, Grid, DL, Header, Icon, IconBtn, Input, Li, List, Logo, Note, NOTE_FG, Num, Pill, Row, Screen, Seg, Tag, Tick, Tile, TileIcon, Txt, ic, idLook, tall, type Marked, type Tone, Wordmark, IdFace, IdPhoto, IdShop, IdState } from '../ui';
import { useShowWhen } from '../fit';
import { ErrorBody, LoadingBody, amountText } from './accountParts';
import { Text } from '../words';

/**
 * The approved design's pieces for the sign-up, ID check, edit and payment screens (26 Dec 2026), drawn from real values
 * only: picture tiles of the server's own lists, the salary card with the server's usual pay, the Laboura ID card, the
 * result head, the "Paying to" card, and the job seeker's own steps (permission, selfie, ID check, payment).
 */

// ------------------------------------------------------------------ picture tiles and lists

/** The design's pictures for kinds of work, by the server's name of the work. A work with no picture is in the list only. */
export const WORK_PICTURES: Readonly<Record<string, string>> = {
  Cook: 'M6 13a6 6 0 1 1 12 0v6H6zM4 19h16M12 3v2',
  'Kitchen helper': 'M4 4l8 8M14 6l4-2-2 4M10 14l-6 6M14 14l6 6',
  Waiter: 'M3 18h18M5 18a7 7 0 0 1 14 0M12 8V6',
  Housekeeping: 'M8 3h8l-1 6H9zM6 21l3-12h6l3 12z',
  Cleaner: 'M8 3h8l-1 6H9zM6 21l3-12h6l3 12z',
  Driver: 'M5 17h14l-1.5-6h-11zM7 17v2M17 17v2M7 11l2-4h6l2 4',
  'Security guard': 'M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z',
  'Delivery rider': 'M3 7h11v9H3zM14 10h4l3 3v3h-7M7 19a2 2 0 1 0 0-.1M17 19a2 2 0 1 0 0-.1',
  'House maid': 'M3 11l9-7 9 7M5 10v10h14V10',
  Accountant: 'M5 3h14v18H5zM9 8h6M9 12h6M9 16h3',
};

/** The design's pictures for kinds of business, by the server's value of the kind. */
export const KIND_PICTURES: Readonly<Record<string, string>> = {
  restaurant: 'M7 3v8M5 3v4a2 2 0 0 0 4 0V3M7 11v10M17 3c-2 2-2 6 0 8v10',
  restaurant_hotel: 'M7 3v8M5 3v4a2 2 0 0 0 4 0V3M7 11v10M17 3c-2 2-2 6 0 8v10',
  hotel_lodge: 'M3 20V8l9-4 9 4v12M9 20v-6h6v6',
  bakery: 'M5 12a7 7 0 0 1 14 0v6H5z',
  supermarket: 'M4 5h2l2 10h10l2-7H7M9 20a1 1 0 1 0 0-.1M17 20a1 1 0 1 0 0-.1',
  hospital: 'M12 5v14M5 12h14',
  hospital_clinic: 'M12 5v14M5 12h14',
  factory: 'M3 21V10l6 4V10l6 4V6h6v15z',
  it_company: 'M4 5h16v11H4zM9 20h6M12 16v4',
  office: 'M4 5h16v11H4zM9 20h6M12 16v4',
  school: 'M3 9l9-5 9 5-9 5zM7 12v5c3 2 7 2 10 0v-5',
};

/** The three lines of "All work" and "All kinds". */
export const ALL_PICTURE = ic.menu;

/** Most picture tiles on a page; with "All" that is three rows of three. */
export const PICTURES_SHOWN = 8;

/** The names of a server list that have a picture, in the design's order. */
export function pictured(pictures: Readonly<Record<string, string>>, offered: readonly string[]): { name: string; d: string }[] {
  return Object.entries(pictures)
    .filter(([name]) => offered.includes(name))
    .map(([name, d]) => ({ name, d }))
    .slice(0, PICTURES_SHOWN);
}

/** A tile is given its line drawing; the drawing says which work or kind of business it is, and so which picture. */
const TILE_OF_PATH = new Map<string, PicName>([
  ...Object.entries(WORK_PICTURES).map(([name, d]) => [d, workPic(name)] as const),
  // After the works: the plus sign is the hospital here.
  ...Object.entries(KIND_PICTURES).map(([kind, d]) => [d, kindPic(kind)] as const),
  [ALL_PICTURE, 'all'],
]);

interface PictureTileProps {
  label: string;
  /** The line drawing of a tile of the first page; the lists give the picture itself. */
  d?: string;
  pic?: PicName;
  /** A second small line: the other name that was typed. */
  note?: string | null;
  on?: boolean;
  onPress: () => void;
  testID: string;
}

/** `.pick` with a name to find it by: a square picture choice. */
export function PictureTile({ label, d = '', pic, note = null, on = false, onPress, testID }: PictureTileProps) {
  // Three tiles share the line: a long word gets smaller letters, so that it does not break in the middle.
  const small = t2(label).split(/[\s/]+/).some((word) => word.length > 11);
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }} style={[styles.pick, on ? styles.pickOn : null]} testID={testID}>
      <Pic name={pic ?? TILE_OF_PATH.get(d) ?? 'work'} size={44} />
      <Txt v="tiny" w={on ? 700 : 600} center color={on ? C.blue : C.navy} size={small ? 12 : 13.5} style={tall(18) ?? { lineHeight: 18 }}>
        {label}
      </Txt>
      {note ? (
        <Txt v="cap" muted center size={11.5}>
          {note}
        </Txt>
      ) : null}
      {on ? (
        <View style={styles.pickTick}>
          <Icon d={ic.check} size={12} color={C.white} sw={3.6} />
        </View>
      ) : null}
    </Pressable>
  );
}

interface SearchFieldProps {
  label: string;
  placeholder: string;
  value: string;
  onChangeText: (text: string) => void;
  onFocus?: () => void;
  /** Still needs an answer: the box is red. */
  bad?: Marked;
  testID?: string;
}

/** The design's search field: `.inp` with the search icon inside and a blue edge. */
export function SearchField({ label, placeholder, value, onChangeText, onFocus, bad = false, testID }: SearchFieldProps) {
  const spot = useShowWhen(bad);
  return (
    <View ref={spot} collapsable={false} style={[styles.search, bad ? styles.searchRed : null]} testID={bad && testID ? `${testID}-red` : undefined}>
      <Icon d={ic.search} size={20} color={bad ? C.red : C.blue} sw={2} />
      <TextInput testID={testID} accessibilityLabel={t2(label)} value={value} onChangeText={onChangeText} onFocus={onFocus} placeholder={t2(placeholder)} placeholderTextColor="#6B7CA0" style={styles.searchInput} />
    </View>
  );
}

/** The dashed circle around an area's name: Laboura keeps the area, never the exact place. */
export function AreaRing({ area }: { area: string }) {
  return (
    <View style={styles.areaMap} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={styles.areaRing}>
        <View style={styles.areaPill}>
          <Text style={styles.areaText}>{area}</Text>
        </View>
      </View>
    </View>
  );
}

// ------------------------------------------------------------------ how far

const THUMB = 28;

/** A slider from 1 to 30 km. The page can still be scrolled with a finger that starts on it: only a sideways move slides. */
function KmSlider({ km, shown, words, onChange, testID }: { km: number; shown: boolean; words: string; onChange: (km: number) => void; testID: string }) {
  const width = useRef(0);
  const from = useRef({ x: 0, pageX: 0, pageY: 0, sliding: false });
  const at = Math.min(km, TRAVEL_SLIDER_MAX);
  const part = `${((at - 1) / (TRAVEL_SLIDER_MAX - 1)) * 100}%` as const;
  const set = (x: number) => {
    if (width.current <= THUMB) return;
    const next = 1 + Math.round(Math.max(0, Math.min(1, (x - THUMB / 2) / (width.current - THUMB))) * (TRAVEL_SLIDER_MAX - 1));
    if (next !== km || !shown) onChange(next);
  };
  const step = (by: number) => onChange(Math.max(1, Math.min(TRAVEL_SLIDER_MAX, km + by)));
  return (
    <View
      style={styles.slider}
      onLayout={(e) => {
        width.current = e.nativeEvent.layout.width;
      }}
      onStartShouldSetResponder={() => true}
      onResponderTerminationRequest={() => !from.current.sliding}
      onResponderGrant={(e) => {
        const { locationX, pageX, pageY } = e.nativeEvent;
        from.current = { x: locationX, pageX, pageY, sliding: false };
      }}
      onResponderMove={(e) => {
        const dx = e.nativeEvent.pageX - from.current.pageX;
        const dy = e.nativeEvent.pageY - from.current.pageY;
        if (!from.current.sliding && Math.abs(dx) > 4 && Math.abs(dx) > Math.abs(dy)) from.current.sliding = true;
        if (from.current.sliding) set(from.current.x + dx);
      }}
      onResponderRelease={(e) => {
        // A tap moves it there.
        const still = Math.abs(e.nativeEvent.pageX - from.current.pageX) + Math.abs(e.nativeEvent.pageY - from.current.pageY) < 8;
        if (!from.current.sliding && still) set(from.current.x);
        from.current.sliding = false;
      }}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={t2('Distance')}
      accessibilityValue={{ min: 1, max: TRAVEL_SLIDER_MAX, now: at, text: words }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => step(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
      testID={testID}
    >
      <View pointerEvents="none" style={styles.sliderTrack}>
        {shown ? <View style={[styles.sliderFill, { width: part }]} /> : null}
      </View>
      <View pointerEvents="none" style={styles.sliderRun}>
        <View style={[styles.sliderThumb, { left: part }]} />
      </View>
    </View>
  );
}

interface TravelPickerProps {
  /** Null: nothing saved yet. */
  km: number | null;
  onChange: (km: number) => void;
  /** The home is near Bengaluru: the whole city is offered. */
  bengaluru: boolean;
  /** {testID}-slider and -km. */
  testID: string;
}

/** How far a person can travel: a big number, − and + beside a slider, and the whole city or State. */
export function TravelPicker({ km, onChange, bengaluru, testID }: TravelPickerProps) {
  const now = km ?? TRAVEL_START_KM;
  const whole = wholeWords(km);
  const words = km === null ? t2('Not given') : distanceWords(km);
  const choices = [
    ...(bengaluru || km === WHOLE_BENGALURU_KM ? [[WHOLE_BENGALURU_KM, 'Whole Bengaluru'] as const] : []),
    [WHOLE_KARNATAKA_KM, 'Whole Karnataka'] as const,
  ];
  return (
    <Card gap={10}>
      <Txt v="big" center size={whole || km === null ? 22 : 34} style={whole || km === null ? undefined : (tall(42) ?? { lineHeight: 42 })} testID={`${testID}-km`}>
        {words}
      </Txt>
      <Row gap={8}>
        <IconBtn d="M5 12h14" label={t2('Less distance')} onPress={() => onChange(km === null ? TRAVEL_START_KM : Math.max(1, Math.min(TRAVEL_SLIDER_MAX, now - 1)))} light />
        <Col grow>
          <KmSlider km={now} shown={km !== null} words={words} onChange={onChange} testID={`${testID}-slider`} />
        </Col>
        <IconBtn d={ic.plus} label={t2('More distance')} onPress={() => onChange(km === null ? TRAVEL_START_KM : Math.max(now, Math.min(TRAVEL_SLIDER_MAX, now + 1)))} light />
      </Row>
      <Grid cols={2} gap={8} fill>
        {choices.map(([value, label]) => (
          <Chip key={value} label={label} on={km === value} onPress={() => onChange(value)} center style={{ alignSelf: 'stretch', paddingHorizontal: 8 }} />
        ))}
      </Grid>
    </Card>
  );
}

// ------------------------------------------------------------------ salary

/** The colours of the salary bar: green where the usual pay starts, red where it ends. */
const SALARY_BAR: readonly (readonly [flex: number, color: string])[] = [
  [55, '#1C9A6C'],
  [12, '#8FA94B'],
  [11, '#F0B429'],
  [11, '#E37D37'],
  [11, '#D64545'],
];

/** Where an amount stands between the two ends of the usual pay, in percent (never quite off the bar). */
export function salaryDot(paise: number, usual: { minPaise: number; maxPaise: number }): number {
  if (usual.maxPaise <= usual.minPaise) return 50;
  return Math.max(3, Math.min(97, Math.round(((paise - usual.minPaise) / (usual.maxPaise - usual.minPaise)) * 100)));
}

interface SalaryCardProps {
  label: string;
  /** In paise; null = nothing typed yet. */
  paise: number | null;
  onChange: (paise: number | null) => void;
  /** Paid by the day: smaller steps. */
  daily: boolean;
  /** The server's usual pay for this work, for a month. Without a lowest one (job seekers), only the most is shown. */
  usual?: { minPaise?: number; maxPaise: number; work: string } | null;
  /** Where the first tap on + or − starts: the pay hoped for starts at the lowest one, never under it. */
  from?: number | null;
  bad?: Marked;
  wrong?: string | null;
  testID: string;
  /** A business offers the pay: the more, the greener. */
  business?: boolean;
}

const RUPEE = 100;

/** The design's salary card: − and + around the amount, which can also be typed, over the bar of the usual pay. */
export function SalaryCard({ label, paise, onChange, daily, usual = null, from = null, bad = false, wrong = null, business = false, testID }: SalaryCardProps) {
  const step = (daily ? 50 : 1000) * RUPEE;
  const start = from ?? usual?.minPaise ?? (daily ? 500 : 15_000) * RUPEE;
  const move = (by: number) => onChange(paise === null ? start : Math.max(step, Math.min(999_999 * RUPEE, paise + by)));
  const topOnly = !!usual && usual.minPaise === undefined;
  const dot = usual && paise !== null ? (`${salaryDot(paise, { minPaise: usual.minPaise ?? 0, maxPaise: usual.maxPaise })}%` as const) : null;
  return (
    <Card gap={12}>
      <Row gap={10} align="flex-end">
        <IconBtn d="M5 12h14" label={t2('Lower: {what}', { what: t2(label) })} onPress={() => move(-step)} light />
        <Col grow>
          <Input label={label} prefix="₹" value={paise ? String(Math.round(paise / RUPEE)) : ''} onChangeText={(text) => onChange(typedPaise(text))} keyboardType="number-pad" maxLength={6} bad={bad} wrong={wrong} testID={testID} />
        </Col>
        <IconBtn d={ic.plus} label={t2('Raise: {what}', { what: t2(label) })} onPress={() => move(step)} light />
      </Row>
      {usual ? (
        <Col gap={8}>
          <View style={styles.salBar} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {topOnly ? (
              <LinearGradient colors={business ? ['#D64545', '#F0B429', '#1C9A6C', '#1C9A6C'] : ['#1C9A6C', '#1C9A6C', '#F0B429', '#D64545']} locations={business ? [0, 0.3, 0.6, 1] : [0, 0.5, 0.8, 1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.salTrack} />
            ) : (
              <View style={styles.salTrack}>
                {SALARY_BAR.map(([flex, color]) => (
                  <View key={color} style={{ flex, backgroundColor: color }} />
                ))}
              </View>
            )}
            {dot ? <View style={[styles.salDot, { left: dot }]} /> : null}
          </View>
          <Between gap={6} align="flex-start">
            {usual.minPaise === undefined ? null : <Txt v="tiny" muted w={600}>{rupees(usual.minPaise)}</Txt>}
            <Txt v="tiny" muted w={600} center={!topOnly} style={{ flex: 1 }}>What businesses pay</Txt>
            <Txt v="tiny" muted w={600}>{rupees(usual.maxPaise)}</Txt>
          </Between>
        </Col>
      ) : null}
    </Card>
  );
}

function typedPaise(text: string): number | null {
  const digits = text.replace(/\D/g, '').slice(0, 6);
  return digits && Number(digits) > 0 ? Number(digits) * RUPEE : null;
}

// ------------------------------------------------------------------ the most businesses pay

/**
 * The most that is usually paid for each chosen work, for THIS person: the figure for new people, or for those with
 * enough years, and never above what our own businesses offer (owner, 28 Dec 2026: a wrong high figure hurts everyone).
 */
export function topPays(trades: readonly Trade[], rows: readonly { trade: string; years?: number | null }[]): { name: string; minPaise: number; maxPaise: number }[] {
  return rows.flatMap(({ trade: name, years }) => {
    const trade = trades.find((tr) => tr.name === name);
    if (!trade) return [];
    const skilled = (years ?? 0) >= (trade.experiencedFromYears ?? 2);
    const level = (skilled ? trade.experiencedMaxPaise : trade.fresherMaxPaise) || trade.salaryMaxPaise;
    const known = [level, trade.paidMaxPaise ?? 0].filter((paise) => paise > 0);
    if (known.length === 0) return [];
    const maxPaise = Math.min(...known);
    return [{ name, minPaise: Math.min(trade.salaryMinPaise, maxPaise), maxPaise }];
  });
}

/** What the pay boxes measure against: the highest of the chosen works, and where the first tap on + starts. */
export function payLimit(tops: ReturnType<typeof topPays>): { usual: { maxPaise: number; work: string }; from: number } | null {
  const [first, ...rest] = tops;
  if (!first) return null;
  const top = rest.reduce((a, b) => (b.maxPaise > a.maxPaise ? b : a), first);
  const lowest = Math.min(...tops.map((w) => w.minPaise).filter((paise) => paise > 0), top.maxPaise);
  return { usual: { maxPaise: top.maxPaise, work: top.name }, from: lowest };
}

/** The tip above the pay boxes: every chosen work side by side, each with the most that is paid for it. Never a lowest. */
export function PayTip({ works, testID }: { works: ReturnType<typeof topPays>; testID: string }) {
  if (works.length === 0) return null;
  return (
    <Card variant="soft" gap={10} testID={testID}>
      <Row gap={10}>
        <Pic name="rupee" size={36} />
        <Col grow>
          <Txt v="h2">Tip</Txt>
          <Txt v="small" muted>Usual top pay for your experience</Txt>
        </Col>
      </Row>
      <Row gap={8} align="stretch">
        {works.map((work) => (
          <View key={work.name} style={styles.payTile} testID={`${testID}-${work.name}`}>
            <Pic name={workPic(work.name)} size={40} />
            <Txt v="tiny" w={600} center>{work.name}</Txt>
            <Txt v="small" w={700} center color={C.blue}>{t2('up to {amount}', { amount: rupees(work.maxPaise) })}</Txt>
          </View>
        ))}
      </Row>
    </Card>
  );
}

/** Between the two pay boxes: why a lower least pay helps, and that it is not the last word (owner, 28 Dec 2026). No figure here. */
export function LessPayTip({ testID }: { testID: string }) {
  return (
    <Card variant="soft" testID={testID}>
      <Row gap={10}>
        <Pic name="work" size={36} />
        <Col grow gap={2}>
          <Txt v="small" w={700}>Ask a little less, get a job faster</Txt>
          <Txt v="tiny" muted>More businesses can call you. You can still talk about pay in the interview.</Txt>
        </Col>
      </Row>
    </Card>
  );
}

// ------------------------------------------------------------------ kind of job, three side by side

/** Picture on top, name, one short line. */
export function KindTile({ label, sub, pic, on, onPress }: { label: string; sub: string; pic: PicName; on: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }} style={[styles.pick, styles.kindTile, on ? styles.pickOn : null]}>
      <Pic name={pic} size={40} />
      <Txt v="small" w={700} center size={14} color={on ? C.blue : C.navy}>{label}</Txt>
      <Txt v="cap" muted center size={12}>{sub}</Txt>
      {on ? (
        <View style={styles.pickTick}>
          <Icon d={ic.check} size={12} color={C.white} sw={3.6} />
        </View>
      ) : null}
    </Pressable>
  );
}

// ------------------------------------------------------------------ when a person can start

const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

/** "Mon 4 Jan": the date without its year. */
const shortDay = (key: string): string => formatDateKey(key).replace(/ \d{4}$/, '');

interface StartDateProps {
  /** YYYY-MM-DD; "" = nothing picked. */
  value: string;
  today?: string;
  onChange: (date: string) => void;
  /** A saved day that has passed means the person can start now (edit details); in the sign-up it is asked again. */
  pastIsNow?: boolean;
  /** A business says when its people start: its own line, and no note about job lists. */
  business?: boolean;
  /** {testID}-calendar, -day-YYYY-MM-DD. */
  testID: string;
  /** The line that says the chosen day. */
  lineTestID?: string;
}

interface MonthCalendarProps {
  /** YYYY-MM-DD; "" = nothing picked. */
  value: string;
  /** The first and the last day that can be picked. */
  min: string;
  max: string;
  onPick: (date: string) => void;
  /** {testID}-calendar, -day-YYYY-MM-DD. */
  testID: string;
}

/** A month calendar on the page: big day cells, < and > for the month, days outside the two ends grey. */
export function MonthCalendar({ value, min, max, onPick, testID }: MonthCalendarProps) {
  /** The month on show, "YYYY-MM". */
  const [month, setMonth] = useState(() => (value >= min && value <= max ? value : min).slice(0, 7));
  const [year = 0, at = 1] = month.split('-').map(Number);
  const blanks = (new Date(Date.UTC(year, at - 1, 1)).getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(year, at, 0)).getUTCDate();
  const turn = (by: number) => setMonth(new Date(Date.UTC(year, at - 1 + by, 1)).toISOString().slice(0, 7));
  const first = month <= min.slice(0, 7);
  const final = month >= max.slice(0, 7);
  return (
    <View style={styles.calendar} testID={`${testID}-calendar`}>
      <Between>
        <View style={first ? styles.calOff : null}>
          <IconBtn d="M15 6l-6 6 6 6" label={t2('Month before')} onPress={first ? undefined : () => turn(-1)} light />
        </View>
        <Txt v="h2" center style={{ flex: 1 }}>{`${t2(MONTHS[at - 1] ?? '')} ${year}`}</Txt>
        <View style={final ? styles.calOff : null}>
          <IconBtn d="M9 6l6 6-6 6" label={t2('Month after')} onPress={final ? undefined : () => turn(1)} light />
        </View>
      </Between>
      <View style={styles.calGrid}>
        {WEEK.map((day) => (
          <View key={day} style={styles.calHead}>
            <Txt v="cap" muted center size={11.5}>{day}</Txt>
          </View>
        ))}
        {Array.from({ length: blanks }, (_, i) => (
          <View key={`blank-${i}`} style={styles.calCell} />
        ))}
        {Array.from({ length: days }, (_, i) => {
          const key = `${month}-${String(i + 1).padStart(2, '0')}`;
          const off = key < min || key > max;
          const on = key === value;
          return (
            <Pressable
              key={key}
              onPress={() => onPick(key)}
              disabled={off}
              accessibilityRole="button"
              accessibilityLabel={formatDateKey(key)}
              accessibilityState={{ selected: on, disabled: off }}
              style={styles.calCell}
              testID={`${testID}-day-${key}`}
            >
              <View style={[styles.calDay, on ? { backgroundColor: C.blue } : null]}>
                <Text style={{ fontFamily: on ? fonts.body700 : fonts.body600, fontSize: 15, color: on ? C.white : off ? '#A7B1C9' : C.navy }}>{String(i + 1)}</Text>
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** "Now" or "Pick a date", with a month calendar on the page: today and up to three months ahead. */
export function StartDate({ value, today = todayKeyIst(), onChange, pastIsNow = false, business = false, testID, lineTestID = `${testID}-line` }: StartDateProps) {
  const later = value > today;
  const now = value === today || (pastIsNow && value !== '' && value < today);
  const [open, setOpen] = useState(false);
  return (
    <Col gap={8}>
      <Grid cols={2} gap={8}>
        <Chip
          label="Now"
          on={now}
          onPress={() => {
            onChange(today);
            setOpen(false);
          }}
          center
          style={{ alignSelf: 'stretch' }}
        />
        <Chip label="Pick a date" on={later || (open && !now)} onPress={() => setOpen((o) => !o)} center style={{ alignSelf: 'stretch' }} />
      </Grid>
      {open ? <MonthCalendar value={value} min={today} max={lastStartDay(today)} onPick={onChange} testID={testID} /> : null}
      {later ? (
        <Txt v="small" w={700} testID={lineTestID}>{t2(business ? 'They start on {date}' : 'You can start on {date}', { date: shortDay(value) })}</Txt>
      ) : pastIsNow ? (
        <Txt v="tiny" muted testID={lineTestID}>{value ? t2('From {date}', { date: formatDateKey(value) }) : 'Not given'}</Txt>
      ) : null}
      {business ? null : <Txt v="small" muted>You see all jobs now. This only tells the business when you can join.</Txt>}
    </Col>
  );
}

// ------------------------------------------------------------------ the Laboura ID card

interface LabouraCardProps {
  /** The small capitals after "Laboura". */
  kind: string;
  /** Only the server's own check. */
  verified: boolean;
  name: string;
  line1?: string;
  line2?: string;
  chips?: readonly string[];
  /** The words on the bottom line. */
  foot?: readonly string[];
  /** The words on the grey picture while there is no photo. */
  photoHint: string;
}

/** A shop front, in place of a face, on a business's card. */
/**
 * The design's blue ID card at the end of a sign-up: a shop front for a business, the drawn figure for a person.
 * The look is ui.tsx's `idLook`, the same as on the other ID cards.
 */
export function LabouraCard({ kind, verified, name, line1, line2, chips = [], foot = [], photoHint }: LabouraCardProps) {
  const words = foot.filter((word) => word !== '');
  return (
    <View style={idLook.wrap}>
      <IdFace>
        <View style={[idLook.body, words.length > 0 ? null : idLook.bodyEnd]}>
          <View style={idLook.top}>
            <View style={idLook.mark}>
              <Logo size={24} plain />
              <Wordmark />
              <Text style={[idLook.kind, tallScript() ? idLook.kindTall : null]}>{t2(kind)}</Text>
            </View>
            <IdState verified={verified} />
          </View>
          <View style={idLook.mid}>
            <View style={styles.idPhoto}>
              {kind === 'BUSINESS ID' ? <IdShop verified={verified} /> : <IdPhoto verified={verified} />}
              {verified ? null : (
                <View style={idLook.hint}>
                  <Text style={idLook.hintText}>{t2(photoHint)}</Text>
                </View>
              )}
            </View>
            <View style={idLook.words}>
              <Text style={[idLook.name, tall(28)]} numberOfLines={3} adjustsFontSizeToFit minimumFontScale={0.75}>{name}</Text>
              {line1 ? <Text style={[idLook.line1, tall(20)]}>{line1}</Text> : null}
              {line2 ? <Text style={[idLook.line2, tall(20)]}>{line2}</Text> : null}
              {chips.map((chip) => (
                <Text key={chip} style={[idLook.fact, tall(20)]}>{chip}</Text>
              ))}
            </View>
          </View>
          {words.length > 0 ? (
            <View style={idLook.foot}>
              {words.map((word) => (
                <Text key={word} style={idLook.footText}>{word}</Text>
              ))}
            </View>
          ) : null}
        </View>
      </IdFace>
    </View>
  );
}


const SHIFT_WORDS: Readonly<Record<string, string>> = { day: 'Day', night: 'Night', rotational: 'Rotational', any: 'Any shift' };
const JOB_WORDS: Readonly<Record<string, string>> = { full_time: 'Full time', part_time: 'Part time', live_in: 'Stay at the workplace' };

/** What the ID card can say about a job seeker: what they typed, or what the server has. A missing answer is left out. */
export interface SeekerCard {
  name: string;
  code: string | null;
  work: readonly { name: string; years: number | null }[];
  area: string | null;
  travelKm: number | null;
  salaryMinPaise: number | null;
  daily: boolean;
  shift: string | null;
  jobType: string | null;
  languages: readonly string[];
}

const textOf = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null);
const numberOf = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/** The card from the server's own details (GET …/details). */
export function cardOfDetails(details: ProfileDetails, name: string, code: string | null): SeekerCard {
  const v = details.values;
  const works: unknown[] = Array.isArray(v.trades) ? v.trades : [];
  return {
    name: textOf(v.name) ?? name,
    code: details.code ?? code,
    work: works.flatMap((row) => {
      if (typeof row !== 'object' || row === null) return [];
      const { trade, otherName, years } = row as { trade?: unknown; otherName?: unknown; years?: unknown };
      const work = textOf(otherName) ?? textOf(trade);
      return work ? [{ name: work, years: numberOf(years) }] : [];
    }),
    area: textOf(v.locality),
    travelKm: numberOf(v.travelDistanceKm),
    salaryMinPaise: numberOf(v.minSalary),
    daily: v.salaryPeriod === 'daily',
    shift: textOf(v.shiftPreference),
    jobType: textOf(v.jobType),
    languages: Array.isArray(v.spokenLanguages) ? (v.spokenLanguages as unknown[]).flatMap((x) => textOf(x) ?? []) : [],
  };
}

const yearsOf = (years: number): string => (years === 0 ? t2('New') : years === 1 ? t2('1 year') : t2('{n} years', { n: years }));

/** The ID card with a job seeker's own answers on it. */
export function SeekerIdCard({ card, verified }: { card: SeekerCard; verified: boolean }) {
  const first = card.work[0];
  const more = card.work.length - 1;
  const line1 = first ? [t2(first.name), first.years === null ? null : yearsOf(first.years), more > 0 ? `+${more}` : null].filter(Boolean).join(' · ') : undefined;
  const line2 = [card.area, card.travelKm ? (wholeWords(card.travelKm) ?? t2('up to {n} km from home', { n: card.travelKm })) : null].filter(Boolean).join(' · ') || undefined;
  const hours = [card.shift ? SHIFT_WORDS[card.shift] : null, card.jobType ? JOB_WORDS[card.jobType] : null].filter((x): x is string => Boolean(x)).map((x) => t2(x)).join(' · ');
  const wants = card.salaryMinPaise ? t2(card.daily ? 'Wants {amount} a day' : 'Wants {amount}', { amount: rupees(card.salaryMinPaise) }) : '';
  return (
    <LabouraCard
      kind="JOB SEEKER ID"
      verified={verified}
      name={card.name}
      line1={line1}
      line2={line2}
      chips={[wants, hours].filter(Boolean)}
      foot={[card.code ? t2('ID {code}', { code: card.code }) : '', card.languages.map((x) => t2(x)).join(', ')]}
      photoHint="Add photo"
    />
  );
}

/** The person's own card with what the server has. The details that do not come are left out; the name and code stay. */
export function MyIdCard({ profileId, name, code, verified }: { profileId: string; name: string; code: string | null; verified: boolean }) {
  const api = useCustomerApi();
  const details = useQuery({ queryKey: ['details', profileId], queryFn: () => api.profileDetails(profileId), enabled: profileId !== '', retry: false });
  const card: SeekerCard = details.data
    ? cardOfDetails(details.data, name, code)
    : { name, code, work: [], area: null, travelKm: null, salaryMinPaise: null, daily: false, shift: null, jobType: null, languages: [] };
  return <SeekerIdCard card={card} verified={verified} />;
}

// ------------------------------------------------------------------ result head, numbered list, "Paying to"

const RESULT = {
  ok: { bg: C.green100, fg: C.green },
  wait: { bg: C.amber100, fg: C.amberText },
  info: { bg: C.blue100, fg: C.blue },
  bad: { bg: C.red100, fg: C.redText },
} as const;

/** The big round icon of a result with its title and one sentence. */
export function ResultHead({ tone, d, title, body, testID }: { tone: keyof typeof RESULT; d: string; title: string; body?: string | null; testID?: string }) {
  return (
    <View style={styles.result} testID={testID}>
      <BigIcon bg={RESULT[tone].bg} d={d} color={RESULT[tone].fg} />
      <Txt v="big" center>{title}</Txt>
      {body ? <Txt v="note" center>{body}</Txt> : null}
    </View>
  );
}

/** `.card.soft` with numbered lines: how something works, or what a fee pays for. */
export function Numbered({ title, lead, items, testID }: { title: string; lead?: string; items: readonly { title: string; body: string }[]; testID?: string }) {
  return (
    <Card variant="soft" gap={12} testID={testID}>
      <Txt v="h2">{title}</Txt>
      {lead ? <Txt v="small" muted>{lead}</Txt> : null}
      {items.map((item, i) => (
        <Row key={item.title} gap={12} align="flex-start">
          <Num>{String(i + 1)}</Num>
          <Col grow gap={4}>
            <Txt v="small" w={700}>{item.title}</Txt>
            <Txt v="tiny" muted>{item.body}</Txt>
          </Col>
        </Row>
      ))}
    </Card>
  );
}

/** The registered company, only when the server names it with its number or office. */
export function CompanyHead() {
  const company = useCompany();
  if (!company.cin && !company.registeredOffice) return null;
  return (
    <Col gap={6}>
      <Row wrap gap={8} style={{ justifyContent: 'space-between' }}>
        <Txt v="small" muted>Paying to</Txt>
        {company.cin ? <Pill tone="green">Registered company</Pill> : null}
      </Row>
      <Txt v="h2">{asTyped(company.legalName)}</Txt>
      <Txt v="tiny" muted>{[company.cin ? `CIN ${company.cin}` : null, company.registeredOffice].filter(Boolean).join(' · ')}</Txt>
    </Col>
  );
}

/** The design's "Paying to" card: the company, what the money is for, where it stands and the amount. */
export function PayingTo({ title, sub, amount, pill, tone, testID, children }: { title: string; sub?: string; amount: string | null; pill: string | null; tone: Tone; testID?: string; children?: ReactNode }) {
  return (
    <Card gap={12} testID={testID}>
      <CompanyHead />
      <View style={styles.fee}>
        <Row wrap gap={8} style={{ justifyContent: 'space-between' }}>
          <Txt v="h2" style={{ flexShrink: 1 }}>{title}</Txt>
          {pill ? <Pill tone={tone}>{pill}</Pill> : null}
        </Row>
        {sub ? <Txt v="tiny" muted>{sub}</Txt> : null}
        {amount ? <Txt v="big">{amount}</Txt> : null}
      </View>
      {children}
    </Card>
  );
}

// ------------------------------------------------------------------ the job seeker's own steps

const ID_CARD_ICON = 'M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM7 10h4M7 14h6';
const CARD_ICON = 'M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM8.5 9a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM13 10h5M13 13h4M5 16h7';
const QR_ICON = 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3zM18 18h3v3h-3zM14 20h2M20 14v2';

interface StepPageProps {
  title: string;
  kicker?: string;
  progress?: number;
  footer?: ReactNode;
  /** Another part of the same step: it opens at the top. */
  page?: string;
  testID?: string;
  children?: ReactNode;
}

/** One page of the person's steps, in the design's header with its step and progress. */
export function StepPage({ title, kicker, progress, footer, page, testID, children }: StepPageProps) {
  const nav = useNav();
  return (
    <Screen
      testID="j9-verify-live"
      page={page}
      header={
        <Header
          back
          kicker={kicker}
          title={title}
          progress={progress}
          right={
            <Txt v="tiny" w={600} color={C.white} onPress={() => nav.go('X2Help')} testID="j9-help">
              Need help?
            </Txt>
          }
        />
      }
      footer={footer}
    >
      <View style={styles.gap} testID={testID}>
        {children}
      </View>
    </Screen>
  );
}

type StepKey = 'consent' | 'selfie' | 'id' | 'payment';
const STEP_OF: Partial<Record<RegistrationStep, StepKey>> = { consent: 'consent', selfie: 'selfie', id_check: 'id', payment: 'payment' };

interface Place {
  kicker: string;
  progress: number;
}

export interface SeekerStepsProps {
  token: string;
  profileId: string;
  onFinished: () => void;
  /** Nothing is paid on this visit: what shows once the ID check is done. No line about a fee is drawn on the way. */
  after?: { title: string; body: string; footer: ReactNode };
  /** Paid interviews: the ID check comes before the fee, so nobody pays and then fails it. */
  idFirst: boolean;
}

/**
 * The job seeker's own steps on the design's pages (J9Verify, J9jOtherID): permission, selfie, ID check and, only for an
 * interview that waits, the server's terms and UPI payment. The calls, the order and the checks are those of
 * screens/Verify/JobSeekerSteps: every step calls the person's own link, so the server decides each one.
 */
export function SeekerSteps({ token, profileId, onFinished, after, idFirst }: SeekerStepsProps) {
  const { t } = useI18n();
  const api = useStepsApi();
  const client = useQueryClient();
  const [requestId, setRequestId] = useState<string | null>(null);
  const [codeRanOut, setCodeRanOut] = useState(false);
  const [resumeSeen, setResumeSeen] = useState(false);
  /** null: not said here yet, so the server's answer decides (a UPI reference number given before = "being checked"). */
  const [paidSaid, setPaidSaid] = useState<boolean | null>(null);
  const [idNow, setIdNow] = useState(false);
  const [entered, setEntered] = useState(false);
  /** The permission was still to give when the person came: it is one of the steps of this visit. */
  const [withConsent, setWithConsent] = useState(false);
  const status = useQuery({
    queryKey: ['verify', 'registration', token, requestId],
    queryFn: () => api.registrationStatus(token, requestId),
    staleTime: 0,
    // While a payment is being looked for: ask again every 5 seconds until the server has it.
    refetchInterval: (q) => {
      const d = q.state.data;
      return d && !d.otpRequired && (paidSaid ?? d.payment.state === 'confirming') && d.payment.state !== 'confirmed' && d.payment.state !== 'failed' ? 5_000 : false;
    },
  });
  const codeExpired = useCallback(() => {
    setRequestId(null);
    setCodeRanOut(true);
  }, []);
  const refresh = useCallback(() => client.invalidateQueries({ queryKey: ['verify', 'registration', token] }), [client, token]);

  const payLater = after !== undefined;
  const pageTitle = payLater ? 'Photo and ID check' : 'Confirm your interview';
  if (status.isLoading || status.isError || !status.data) {
    return (
      <StepPage title={pageTitle}>
        {status.isLoading ? <LoadingBody /> : <ErrorBody error={status.error} onRetry={() => void status.refetch()} />}
      </StepPage>
    );
  }
  const data = status.data;
  const every: StepKey[] = payLater ? ['consent', 'selfie', 'id'] : idFirst ? ['consent', 'selfie', 'id', 'payment'] : ['consent', 'selfie', 'payment', 'id'];

  // The page gate on the server: his own link opens without a code. A closed gate, or none, asks the code first.
  if (data.otpRequired || (requestId === null && !openWithoutCode(data))) {
    return (
      <StepPage title={pageTitle}>
        <LinkCode
          testID="reg-code"
          title={t('reg.title')}
          intro={t2('Each step is saved as soon as you finish it, so you can stop and come back.')}
          steps={every.map((key, i) => `${i + 1}. ${t2(STEP_TITLE[key])}`)}
          maskedPhone={data.maskedPhone}
          warning={data.otpRequired && data.registrationComplete ? t('reg.alreadyComplete') : null}
          codeRanOut={codeRanOut || requestId !== null}
          send={() => api.sendLinkOtp(token)}
          verify={async (id, code) => {
            const opened = await api.verifyRegistrationOtp(token, id, code);
            client.setQueryData(['verify', 'registration', token, id], opened);
            // A first visit goes straight to the permission; a return visit first shows what is done.
            setResumeSeen(!anyStepDone(opened) || opened.currentStep === 'complete');
            setWithConsent(!opened.steps.consent);
            setCodeRanOut(false);
            setRequestId(id);
          }}
        />
      </StepPage>
    );
  }

  if (data.reconsent?.needsReconsent) {
    return (
      <StepPage title={pageTitle} footer={<Btn label="Back to home" onPress={onFinished} />}>
        <Note tone="warn">
          <Txt v="note" color={NOTE_FG.warn} testID="reg-reconsent">{t('verify.reconsent')}</Txt>
        </Note>
      </StepPage>
    );
  }

  // Opened without a code: the same choice as after a code, made once.
  if (requestId === null && !entered) {
    setEntered(true);
    setWithConsent(!data.steps.consent);
    if (!anyStepDone(data)) setResumeSeen(true);
  }

  // He already gave the reference number of a payment: show that it is being checked, never the QR code again by itself.
  const paidTapped = paidSaid ?? (!payLater && data.payment.state === 'confirming');
  // Nothing paid on this visit, or the ID first: the ID check is next (the server needs only his permission and selfie for it).
  const step: RegistrationStep = (payLater || idFirst) && data.currentStep === 'payment' && !data.steps.idCheck ? 'id_check' : data.currentStep;
  const order = withConsent ? every : every.filter((key) => key !== 'consent');
  const placeOf = (key: StepKey): Place => {
    const n = order.indexOf(key) + 1;
    return { kicker: t2('Step {n} of {total}', { n, total: order.length }), progress: Math.round((n * 100) / (order.length + 1)) };
  };

  // Everything before the payment is done: straight to it, or to the result when nothing is paid now.
  const straightOn = step === 'payment' && (payLater || data.steps.idCheck);
  if (!resumeSeen && step !== 'complete' && !straightOn && !paidTapped) {
    return <StepList status={data} step={step} order={order} title={pageTitle} onContinue={() => setResumeSeen(true)} onLater={onFinished} />;
  }

  const common = { token, requestId: requestId ?? PAGE_PASS_REQUEST_ID, status: data, onCodeExpired: codeExpired, refresh };
  if (after && step === 'payment') {
    return (
      <StepPage title={pageTitle} kicker="Done" progress={100} footer={after.footer} testID="reg-pay-later">
        <ResultHead tone="ok" d={ic.check} title={after.title} body={after.body} testID="j9-later" />
        <MyIdCard profileId={profileId} name={data.firstName} code={data.jobSeekerCode} verified={data.steps.idCheck} />
      </StepPage>
    );
  }
  // Paid while the bank is looked at: he can do the ID check straight away.
  if (idNow && !data.steps.idCheck && step !== 'complete') return <IdStep {...common} place={placeOf('id')} profileId={profileId} onFinished={onFinished} />;
  if (step === 'complete' || (paidTapped && step === 'payment')) {
    return <PaidPage status={data} onBackToPay={() => setPaidSaid(false)} onIdCheck={() => setIdNow(true)} onFinished={onFinished} />;
  }
  if (step === 'consent') return <ConsentStep {...common} place={placeOf('consent')} />;
  if (step === 'selfie') return <SelfieStep {...common} place={placeOf('selfie')} />;
  if (step === 'id_check') return <IdStep {...common} place={placeOf('id')} profileId={profileId} onFinished={onFinished} />;
  return <PaymentStep {...common} place={placeOf('payment')} onPaid={() => setPaidSaid(true)} />;
}

function anyStepDone(data: RegistrationOpen): boolean {
  return data.steps.consent || data.steps.selfie || data.steps.idCheck || data.steps.payment;
}

const STEP_TITLE: Record<StepKey, string> = { consent: 'Your permission', selfie: 'Take a selfie', id: 'Show your ID', payment: 'Confirm your interview' };
const STEP_WHY: Record<Exclude<StepKey, 'payment'>, string> = {
  consent: 'Your details stay yours. We use them only after you say yes.',
  selfie: 'The business can recognise you at the interview. It goes on your Laboura ID.',
  id: 'It shows you are a real person, 18 or older. Businesses trust a checked profile.',
};
const STEP_ICON: Record<StepKey, string> = { consent: ic.doc, selfie: ic.user, id: ID_CARD_ICON, payment: ic.rupee };
const STEP_GO: Record<StepKey, string> = { consent: 'Give my permission', selfie: 'Start with my selfie', id: 'Check my ID now', payment: 'Go to the payment' };

/** What is done and what is next, with the reason for each step (the design's first page). */
function StepList({ status, step, order, title, onContinue, onLater }: { status: RegistrationOpen; step: RegistrationStep; order: readonly StepKey[]; title: string; onContinue: () => void; onLater: () => void }) {
  const { t } = useI18n();
  const isDone: Record<StepKey, boolean> = { consent: status.steps.consent, selfie: status.steps.selfie, id: status.steps.idCheck, payment: status.steps.payment };
  const left = order.filter((key) => !isDone[key]).length;
  const next = STEP_OF[step] ?? 'id';
  const pays = order.includes('payment');
  const stateOf = (key: StepKey): { pill: string; tone: Tone } => {
    if (isDone[key]) return { pill: 'Done', tone: 'green' };
    if (key === 'payment' && status.payment.state === 'failed') return { pill: t('reg.lastTryFailed'), tone: 'amber' };
    if (key === 'payment' && status.payment.state === 'confirming') return { pill: 'Being checked', tone: 'blue' };
    return { pill: 'To do', tone: 'grey' };
  };
  return (
    <StepPage
      title={title}
      kicker={left === 1 ? 'One short step' : t2('{n} short steps', { n: left })}
      progress={Math.round(((order.length - left) * 100) / order.length)}
      testID="reg-resume"
      footer={
        <>
          <Btn label={STEP_GO[next]} onPress={onContinue} testID="reg-resume-continue" />
          <Btn label="Do it later" variant="line" onPress={onLater} testID="j9-do-later" />
        </>
      }
    >
      <Card variant="focus" gap={10}>
        <Pill tone="orange">{pays ? 'Before your interview' : 'For your Laboura ID'}</Pill>
        <Txt v="h2">{t2(pays ? '{name}, you are close. Finish these to confirm your interview.' : '{name}, let us get your profile ready.', { name: status.firstName })}</Txt>
        <Txt v="small" muted>Each step is saved as soon as you finish it, so you can stop and come back.</Txt>
      </Card>
      <List>
        {order.map((key, i) => {
          const state = stateOf(key);
          return (
            <Li
              key={key}
              last={i === order.length - 1}
              left={
                isDone[key] ? <Pic name="done" size={38} /> : <TileIcon d={STEP_ICON[key]} size={38} />
              }
            >
              <Row wrap gap={6} style={{ justifyContent: 'space-between' }}>
                <Txt v="small" w={700} style={{ flexShrink: 1 }}>{`${i + 1}. ${t2(STEP_TITLE[key])}`}</Txt>
                <Pill tone={state.tone}>{state.pill}</Pill>
              </Row>
              <Txt v="tiny" muted>{key === 'payment' ? t2('The interview fee of {amount}, paid once, for up to 3 interviews.', { amount: rupees(status.payment.amountPaise) }) : STEP_WHY[key]}</Txt>
            </Li>
          );
        })}
      </List>
      <Note tone="ok">
        <Row gap={10}>
          <Icon d={ic.check} size={20} color={NOTE_FG.ok} sw={2.6} />
          <Txt v="note" color={NOTE_FG.ok} style={{ flex: 1 }}>
            {rich('Once your ID is checked, your Laboura ID says <b>VERIFIED</b>.')}
          </Txt>
        </Row>
      </Note>
    </StepPage>
  );
}

interface StepProps {
  token: string;
  requestId: string;
  status: RegistrationOpen;
  place: Place;
  onCodeExpired: () => void;
  refresh: () => Promise<void>;
}

/** What went wrong with a step, in a red box. */
function StepError({ text, testID }: { text: string | null; testID: string }) {
  if (!text) return null;
  return (
    <Note tone="bad">
      <Txt v="note" color={NOTE_FG.bad} testID={testID}>{text}</Txt>
    </Note>
  );
}

function ConsentStep({ token, requestId, status, place, onCodeExpired, refresh }: StepProps) {
  const { t, language } = useI18n();
  const api = useStepsApi();
  const doc = useQuery({ queryKey: ['verify', 'legal', 'job_seeker_terms', language], queryFn: () => api.legalDocument('job_seeker_terms', language), staleTime: 10 * 60_000 });
  const [ticked, setTicked] = useState<Record<string, boolean>>({});
  const [english, setEnglish] = useState(false);
  const { busy, error, run } = useRun(onCodeExpired);
  const gate = useReadGate(doc.data?.hash, () => setTicked({}));
  const [tapped, setTapped] = useState(false);

  const d = doc.data;
  if (!d) {
    return (
      <StepPage title="Your permission" {...place}>
        {doc.isError ? <ErrorBody error={doc.error} onRetry={() => void doc.refetch()} /> : <LoadingBody />}
      </StepPage>
    );
  }
  // An item he already gave on an earlier link is shown as given, not asked again.
  const given = new Set(status.consentGiven ?? []);
  const toAsk = d.consents.filter((c) => !given.has(c.purpose));
  const allRequired = toAsk.filter((c) => c.required).every((c) => ticked[c.purpose]);
  const agree = () =>
    void run(async () => {
      await api.submitConsent(token, requestId, toAsk.filter((c) => ticked[c.purpose]).map((c) => c.purpose), d.hash);
      await refresh();
    });
  return (
    <StepPage
      title="Your permission"
      {...place}
      testID="reg-consent"
      footer={
        <>
          <StepError text={error} testID="reg-consent-error" />
          {/* Beside the button: a grey button must say what it waits for. */}
          {!gate.read ? <Txt v="tiny" muted center testID="reg-consent-wait">Read to the end first</Txt> : !allRequired ? <Txt v="tiny" muted center>{t('verify.needAll')}</Txt> : null}
          <Btn label={busy ? 'Please wait…' : t('verify.agreeContinue')} disabled={!gate.read || !allRequired || busy} onPress={agree} testID="reg-consent-agree" />
        </>
      }
    >
      <Txt v="note">{t('consent.intro')}</Txt>
      <LegalBox kind="job_seeker_terms" summaryHtml={d.summaryHtml} bodyHtml={d.bodyHtml} version={d.version} hash={d.hash} read={gate.read} onReadEnd={gate.markRead} changed={gate.changed} warn={tapped && !gate.read} testID="reg-consent-legal" />
      <ConsentNotice kind="job_seeker" />
      {given.size > 0 ? <Txt v="tiny" muted>{t('verify.givenNote')}</Txt> : null}
      {d.consents.map((c) => {
        const words = permissionReading(c) ?? c;
        if (given.has(c.purpose)) {
          return (
            <Card key={c.purpose} gap={6} testID={`reg-consent-given-${c.purpose}`}>
              <Row wrap gap={8} style={{ justifyContent: 'space-between' }}>
                <Txt v="small" w={700} style={{ flexShrink: 1 }}>{words.title}</Txt>
                <Pill tone="green">{t('verify.given')}</Pill>
              </Row>
              <Txt v="tiny" muted>{words.description}</Txt>
            </Card>
          );
        }
        return (
          <PermissionTick
            key={`${d.hash}-${c.purpose}`}
            consent={c}
            on={ticked[c.purpose] === true}
            locked={!gate.read}
            onLocked={() => setTapped(true)}
            textTestID={`reg-consent-tick-${c.purpose}`}
            onToggle={() => setTicked((prev) => ({ ...prev, [c.purpose]: prev[c.purpose] !== true }))}
          />
        );
      })}
      {d.consents.some((c) => permissionReading(c)) ? (
        <Card gap={6} testID="reg-consent-english">
          <Txt v="tiny" muted>This is the English text in your language, to help you read it. You agree to the English text.</Txt>
          <Txt v="link" onPress={() => setEnglish((on) => !on)} testID="reg-consent-english-toggle">{english ? 'Hide the English text' : 'See the English text'}</Txt>
          {english ? d.consents.map((c) => <Txt key={c.purpose} v="tiny">{`${c.title}: ${c.description}`}</Txt>) : null}
        </Card>
      ) : null}
    </StepPage>
  );
}

// ------------------------------------------------------------------ the camera pages

/** The camera box: as tall as the photo itself where there is room, less on a short phone, so the button stays near. */
function useCameraBox(square: boolean): { height: number } {
  const { width, height } = useWindowDimensions();
  const side = Math.max(200, width - 40);
  return { height: Math.round(Math.min(square ? side : (side * 4) / 3, Math.max(280, height * 0.46))) };
}

interface CapturePageProps {
  kind: PhotoKind;
  title: string;
  place: Place;
  /** The words on the camera picture. */
  hint: string;
  takeLabel: string;
  savingLabel: string;
  /** Sends the photo; 'retry' keeps the camera open for another try. */
  onCapture: (photo: PhotoFile) => Promise<'done' | 'retry'>;
  error?: ReactNode;
  /** One more button under the first. */
  more?: ReactNode;
  stepID: string;
  testID: string;
  /** Under the camera picture. */
  children?: ReactNode;
}

/**
 * A live photo from the phone's own camera, never the gallery (the same rules as verify/LiveCapture): the front camera
 * for the selfie, the back camera for the photo of a card. The photo is deleted from the phone once it is sent.
 */
function CapturePage({ kind, title, place, hint, takeLabel, savingLabel, onCapture, error, more, stepID, testID, children }: CapturePageProps) {
  const { t } = useI18n();
  const box = useCameraBox(false);
  const [permission, requestPermission] = useCameraPermissions();
  const camera = useRef<CameraView>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [taking, setTaking] = useState(false);
  const [sending, setSending] = useState(false);
  const [takeFailed, setTakeFailed] = useState(false);
  const [preview, setPreview] = useState<PhotoFile | null>(null);
  // The prepared photo is deleted once sent, on "Take again", and when the step closes.
  const shown = useRef<string | null>(null);
  useEffect(() => {
    shown.current = preview?.uri ?? null;
  }, [preview]);
  useEffect(() => () => discardPhoto(shown.current), []);
  const dropPreview = () => {
    discardPhoto(preview?.uri);
    setPreview(null);
  };

  if (!permission) {
    return (
      <StepPage title={title} {...place} testID={stepID}>
        <View style={[styles.camera, box]} testID={`${testID}-waiting`} />
      </StepPage>
    );
  }
  if (!permission.granted) {
    const allow = permission.canAskAgain ? (
      <Btn label={t('camera.allow')} onPress={() => void requestPermission()} testID={`${testID}-allow`} />
    ) : (
      <Btn label={t('camera.openSettings')} onPress={() => void Linking.openSettings()} testID={`${testID}-settings`} />
    );
    return (
      <StepPage title={title} {...place} testID={stepID} footer={<>{allow}{more}</>}>
        <CameraAsk testID={`${testID}-permission`} />
        {children}
      </StepPage>
    );
  }

  const take = async () => {
    if (!camera.current || taking) return;
    setTaking(true);
    setTakeFailed(false);
    try {
      // No EXIF from the camera; preparePhoto saves a fresh JPEG anyway.
      const shot = await camera.current.takePictureAsync({ quality: 0.9, exif: false, shutterSound: false });
      setPreview(await preparePhoto(shot.uri, kind));
    } catch {
      setTakeFailed(true);
    } finally {
      setTaking(false);
    }
  };

  const send = async () => {
    if (!preview) return;
    setSending(true);
    try {
      const outcome = await onCapture(preview);
      if (outcome === 'retry') dropPreview();
      else discardPhoto(preview.uri);
    } finally {
      setSending(false);
    }
  };

  if (preview) {
    return (
      <StepPage
        title={title}
        {...place}
        page="preview"
        testID={stepID}
        footer={
          <>
            <Btn label={sending ? savingLabel : t('camera.use')} disabled={sending} onPress={() => void send()} testID={`${testID}-use`} />
            <Btn label={t('camera.retake')} variant="line" disabled={sending} onPress={dropPreview} testID={`${testID}-retake`} />
          </>
        }
      >
        <Image source={{ uri: preview.uri }} style={[styles.cameraPicture, box]} resizeMode="cover" accessibilityIgnoresInvertColors testID={`${testID}-preview`} />
      </StepPage>
    );
  }

  return (
    <StepPage
      title={title}
      {...place}
      testID={stepID}
      footer={
        <>
          {error}
          {takeFailed ? <Note tone="bad">{t('camera.takeFailed')}</Note> : null}
          <Btn label={taking ? 'Please wait…' : takeLabel} disabled={!ready || taking} onPress={() => void take()} testID={`${testID}-take`} />
          {more}
        </>
      }
    >
      <View style={[styles.camera, box]} testID={testID}>
        <CameraView
          key={attempt}
          ref={camera}
          style={StyleSheet.absoluteFill}
          facing={kind === 'selfie' ? 'front' : 'back'}
          mirror={kind === 'selfie'}
          animateShutter={false}
          onCameraReady={() => {
            setFailed(false);
            setReady(true);
          }}
          onMountError={() => {
            setReady(false);
            setFailed(true);
          }}
          testID={`${testID}-camera`}
        />
        <View pointerEvents="none" style={kind === 'selfie' ? styles.oval : styles.cardFrame} />
        <View pointerEvents="none" style={[styles.onCamera, kind === 'selfie' ? { top: 14 } : { bottom: 14 }]}>
          <Hint>{hint}</Hint>
        </View>
      </View>
      {failed ? <CameraFailed onRetry={() => setAttempt((n) => n + 1)} testID={`${testID}-again`} /> : null}
      {children}
      <Txt v="tiny" muted>{t('camera.noGallery')}</Txt>
    </StepPage>
  );
}

/** White words on a dark band over the camera picture, so they read on any picture. */
function Hint({ children }: { children: string }) {
  return (
    <View style={styles.hint}>
      <Txt v="tiny" w={700} center color={C.white}>{children}</Txt>
    </View>
  );
}

function CameraAsk({ testID }: { testID: string }) {
  const { t } = useI18n();
  return (
    <Card variant="focus" gap={10} testID={testID}>
      <TileIcon d={ic.camera} />
      <Txt v="h2">{t('camera.permissionTitle')}</Txt>
      <Txt v="small" muted>{t('camera.permissionBody')}</Txt>
    </Card>
  );
}

function CameraFailed({ onRetry, testID }: { onRetry: () => void; testID?: string }) {
  const { t } = useI18n();
  return (
    <Note tone="bad">
      <Col gap={8}>
        <Txt v="note" color={NOTE_FG.bad}>{t('camera.failed')}</Txt>
        <Btn label="Try again" variant="line" size="sm" onPress={onRetry} testID={testID} />
      </Col>
    </Note>
  );
}

function SelfieStep({ token, requestId, place, onCodeExpired, refresh }: StepProps) {
  const { t } = useI18n();
  const api = useStepsApi();
  const { error, run } = useRun(onCodeExpired);
  return (
    <CapturePage
      kind="selfie"
      title="Live selfie"
      place={place}
      hint="Move closer · keep still"
      takeLabel="Take my selfie"
      savingLabel={t('selfie.saving')}
      error={<StepError text={error} testID="reg-selfie-error" />}
      onCapture={async (photo) => {
        const ok = await run(async () => {
          await api.registrationSelfie(token, requestId, photo);
          await refresh();
        });
        return ok ? 'done' : 'retry';
      }}
      stepID="reg-selfie"
      testID="reg-selfie-camera"
    >
      <Note tone="info">
        <Txt v="note" color={NOTE_FG.info}>
          {rich('<b>Why a selfie?</b> The business can recognise you at the interview. It goes on your Laboura ID.')}
        </Txt>
      </Note>
      <Row wrap gap={8}>
        <Tag>Good light</Tag>
        <Tag>No cap</Tag>
        <Tag>No sunglasses</Tag>
        <Tag>Only you</Tag>
      </Row>
    </CapturePage>
  );
}

/** Reads the Secure QR on an Aadhaar card. Only the QR's text leaves the phone, once; no photo is taken. */
// ------------------------------------------------------------------ the ID check

type IdMode = 'choose' | 'scan' | 'other' | 'card';

const QR_PROBLEM: Partial<Record<AadhaarQrResult['result'], MessageKey>> = {
  name_mismatch: 'qr.nameMismatch',
  old_qr: 'qr.oldCard',
  bad_signature: 'qr.badSignature',
  cert_missing: 'qr.certMissing',
  unreadable: 'qr.unreadable',
};
const GENDER: Partial<Record<string, MessageKey>> = { M: 'qr.genderM', F: 'qr.genderF', T: 'qr.genderT' };

/** The dark box that shows what to do before the camera opens: a drawing, not a picture of anything. */
function CameraDrawing({ d, size, frame, hint }: { d: string; size: number; frame: 'qr' | 'card'; hint: string }) {
  return (
    <View style={styles.drawing} accessible accessibilityRole="image" accessibilityLabel={hint}>
      <View style={frame === 'qr' ? styles.qrFrame : styles.cardDrawing}>
        <Icon d={d} size={size} color={C.white} sw={1.4} />
      </View>
      <Txt v="tiny" w={700} center color={C.white}>{hint}</Txt>
    </View>
  );
}

function IdStep({ token, requestId, status, place, profileId, onCodeExpired, refresh, onFinished }: StepProps & { profileId: string; onFinished: () => void }) {
  const { t } = useI18n();
  const api = useStepsApi();
  const { busy, error, run } = useRun(onCodeExpired);
  const [qrResult, setQrResult] = useState<AadhaarQrResult | null>(null);
  const [otherResult, setOtherResult] = useState<OtherIdResult | null>(null);
  const [mode, setMode] = useState<IdMode>('choose');
  const [other, setOther] = useState<OtherIdType>('pan');
  const [number, setNumber] = useState('');

  // 4 Dec 2026: his Aadhaar is genuine but its name is written differently ("partly verified", in his words, never the
  // Aadhaar name); another ID stays open for him.
  const partly = (!qrResult || qrResult.result === 'name_mismatch') && !otherResult && status.idCheck.partlyVerified === true;
  const pending = !qrResult && !partly && (otherResult?.status === 'pending' || status.idCheck.lastResult === 'pending');

  // One capture token each time the card camera opens, and a new one after a failed try (it works once, for 2 minutes).
  const nonce = useRef<Promise<{ token: string } | { error: unknown }> | null>(null);
  const freshNonce = useCallback(() => {
    nonce.current = api.registrationCaptureNonce(token, requestId).then(
      (got) => ({ token: got.captureNonce }),
      (failure: unknown) => ({ error: failure }),
    );
  }, [api, token, requestId]);
  useEffect(() => {
    if (mode === 'card') freshNonce();
  }, [mode, freshNonce]);

  // A QR that cannot be used (or a name that does not match) opens "Use another ID".
  const [seenQr, setSeenQr] = useState(qrResult);
  if (qrResult !== seenQr) {
    setSeenQr(qrResult);
    if (qrResult) setMode(qrResult.offerOtherId && !partly ? 'other' : 'choose');
  }
  // The card photo was sent: back to the first page, which says that the team has it.
  const [seenPending, setSeenPending] = useState(pending);
  if (pending !== seenPending) {
    setSeenPending(pending);
    if (pending) {
      setMode('choose');
      setNumber('');
    }
  }

  // The team has the name to check: the page says so, whatever form was open.
  const [seenPartly, setSeenPartly] = useState(partly);
  if (partly !== seenPartly) {
    setSeenPartly(partly);
    if (partly) setMode('choose');
  }

  const title = 'Check your ID';
  if (status.stopped === 'under_18' || qrResult?.isAdult === false) {
    return (
      <StepPage title={title} {...place} page="stopped" testID="reg-id-stopped" footer={<Btn label="Back to home" onPress={onFinished} />}>
        <ResultHead tone="wait" d={ic.warn} title={t('id.under18Title')} body={t(qrResult?.dateOfBirthUnreadable ? 'id.dobUnreadable' : 'id.under18Body')} />
      </StepPage>
    );
  }

  if (qrResult?.result === 'verified') {
    const person = qrResult.person;
    const gender = person?.gender ? GENDER[person.gender] : undefined;
    return (
      <StepPage title={title} kicker="Done" progress={100} page="verified" testID="id-verified" footer={<Btn label={t('rp.continue')} onPress={() => void refresh()} testID="id-continue" />}>
        <ResultHead tone="ok" d={ic.check} title={t('qr.verified')} body={qrResult.maskedReference} />
        <MyIdCard profileId={profileId} name={status.firstName} code={status.jobSeekerCode} verified />
        {person ? (
          <Card gap={0}>
            <Txt v="small" muted>Your ID says</Txt>
            <DL k={t('qr.name')} v={asTyped(person.name)} />
            <DL k={t('qr.dob')} v={formatDob(person.dateOfBirth)} last={!gender} />
            {gender ? <DL k={t('qr.gender')} v={t(gender)} last /> : null}
          </Card>
        ) : null}
      </StepPage>
    );
  }

  if (mode === 'scan') {
    return (
      <AadhaarScanner
        onOtherId={() => setMode('other')}
        frame={({ testID, children, footer }) => (
          <StepPage title="Check your ID" {...place} page="scan" testID={testID} footer={footer}>
            {children}
          </StepPage>
        )}
        onCancel={() => setMode('choose')}
        onText={(text) => {
          setMode('choose');
          void run(async () => {
            setOtherResult(null);
            // The green result stays on screen until he taps Continue.
            const read = await api.registrationAadhaarQr(token, requestId, text);
            // Genuine, but the name differs: the server says whether our team has it now, so the person sees that and not a form.
            if (read.result === 'name_mismatch') await refresh();
            setQrResult(read);
          });
        }}
      />
    );
  }

  const chosen = OTHER_IDS.find((o) => o.id === other) ?? OTHER_IDS[0]!;
  const cleanNumber = number.toUpperCase().replace(/\s+/g, '');
  const numberOk = chosen.pattern.test(cleanNumber);
  const failure = <StepError text={error} testID="reg-id-error" />;

  if (mode === 'card') {
    return (
      <CapturePage
        kind="card"
        title="Use another ID"
        place={place}
        hint={t('id.cardTitle')}
        takeLabel={t('id.cardTake')}
        savingLabel={t('id.cardSaving')}
        error={failure}
        more={<Btn label={t('id.changeNumber')} variant="line" disabled={busy} onPress={() => setMode('other')} testID="id-change-number" />}
        onCapture={async (photo) => {
          const got = nonce.current ? await nonce.current : { error: new Error('NO_CAPTURE_TOKEN') };
          if ('error' in got) {
            const why = got.error;
            void run(async () => {
              throw why;
            });
            freshNonce();
            return 'retry';
          }
          const ok = await run(async () => {
            setQrResult(null);
            setOtherResult(await api.registrationOtherId(token, requestId, chosen.id, cleanNumber, photo, got.token));
            await refresh();
          });
          if (!ok) freshNonce();
          return ok ? 'done' : 'retry';
        }}
        stepID="id-card"
        testID="id-card-camera"
      >
        <Txt v="small" w={700}>{`${t(chosen.label)} · ${cleanNumber}`}</Txt>
        <Txt v="note">{t('id.cardTips')}</Txt>
      </CapturePage>
    );
  }

  const qrProblem = qrResult && !partly ? QR_PROBLEM[qrResult.result] : null;
  const last = status.idCheck.lastResult;
  const otherFailed: MessageKey | null = qrResult || pending ? null : last === 'name_mismatch' ? 'id.nameMismatch' : last === 'photo_expired' ? 'id.photoExpired' : last === 'failed' ? 'id.failed' : null;
  const top = (
    <>
      {status.steps.payment || status.payment.state === 'confirming' ? (
        <Note tone="ok">
          <Txt v="note" color={NOTE_FG.ok} testID="reg-id-paid">{t('id.paidNote', { amount: rupees(status.payment.amountPaise) })}</Txt>
        </Note>
      ) : null}
      {partly ? (
        <Note tone="ok">
          <Col gap={4}>
            <Txt v="h2" color={NOTE_FG.ok}>{t('idPartly.title')}</Txt>
            <Txt v="note" color={NOTE_FG.ok} testID="reg-id-partly">{status.idCheck.anotherIdRequested ? `${t('idPartly.body')} ${t('idPartly.anotherId')}` : t('idPartly.body')}</Txt>
          </Col>
        </Note>
      ) : null}
      {qrProblem ? (
        <Note tone="warn">
          <Txt v="note" color={NOTE_FG.warn} testID="id-qr-problem">{t(qrProblem)}</Txt>
        </Note>
      ) : null}
      {!qrProblem && otherFailed ? (
        <Note tone="warn">
          <Txt v="note" color={NOTE_FG.warn} testID="id-other-failed">{t(otherFailed)}</Txt>
        </Note>
      ) : null}
    </>
  );

  // Our team has it: the person sees that clearly, with the way home (owner, 26 Dec 2026).
  if (mode === 'choose' && ((pending && !busy) || (partly && status.idCheck.anotherIdRequested !== true))) {
    return (
      <StepPage
        title={title}
        kicker="Being checked"
        progress={100}
        page="waiting"
        testID="reg-id"
        footer={
          <>
            {failure}
            <Btn label="Back to home" onPress={onFinished} testID="id-home" />
            {partly ? <Btn label="Use another ID" variant="line" onPress={() => setMode('other')} testID="id-other" /> : <Btn label="Scan my Aadhaar" variant="line" onPress={() => setMode('scan')} testID="id-scan" />}
          </>
        }
      >
        <ResultHead tone="info" d={ic.clock} title={partly ? t('idPartly.title') : t('id.pendingTitle')} body={partly ? t('idPartly.body') : t('id.pendingBody')} testID={partly ? 'reg-id-partly' : 'id-pending'} />
        {partly ? null : <Note tone="info">{t('id.pendingOrQr')}</Note>}
      </StepPage>
    );
  }

  if (mode === 'other') {
    const wrong = number.length > 0 && !numberOk && cleanNumber.length >= (chosen.id === 'driving_licence' ? 8 : 10);
    return (
      <StepPage
        title="Use another ID"
        {...place}
        page="other"
        testID="reg-id"
        footer={
          <>
            {failure}
            <Btn label={t('id.next')} disabled={!numberOk || busy} onPress={() => setMode('card')} testID="id-next" />
            <Btn label="Scan my Aadhaar" variant="line" disabled={busy} onPress={() => setMode('scan')} testID="id-scan" />
          </>
        }
      >
        {top}
        <View style={styles.gap} testID="id-other-form">
          <Txt v="lbl">Which ID do you have?</Txt>
          <Seg
            options={OTHER_IDS.map((o) => t(o.label))}
            value={t(chosen.label)}
            onChange={(label) => {
              const next = OTHER_IDS.find((o) => t(o.label) === label);
              if (next) {
                setOther(next.id);
                setNumber('');
              }
            }}
          />
          <CameraDrawing d={CARD_ICON} size={70} frame="card" hint={t2('Next you take a photo of the front of your {card}', { card: t(chosen.label) })} />
          <Input label={t(chosen.numberLabel)} value={number} onChangeText={(text) => setNumber(text.toUpperCase())} maxLength={20} testID="id-number" />
          {wrong ? <Txt v="tiny" color={C.redText} w={600}>{t('id.numberWrong')}</Txt> : null}
        </View>
        <List>
          <Li left={<Tile small tone="blue">1</Tile>}>
            <Txt v="small">{rich('Only a photo of the card. <b>No selfie with the card</b>: your selfie is already taken.')}</Txt>
          </Li>
          <Li left={<Tile small tone="blue">2</Tile>}>
            <Txt v="small">Our team compares the card with your selfie, and tells you in Alerts.</Txt>
          </Li>
          <Li last left={<Tile small tone="green">3</Tile>}>
            <Txt v="small">We keep only the kind of ID and its last 4 digits. The photo is deleted after the check, in 30 days at most.</Txt>
          </Li>
        </List>
      </StepPage>
    );
  }

  return (
    <StepPage
      title={title}
      {...place}
      testID="reg-id"
      footer={
        <>
          {failure}
          <Btn label={busy ? 'Checking…' : 'Scan my Aadhaar'} disabled={busy} onPress={() => setMode('scan')} testID="id-scan" />
        </>
      }
    >
      {top}
      {busy ? <Txt v="note">{t('qr.checking')}</Txt> : null}
      <CameraDrawing d={QR_ICON} size={90} frame="qr" hint={t2('Point at the QR on your Aadhaar')} />
      <List>
        <Li
          left={
            <TileIcon d={ic.check} tone="green" size={38} />
          }
        >
          <Txt v="small">{rich('<b>Why your ID?</b> It proves you are a real person and 18 or older.')}</Txt>
        </Li>
        <Li
          last
          left={
            <TileIcon d={ic.lock} tone="blue" size={38} />
          }
        >
          <Txt v="small">Aadhaar is your choice. We keep your name, date of birth, gender, area, PIN code and only the last 4 digits. The photo inside the QR is deleted after our check, in 30 days at most. We never keep the full number or a picture of the card.</Txt>
        </Li>
      </List>
      <Txt v="link" center onPress={() => setMode('other')} style={styles.linkRow} testID="id-other">
        No Aadhaar, or QR not working? Use PAN, driving licence or voter ID
      </Txt>
      <Card variant="soft" gap={8} testID="id-privacy">
        {(
          [
            ['id.readTitle', 'id.read'],
            ['id.keptTitle', 'id.kept'],
            ['id.neverTitle', 'id.never'],
          ] as const
        ).map(([head, words]) => (
          <Txt key={head} v="tiny" muted>
            <Txt v="tiny" w={700}>{t(head)}</Txt>
            {` ${t(words)}`}
          </Txt>
        ))}
      </Card>
    </StepPage>
  );
}

// ------------------------------------------------------------------ the payment of an interview that waits

function PaymentStep({ token, requestId, status, place, onCodeExpired, refresh, onPaid }: StepProps & { onPaid: () => void }) {
  const { t, language } = useI18n();
  const api = useStepsApi();
  const blocked = status.waitingForTrade || status.stopped !== null;
  const terms = useQuery({ queryKey: ['verify', 'reg-terms', token, requestId], queryFn: () => api.registrationTerms(token, requestId), enabled: !blocked, retry: false });
  const legal = useQuery({ queryKey: ['verify', 'legal', 'job_seeker_terms', language], queryFn: () => api.legalDocument('job_seeker_terms', language), staleTime: 10 * 60_000, enabled: !blocked });
  // The pay page's own token from his status, never the UPI reference.
  const payPageToken = status.payPageToken ?? null;
  const summary = useQuery({ queryKey: ['verify', 'pay-summary', payPageToken], queryFn: () => api.paymentSummary(payPageToken!), enabled: Boolean(payPageToken) });
  const { busy, error, run } = useRun(onCodeExpired);
  const other = useRun(onCodeExpired);
  const [otherOpen, setOtherOpen] = useState(false);
  const [otherPhone, setOtherPhone] = useState('');
  const [otherSent, setOtherSent] = useState(false);
  const [noUpiApp, setNoUpiApp] = useState(false);
  const termsCodeExpired = terms.isError && isCodeExpired(terms.error);
  useEffect(() => {
    if (termsCodeExpired) onCodeExpired();
  }, [termsCodeExpired, onCodeExpired]);

  const fee = amountText(status.payment.amountPaise);
  const page = (children: ReactNode, step = 'terms') => (
    <StepPage title="Confirm your interview" {...place} page={step} testID="reg-pay">
      {children}
    </StepPage>
  );
  if (status.waitingForTrade) return page(<Note tone="warn"><Txt v="note" color={NOTE_FG.warn} testID="reg-pay-waiting-trade">{t('pay.waitingForTrade')}</Txt></Note>);
  if (terms.isError && !termsCodeExpired) return page(<ErrorBody error={terms.error} onRetry={() => void terms.refetch()} />);
  if (!terms.data) return page(<LoadingBody />);
  if (summary.data?.underReview) return page(<Note tone="warn"><Txt v="note" color={NOTE_FG.warn} testID="reg-pay-review">{t('pay.underReview')}</Txt></Note>);

  const tr = terms.data;
  const accepted = Boolean(status.termsAcceptedAt) && Boolean(payPageToken);
  const pay = summary.data?.pay ?? null;
  const minutes = summary.data?.paymentOnlyLinkMinutes ?? 15;
  const payWithUpi = async () => {
    if (!pay) return;
    setNoUpiApp(false);
    try {
      if (!isUpiUri(pay.upiUri)) throw new Error("not a UPI link");
      await Linking.openURL(pay.upiUri);
      onPaid();
    } catch {
      setNoUpiApp(true);
    }
  };
  const accept = () => {
    // Once agreed it is recorded; the box stays ticked.
    if (busy || accepted) return;
    void run(async () => {
      await api.acceptRegistrationTerms(token, requestId);
      await refresh();
    });
  };

  // Before the tick this is what the person reads first; after it the QR takes its place and this stands under it.
  const agreed = (
    <>
      <Note tone="ok">
        <Col gap={4}>
          <Txt v="note" color={NOTE_FG.ok}>{t('pay.guaranteeLine', { days: tr.guaranteeDays, amount: rupees(tr.amountPaise) })}</Txt>
          <Txt v="tiny" color={NOTE_FG.ok}>{t('pay.rules')}</Txt>
        </Col>
      </Note>
      {/* The full terms were already shown and agreed to on the permission step: only the version he agrees to again here. */}
      {legal.data?.version ? <Txt v="tiny" muted testID="reg-pay-legal">{t('verify.version', { version: legal.data.version })}</Txt> : null}
      <Tick on={accepted} onPress={accept}>
        <Txt v="tiny" w={500} testID="reg-pay-agree">{t('pay.agree')}</Txt>
      </Tick>
    </>
  );

  return page(
    <>
      <PayingTo title="Interview fee" sub="Paid once · GST included" amount={fee} pill="Not paid yet" tone="amber" />
      {accepted && pay ? null : agreed}
      <StepError text={error} testID="reg-pay-error" />
      {accepted && pay ? (
        <>
          <Card variant="focus" gap={12} testID="reg-pay-qr">
            <Txt v="h2" center>{t2('Scan to pay {amount}', { amount: amountText(pay.amountPaise) })}</Txt>
            <View style={styles.qr} accessible accessibilityLabel={t2('UPI QR code for {amount}', { amount: amountText(pay.amountPaise) })}>
              <SvgXml xml={pay.qrSvg} width={220} height={220} />
            </View>
            <Txt v="tiny" muted center>{t('pay.payee', { payee: pay.payeeName, reference: pay.upiReference })}</Txt>
            <Btn label="Pay with a UPI app" size="lg" onPress={() => void payWithUpi()} testID="reg-pay-upi" />
          </Card>
          {noUpiApp ? (
            <Note tone="warn">
              <Txt v="note" color={NOTE_FG.warn} testID="reg-pay-no-upi">{t('pay.noUpiApp')}</Txt>
            </Note>
          ) : null}
          <Btn label={t('pay.paidButton')} variant="line" onPress={onPaid} testID="reg-pay-paid" />
          <Btn label={t('pay.someoneElse')} variant="ghost" onPress={() => setOtherOpen((open) => !open)} testID="reg-pay-other" />
          {otherOpen ? (
            <Card gap={10} testID="reg-pay-other-form">
              {otherSent ? (
                <Note tone="ok">
                  <Txt v="note" color={NOTE_FG.ok} testID="reg-pay-other-sent">{t('pay.otherSent', { minutes })}</Txt>
                </Note>
              ) : (
                <>
                  <Input label={t('pay.otherPhone')} prefix="+91" value={otherPhone} onChangeText={(text) => setOtherPhone(text.replace(/\D/g, '').slice(0, 10))} keyboardType="number-pad" maxLength={12} testID="reg-pay-other-phone" />
                  <Txt v="tiny" muted>{t('pay.otherHint', { minutes })}</Txt>
                  {other.error ? <Note tone="bad">{other.error}</Note> : null}
                  <Btn
                    label={other.busy ? 'Sending…' : t('pay.otherSend')}
                    disabled={otherPhone.length !== 10 || other.busy}
                    onPress={() =>
                      void other.run(async () => {
                        await api.sendPaymentOnlyLink(token, requestId, `+91${otherPhone}`);
                        setOtherSent(true);
                      })
                    }
                    testID="reg-pay-other-send"
                  />
                </>
              )}
            </Card>
          ) : null}
          <Txt v="tiny" muted>{t('paid.noScreenshot')}</Txt>
          {agreed}
        </>
      ) : (
        <Txt v="note">{busy || summary.isLoading ? 'Loading…' : t('pay.tickFirst')}</Txt>
      )}
    </>,
    accepted && pay ? 'qr' : 'terms',
  );
}

/** After "I have paid": being checked by hand, or received as the server says. */
function PaidPage({ status, onBackToPay, onIdCheck, onFinished }: { status: RegistrationOpen; onBackToPay: () => void; onIdCheck: () => void; onFinished: () => void }) {
  const { t } = useI18n();
  const api = useStepsApi();
  const [utr, setUtr] = useState('');
  const [utrSaved, setUtrSaved] = useState(false);
  const [utrBusy, setUtrBusy] = useState(false);
  const [utrError, setUtrError] = useState<string | null>(null);
  const p = status.payment;

  if (p.state === 'confirmed') {
    const receipt = p.paymentId && status.receiptToken ? receiptUrl(apiBaseUrl(), p.paymentId, status.receiptToken) : null;
    return (
      <StepPage title="Confirm your interview" kicker="Done" progress={100} testID="reg-paid" footer={<Btn label="Back to home" onPress={onFinished} testID="reg-paid-home" />}>
        <ResultHead tone="ok" d={ic.check} title={t('paid.done', { amount: rupees(p.amountPaise) })} body={t('paid.next')} />
        {p.confirmedAt || p.guaranteeEndsAt || receipt ? (
          <Card gap={0}>
            {p.confirmedAt ? <DL k={t('paid.confirmedBy')} v={formatStampIst(p.confirmedAt)} last={!p.guaranteeEndsAt} /> : null}
            {p.guaranteeEndsAt ? <DL k={t('paid.daysEnd')} v={formatDayIst(p.guaranteeEndsAt)} last /> : null}
            {receipt ? <Btn label={t('paid.viewReceipt')} variant="line" onPress={() => void Linking.openURL(receipt)} style={{ marginTop: 10 }} testID="reg-paid-receipt" /> : null}
          </Card>
        ) : null}
      </StepPage>
    );
  }

  const payPageToken = status.payPageToken ?? null;
  const send = (page: string) => {
    setUtrBusy(true);
    setUtrError(null);
    api
      .utrHint(page, utr)
      .then(() => setUtrSaved(true))
      .catch((e: unknown) => setUtrError(stepErrorText(t, e)))
      .finally(() => setUtrBusy(false));
  };
  return (
    <StepPage title="Confirm your interview" kicker="Being checked" progress={80} testID="reg-confirming" footer={<Btn label="Back to home" variant="line" onPress={onFinished} testID="reg-confirming-home" />}>
      <ResultHead tone="wait" d={ic.clock} title="Our team is checking your payment" body={t('paid.confirmingBody')} />
      {!status.steps.idCheck ? (
        <Card variant="focus" tone="due" gap={8}>
          <Txt v="h2">{t('paid.idNextTitle')}</Txt>
          <Txt v="small" muted>{t('paid.idNext')}</Txt>
          <Btn label={t('paid.idNextButton')} onPress={onIdCheck} testID="reg-paid-id-now" />
        </Card>
      ) : null}
      {payPageToken && !utrSaved ? (
        <Card gap={10}>
          <Input label={t('paid.utrLabel')} value={utr} onChangeText={(text) => setUtr(text.replace(/\D/g, '').slice(0, 12))} keyboardType="number-pad" maxLength={14} testID="reg-paid-utr" />
          {utrError ? <Note tone="bad">{utrError}</Note> : null}
          <Btn label={utrBusy ? 'Sending…' : t('paid.utrSend')} variant="line" disabled={utr.length !== 12 || utrBusy} onPress={() => send(payPageToken)} testID="reg-paid-utr-send" />
        </Card>
      ) : null}
      {utrSaved ? <Note tone="ok">{t('paid.utrSaved')}</Note> : null}
      <Txt v="tiny" muted>{t('paid.noScreenshot')}</Txt>
      {status.currentStep === 'payment' ? <Btn label={t('paid.backToPay')} variant="ghost" onPress={onBackToPay} testID="reg-paid-back" /> : null}
    </StepPage>
  );
}

/** The dark colour of a camera view. */
const CAMERA = '#0B1E4A';

const styles = StyleSheet.create({
  gap: { gap: 14 },
  pick: { flexGrow: 1, minHeight: 96, paddingVertical: 8, paddingHorizontal: 4, borderRadius: 16, borderWidth: 2, borderColor: '#E3E9F5', backgroundColor: C.white, alignItems: 'center', justifyContent: 'center', gap: 5 },
  pickOn: { borderColor: C.blue, backgroundColor: '#EAF2FF' },
  slider: { height: 44, justifyContent: 'center' },
  sliderTrack: { height: 8, borderRadius: 4, backgroundColor: '#DDE9FC', marginHorizontal: THUMB / 2, overflow: 'hidden' },
  sliderFill: { height: 8, backgroundColor: C.blue },
  sliderRun: { position: 'absolute', left: 0, right: THUMB, top: (44 - THUMB) / 2, height: THUMB },
  sliderThumb: { position: 'absolute', width: THUMB, height: THUMB, borderRadius: THUMB / 2, backgroundColor: C.white, borderWidth: 7, borderColor: C.blue },
  pickTick: { position: 'absolute', top: 6, right: 6, width: 20, height: 20, borderRadius: 10, backgroundColor: C.blue, alignItems: 'center', justifyContent: 'center' },
  search: { minHeight: 52, borderRadius: 14, borderWidth: 1.5, borderColor: C.blue, backgroundColor: C.white, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 8 },
  searchRed: { borderWidth: 2, borderColor: C.red, backgroundColor: '#FFF4F3' },
  searchInput: { flex: 1, fontFamily: fonts.body500, fontSize: 16, color: C.navy, padding: 0 },
  idPhoto: { borderRadius: 15, overflow: 'hidden' },
  areaMap: { minHeight: 150, paddingVertical: 14, borderRadius: 14, backgroundColor: C.soft, alignItems: 'center', justifyContent: 'center' },
  areaRing: { minWidth: 170, minHeight: 120, padding: 12, borderRadius: 60, backgroundColor: 'rgba(0,85,192,0.18)', borderWidth: 2, borderStyle: 'dashed', borderColor: C.blue, alignItems: 'center', justifyContent: 'center' },
  areaPill: { backgroundColor: C.blue, borderRadius: 13, paddingVertical: 4, paddingHorizontal: 10, maxWidth: 170 },
  areaText: { fontFamily: fonts.body700, fontSize: 13.5, color: C.white, textAlign: 'center' },
  payTile: { flex: 1, minWidth: 0, alignItems: 'center', gap: 4, paddingVertical: 10, paddingHorizontal: 4, borderRadius: 14, backgroundColor: C.white, borderWidth: 1, borderColor: C.line },
  kindTile: { justifyContent: 'flex-start', paddingTop: 12, paddingHorizontal: 5 },
  calendar: { backgroundColor: C.white, borderRadius: 16, borderWidth: 1, borderColor: C.line, paddingVertical: 8, gap: 6 },
  calOff: { opacity: 0.3 },
  calGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  calHead: { width: '14.2857%', paddingVertical: 4 },
  calCell: { width: '14.2857%', height: 46, alignItems: 'center', justifyContent: 'center' },
  calDay: { width: '92%', maxWidth: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  salBar: { height: 24, justifyContent: 'center' },
  salTrack: { height: 14, borderRadius: 7, overflow: 'hidden', flexDirection: 'row' },
  salDot: { position: 'absolute', top: 0, width: 24, height: 24, borderRadius: 12, backgroundColor: C.white, borderWidth: 4, borderColor: C.navy, marginLeft: -12 },
  result: { gap: 8 },
  fee: { gap: 6, backgroundColor: C.soft, borderRadius: 14, padding: 14 },
  camera: { width: '100%', borderRadius: 26, backgroundColor: CAMERA, overflow: 'hidden' },
  cameraPicture: { width: '100%', borderRadius: 26, backgroundColor: CAMERA },
  oval: { position: 'absolute', alignSelf: 'center', height: '72%', aspectRatio: 0.76, top: '18%', borderRadius: 999, borderWidth: 3, borderColor: C.white },
  cardFrame: { position: 'absolute', left: '6%', right: '6%', top: '22%', bottom: '26%', borderRadius: 14, borderWidth: 3, borderColor: C.white },
  qrLive: { position: 'absolute', left: '14%', right: '14%', top: '8%', bottom: '18%', borderRadius: 18, borderWidth: 3, borderStyle: 'dashed', borderColor: C.cyan },
  onCamera: { position: 'absolute', left: 10, right: 10, alignItems: 'center' },
  hint: { backgroundColor: 'rgba(8,22,58,0.72)', borderRadius: 14, paddingVertical: 5, paddingHorizontal: 12 },
  drawing: { borderRadius: 26, backgroundColor: CAMERA, alignItems: 'center', justifyContent: 'center', gap: 14, paddingVertical: 20, paddingHorizontal: 16 },
  qrFrame: { width: 160, height: 160, borderWidth: 3, borderStyle: 'dashed', borderColor: C.cyan, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  cardDrawing: { width: '84%', maxWidth: 280, height: 140, borderWidth: 3, borderColor: C.white, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  qr: { alignItems: 'center', paddingVertical: 8 },
  linkRow: { paddingVertical: 12 },
});
