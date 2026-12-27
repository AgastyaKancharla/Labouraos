import { Children, useState, type ReactNode } from 'react';
import { Image, ScrollView, StyleSheet, TextInput, View, useWindowDimensions, type StyleProp, type ViewStyle } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import type { PeopleCount, SuitablePerson } from '@/api/interest';
import { queryKeys } from '@/api/queryClient';
import type { BusinessContactRole, BusinessHome, BusinessInterview, DetailsValue, VacancyStatus } from '@/api/types';
import { v3bQueryKeys, type HiringAnswer, type HiringVacancy } from '@/api/v3b';
import { useAuth } from '@/auth/AuthProvider';
import { routes } from '@/navigation/routes';
import { useUnreadCount } from '@/push/unread';
import { fonts } from '@/theme';
import { wordsWide } from '@/theme/letterWidths';
import { asTyped, t2, t2Join } from '../i18n';
import { formatDayIst, formatStampIst, formatTimeIst } from '../i18n/format';
import { useNav } from '../nav';
import { Board, BoardTop, Label, Name, Numbers, Rack, RateLink, Slat, Word } from '../board';
import { Btn, C, Card, Col, DL, Header, Icon, Li, List, Pill, Row, Screen, Sec, Seg, Tabs, Tile, Txt, ic, tileFg, type Marked, type Tone } from '../ui';
import { useShowWhen } from '../fit';
import { ErrorBody, LoadingBody, OtherProfiles, amountText, isBusinessOwner, maskedMobile, useMyProfile } from './accountParts';
import { VACANCY_WORDS, countsLine, interviewWords, payLine, peopleWord, shownStatus } from './bizParts';
import { businessKindWords, shiftName, yearsWords } from './interestParts';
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
      <Icon d={d} size={size ? Math.round(size * 0.6) : small ? 24 : 28} color={tileFg(tone)} />
    </Tile>
  );
}

/** The design's ring: a round box with a coloured edge and a few words in it. It grows with large letters. */
export function Ring({ size, edge, color, children }: { size: number; edge: number; color: string; children?: ReactNode }) {
  return <View style={[st.ring, { minWidth: size, minHeight: size, borderWidth: edge, borderColor: color }]}>{children}</View>;
}

/** A person's photo, in a frame as on a notice board. Nothing at all without one: the name takes the room, never a letter or a drawn face. */
export function Face({ photoUrl, w = 54, h = 68, style }: { photoUrl?: string | null; w?: number; h?: number; style?: StyleProp<ViewStyle> }) {
  const [broken, setBroken] = useState<string | null>(null);
  if (!photoUrl || broken === photoUrl) return null;
  return (
    <View style={[st.face, style]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Image source={{ uri: photoUrl }} style={{ width: w, height: h }} onError={() => setBroken(photoUrl)} />
    </View>
  );
}

/** The day of an interview: the number painted big, the weekday and month beside it. */
export function DateBlock({ iso }: { iso: string }) {
  const [weekday = '', day = '', ...month] = formatDayIst(iso).split(' ');
  return (
    <View style={st.date}>
      <Txt v="cap" w={700}>{weekday}</Txt>
      <Word plain size={40} room={60} color={C.navy}>{day}</Word>
      <Txt v="cap" w={700}>{month.join(' ')}</Txt>
    </View>
  );
}

// ------------------------------------------------------------------ boxes

/** Nothing to show yet: what is empty and what will come here. Words only: calm, never an error. */
export function CalmCard({ title, body, children, testID }: { title: string; body?: string; children?: ReactNode; testID?: string }) {
  return (
    <Col gap={8} style={st.calm} testID={testID}>
      <Txt v="title" size={24}>{title}</Txt>
      {body ? <Txt muted>{body}</Txt> : null}
      {children}
    </Col>
  );
}

/** One line that leads on, in a frame. */
export function RowCard({ d, tone, title, sub, right, onPress, testID }: { d: string; tone?: Tone; title: string; sub?: string; right?: ReactNode; onPress?: () => void; testID?: string }) {
  return (
    <Card row onPress={onPress} testID={testID}>
      <IconTile d={d} tone={tone} />
      <Col gap={2} grow>
        <Txt w={700}>{title}</Txt>
        {sub ? <Txt v="tiny" muted>{sub}</Txt> : null}
      </Col>
      {right}
      {onPress ? <Icon d={ic.chev} size={20} sw={2.6} /> : null}
    </Card>
  );
}

/** The search field of the design: a blue edge and a magnifier in front. */
export function SearchField({ value, placeholder, onChangeText, bad = false, testID }: { value: string; placeholder: string; onChangeText: (text: string) => void; bad?: Marked; testID?: string }) {
  const spot = useShowWhen(bad);
  return (
    <View ref={spot} collapsable={false} style={[st.search, bad ? { borderWidth: 2.5, borderColor: C.red, backgroundColor: C.red100 } : null]} testID={bad && testID ? `${testID}-red` : undefined}>
      <Icon d={ic.search} size={20} color={bad ? C.red : C.navy} />
      <TextInput testID={testID} accessibilityLabel={t2(placeholder)} value={value} placeholder={t2(placeholder)} placeholderTextColor={C.peg} onChangeText={onChangeText} style={st.searchText} />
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
          <Name size={30} room={200}>{who.age === null ? name : `${name}, ${who.age}`}</Name>
          {work ? <Txt v="small" muted>{work}</Txt> : null}
          <Txt v="small" muted>{t2Join([formatTimeIst(iv.startsAt), iv.vacancyCode], ' · ')}</Txt>
          <Pill tone={words.tone}>{words.pill}</Pill>
        </Col>
        {who.photoUrl ? <Face photoUrl={who.photoUrl} /> : null}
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

interface VacancyBoardProps {
  trade: string;
  role?: string | null;
  openings: number | null;
  /** After the number of people: how many are filled. */
  sub?: string | null;
  pay: string | null;
  status: VacancyStatus;
  /** A live vacancy: how many people it has. Null: not known. */
  people?: PeopleCount | null;
  /** Smaller, for a page with several boards under each other. */
  small?: boolean;
  drop?: boolean;
  onPress?: () => void;
  testID?: string;
  /** The one button under it. */
  action?: { label: string; onPress: () => void; testID: string } | null;
}

/** One vacancy, the same everywhere: a painted WANTED board. Live: blue with its lamp on. Not live: pale, off its hooks. Over: white. */
export function VacancyBoard({ trade, role = null, openings, sub, pay, status, people = null, small = false, drop, onPress, testID, action = null }: VacancyBoardProps) {
  const waiting = status === 'draft' || status === 'awaiting_otp';
  const over = status === 'closed' || status === 'filled';
  const tone = waiting ? 'unlit' : over ? 'white' : 'blue';
  const who = status === 'open' ? peopleLine(people) : null;
  const meta = [openings ? t2(openings === 1 ? 'Needs 1 person' : 'Needs {n} people', { n: openings }) : null, sub].filter(Boolean).join(' · ');
  return (
    <View style={{ gap: 10 }}>
      <Board tone={tone} hooks={!over} drop={drop} onPress={onPress} testID={testID}>
        <BoardTop label="Wanted" live={waiting ? false : status === 'open' ? true : undefined} right={<Label>{VACANCY_WORDS[status].pill}</Label>} />
        <Word tone={tone} size={small ? 56 : 98} style={{ marginTop: small ? 4 : 8 }}>{t2(trade || 'Vacancy')}</Word>
        {role ? <Txt w={700}>{role}</Txt> : null}
        {pay ? <Pay max={small ? 22 : 28}>{pay}</Pay> : null}
        {meta ? <Txt w={600} style={{ marginTop: 4 }}>{meta}</Txt> : null}
        {who ? <Txt w={600} style={{ marginTop: 2 }} testID={testID ? `${testID}-people` : undefined}>{who}</Txt> : null}
      </Board>
      {waiting && action ? <Txt>No one can see it. Make it live to find people.</Txt> : null}
      {action ? <Btn label={action.label} variant={waiting ? 'primary' : 'line'} onPress={action.onPress} testID={action.testID} /> : null}
    </View>
  );
}

/** The pay on a board, as big as fits on one line: nothing of it is ever cut off. */
export function Pay({ max = 28, children }: { max?: number; children: string }) {
  const { width, fontScale } = useWindowDimensions();
  const fits = (Math.min(width, 480) - 96) / fontScale / wordsWide(children, 'sign');
  return <Txt v="big" size={Math.max(17, Math.min(max, Math.floor(fits)))} style={{ marginTop: 4 }}>{children}</Txt>;
}

/** Several boards side by side: the next one looks in from the right. One board takes the whole width. */
export function BoardRow({ count, children }: { count: number; children: ReactNode }) {
  const width = Math.min(useWindowDimensions().width, 480) - 32;
  if (count < 2) return <>{children}</>;
  const one = width - 18;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} snapToInterval={one + 10} decelerationRate="fast" style={{ marginHorizontal: -16 }} contentContainerStyle={{ gap: 10, paddingHorizontal: 16 }}>
      {Children.map(children, (child) => (
        <View style={{ width: one }}>{child}</View>
      ))}
    </ScrollView>
  );
}

/** Years of work and how far away, painted big with their words under them. What the server does not know is left out. */
export function PersonNumbers({ person }: { person: Pick<SuitablePerson, 'yearsExperience' | 'distanceKm' | 'shift'> }) {
  const years = person.yearsExperience;
  const shift = shiftName(person.shift);
  const items = [
    ...(years !== null ? [{ n: years > 0 ? String(years) : t2('New'), unit: years > 0 ? (years === 1 ? 'year' : 'years') : undefined, under: 'of work' }] : []),
    ...(person.distanceKm !== null ? [{ n: String(Math.round(person.distanceKm * 10) / 10), unit: 'km', under: 'away' }] : []),
    ...(shift ? [{ n: shift }] : []),
  ];
  return items.length > 0 ? <Numbers items={items} /> : null;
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
        <Li key={row.key} last={last && i === rows.length - 1} onPress={() => open(row)} testID={`${testID}-${row.key}`}>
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
  owner: string | null;
  /** True only when the server says this business is verified. */
  verified: boolean;
  /** The words of the way to change it; left out when this person cannot change anything. */
  edit?: string;
  onPress: () => void;
  testID: string;
}

/** The shop's own name board. */
export function BizCard({ name, code, kind, area, owner, verified, edit, onPress, testID }: BizCardProps) {
  const id = code ? t2('ID {code}', { code }) : null;
  return (
    <Board onPress={onPress} accessibilityLabel={[name, kind, area, id, verified ? t2('VERIFIED') : null, edit ? t2(edit) : null].filter(Boolean).join('. ')} testID={testID}>
      <BoardTop label="Your shop" right={id ? <Label>{id}</Label> : undefined} />
      <Word size={56} style={{ marginTop: 8 }}>{asTyped(name)}</Word>
      <Txt w={600} style={{ marginTop: 6 }}>{[kind, area ? asTyped(area) : null].filter(Boolean).join(' · ')}</Txt>
      {owner ? <Txt>{`${t2('Owner')}: ${owner}`}</Txt> : null}
      <Txt>{verified ? 'VERIFIED' : 'Not verified yet'}</Txt>
      {edit ? <Txt v="link" style={{ marginTop: 10 }}>{edit}</Txt> : null}
    </Board>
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
  if (rows.length === 0) return null;
  return (
    <>
      <Sec title="Vacancies" link="+ Add" onLink={() => nav.go('B8Setup', { add: '1' })} />
      <Seg options={TAB_KEYS.map(label)} value={label(tab)} onChange={(next) => setPicked(TAB_KEYS.find((x) => label(x) === next) ?? null)} />
      <List>
        <VacancyLines rows={shown.slice(0, SHORT)} meetings={meetings} last={false} testID="b7-vac" />
        {shown.length === 0 ? <Li title="None here" /> : null}
      </List>
    </>
  );
}

function AccountPayments({ profileId }: { profileId: string }) {
  const api = useCustomerApi();
  const payments = useQuery({ queryKey: queryKeys.payments(profileId), queryFn: () => api.payments(profileId), enabled: profileId !== '' });
  const paid = (payments.data?.paid ?? []).slice(0, 3);
  if (paid.length === 0) return null;
  return (
    <>
      <Sec title="Payments and invoices" />
      <List>
        {paid.map((p) => (
          <Li
            key={p.id}
            title={paymentWords(p.kind)}
            sub={Number.isNaN(Date.parse(p.paidAt)) ? undefined : t2('Paid {date}', { date: formatStampIst(p.paidAt).split(',')[0] ?? '' })}
            right={<Txt v="money">{amountText(p.amountPaise)}</Txt>}
            testID={`b7-paid-${p.id}`}
          />
        ))}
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
  const meetings = useMeetingsOn();
  const hiring = useQuery({ queryKey: v3bQueryKeys.hiring(profileId), queryFn: () => api.hiring(profileId), enabled: profileId !== '' });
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
    const details: { k: string; v: string; locked: boolean }[] = [
      { k: 'Kind of business', v: facts.kind, locked: 'businessType' in facts.locked },
      { k: 'Address', v: [facts.street, facts.area, facts.pincode].filter(Boolean).join(', '), locked: 'street' in facts.locked },
      { k: 'Contact person', v: facts.contact, locked: 'contactPersonName' in facts.locked },
      { k: 'Name on bills', v: facts.billing, locked: 'billingName' in facts.locked },
    ].flatMap((row) => (row.v ? [{ ...row, v: asTyped(row.v) }] : []));
    const toDetails = () => nav.go('J2fSalaryNudge', { for: 'business' });
    const people = team.data ?? [];
    const live = vacancyRows(biz, hiring.data, meetings).filter((row) => row.status === 'open').length;
    body = (
      <>
        <BizCard
          name={profile.displayName}
          code={profile.code}
          kind={facts.kind ?? t2('Business')}
          area={facts.area}
          owner={facts.owner}
          verified={biz?.tracker.approval === 'approved'}
          edit={facts.canEdit ? 'Edit my details' : undefined}
          onPress={toDetails}
          testID="b7-account-card"
        />
        <Rack>
          <Slat title={t2('Vacancies')} line={live > 0 ? t2(live === 1 ? '1 live vacancy' : '{n} live vacancies', { n: live }) : t2('No live vacancy')} dot={live > 0 ? 'green' : undefined} onPress={() => nav.go('B8Setup')} testID="b7-hiring" />
          <Slat title={t2('Payments')} line={t2('What you paid, and your receipts')} onPress={() => nav.go('Q1Payment', { for: 'business' })} testID="b7-account-payments" />
        </Rack>

        <AccountVacancies profileId={profileId} biz={biz} />
        {isBusinessOwner(profile) ? <AccountPayments profileId={profileId} /> : null}

        <Sec title="Business details" link={facts.canEdit ? 'Change' : undefined} onLink={toDetails} />
        <View>
          {details.map((row) => (
            <DL key={row.k} k={row.k} v={row.v} />
          ))}
          {mobile ? <DL k="Mobile" v={mobile} /> : null}
          {facts.canEdit ? null : <RateLink k="Edit my details" onPress={toDetails} testID="b7-account-details" />}
        </View>

        {people.length > 0 ? (
          <>
            <Sec title="People who can log in" />
            <List>
              {people.map((p, i) => (
                <Li
                  key={p.profileId}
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
        <View>
          <RateLink k="Alerts" v={unread > 0 ? t2('{n} new', { n: unread }) : undefined} onPress={() => nav.go('X1Alerts')} testID="b7-account-alerts" />
          <LanguageRow testID="b7-account-language" />
          <RateLink k="Help and talk to Laboura" onPress={() => nav.go('X2Help')} testID="b7-account-help" />
          <RateLink k="Privacy and my data" onPress={() => nav.go('X4Privacy')} testID="b7-account-privacy" />
        </View>
        <OtherProfiles current={profile} />
        <Row wrap gap={12} style={st.spread}>
          <Btn label={leaving ? 'Logging out…' : 'Log out'} variant="ghost" disabled={leaving} onPress={() => void logOut()} style={st.bare} testID="b7-account-logout" />
          <Txt v="link" color={C.redText} onPress={() => nav.go('X3Delete')} style={{ paddingVertical: 14 }} testID="b7-account-delete">Delete my account</Txt>
        </Row>
      </>
    );
  }

  return (
    <Screen testID="b7-account" header={<Header title="Account" logo={false} />} tabs={<Tabs kind="biz" active="account" plain />}>
      {body}
    </Screen>
  );
}

const st = StyleSheet.create({
  search: { minHeight: 54, borderRadius: 4, borderWidth: 2, borderColor: C.navy, backgroundColor: C.white, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 8 },
  searchText: { flex: 1, minHeight: 50, fontFamily: fonts.body600, fontSize: 18, color: C.navy, padding: 0 },
  shrink: { flexShrink: 1 },
  spread: { justifyContent: 'space-between' },
  bare: { alignSelf: 'flex-start', paddingHorizontal: 0 },
  ring: { borderRadius: 999, padding: 6, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' },
  face: { borderWidth: 2, borderColor: C.navy, borderRadius: 3, padding: 3, backgroundColor: C.white },
  date: { minWidth: 56, alignItems: 'center' },
  calm: { paddingVertical: 14 },
});
