import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Image, Linking, Pressable, ScrollView, StyleSheet,  TextInput, useWindowDimensions, View } from 'react-native';
import { Text } from '../words';
import { SvgXml } from 'react-native-svg';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { apiBaseUrl } from '@/api/config';
import type { ProfileDetails } from '@/api/types';
import { useI18n, type MessageKey } from '@/i18n';
import { isUpiUri } from '@/sheet/links';
import { rupees } from '@/lib/money';
import { LinkCode } from '@/screens/Verify/LinkCode';
import { useCompany } from '@/screens/shared/useCompany';
import { fonts } from '@/theme';
import { stepErrorText } from '@/verify/errors';
import { OTHER_IDS, formatDob } from '@/verify/IdCheckPanel';
import { LegalBox } from '@/verify/LegalBox';
import { discardPhoto, preparePhoto, type PhotoKind } from '@/verify/photo';
import { isCodeExpired, openWithoutCode, PAGE_PASS_REQUEST_ID, receiptUrl } from '@/verify/stepsApi';
import { useStepsApi } from '@/verify/StepsApiProvider';
import type { AadhaarQrResult, OtherIdResult, OtherIdType, PhotoFile, RegistrationOpen, RegistrationStep } from '@/verify/types';
import { useRun } from '@/verify/useRun';
import { asTyped, t2 } from '../i18n';
import { formatDayIst, formatStampIst } from '../i18n/format';
import { permissionReading } from '../i18n/reading';
import { rich } from '../i18n/rich';
import { Board, Label, Word } from '../board';
import { useNav } from '../nav';
import { Between, Btn, C, Card, Chip, Col, DL, Header, Hero, Icon, IconBtn, Input, Li, List, Note, NOTE_FG, Pill, Row, Screen, Seg, Tick, Tile, Txt, ic, pageName, type Marked, type Tone } from '../ui';
import { useShowWhen } from '../fit';
import { ErrorBody, LoadingBody, amountText } from './accountParts';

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

/** A square picture choice with a name to find it by. Chosen: navy with white words. */
export function PictureTile({ label, d, on = false, onPress, testID }: { label: string; d: string; on?: boolean; onPress: () => void; testID: string }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }} style={[styles.pick, on ? styles.pickOn : null]} testID={testID}>
      <Icon d={d} size={28} color={on ? C.white : C.navy} />
      <Txt v="tiny" w={on ? 700 : 600} center color={on ? C.white : C.navy}>
        {label}
      </Txt>
    </Pressable>
  );
}

/** A list to pick from: lines between the rows, a navy line on top. It scrolls inside the page when `max` is given. */
export function PickList({ max, children, testID }: { max?: number; children?: ReactNode; testID?: string }) {
  return (
    <View style={styles.rows} testID={testID}>
      {max ? (
        <ScrollView style={{ maxHeight: max }} nestedScrollEnabled keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
      ) : (
        children
      )}
    </View>
  );
}

interface PickRowProps {
  label: string;
  /** A second line under the name ("also called: chef"). */
  sub?: string | null;
  /** At the end of the line: a PIN code, a city. */
  right?: string;
  on?: boolean;
  /** Words the person typed themselves, offered as a choice: a plus in front. */
  add?: boolean;
  onPress?: () => void;
  testID?: string;
}

/** One line of a list to pick from. Chosen: navy with white words. Give `label` in the app's language when it is a sentence with a name in it. */
export function PickRow({ label, sub, right, on = false, add = false, onPress, testID }: PickRowProps) {
  const ink = on ? C.white : C.navy;
  return (
    <Pressable onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? 'button' : undefined} accessibilityState={onPress ? { selected: on } : undefined} style={[styles.row, on ? styles.rowOn : null]} testID={testID}>
      {add ? <Icon d={ic.plus} size={20} color={ink} sw={2.6} /> : null}
      <Col grow>
        <Txt v="small" w={on || add ? 700 : 600} color={ink}>{label}</Txt>
        {sub ? <Txt v="cap" color={on ? C.onHero : C.grey}>{sub}</Txt> : null}
      </Col>
      {right ? <Txt v="tiny" color={on ? C.onHero : C.grey}>{right}</Txt> : null}
      {on ? <Icon d={ic.check} size={18} color={C.white} sw={3} /> : null}
    </Pressable>
  );
}

/** The head of a group inside a list to pick from. */
export function PickHead({ children }: { children: string }) {
  return (
    <View style={styles.rowHead}>
      <Label>{children}</Label>
    </View>
  );
}

/** What was picked, to take away with one tap: navy with white words and a cross. */
export function Picked({ label, onRemove, removeLabel }: { label: string; onRemove?: () => void; removeLabel?: string }) {
  const inside = (
    <>
      <Txt v="small" w={700} color={C.white} style={{ flexShrink: 1 }}>{label}</Txt>
      {onRemove ? <Icon d={ic.x} size={16} color={C.white} sw={2.8} /> : null}
    </>
  );
  return onRemove ? (
    <Pressable onPress={onRemove} accessibilityRole="button" accessibilityLabel={removeLabel} style={styles.picked}>{inside}</Pressable>
  ) : (
    <View style={styles.picked}>{inside}</View>
  );
}

/** A choice with a second line under its name (a shift, a kind of job). Chosen: navy with white words. */
export function ChoiceCard({ label, sub, on, onPress }: { label: string; sub: string; on: boolean; onPress: () => void }) {
  return (
    <Chip label={label} block on={on} onPress={onPress} style={{ minHeight: 62 }}>
      <Col grow>
        <Txt v="small" w={700}>{label}</Txt>
        <Txt v="cap" muted>{sub}</Txt>
      </Col>
    </Chip>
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

/** A box to type a search in: the same box as every field, with the glass in front. */
export function SearchField({ label, placeholder, value, onChangeText, onFocus, bad = false, testID }: SearchFieldProps) {
  const spot = useShowWhen(bad);
  return (
    <View ref={spot} collapsable={false} style={[styles.search, bad ? styles.searchRed : null]} testID={bad && testID ? `${testID}-red` : undefined}>
      <Icon d={ic.search} size={20} color={bad ? C.red : C.navy} sw={2.4} />
      <TextInput testID={testID} accessibilityLabel={t2(label)} value={value} onChangeText={onChangeText} onFocus={onFocus} placeholder={t2(placeholder)} placeholderTextColor={C.peg} style={styles.searchInput} />
    </View>
  );
}

/** An area's name where a map would stand: Laboura keeps the area, never the exact place. */
export function AreaRing({ area }: { area: string }) {
  return (
    <View style={styles.areaMap} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Icon d={ic.pin} size={24} />
      <Txt v="h2" center>{area}</Txt>
    </View>
  );
}

// ------------------------------------------------------------------ salary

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
  /** The server's usual pay for this work, for a month. */
  usual?: { minPaise: number; maxPaise: number; work: string } | null;
  /** Where the first tap on + or − starts: the pay hoped for starts at the lowest one, never under it. */
  from?: number | null;
  bad?: Marked;
  wrong?: string | null;
  testID: string;
}

const RUPEE = 100;

/** One pay: − and + around the amount, which can also be typed, over a line that shows where it stands in the usual pay. */
export function SalaryCard({ label, paise, onChange, daily, usual = null, from = null, bad = false, wrong = null, testID }: SalaryCardProps) {
  const step = (daily ? 50 : 1000) * RUPEE;
  const start = from ?? usual?.minPaise ?? (daily ? 500 : 15_000) * RUPEE;
  const move = (by: number) => onChange(paise === null ? start : Math.max(step, Math.min(999_999 * RUPEE, paise + by)));
  const dot = usual && paise !== null ? (`${salaryDot(paise, usual)}%` as const) : null;
  return (
    <Col gap={10}>
      <Row gap={8} align="flex-end">
        <IconBtn d="M5 12h14" label={t2('Lower: {what}', { what: t2(label) })} onPress={() => move(-step)} light />
        <Col grow>
          <Input label={label} prefix="₹" value={paise ? String(Math.round(paise / RUPEE)) : ''} onChangeText={(text) => onChange(typedPaise(text))} keyboardType="number-pad" maxLength={6} bad={bad} wrong={wrong} testID={testID} />
        </Col>
        <IconBtn d={ic.plus} label={t2('Raise: {what}', { what: t2(label) })} onPress={() => move(step)} light />
      </Row>
      {usual ? (
        <Col gap={4}>
          <View style={styles.salBar} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <View style={styles.salTrack} />
            {dot ? <View style={[styles.salDot, { left: dot }]} /> : null}
          </View>
          <Between gap={6} align="flex-start">
            <Txt v="tiny" w={700}>{rupees(usual.minPaise)}</Txt>
            <Txt v="tiny" muted center style={{ flex: 1 }}>What businesses pay</Txt>
            <Txt v="tiny" w={700}>{rupees(usual.maxPaise)}</Txt>
          </Between>
        </Col>
      ) : null}
    </Col>
  );
}

function typedPaise(text: string): number | null {
  const digits = text.replace(/\D/g, '').slice(0, 6);
  return digits && Number(digits) > 0 ? Number(digits) * RUPEE : null;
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

/**
 * The person's or the shop's own Board: what it is and whether it is checked on top, the name painted big, then their own
 * answers. No drawn face and no empty picture: a photo is shown only where there is one.
 */
export function LabouraCard({ kind, verified, name, line1, line2, chips = [], foot = [] }: LabouraCardProps) {
  const words = foot.filter((word) => word !== '');
  return (
    <Board accessibilityLabel={`${name}. ${t2(kind)}`}>
      <View style={styles.idTop}>
        <Label style={{ flexShrink: 1 }}>{kind}</Label>
        <Label style={{ flexShrink: 1 }}>{verified ? 'VERIFIED' : 'Not verified yet'}</Label>
      </View>
      <Word size={56} style={{ marginTop: 8 }}>{asTyped(name)}</Word>
      {line1 ? <Txt w={700} style={{ marginTop: 6 }}>{line1}</Txt> : null}
      {line2 ? <Txt>{line2}</Txt> : null}
      {chips.map((chip) => (
        <Txt key={chip} w={600}>{chip}</Txt>
      ))}
      {words.length > 0 ? (
        <View style={styles.idFoot}>
          {words.map((word) => (
            <Txt key={word} v="tiny" style={{ flexShrink: 1 }}>{word}</Txt>
          ))}
        </View>
      ) : null}
    </Board>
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
  const line2 = [card.area, card.travelKm ? t2('up to {n} km from home', { n: card.travelKm }) : null].filter(Boolean).join(' · ') || undefined;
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

type ResultTone = 'ok' | 'wait' | 'info' | 'bad';

/** A result, painted on a navy plate: what happened, and one sentence. Something that went wrong stands in red on the page. */
export function ResultHead({ tone, title, body, testID }: { tone: ResultTone; d?: string; title: string; body?: string | null; testID?: string }) {
  if (tone === 'bad') {
    return (
      <View style={styles.resultBad} testID={testID}>
        <Text accessibilityRole="header" style={[pageName(t2(title)), { color: C.red }]}>{t2(title)}</Text>
        {body ? <Txt color={C.redText}>{body}</Txt> : null}
      </View>
    );
  }
  return (
    <Hero gap={8} testID={testID}>
      <Text accessibilityRole="header" style={[pageName(t2(title)), { color: C.white }]}>{t2(title)}</Text>
      {body ? <Txt color={C.onHero}>{body}</Txt> : null}
    </Hero>
  );
}

/** Numbered lines under a head: how something works, or what a fee pays for. */
export function Numbered({ title, lead, items, testID }: { title: string; lead?: string; items: readonly { title: string; body: string }[]; testID?: string }) {
  return (
    <Col gap={8} testID={testID}>
      <Txt v="h2">{title}</Txt>
      {lead ? <Txt v="small" muted>{lead}</Txt> : null}
      <List>
        {items.map((item, i) => (
          <Li key={item.title} last={i === items.length - 1} left={<Tile small>{String(i + 1)}</Tile>} title={item.title} sub={item.body} />
        ))}
      </List>
    </Col>
  );
}

/** The registered company, only when the server names it with its number or office. */
export function CompanyHead() {
  const company = useCompany();
  if (!company.cin && !company.registeredOffice) return null;
  return (
    <Col gap={4}>
      <Row wrap gap={8} style={{ justifyContent: 'space-between' }}>
        <Txt v="small" muted>Paying to</Txt>
        {company.cin ? <Pill tone="green">Registered company</Pill> : null}
      </Row>
      <Txt v="h2">{asTyped(company.legalName)}</Txt>
      <Txt v="tiny" muted>{[company.cin ? `CIN ${company.cin}` : null, company.registeredOffice].filter(Boolean).join(' · ')}</Txt>
    </Col>
  );
}

/** Who is paid, what the money is for, where it stands and the amount: between two navy lines, like a bill. */
export function PayingTo({ title, sub, amount, pill, tone, testID, children }: { title: string; sub?: string; amount: string | null; pill: string | null; tone: Tone; testID?: string; children?: ReactNode }) {
  return (
    <View style={styles.bill} testID={testID}>
      <CompanyHead />
      <View style={styles.fee}>
        <Row wrap gap={8} style={{ justifyContent: 'space-between' }}>
          <Txt v="h2" style={{ flexShrink: 1 }}>{title}</Txt>
          {pill ? <Pill tone={tone}>{pill}</Pill> : null}
        </Row>
        {sub ? <Txt v="tiny" muted>{sub}</Txt> : null}
        {amount ? <Txt v="big" size={34}>{amount}</Txt> : null}
      </View>
      {children}
    </View>
  );
}

// ------------------------------------------------------------------ the job seeker's own steps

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
            <Txt v="link" onPress={() => nav.go('X2Help')} testID="j9-help">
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
const STEP_GO: Record<StepKey, string> = { consent: 'Give my permission', selfie: 'Start with my selfie', id: 'Check my ID now', payment: 'Go to the payment' };

/** What is done and what is next, with the reason for each step (the design's first page). */
function StepList({ status, step, order, title, onContinue, onLater }: { status: RegistrationOpen; step: RegistrationStep; order: readonly StepKey[]; title: string; onContinue: () => void; onLater: () => void }) {
  const { t } = useI18n();
  const isDone: Record<StepKey, boolean> = { consent: status.steps.consent, selfie: status.steps.selfie, id: status.steps.idCheck, payment: status.steps.payment };
  const left = order.filter((key) => !isDone[key]).length;
  const next = STEP_OF[step] ?? 'id';
  const pays = order.includes('payment');
  // A tag only where something happened; a step still to do needs none.
  const stateOf = (key: StepKey): { pill: string; tone: Tone } | null => {
    if (isDone[key]) return { pill: 'Done', tone: 'green' };
    if (key === 'payment' && status.payment.state === 'failed') return { pill: t('reg.lastTryFailed'), tone: 'amber' };
    if (key === 'payment' && status.payment.state === 'confirming') return { pill: 'Being checked', tone: 'blue' };
    return null;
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
      <Hero gap={8}>
        <Pill tone="orange">{pays ? 'Before your interview' : 'For your Laboura ID'}</Pill>
        <Txt v="title">{t2(pays ? '{name}, you are close. Finish these to confirm your interview.' : '{name}, let us get your profile ready.', { name: status.firstName })}</Txt>
        <Txt v="hs">Each step is saved as soon as you finish it, so you can stop and come back.</Txt>
      </Hero>
      <List>
        {order.map((key, i) => {
          const state = stateOf(key);
          return (
            <Li key={key} last={i === order.length - 1} left={<Tile small tone={isDone[key] ? 'green' : 'blue'}>{String(i + 1)}</Tile>}>
              <Row wrap gap={6} style={{ justifyContent: 'space-between' }}>
                <Txt v="small" w={700} style={{ flexShrink: 1 }}>{STEP_TITLE[key]}</Txt>
                {state ? <Pill tone={state.tone}>{state.pill}</Pill> : null}
              </Row>
              <Txt v="tiny" muted>{key === 'payment' ? t2('The interview fee of {amount}, paid once, for up to 3 interviews.', { amount: rupees(status.payment.amountPaise) }) : STEP_WHY[key]}</Txt>
            </Li>
          );
        })}
      </List>
      <Txt v="note">{rich('Once your ID is checked, your Laboura ID says <b>VERIFIED</b>.')}</Txt>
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
          {!allRequired ? <Txt v="tiny" muted center>{t('verify.needAll')}</Txt> : null}
          <Btn label={busy ? 'Please wait…' : t('verify.agreeContinue')} disabled={!allRequired || busy} onPress={agree} testID="reg-consent-agree" />
        </>
      }
    >
      <Txt v="note">{t('consent.intro')}</Txt>
      <LegalBox summaryHtml={d.summaryHtml} bodyHtml={d.bodyHtml} version={d.version} testID="reg-consent-legal" />
      {given.size > 0 ? <Txt v="tiny" muted>{t('verify.givenNote')}</Txt> : null}
      {d.consents.map((c) => {
        const words = permissionReading(c) ?? c;
        if (given.has(c.purpose)) {
          return (
            <View key={c.purpose} style={styles.given} testID={`reg-consent-given-${c.purpose}`}>
              <Row wrap gap={8} style={{ justifyContent: 'space-between' }}>
                <Txt v="small" w={700} style={{ flexShrink: 1 }}>{words.title}</Txt>
                <Pill tone="green">{t('verify.given')}</Pill>
              </Row>
              <Txt v="tiny" muted>{words.description}</Txt>
            </View>
          );
        }
        const optional = c.required || c.title.includes('(optional)') ? '' : ` ${t2('(if you want)')}`;
        return (
          <Tick key={c.purpose} on={ticked[c.purpose] === true} onPress={() => setTicked((prev) => ({ ...prev, [c.purpose]: prev[c.purpose] !== true }))}>
            <Txt v="tiny" w={500} testID={`reg-consent-tick-${c.purpose}`}>{`${words.title}${optional}: ${words.description}`}</Txt>
          </Tick>
        );
      })}
      {d.consents.some((c) => permissionReading(c)) ? (
        <Col gap={6} testID="reg-consent-english">
          <Txt v="tiny" muted>This is the English text in your language, to help you read it. You agree to the English text.</Txt>
          <Txt v="link" onPress={() => setEnglish((on) => !on)} style={styles.linkRow} testID="reg-consent-english-toggle">{english ? 'Hide the English text' : 'See the English text'}</Txt>
          {english ? d.consents.map((c) => <Txt key={c.purpose} v="tiny">{`${c.title}: ${c.description}`}</Txt>) : null}
        </Col>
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
    <Col gap={8} testID={testID}>
      <Txt v="title">{t('camera.permissionTitle')}</Txt>
      <Txt muted>{t('camera.permissionBody')}</Txt>
    </Col>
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
      <Txt v="small" w={700}>{['Good light', 'No cap', 'No sunglasses', 'Only you'].map((words) => t2(words)).join(' · ')}</Txt>
      <Txt v="note">{rich('<b>Why a selfie?</b> The business can recognise you at the interview. It goes on your Laboura ID.')}</Txt>
    </CapturePage>
  );
}

/** Reads the Secure QR on an Aadhaar card. Only the QR's text leaves the phone, once; no photo is taken. */
function ScanPage({ place, onText, onCancel }: { place: Place; onText: (text: string) => void; onCancel: () => void }) {
  const { t } = useI18n();
  const box = useCameraBox(true);
  const [permission, requestPermission] = useCameraPermissions();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const done = useRef(false);
  const back = <Btn label={t('camera.back')} variant="line" onPress={onCancel} testID="qr-back" />;

  if (!permission) {
    return (
      <StepPage title="Check your ID" {...place} page="scan" footer={back}>
        <View style={[styles.camera, box]} />
      </StepPage>
    );
  }
  if (!permission.granted) {
    return (
      <StepPage
        title="Check your ID"
        {...place}
        page="scan"
        footer={
          <>
            {permission.canAskAgain ? (
              <Btn label={t('camera.allow')} onPress={() => void requestPermission()} testID="qr-allow" />
            ) : (
              <Btn label={t('camera.openSettings')} onPress={() => void Linking.openSettings()} testID="qr-settings" />
            )}
            {back}
          </>
        }
      >
        <CameraAsk testID="qr-permission" />
      </StepPage>
    );
  }
  return (
    <StepPage title="Check your ID" {...place} page="scan" testID="qr-scanner" footer={back}>
      <View style={[styles.camera, box]}>
        <CameraView
          key={attempt}
          style={StyleSheet.absoluteFill}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onMountError={() => setFailed(true)}
          onCameraReady={() => setFailed(false)}
          onBarcodeScanned={(result) => {
            if (done.current || !result.data) return;
            done.current = true;
            onText(result.data);
          }}
          testID="qr-camera"
        />
        <View pointerEvents="none" style={styles.qrLive} />
        <View pointerEvents="none" style={[styles.onCamera, { bottom: 14 }]}>
          <Hint>{t2('Point at the QR on your Aadhaar')}</Hint>
        </View>
      </View>
      {failed ? <CameraFailed onRetry={() => setAttempt((n) => n + 1)} /> : null}
      <Txt v="note">{t('qr.tips')}</Txt>
      <Txt v="tiny" muted>{t('qr.noPhoto')}</Txt>
    </StepPage>
  );
}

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
          <View>
            <Txt v="h2">Your ID says</Txt>
            <DL k={t('qr.name')} v={asTyped(person.name)} />
            <DL k={t('qr.dob')} v={formatDob(person.dateOfBirth)} />
            {gender ? <DL k={t('qr.gender')} v={t(gender)} /> : null}
          </View>
        ) : null}
      </StepPage>
    );
  }

  if (mode === 'scan') {
    return (
      <ScanPage
        place={place}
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
          <Li left={<Tile small>1</Tile>}>
            <Txt v="small">{rich('Only a photo of the card. <b>No selfie with the card</b>: your selfie is already taken.')}</Txt>
          </Li>
          <Li left={<Tile small>2</Tile>}>
            <Txt v="small">Our team compares the card with your selfie, and tells you in Alerts.</Txt>
          </Li>
          <Li last left={<Tile small>3</Tile>}>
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
      <Txt v="small">{rich('<b>Why your ID?</b> It proves you are a real person and 18 or older.')}</Txt>
      <Txt v="note">Aadhaar is your choice. We keep your name, date of birth, gender, area, PIN code and only the last 4 digits. The photo inside the QR is deleted after our check, in 30 days at most. We never keep the full number or a picture of the card.</Txt>
      <Txt v="link" center onPress={() => setMode('other')} style={styles.linkRow} testID="id-other">
        No Aadhaar, or QR not working? Use PAN, driving licence or voter ID
      </Txt>
      <View style={styles.fine} testID="id-privacy">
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
      </View>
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
          <Card gap={12} testID="reg-pay-qr">
            <Txt v="title" center>{t2('Scan to pay {amount}', { amount: amountText(pay.amountPaise) })}</Txt>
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
            <Col gap={10} testID="reg-pay-other-form">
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
                    variant="line"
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
            </Col>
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
          <View>
            {p.confirmedAt ? <DL k={t('paid.confirmedBy')} v={formatStampIst(p.confirmedAt)} /> : null}
            {p.guaranteeEndsAt ? <DL k={t('paid.daysEnd')} v={formatDayIst(p.guaranteeEndsAt)} /> : null}
            {receipt ? <Btn label={t('paid.viewReceipt')} variant="line" onPress={() => void Linking.openURL(receipt)} style={{ marginTop: 10 }} testID="reg-paid-receipt" /> : null}
          </View>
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
        <Col gap={8} style={styles.given}>
          <Txt v="h2">{t('paid.idNextTitle')}</Txt>
          <Txt v="small" muted>{t('paid.idNext')}</Txt>
          <Btn label={t('paid.idNextButton')} onPress={onIdCheck} testID="reg-paid-id-now" />
        </Col>
      ) : null}
      {payPageToken && !utrSaved ? (
        <Col gap={10}>
          <Input label={t('paid.utrLabel')} value={utr} onChangeText={(text) => setUtr(text.replace(/\D/g, '').slice(0, 12))} keyboardType="number-pad" maxLength={14} testID="reg-paid-utr" />
          {utrError ? <Note tone="bad">{utrError}</Note> : null}
          <Btn label={utrBusy ? 'Sending…' : t('paid.utrSend')} variant="line" disabled={utr.length !== 12 || utrBusy} onPress={() => send(payPageToken)} testID="reg-paid-utr-send" />
        </Col>
      ) : null}
      {utrSaved ? <Note tone="ok">{t('paid.utrSaved')}</Note> : null}
      <Txt v="tiny" muted>{t('paid.noScreenshot')}</Txt>
      {status.currentStep === 'payment' ? <Btn label={t('paid.backToPay')} variant="ghost" onPress={onBackToPay} testID="reg-paid-back" /> : null}
    </StepPage>
  );
}

const styles = StyleSheet.create({
  gap: { gap: 14 },
  pick: { minHeight: 88, paddingVertical: 8, paddingHorizontal: 4, borderRadius: 4, borderWidth: 2, borderColor: C.navy, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center', gap: 6 },
  pickOn: { backgroundColor: C.navy },
  rows: { borderTopWidth: 2, borderColor: C.navy },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingVertical: 8, paddingHorizontal: 12, borderBottomWidth: 1.5, borderBottomColor: C.line, backgroundColor: C.white },
  rowOn: { backgroundColor: C.navy, borderBottomColor: C.navy },
  rowHead: { paddingTop: 14, paddingBottom: 6, paddingHorizontal: 12, borderBottomWidth: 2, borderBottomColor: C.navy },
  picked: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, borderRadius: 4, paddingVertical: 6, paddingHorizontal: 14, backgroundColor: C.navy, maxWidth: '100%' },
  search: { minHeight: 54, borderRadius: 4, borderWidth: 2, borderColor: C.navy, backgroundColor: C.white, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 8 },
  searchRed: { borderWidth: 2.5, borderColor: C.red, backgroundColor: C.red100 },
  searchInput: { flex: 1, minHeight: 50, fontFamily: fonts.body600, fontSize: 18, color: C.navy, padding: 0 },
  idTop: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 12, rowGap: 2 },
  idFoot: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 12, rowGap: 2, marginTop: 10 },
  areaMap: { paddingVertical: 20, borderRadius: 5, borderWidth: 1.5, borderStyle: 'dashed', borderColor: C.peg, alignItems: 'center', justifyContent: 'center', gap: 6 },
  salBar: { height: 18, justifyContent: 'center' },
  salTrack: { height: 6, backgroundColor: C.unlit },
  salDot: { position: 'absolute', top: 0, width: 10, height: 18, backgroundColor: C.navy, marginLeft: -5 },
  resultBad: { gap: 8, borderWidth: 2.5, borderColor: C.red, backgroundColor: C.red100, borderRadius: 5, paddingVertical: 16, paddingHorizontal: 18 },
  bill: { gap: 12, borderTopWidth: 2, borderBottomWidth: 2, borderColor: C.navy, paddingVertical: 14 },
  fee: { gap: 4 },
  given: { gap: 4, paddingVertical: 12, borderTopWidth: 1.5, borderBottomWidth: 1.5, borderColor: C.line },
  fine: { gap: 8, paddingTop: 12, borderTopWidth: 1.5, borderColor: C.line },
  camera: { width: '100%', borderRadius: 5, backgroundColor: C.navy, overflow: 'hidden' },
  cameraPicture: { width: '100%', borderRadius: 5, backgroundColor: C.navy },
  // The shape of a face, to stand in: a guide for the camera, not an ornament.
  oval: { position: 'absolute', alignSelf: 'center', height: '72%', aspectRatio: 0.76, top: '18%', borderRadius: 999, borderWidth: 3, borderColor: C.white },
  cardFrame: { position: 'absolute', left: '6%', right: '6%', top: '22%', bottom: '26%', borderRadius: 5, borderWidth: 3, borderColor: C.white },
  qrLive: { position: 'absolute', left: '14%', right: '14%', top: '8%', bottom: '18%', borderRadius: 5, borderWidth: 3, borderStyle: 'dashed', borderColor: C.white },
  onCamera: { position: 'absolute', left: 10, right: 10, alignItems: 'center' },
  hint: { backgroundColor: C.navy, borderRadius: 2, paddingVertical: 5, paddingHorizontal: 12 },
  drawing: { borderRadius: 5, backgroundColor: C.navy, alignItems: 'center', justifyContent: 'center', gap: 14, paddingVertical: 20, paddingHorizontal: 16 },
  qrFrame: { width: 160, height: 160, borderWidth: 3, borderStyle: 'dashed', borderColor: C.white, borderRadius: 5, alignItems: 'center', justifyContent: 'center' },
  cardDrawing: { width: '84%', maxWidth: 280, height: 140, borderWidth: 3, borderColor: C.white, borderRadius: 5, alignItems: 'center', justifyContent: 'center' },
  qr: { alignItems: 'center', paddingVertical: 8 },
  linkRow: { paddingVertical: 12 },
});
