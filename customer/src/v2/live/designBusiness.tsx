import { useState, type ReactNode } from 'react';
import { Image, Pressable, StyleSheet, Text, TextInput, View, type StyleProp, type ViewStyle } from 'react-native';
import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import type { PeopleCount } from '@/api/interest';
import { queryKeys } from '@/api/queryClient';
import type { BusinessContactRole, BusinessHome, BusinessInterview, DetailsValue, VacancyStatus } from '@/api/types';
import { v3bQueryKeys, type HiringAnswer, type HiringVacancy } from '@/api/v3b';
import { useAuth } from '@/auth/AuthProvider';
import { routes } from '@/navigation/routes';
import { useUnreadCount } from '@/push/unread';
import { fonts } from '@/theme';
import { asTyped, t2, t2Join } from '../i18n';
import { formatDayIst, formatStampIst, formatTimeIst } from '../i18n/format';
import { useNav } from '../nav';
import { Btn, C, Card, Col, Header, Icon, Li, List, Logo, Pill, Row, Screen, Sec, Seg, Tabs, Tile, Txt, ic, tileFg, type Marked, type Tone } from '../ui';
import { useShowWhen } from '../fit';
import { ErrorBody, LoadingBody, OtherProfiles, amountText, isBusinessOwner, maskedMobile, useMyProfile } from './accountParts';
import { VACANCY_WORDS, countsLine, interviewWords, payLine, peopleWord, shownStatus } from './bizParts';
import { businessKindWords, yearsWords } from './interestParts';
import { LanguageRow } from './LanguageRow';
import { useMeetingsOn } from './payParts';
import { paymentWords } from './paymentWords';

/**
 * The drawing of the connected business screens, piece by piece as in the approved design (screens/B2Home to
 * B8Setup and Q6Vacancy): the business card, the vacancy card, the interview card, the calm empty card, and the whole
 * Account page of a business. Every value is what the owner typed or what Laboura's server answered; a piece with no
 * value behind it is not drawn.
 */

// ------------------------------------------------------------------ pictures

/** The design's drawings that the shared icons do not have. */
export const pic = {
  shop: 'M3 9l1.5-5h15L21 9M4 9v11h16V9M3 9h18M10 20v-5h4v5',
  pot: 'M6 13a6 6 0 1 1 12 0v6H6zM4 19h16',
  talk: 'M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v5H5a1 1 0 0 1-1-1zM20 14h-3v5h2a1 1 0 0 0 1-1z',
  words: 'M4 5h10M9 3v2M6 5c1 4 4 7 8 8M12 5c-1 4-4 7-8 8',
  ask: 'M12 8v5M12 16h.01M12 3l9 16H3z',
} as const;

/** The little picture of a kind of work: a pot for kitchen work, a bag for the rest. */
export function workIcon(trade: string): string {
  return /cook|chef|kitchen|bakery|barista/i.test(trade) ? pic.pot : ic.briefcase;
}

export function IconTile({ d, tone = 'blue', small, size }: { d: string; tone?: Tone; small?: boolean; size?: number }) {
  return (
    <Tile tone={tone} small={small} size={size}>
      <Icon d={d} size={size ? Math.round(size * 0.44) : small ? 18 : 22} color={tileFg(tone)} sw={2} />
    </Tile>
  );
}

/** The design's ring: a round box with a coloured edge and a few words in it. It grows with large letters. */
export function Ring({ size, edge, color, children }: { size: number; edge: number; color: string; children?: ReactNode }) {
  return <View style={[st.ring, { minWidth: size, minHeight: size, borderWidth: edge, borderColor: color }]}>{children}</View>;
}

/** A person's picture: the photo when the server sent one, else the first letter of the name. Never a drawn face. */
export function Face({ name, photoUrl, w = 52, h = 58, radius = 14, style }: { name: string; photoUrl?: string | null; w?: number; h?: number; radius?: number; style?: StyleProp<ViewStyle> }) {
  const [broken, setBroken] = useState<string | null>(null);
  const letter = Array.from(name.trim())[0]?.toUpperCase() ?? '';
  return (
    <View style={[st.face, { width: w, height: h, borderRadius: radius }, style]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {photoUrl && broken !== photoUrl ? (
        <Image source={{ uri: photoUrl }} style={{ width: w, height: h }} onError={() => setBroken(photoUrl)} />
      ) : letter ? (
        <Text allowFontScaling={false} style={{ fontFamily: fonts.display800, fontSize: Math.round(Math.min(w, h) * 0.42), color: C.blue }}>
          {letter}
        </Text>
      ) : (
        <Icon d={ic.user} size={Math.round(w * 0.5)} color={C.blue} sw={2} />
      )}
    </View>
  );
}

/** The day of an interview as the design draws it: the weekday, the number, the month. */
export function DateBlock({ iso }: { iso: string }) {
  const [weekday = '', day = '', ...month] = formatDayIst(iso).split(' ');
  return (
    <View style={st.date}>
      <Txt v="cap" w={700} color={C.blue}>{weekday}</Txt>
      <Txt v="big" color={C.blue}>{day}</Txt>
      <Txt v="cap" w={600} color={C.blue}>{month.join(' ')}</Txt>
    </View>
  );
}

// ------------------------------------------------------------------ boxes

/** Nothing to show yet: a picture, what is empty and what will show here. Calm, never an error. */
export function CalmCard({ d, title, body, children, testID }: { d: string; title: string; body?: string; children?: ReactNode; testID?: string }) {
  return (
    <Card gap={10} style={st.calm} testID={testID}>
      <IconTile d={d} size={64} />
      <Txt v="h2" center>{title}</Txt>
      {body ? <Txt v="small" muted center>{body}</Txt> : null}
      {children}
    </Card>
  );
}

/** One line that leads on, with a picture in front: the design's row card. */
export function RowCard({ d, tone, title, sub, right, onPress, testID }: { d: string; tone?: Tone; title: string; sub?: string; right?: ReactNode; onPress?: () => void; testID?: string }) {
  return (
    <Card row onPress={onPress} testID={testID}>
      <IconTile d={d} tone={tone} />
      <Col gap={2} grow>
        <Txt v="small" w={700}>{title}</Txt>
        {sub ? <Txt v="tiny" muted>{sub}</Txt> : null}
      </Col>
      {right}
      {onPress ? <Icon d={ic.chev} size={18} color="#7385A8" sw={2.4} /> : null}
    </Card>
  );
}

/** The search field of the design: a blue edge and a magnifier in front. */
export function SearchField({ value, placeholder, onChangeText, bad = false, testID }: { value: string; placeholder: string; onChangeText: (text: string) => void; bad?: Marked; testID?: string }) {
  const spot = useShowWhen(bad);
  return (
    <View ref={spot} collapsable={false} style={[st.search, bad ? { borderWidth: 2, borderColor: C.red, backgroundColor: '#FFF4F3' } : null]} testID={bad && testID ? `${testID}-red` : undefined}>
      <Icon d={ic.search} size={20} color={bad ? C.red : C.blue} sw={2} />
      <TextInput testID={testID} accessibilityLabel={t2(placeholder)} value={value} placeholder={t2(placeholder)} placeholderTextColor="#6B7CA0" onChangeText={onChangeText} style={st.searchText} />
    </View>
  );
}

/** The number of a step, or the green tick once it is done. */
export function StepTile({ n, done }: { n: number; done: boolean }) {
  return done ? (
    <Tile small tone="green">
      <Icon d={ic.check} size={18} color={tileFg('green')} sw={3} />
    </Tile>
  ) : (
    <Tile small tone="blue">
      {String(n)}
    </Tile>
  );
}

// ------------------------------------------------------------------ an interview

/** One interview: its day, the person as a business may see them, the time, and where it stands. */
export function InterviewCard({ iv, past = false, onPress, testID }: { iv: BusinessInterview; past?: boolean; onPress?: () => void; testID: string }) {
  const words = interviewWords(iv, past);
  const who = iv.candidate;
  const name = who.firstName ? asTyped(who.firstName) : t2('A person');
  const work = t2Join([who.trade ?? iv.trade, yearsWords(who.yearsExperience)], ' · ');
  return (
    <Card onPress={onPress} testID={testID}>
      <Row gap={12} align="flex-start">
        <DateBlock iso={iv.startsAt} />
        <Col gap={4} grow>
          <Txt w={700}>{who.age === null ? name : `${name}, ${who.age}`}</Txt>
          {work ? <Txt v="small" muted>{work}</Txt> : null}
          <Txt v="small" muted>{t2Join([formatTimeIst(iv.startsAt), iv.vacancyCode], ' · ')}</Txt>
          <Pill tone={words.tone}>{words.pill}</Pill>
        </Col>
        {who.photoUrl ? <Face name={who.firstName} photoUrl={who.photoUrl} /> : null}
      </Row>
    </Card>
  );
}

// ------------------------------------------------------------------ a vacancy

/** How many people a live vacancy has, in one line; null while nobody counted them. */
export function peopleLine(count: PeopleCount | null): string | null {
  if (count === null) return null;
  if (count.suit === 0) return t2('No one suits it yet. We keep looking.');
  const suit = t2(count.suit === 1 ? '1 person suits it' : '{n} people suit it', { n: count.suit });
  return count.theyInterested === 0 ? suit : `${suit} · ${t2(count.theyInterested === 1 ? '1 wants this job' : '{n} want this job', { n: count.theyInterested })}`;
}

interface VacancyCardProps {
  trade: string;
  role?: string | null;
  openings: number | null;
  /** After the number of people: how many are filled. */
  sub?: string | null;
  pay: string | null;
  status: VacancyStatus;
  /** A live vacancy: how many people it has. Null: not known. */
  people?: PeopleCount | null;
  onPress?: () => void;
  testID?: string;
  /** The one button at the bottom. */
  action?: { label: string; onPress: () => void; testID: string } | null;
}

/** One vacancy, the same everywhere: the work, where it stands, the pay, who suits it, and the one thing to do next. */
export function VacancyCard({ trade, role = null, openings, sub, pay, status, people = null, onPress, testID, action = null }: VacancyCardProps) {
  const over = status === 'closed' || status === 'filled';
  const waiting = status === 'draft' || status === 'awaiting_otp';
  const who = status === 'open' ? peopleLine(people) : null;
  return (
    <Card gap={14} onPress={onPress} testID={testID}>
      <Row gap={12} align="flex-start">
        <IconTile d={workIcon(trade)} tone={over ? 'grey' : 'blue'} />
        <Col gap={4} grow>
          <Row wrap gap={6} style={st.spread}>
            <Txt v="h2" style={st.shrink}>{t2Join([trade || 'Vacancy', role], ' · ')}</Txt>
            <Pill tone={VACANCY_WORDS[status].tone}>{VACANCY_WORDS[status].pill}</Pill>
          </Row>
          {pay ? <Txt v="small" w={700}>{pay}</Txt> : null}
          <Txt v="tiny" muted>{[openings ? t2(openings === 1 ? 'Needs 1 person' : 'Needs {n} people', { n: openings }) : null, sub].filter(Boolean).join(' · ')}</Txt>
        </Col>
      </Row>
      {waiting && action ? <Txt v="small" muted>No one can see it. Make it live to find people.</Txt> : null}
      {who ? (
        <Row gap={8}>
          <Icon d={ic.users} size={18} color={C.blue} sw={2} />
          <Txt v="small" w={700} color={C.blue} style={{ flex: 1 }} testID={testID ? `${testID}-people` : undefined}>{who}</Txt>
        </Row>
      ) : null}
      {action ? <Btn label={action.label} size="sm" block variant={waiting ? 'primary' : 'line'} onPress={action.onPress} testID={action.testID} /> : null}
    </Card>
  );
}

/** One vacancy for a short list (Home, Account): the rows of GET …/hiring, and the drafts, which only the home answer has. */
export interface VacancyRow {
  key: string;
  /** Null: the page of this vacancy cannot be opened (the hiring answer did not come). */
  id: string | null;
  draft: boolean;
  trade: string;
  role: string | null;
  openings: number | null;
  filled: number | null;
  status: VacancyStatus;
  pay: string | null;
  counts: HiringVacancy['counts'] | null;
}

export function vacancyRows(home: BusinessHome | null, hiring: HiringAnswer | undefined, meetings: boolean): VacancyRow[] {
  const known = home?.vacancies ?? [];
  const drafts = known
    .filter((v) => v.status === 'draft')
    .map((v): VacancyRow => ({ key: v.id, id: null, draft: true, trade: v.trade, role: null, openings: v.openings, filled: null, status: 'draft', pay: payLine(v), counts: null }));
  const posted = hiring
    ? hiring.vacancies.map((v): VacancyRow => ({ key: v.id, id: v.id, draft: false, trade: v.trade, role: v.role, openings: v.openings, filled: v.filled, status: shownStatus(v.status, home, meetings), pay: payLine(v), counts: v.counts }))
    : known
        .filter((v) => v.status !== 'draft')
        .map((v): VacancyRow => ({ key: v.id, id: null, draft: false, trade: v.trade, role: null, openings: v.openings, filled: null, status: shownStatus(v.status, home, meetings), pay: payLine(v), counts: null }));
  return [...drafts, ...posted];
}

export const isOver = (row: Pick<VacancyRow, 'status'>): boolean => row.status === 'closed' || row.status === 'filled';

/** "Cook · 2 people". */
export function vacancyTitle(row: Pick<VacancyRow, 'trade' | 'role' | 'openings'>): string {
  return [t2Join([row.trade || 'Vacancy', row.role], ' · '), row.openings ? `${row.openings} ${peopleWord(row.openings)}` : null].filter(Boolean).join(' · ');
}

/** The rows of a vacancy list as the design draws them. Each opens its own page; a draft opens its confirmation. */
export function VacancyLines({ rows, meetings, last = true, testID }: { rows: readonly VacancyRow[]; meetings: boolean; last?: boolean; testID: string }) {
  const nav = useNav();
  const open = (row: VacancyRow) => {
    if (row.draft) nav.go('B8Setup', { open: '1' });
    else if (row.id) nav.go('Q6Vacancy', { vacancyId: row.id });
    else nav.go('B8Setup');
  };
  return (
    <>
      {rows.map((row, i) => (
        <Li key={row.key} left={<IconTile small d={workIcon(row.trade)} tone={isOver(row) ? 'grey' : 'blue'} />} last={last && i === rows.length - 1} onPress={() => open(row)} testID={`${testID}-${row.key}`}>
          <Row wrap gap={6} style={st.spread}>
            <Txt v="small" w={700} style={st.shrink}>{vacancyTitle(row)}</Txt>
            <Pill tone={VACANCY_WORDS[row.status].tone}>{VACANCY_WORDS[row.status].pill}</Pill>
          </Row>
          {row.pay ? <Txt v="tiny" muted>{row.pay}</Txt> : null}
          {row.counts && row.openings !== null && row.filled !== null ? (
            <Txt v="tiny" w={600}>{[t2('{n} of {total} filled', { n: row.filled, total: row.openings }), countsLine({ counts: row.counts }, meetings)].join(' · ')}</Txt>
          ) : null}
        </Li>
      ))}
    </>
  );
}

// ------------------------------------------------------------------ the business and its card

const said = (value: unknown): string | null => (typeof value === 'string' && value.trim() !== '' ? value.trim() : null);

/** What the owner saved about the business (GET …/details). It only fills in the drawing: without it the page still works. */
export function useBusinessFacts(profileId: string) {
  const api = useCustomerApi();
  const details = useQuery({ queryKey: ['details', profileId], queryFn: () => api.profileDetails(profileId), enabled: profileId !== '' });
  const values: Record<string, DetailsValue> = details.data?.values ?? {};
  return {
    /** The kind of business in the app's language; null for "other" or when the server sent none. */
    kind: businessKindWords(said(values.businessType)),
    area: said(values.locality),
    street: [said(values.shopNumber), said(values.street)].filter(Boolean).join(', ') || null,
    pincode: said(values.pincode),
    owner: said(values.ownerName),
    contact: said(values.contactPersonName),
    billing: said(values.billingName),
    /** This person may change the details themselves. */
    canEdit: details.data?.canEdit === true,
    locked: details.data?.locked ?? {},
  };
}

interface BizCardProps {
  name: string;
  code: string | null;
  kind: string | null;
  area: string | null;
  street: string | null;
  /** True only when the server says this business is verified. */
  verified: boolean;
  chips: readonly string[];
  /** The shop's photo is still asked for. */
  photoDue: boolean;
  /** The words at the end of the bottom line ("Edit"); left out when this person cannot change anything. */
  edit?: string;
  onPress: () => void;
  testID: string;
}

/** The dark blue business card of the design (ui.tsx IdCard), with a shop in place of a face. */
export function BizCard({ name, code, kind, area, street, verified, chips, photoDue, edit, onPress, testID }: BizCardProps) {
  const id = code ? t2('ID {code}', { code }) : null;
  const foot = [id, street ? asTyped(street) : null, edit ? `${t2(edit)} ›` : null].filter((x): x is string => x !== null);
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={[name, kind, area, id, verified ? t2('VERIFIED') : null, edit ? t2(edit) : null].filter(Boolean).join('. ')} style={st.cardWrap} testID={testID}>
      <LinearGradient colors={['#021C4D', C.blue, '#1A8CFF']} locations={[0, 0.65, 1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={st.bizCard}>
        <LinearGradient colors={[C.gold, C.orange, C.cyan]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ height: 6 }} />
        <View style={st.cardIn}>
          <Row wrap gap={8} style={st.spread}>
            <Row gap={8} style={st.shrink}>
              <Logo size={28} />
              <Text style={st.cardBrand}>Laboura</Text>
              <Txt v="cap" w={500} color={C.white} style={st.shrink}>BUSINESS ID</Txt>
            </Row>
            {verified ? (
              <View style={st.cardVer}>
                <Icon d={ic.check} size={13} color={C.navy} sw={3.5} />
                <Txt v="cap" w={700} color={C.navy}>VERIFIED</Txt>
              </View>
            ) : (
              <View style={st.cardNotYet}>
                <Txt v="cap" w={600} color={C.white}>Not verified yet</Txt>
              </View>
            )}
          </Row>
          <Row gap={12}>
            <View style={[st.cardPhoto, verified ? { borderColor: C.gold } : null]}>
              <Icon d={pic.shop} size={42} color="#7FA6DC" sw={1.8} />
              {photoDue ? <Txt v="cap" w={700} color={C.white} center style={st.cardHint}>Add the shop photo</Txt> : null}
            </View>
            <Col grow gap={4}>
              <Txt v="title" color={C.white}>{asTyped(name)}</Txt>
              {kind ? <Txt v="small" w={600} color={C.white}>{kind}</Txt> : null}
              {area ? <Txt v="tiny" color={C.white}>{asTyped(area)}</Txt> : null}
              {chips.length > 0 ? (
                <Row wrap gap={6}>
                  {chips.map((chip) => (
                    <View key={chip} style={st.cardChip}>
                      <Txt v="cap" w={600} color={C.white}>{chip}</Txt>
                    </View>
                  ))}
                </Row>
              ) : null}
            </Col>
          </Row>
          {foot.length > 0 ? (
            <Row wrap gap={8} style={[st.spread, st.cardFoot]}>
              {foot.map((word) => (
                <Txt key={word} v="cap" w={500} color={C.white} style={st.shrink}>{word}</Txt>
              ))}
            </Row>
          ) : null}
        </View>
      </LinearGradient>
    </Pressable>
  );
}

// ------------------------------------------------------------------ Account

type VacancyTab = 'active' | 'filled' | 'closed';

const TAB_WORDS: Record<VacancyTab, string> = { active: 'Active', filled: 'Filled', closed: 'Closed' };
const TAB_KEYS: readonly VacancyTab[] = ['active', 'filled', 'closed'];
const tabOf = (row: VacancyRow): VacancyTab => (row.status === 'filled' ? 'filled' : row.status === 'closed' ? 'closed' : 'active');

const ROLE_WORDS: Record<BusinessContactRole, string> = { owner: 'Owner', manager: 'Manager', hr: 'HR', supervisor: 'Supervisor' };
const isRole = (role: string): role is BusinessContactRole => role in ROLE_WORDS;

/** Rows shown at once in a short list of the Account page; the rest is one tap away. */
const SHORT = 4;

function AccountVacancies({ profileId, biz }: { profileId: string; biz: BusinessHome | null }) {
  const nav = useNav();
  const api = useCustomerApi();
  const meetings = useMeetingsOn();
  const hiring = useQuery({ queryKey: v3bQueryKeys.hiring(profileId), queryFn: () => api.hiring(profileId), enabled: profileId !== '' });
  const [picked, setPicked] = useState<VacancyTab | null>(null);
  const rows = vacancyRows(biz, hiring.data, meetings);
  const count = (tab: VacancyTab) => rows.filter((row) => tabOf(row) === tab).length;
  const label = (tab: VacancyTab) => `${t2(TAB_WORDS[tab])} · ${count(tab)}`;
  const tab = picked ?? TAB_KEYS.find((x) => count(x) > 0) ?? 'active';
  const shown = rows.filter((row) => tabOf(row) === tab);
  return (
    <>
      <Sec title="Vacancies" link="+ Add" onLink={() => nav.go('B8Setup', { add: '1' })} />
      {rows.length > 0 ? <Seg options={TAB_KEYS.map(label)} value={label(tab)} onChange={(next) => setPicked(TAB_KEYS.find((x) => label(x) === next) ?? null)} /> : null}
      <List>
        <VacancyLines rows={shown.slice(0, SHORT)} meetings={meetings} last={false} testID="b7-vac" />
        {rows.length > 0 && shown.length === 0 ? <Li title="None here" /> : null}
        <Li left={<IconTile small d={ic.briefcase} />} title="All vacancies" sub="Add, change or close a vacancy" chevron last onPress={() => nav.go('B8Setup')} testID="b7-hiring" />
      </List>
    </>
  );
}

function AccountPayments({ profileId, owner }: { profileId: string; owner: boolean }) {
  const nav = useNav();
  const api = useCustomerApi();
  // The server shows a business's payments to its owner only.
  const payments = useQuery({ queryKey: queryKeys.payments(profileId), queryFn: () => api.payments(profileId), enabled: owner && profileId !== '' });
  const paid = (payments.data?.paid ?? []).slice(0, 3);
  return (
    <>
      <Sec title="Payments and invoices" />
      <List>
        {paid.map((p) => (
          <Li
            key={p.id}
            left={<IconTile small d={ic.check} tone="green" />}
            title={paymentWords(p.kind)}
            sub={Number.isNaN(Date.parse(p.paidAt)) ? undefined : t2('Paid {date}', { date: formatStampIst(p.paidAt).split(',')[0] ?? '' })}
            right={<Txt v="small" w={700}>{amountText(p.amountPaise)}</Txt>}
            testID={`b7-paid-${p.id}`}
          />
        ))}
        <Li left={<IconTile small d={ic.rupee} />} title="My payments" sub="What you paid, and your receipts" chevron last onPress={() => nav.go('Q1Payment', { for: 'business' })} testID="b7-account-payments" />
      </List>
    </>
  );
}

/**
 * The Account page of a business as the design draws it: who the business is, its vacancies, its payments, its details,
 * who can log in, and the settings. Only what the server sent: a part whose answer did not come is not drawn, and
 * every way on (details, payments, alerts, language, help, privacy, delete, other profiles, log out) is always there.
 */
export function BusinessAccount() {
  const router = useRouter();
  const nav = useNav();
  const api = useCustomerApi();
  const { signOut } = useAuth();
  const mine = useMyProfile('business');
  const unread = useUnreadCount();
  const [leaving, setLeaving] = useState(false);
  const profile = mine.profile;
  const profileId = profile?.id ?? '';
  const facts = useBusinessFacts(profileId);
  const home = useQuery({ queryKey: queryKeys.home(profileId), queryFn: () => api.home(profileId), enabled: profileId !== '' });
  const team = useQuery({ queryKey: v3bQueryKeys.team(profileId), queryFn: () => api.team(profileId), enabled: profileId !== '' });

  const logOut = async () => {
    setLeaving(true);
    await signOut();
    router.replace(routes.start);
  };

  let body: ReactNode = null;
  if (mine.error) body = <ErrorBody error={mine.error} onRetry={mine.retry} />;
  else if (!profile) body = <LoadingBody />;
  else {
    const biz = home.data?.kind === 'business' ? home.data : null;
    const mobile = maskedMobile(mine.account);
    const place = [facts.kind ?? t2('Business'), facts.area ? asTyped(facts.area) : null].filter(Boolean).join(' · ');
    const details: { k: string; v: string; locked: boolean }[] = [
      { k: 'Kind of business', v: facts.kind, locked: 'businessType' in facts.locked },
      { k: 'Address', v: [facts.street, facts.area, facts.pincode].filter(Boolean).join(', '), locked: 'street' in facts.locked },
      { k: 'Contact person', v: facts.contact, locked: 'contactPersonName' in facts.locked },
      { k: 'Name on bills', v: facts.billing, locked: 'billingName' in facts.locked },
    ].flatMap((row) => (row.v ? [{ ...row, v: asTyped(row.v) }] : []));
    const toDetails = () => nav.go('J2fSalaryNudge', { for: 'business' });
    const people = team.data ?? [];
    body = (
      <>
        <Card variant="lift" gap={12}>
          <Row gap={14} align="flex-start">
            <IconTile d={pic.shop} size={60} />
            <Col gap={4} grow>
              <Txt v="title" testID="b7-account-name">{asTyped(profile.displayName)}</Txt>
              <Txt v="small" muted>{place}</Txt>
              {facts.owner ? <Txt v="tiny" muted>{`${t2('Owner')}: ${facts.owner}`}</Txt> : null}
              {profile.code ? <Txt v="tiny" w={700} testID="b7-account-code">{t2('ID {code}', { code: profile.code })}</Txt> : null}
              {mobile ? <Txt v="tiny" muted testID="b7-account-mobile">{t2('Mobile {number}', { number: mobile })}</Txt> : null}
            </Col>
          </Row>
          {biz?.tracker.approval === 'approved' ? <Pill tone="green" d={ic.check}>Checked</Pill> : null}
        </Card>

        <AccountVacancies profileId={profileId} biz={biz} />
        <AccountPayments profileId={profileId} owner={isBusinessOwner(profile)} />

        <Sec title="Business details" />
        <List>
          {details.map((row) => (
            <Li key={row.k} right={facts.canEdit && !row.locked ? <Txt v="link">Change</Txt> : undefined} onPress={facts.canEdit && !row.locked ? toDetails : undefined}>
              <Txt v="tiny" muted>{row.k}</Txt>
              <Txt v="small" w={700}>{row.v}</Txt>
            </Li>
          ))}
          <Li left={<IconTile small d={ic.doc} />} title="Edit my details" sub="Your business, address and bills" chevron last onPress={toDetails} testID="b7-account-details" />
        </List>

        {people.length > 0 ? (
          <>
            <Sec title="People who can log in" />
            <List>
              {people.map((p, i) => (
                <Li
                  key={p.profileId}
                  left={<Face name={p.firstName} w={38} h={38} radius={11} />}
                  title={p.firstName ? asTyped(p.firstName) : t2(p.isMe ? 'You' : 'A person')}
                  sub={[isRole(p.role) ? t2(ROLE_WORDS[p.role]) : null, p.branchName ? asTyped(p.branchName) : null].filter(Boolean).join(' · ') || undefined}
                  right={p.isMe && p.firstName ? <Pill tone="blue">You</Pill> : undefined}
                  last={i === people.length - 1}
                  testID={`b7-team-${p.profileId}`}
                />
              ))}
            </List>
          </>
        ) : null}

        <Sec title="App settings" />
        <List>
          <Li title="Alerts" chevron right={unread > 0 ? <Pill tone="red">{t2('{n} new', { n: unread })}</Pill> : undefined} onPress={() => nav.go('X1Alerts')} testID="b7-account-alerts" />
          <LanguageRow testID="b7-account-language" />
          <Li title="Help and talk to Laboura" chevron onPress={() => nav.go('X2Help')} testID="b7-account-help" />
          <Li title="Privacy and my data" chevron onPress={() => nav.go('X4Privacy')} testID="b7-account-privacy" />
          <Li chevron last onPress={() => nav.go('X3Delete')} testID="b7-account-delete">
            <Txt v="small" w={700} color={C.redText}>Delete my account</Txt>
          </Li>
        </List>
        <OtherProfiles current={profile} />
        <Btn label={leaving ? 'Logging out…' : 'Log out'} variant={leaving ? 'dis' : 'line'} onPress={leaving ? undefined : () => void logOut()} testID="b7-account-logout" />
      </>
    );
  }

  return (
    <Screen testID="b7-account" header={<Header title="Account" />} tabs={<Tabs kind="biz" active="account" plain />}>
      {body}
    </Screen>
  );
}

const st = StyleSheet.create({
  search: { minHeight: 52, borderRadius: 14, borderWidth: 1.5, borderColor: C.blue, backgroundColor: C.white, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 8 },
  searchText: { flex: 1, minHeight: 50, fontFamily: fonts.body500, fontSize: 16, color: C.navy, padding: 0 },
  shrink: { flexShrink: 1 },
  spread: { justifyContent: 'space-between' },
  ring: { borderRadius: 999, padding: 6, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' },
  face: { backgroundColor: C.blue100, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  date: { minWidth: 56, minHeight: 62, borderRadius: 14, paddingVertical: 6, paddingHorizontal: 6, backgroundColor: C.blue100, alignItems: 'center', justifyContent: 'center' },
  calm: { alignItems: 'center', paddingVertical: 26, paddingHorizontal: 20 },
  cardWrap: { marginTop: 8, borderRadius: 24, borderWidth: 2, borderColor: 'rgba(255,255,255,0.55)' },
  bizCard: { borderRadius: 22, overflow: 'hidden' },
  cardIn: { paddingVertical: 12, paddingHorizontal: 14, gap: 10 },
  cardBrand: { fontFamily: fonts.display700, fontSize: 15, color: C.white },
  cardVer: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: C.gold, borderRadius: 999, paddingVertical: 4, paddingHorizontal: 10 },
  cardNotYet: { borderWidth: 1.5, borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.7)', borderRadius: 999, paddingVertical: 3, paddingHorizontal: 10 },
  cardPhoto: { width: 84, minHeight: 100, borderRadius: 14, borderWidth: 3, borderColor: 'rgba(255,255,255,0.6)', backgroundColor: '#CFE4FF', alignItems: 'center', justifyContent: 'center', gap: 6, overflow: 'hidden', paddingTop: 8 },
  cardHint: { alignSelf: 'stretch', backgroundColor: 'rgba(3,43,115,0.85)', paddingVertical: 3, paddingHorizontal: 2 },
  cardChip: { backgroundColor: 'rgba(255,255,255,0.18)', borderRadius: 999, paddingVertical: 3, paddingHorizontal: 9 },
  cardFoot: { borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.22)', paddingTop: 8 },
});
