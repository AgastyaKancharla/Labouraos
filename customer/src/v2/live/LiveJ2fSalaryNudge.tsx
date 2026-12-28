import { useMemo, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { isApiError } from '@/api/errors';
import { queryKeys } from '@/api/queryClient';
import type { DetailsLockReason, FormOptions, ProfileDetails, ProfileKind, Trade } from '@/api/types';
import { useAuth } from '@/auth/AuthProvider';
import { formatClock, todayKeyIst } from '@/components/form';
import { placeOfArea, readPin } from '@/device/location';
import { useI18n, type MessageKey } from '@/i18n';
import { areaFromLocation } from '@/lib/areaFromLocation';
import { rupees } from '@/lib/money';
import {
  OTHER_TRADE,
  askNote,
  changesOf,
  draftFrom,
  lockOf,
  validateDraft,
  visibleFields,
  type ChoiceSet,
  type DetailsErrors,
  type Draft,
  type FieldSpec,
  type TradeRow,
} from '@/screens/EditDetails/fields';
import { MAX_TRADES } from '@/screens/RegisterJobSeeker/form';
import { t2, t2Join } from '../i18n';
import { formatDateKey } from '../i18n/format';
import { CHOICE_PIC, kindPic } from '../pictures';
import { useNav, useParams } from '../nav';
import { Between, Btn, C, Card, Chip, Col, Header, Icon, Input, MonthGrid, Note, NOTE_FG, Pill, Row, Screen, Seg, Select, Stepper, Tick, TileIcon, Txt, ic } from '../ui';
import { AreaPicker, ErrorBody, LoadingBody, serverKindGroups, useMyProfile, type KindOption } from './accountParts';
import { LessPayTip, PayTip, SalaryCard, StartDate, TravelPicker, payLimit, topPays } from './designForms';
import { COMMON_LANGUAGES } from '../data/languages';
import { LanguagePicker } from './LanguagePicker';
import { KindPicker } from './kindPicker';
import { MONTHS, addOwnTrade, dobKey, dobParts, dobUsable, distanceWords, nearBengaluru, paiseOf, plainError, rupeesTyped, toggleTrade, tradeLabel } from './jobSeekerForm';
import { kindOf } from './LiveJ9Verify';

/**
 * "Edit my details", connected (GET and PATCH /me/profiles/:id/details): for a job seeker, a business
 * (`?for=business`) and a referral partner (`?for=referral_partner`). It shows what Laboura has, changes what the
 * server still allows, and sends only what changed. A locked detail cannot be edited here: it says why, and "Ask us to
 * change it" makes a real call-back request. The rules (which details, locks, checks, what changed) are the present
 * app's own (screens/EditDetails/fields); the server decides every lock again when it saves.
 *
 * The design's salary nudge lives in "Salary you want": − and + around the amount, the bar of the server's usual pay for
 * the person's work, and a line when they ask for more than that. How many jobs an amount brings is left out: the
 * server does not say.
 *
 * Left out: the exact place on the map. When a job seeker who has a saved place moves to another area, the place moves
 * to that area with it, because the server measures the travel distance from the saved place.
 */

// ------------------------------------------------------------------ plain words

import { ExtrasPicker, extraWords } from './extras';
import { findWork } from './workSearch';
const LABEL: Record<string, string> = {
  name: 'Full name',
  dateOfBirth: 'Date of birth',
  gender: 'Gender',
  spokenLanguages: 'Languages you speak',
  locality: 'Area',
  pincode: 'PIN code',
  travelDistanceKm: 'How far you can go for work',
  trades: 'Your work and years',
  availableFrom: 'When you can start',
  shiftPreference: 'Shift',
  jobType: 'Kind of job',
  salaryPeriod: 'Salary for',
  minSalary: 'Lowest salary you will take',
  maxSalary: 'Salary you hope for',
  wantedExtras: 'What else do you want?',
  legalName: 'Registered name',
  ownerName: "Owner's name",
  contactPersonName: 'Contact person',
  businessType: 'Kind of business',
  employeeCountBand: 'People working now',
  openingTime: 'Opening time',
  closingTime: 'Closing time',
  workingDays: 'Working days',
  shopNumber: 'Shop number',
  street: 'Street',
  landmark: 'Landmark',
  address: 'Full address',
  runsFromHome: 'Runs from home',
  mapsLink: 'Google Maps link',
  billingName: 'Name on bills',
  billingAddress: 'Address on bills',
  billingEmail: 'Email for bills',
  individualRole: 'What you do',
  partnerBusinessType: 'Kind of business',
  partnerBusinessName: 'Business name',
};

function labelOf(kind: ProfileKind, key: string): string {
  if (key === 'name' && kind === 'business') return 'Name on the board';
  return LABEL[key] ?? 'Detail';
}

const SECTION: Partial<Record<MessageKey, string>> = {
  'jobSeeker.sectionYou': 'About you',
  'jobSeeker.sectionWhere': 'Where you stay',
  'jobSeeker.sectionWork': 'Your work',
  'jobSeeker.sectionPay': 'Salary you want',
  'business.sectionBusiness': 'Your business',
  'business.sectionAddress': 'Address',
  'business.sectionBilling': 'Bills',
  'details.sectionPartner': 'About you',
};

export const LOCK_WORDS: Record<DetailsLockReason, string> = {
  id_verified: 'Checked from your ID, so it is fixed here.',
  id_checking: 'Your ID is being checked, so it is fixed for now.',
  paid: 'Fixed after your fee was paid, because your job offers are matched to it.',
  agreement_signed: 'Fixed since the agreement was signed.',
  owner_only: 'Only the owner of the business can change this.',
};

const PROBLEM: Partial<Record<MessageKey, string>> = {
  'form.required': 'This one is still empty.',
  'form.pincodeInvalid': 'Type the 6-digit PIN code.',
  'details.emailInvalid': 'Please type a correct email address.',
  'details.under18': 'Laboura can register only people aged 18 and above. Please check the date of birth.',
  'jobSeeker.maxBelowMin': 'This cannot be less than your lowest salary.',
  'jobSeeker.yearsTooMany': 'Years of work cannot be more than 50.',
};
const problemWords = (key: MessageKey): string => PROBLEM[key] ?? 'Please check this.';

const options = (pairs: readonly (readonly [value: string, label: string])[]): KindOption[] => pairs.map(([value, label]) => ({ value, label }));

const GENDERS = options([['male', 'Male'], ['female', 'Female'], ['other', 'Other']]);
const PERIODS = options([['monthly', 'Each month'], ['daily', 'Each day']]);
const SHIFTS = options([['day', 'Day'], ['night', 'Night'], ['rotational', 'Rotational'], ['any', 'Any shift']]);
const JOB_TYPES = options([['full_time', 'Full time'], ['part_time', 'Part time'], ['live_in', 'Stay at the workplace']]);
const BANDS = options([['1-5', '1-5'], ['6-20', '6-20'], ['21-50', '21-50'], ['51-200', '51-200'], ['200+', '200+']]);
const DAYS = options([['mon', 'Mon'], ['tue', 'Tue'], ['wed', 'Wed'], ['thu', 'Thu'], ['fri', 'Fri'], ['sat', 'Sat'], ['sun', 'Sun']]);
const ROLES = options([['shop_owner', 'Shop owner'], ['shop_staff', 'Shop staff'], ['auto_driver', 'Auto or cab driver'], ['security_guard', 'Security guard'], ['existing_worker', 'Working person'], ['other', 'Other']]);
/** The English names the server keeps (the sign-up's list). */
const LANGUAGES = options([...COMMON_LANGUAGES].map((name) => [name, name] as const));
/** The picture beside the title of each part. */
const SECTION_ICON: Partial<Record<MessageKey, string>> = {
  'jobSeeker.sectionYou': ic.user,
  'jobSeeker.sectionWhere': ic.pin,
  'jobSeeker.sectionWork': ic.briefcase,
  'jobSeeker.sectionPay': ic.rupee,
  'business.sectionBusiness': ic.briefcase,
  'business.sectionAddress': ic.pin,
  'business.sectionBilling': ic.doc,
  'details.sectionPartner': ic.user,
};

/** Used only when the server sends no list of its own. */
const BUSINESS_KINDS = options([
  ['restaurant_hotel', 'Restaurant or hotel'], ['bakery', 'Bakery'], ['retail_shop', 'Shop'], ['supermarket', 'Supermarket'], ['apartment_society', 'Apartment or society'], ['office', 'Office'],
  ['factory', 'Factory'], ['warehouse', 'Warehouse'], ['hospital_clinic', 'Hospital or clinic'], ['construction', 'Construction'], ['security_agency', 'Security agency'], ['salon', 'Salon'], ['other', 'Other'],
]);

function choicesOf(set: ChoiceSet | undefined, lists: FormOptions): KindOption[] {
  switch (set) {
    case 'area':
      return lists.areas.map((a) => ({ value: a.name, label: a.name }));
    case 'shift':
      return SHIFTS;
    case 'jobType':
      return JOB_TYPES;
    case 'businessType': {
      const sent = serverKindGroups(lists).flatMap((g) => g.types);
      return sent.length > 0 ? sent : BUSINESS_KINDS;
    }
    case 'employeeBand':
      return BANDS;
    case 'refKind':
      return ROLES;
    case 'spoken':
      return LANGUAGES;
    case 'days':
      return DAYS;
    default:
      return [];
  }
}

const readable = (value: string): string => value.replace(/_/g, ' ');

/** The choices with every saved value that is not among them, so what Laboura has always shows. */
function withSaved(choices: KindOption[], saved: readonly string[]): KindOption[] {
  const missing = saved.filter((value) => value !== '' && !choices.some((c) => c.value === value));
  return missing.length > 0 ? [...missing.map((value) => ({ value, label: readable(value) })), ...choices] : choices;
}

const listOf = (value: unknown): string[] => (Array.isArray(value) ? (value as unknown[]).filter((x): x is string => typeof x === 'string') : []);
const rowsOf = (draft: Draft): TradeRow[] => (draft.trades as TradeRow[] | null | undefined) ?? [];
const yearsWords = (years: number | null): string => t2(years === null ? 'years not given' : years === 0 ? 'new' : years === 1 ? '1 year' : '{n} years', { n: years ?? 0 });

/** A detail as words, for one that cannot be edited here. */
function shownValue(f: FieldSpec, draft: Draft, lists: FormOptions): string {
  const none = t2('Not given');
  if (f.type === 'trades') return rowsOf(draft).map((row) => `${t2(tradeLabel(row))} · ${yearsWords(row.years)}`).join(', ') || none;
  const value = draft[f.key];
  if (f.type === 'checkbox') return t2(value ? 'Yes' : 'No');
  if (value === null || value === undefined || value === '') return none;
  if (f.type === 'money') return typeof value === 'number' ? rupees(value) : none;
  if (f.type === 'date') return formatDateKey(String(value));
  if (f.type === 'time') return formatClock(String(value));
  if (f.choices === 'travel') return distanceWords(Number(value));
  if (f.choices === 'extras') return t2Join(listOf(value).map(extraWords)) || none;
  const choices = f.type === 'gender' ? GENDERS : f.type === 'period' ? PERIODS : choicesOf(f.choices, lists);
  const word = (v: string) => choices.find((c) => c.value === v)?.label ?? (choices.length > 0 ? readable(v) : v);
  if (Array.isArray(value)) return t2Join(listOf(value).map(word)) || none;
  return word(String(value));
}

// ------------------------------------------------------------------ what changed, and what is wrong with it

/** The form's start: the server's values. No work saved means no row, not an empty one (it would count as a change). */
export function startDraft(details: ProfileDetails, lists: FormOptions): Draft {
  const draft = draftFrom(details, lists);
  return draft.trades === undefined ? draft : { ...draft, trades: rowsOf(draft).filter((row) => row.trade !== '') };
}

/**
 * The present app's checks, for the details that change. One the team never filled in does not stop another
 * change: the server takes any part of the details.
 */
export function problemsOf(details: ProfileDetails, draft: Draft, todayKey: string): DetailsErrors {
  const changes = changesOf(details, draft);
  const out: DetailsErrors = {};
  for (const [key, word] of Object.entries(validateDraft(details, draft, todayKey))) {
    const field = /^(trade|tradeOther|years)\d+$/.test(key) ? 'trades' : key;
    if (field in changes || (key === 'maxSalary' && 'minSalary' in changes)) out[key] = word;
  }
  if ('trades' in changes && rowsOf(draft).length === 0) out.trades = 'form.required';
  return out;
}

// ------------------------------------------------------------------ the controls

function Problem({ text, testID }: { text: string | null; testID: string }) {
  if (!text) return null;
  return (
    <Txt v="tiny" w={600} color={C.redText} testID={testID}>
      {text}
    </Txt>
  );
}

/** A few choices as chips; `values` = the picked ones. */
function Choices({ label, choices, values, onPick, pictured }: { label: string; choices: readonly KindOption[]; values: readonly string[]; onPick: (value: string) => void; pictured?: boolean }) {
  return (
    <Col gap={6}>
      <Txt v="lbl">{label}</Txt>
      <Row wrap gap={8}>
        {choices.map((c) => (
          <Chip key={c.value} label={c.label} pic={pictured ? CHOICE_PIC[c.value] : undefined} on={values.includes(c.value)} onPress={() => onPick(c.value)} />
        ))}
      </Row>
    </Col>
  );
}

/** The kind of business: the saved one, and "Change" opens the same picture tiles as the sign-up. */
function KindField({ label, lists, value, onPick, testID }: { label: string; lists: FormOptions; value: string; onPick: (value: string) => void; testID: string }) {
  const [open, setOpen] = useState(false);
  const sent = serverKindGroups(lists);
  const groups = sent.length > 0 ? sent : [{ key: 'all', label: '', types: BUSINESS_KINDS }];
  const picked = groups.flatMap((g) => g.types).find((k) => k.value === value);
  if (!open && value !== '') {
    return (
      <Col gap={6}>
        <Txt v="lbl">{label}</Txt>
        <Row wrap gap={10}>
          <Chip label={picked?.label ?? readable(value)} pic={kindPic(value)} on />
          <Txt v="link" onPress={() => setOpen(true)} style={{ paddingVertical: 10 }} testID={`${testID}-change`}>
            Change
          </Txt>
        </Row>
      </Col>
    );
  }
  return (
    <KindPicker
      groups={groups}
      onPick={(next) => {
        onPick(next);
        setOpen(false);
      }}
      testID={testID}
    />
  );
}

/** Day, month and year, typed; '' goes out until they make a real date. */
function DobField({ value, onChange, today }: { value: string; onChange: (key: string) => void; today: string }) {
  const [parts, setParts] = useState(() => dobParts(value));
  const [open, setOpen] = useState(false);
  const change = (next: { day: string; month: string; year: string }) => {
    setParts(next);
    const key = dobKey(next.day, next.month, next.year);
    onChange(dobUsable(key, today) ? key : '');
  };
  return (
    <Col gap={6}>
      <Txt v="lbl">Date of birth</Txt>
      <Row gap={8} align="flex-start">
        <Col grow>
          <Input label="Day" value={parts.day} onChangeText={(text) => change({ ...parts, day: text.replace(/\D/g, '').slice(0, 2) })} keyboardType="number-pad" maxLength={2} testID="j2f-dob-day" />
        </Col>
        <Col grow>
          <Input label="Year" value={parts.year} onChangeText={(text) => change({ ...parts, year: text.replace(/\D/g, '').slice(0, 4) })} keyboardType="number-pad" maxLength={4} testID="j2f-dob-year" />
        </Col>
      </Row>
      <Select label="Month" options={[]} value={parts.month || 'Choose'} onChange={() => undefined} open={false} onToggle={() => setOpen((o) => !o)} />
      {open ? (
        <MonthGrid
          months={MONTHS}
          value={parts.month}
          onPick={(month) => {
            change({ ...parts, month });
            setOpen(false);
          }}
        />
      ) : null}
    </Col>
  );
}

/** Every 30 minutes from one time to another, as "HH:MM". */
function halfHours(from: string, to: string): string[] {
  const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
  const out: string[] = [];
  for (let m = minutes(from); m <= minutes(to); m += 30) out.push(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
  return out;
}

function TimeSelect({ label, value, from, to, onChange }: { label: string; value: string; from: string; to: string; onChange: (hhmm: string) => void }) {
  const [open, setOpen] = useState(false);
  const times = halfHours(from, to);
  return (
    <Select
      label={label}
      options={times.map(formatClock)}
      value={value ? formatClock(value) : 'Not given'}
      onChange={(word) => {
        const picked = times.find((time) => formatClock(time) === word);
        if (picked) onChange(picked);
      }}
      open={open}
      onToggle={() => setOpen((o) => !o)}
    />
  );
}

/** Most works shown at once; typing narrows the list. */
const WORKS_SHOWN = 20;

/** Up to three kinds of work, each with its years: from the server's list, or typed in the person's own words. */
function TradesField({ rows, works, onChange }: { rows: TradeRow[]; works: readonly Trade[]; onChange: (rows: TradeRow[]) => void }) {
  const [q, setQ] = useState('');
  const own = q.trim().replace(/\s+/g, ' ');
  const low = own.toLowerCase();
  const full = rows.length >= MAX_TRADES;
  const has = (name: string) => rows.some((row) => tradeLabel(row).toLowerCase() === name.toLowerCase());
  const listed = works.map((tr) => tr.name);
  const hits = findWork(works, own).map((h) => h.trade.name).filter((name) => !has(name));
  const canAddOwn = own.length > 1 && !has(own) && !listed.some((name) => name.toLowerCase() === low || t2(name) === low);
  const add = (next: TradeRow[]) => {
    onChange(next);
    setQ('');
  };
  return (
    <Col gap={10}>
      <Txt v="lbl">Your work and years</Txt>
      {rows.map((row, i) => {
        const setYears = (years: number) => onChange(rows.map((r, at) => (at === i ? { ...r, years } : r)));
        const y = row.years;
        return (
          <Col key={`${row.trade}-${row.otherName}`} gap={6}>
            <Between>
              <Txt v="small" w={700} style={{ flexShrink: 1 }}>
                {tradeLabel(row)}
              </Txt>
              <Txt v="link" onPress={() => onChange(rows.filter((_, at) => at !== i))} testID={`j2f-trade-remove-${i}`}>
                Remove
              </Txt>
            </Between>
            <Stepper
              value={y === null ? '–' : y === 0 ? 'New' : String(y)}
              unit={y === null ? 'tap + or −' : y === 0 ? 'or less than 1 year' : y === 1 ? 'year' : 'years'}
              onDown={() => setYears(Math.max(0, (y ?? 0) - 1))}
              onUp={() => setYears(Math.min(50, (y ?? 0) + 1))}
              downLabel={t2('Fewer years as {work}', { work: t2(tradeLabel(row)) })}
              upLabel={t2('More years as {work}', { work: t2(tradeLabel(row)) })}
            />
          </Col>
        );
      })}
      {full ? (
        <Txt v="tiny" muted>{t2('You can have up to {n}. Remove one to add another.', { n: MAX_TRADES })}</Txt>
      ) : (
        <>
          <Input label="Add another work" placeholder="Type your work" value={q} onChangeText={setQ} testID="j2f-trade-search" />
          {low ? (
            <Row wrap gap={8}>
              {hits.slice(0, WORKS_SHOWN).map((name) => (
                <Chip key={name} label={name} onPress={() => add(toggleTrade(rows, name).rows)} />
              ))}
              {canAddOwn ? <Chip label={t2('Add "{words}"', { words: own })} onPress={() => add([...rows, { trade: OTHER_TRADE, otherName: own, years: null }])} /> : null}
            </Row>
          ) : null}
        </>
      )}
    </Col>
  );
}

// ------------------------------------------------------------------ ask us to change a locked detail

function AskToChange({ details, locked }: { details: ProfileDetails; locked: readonly FieldSpec[] }) {
  const api = useCustomerApi();
  const { t } = useI18n();
  const [picked, setPicked] = useState<string[]>([]);
  const [warn, setWarn] = useState(false);
  const ask = useMutation({
    mutationFn: () => api.requestCallback({ profileId: details.profileId, topic: 'profile_change', when: 'now', from: null, to: null, note: askNote(details, picked) }),
  });
  if (ask.isSuccess) {
    return (
      <Note tone="ok">
        <Txt v="note" color={NOTE_FG.ok} testID="j2f-ask-sent">
          We have your request. A Laboura agent will call you about it.
        </Txt>
      </Note>
    );
  }
  return (
    <Card testID="j2f-ask">
      <Txt v="h2">Ask us to change it</Txt>
      <Txt v="small" muted>
        Tick what needs a change. Our team calls you to check it.
      </Txt>
      {locked.map((f) => (
        <Tick
          key={f.key}
          on={picked.includes(f.key)}
          onPress={() => {
            setWarn(false);
            setPicked((list) => (list.includes(f.key) ? list.filter((key) => key !== f.key) : [...list, f.key]));
          }}
        >
          {t2('Change: {detail}', { detail: t2(labelOf(details.kind, f.key)) })}
        </Tick>
      ))}
      <Problem text={warn ? 'Tick at least one detail first.' : null} testID="j2f-ask-problem" />
      {ask.isError ? <Note tone="bad">{plainError(t, ask.error)}</Note> : null}
      <Btn label={ask.isPending ? 'Sending…' : 'Ask Laboura to call me'} variant="green" disabled={ask.isPending} onPress={() => (picked.length === 0 ? setWarn(true) : ask.mutate())} testID="j2f-ask-send" />
    </Card>
  );
}

// ------------------------------------------------------------------ the form

interface Message {
  tone: 'ok' | 'info' | 'bad';
  text: string;
}

/** "Add this work" on a job: the form's start with that work chosen. Null: there is nothing to add. */
function withWork(start: Draft, work: string | undefined, listed: readonly string[]): Draft | null {
  if (!work) return null;
  const rows = rowsOf(start);
  const added = addOwnTrade(rows, work, listed).rows;
  return added.length > rows.length ? { ...start, trades: added } : null;
}

function EditForm({ profileId, details, lists, first, add, reload }: { profileId: string; details: ProfileDetails; lists: FormOptions; first?: string; add?: string; reload: () => Promise<unknown> }) {
  const api = useCustomerApi();
  const client = useQueryClient();
  const { t } = useI18n();
  const { refreshAccount } = useAuth();
  const { kind } = details;
  const base = useMemo(() => startDraft(details, lists), [details, lists]);
  // What the person changed; until then the form shows the server's values.
  const [edited, setEdited] = useState<Draft | null>(() => (details.canEdit && lockOf(details, 'trades') === null ? withWork(base, add, lists.trades.map((tr) => tr.name)) : null));
  // A new round draws the typed boxes again from the server's values (after a save, or a lock met on saving).
  const [round, setRound] = useState(0);
  const [tried, setTried] = useState(false);
  const [refused, setRefused] = useState<DetailsErrors>({});
  const [message, setMessage] = useState<Message | null>(null);
  const [busy, setBusy] = useState(false);
  const [locating, setLocating] = useState(false);
  const [placeNote, setPlaceNote] = useState('');

  const draft = edited ?? base;
  const today = todayKeyIst();
  // The exact place on the map is not shown or edited in this app.
  const fields = visibleFields(details).filter((f) => f.type !== 'pin');
  const editable = (key: string) => details.canEdit && lockOf(details, key) === null;
  const locked = fields.filter((f) => !editable(f.key));
  const errors: DetailsErrors = { ...(tried ? problemsOf(details, draft, today) : {}), ...refused };

  const change = (next: Draft) => {
    setEdited((d) => ({ ...(d ?? base), ...next }));
    setRefused((old) => Object.fromEntries(Object.entries(old).filter(([key]) => !(key in next))));
    setMessage(null);
  };
  // A month's pay is never a day's pay: when that changes, the amounts are typed again.
  const set = (key: string, value: Draft[string]) => change(key === 'salaryPeriod' && value !== draft.salaryPeriod ? { salaryPeriod: value, minSalary: null, maxSalary: null } : { [key]: value });
  const startAgain = () => {
    setEdited(null);
    setTried(false);
    setRefused({});
    setRound((n) => n + 1);
  };

  const problemOf = (f: FieldSpec): string | null => {
    const key = f.type === 'trades' ? Object.keys(errors).find((k) => /^(trades|(trade|tradeOther|years)\d+)$/.test(k)) : f.key;
    const word = key ? errors[key] : undefined;
    if (!key || !word) return null;
    if (key === 'locality' && word === 'form.required') return 'Pick your area, or tap "Use my location".';
    return key.startsWith('years') && word === 'form.required' ? 'Set the years for each work.' : problemWords(word);
  };

  const save = async (): Promise<void> => {
    if (busy) return;
    setMessage(null);
    setRefused({});
    const changes = changesOf(details, draft);
    if (Object.keys(changes).length === 0) {
      setMessage({ tone: 'info', text: 'Nothing has changed yet.' });
      return;
    }
    if (Object.keys(problemsOf(details, draft, today)).length > 0) {
      setTried(true);
      setMessage({ tone: 'bad', text: 'Please fix what is marked in red. Nothing was saved.' });
      return;
    }
    setBusy(true);
    try {
      // An area that is not in the list: the way to work is measured from it, so its place has to be known.
      if (kind === 'job_seeker' && 'locality' in changes && base.pin !== null && !('latitude' in changes) && !lists.areas.some((a) => a.name === draft.locality)) {
        const spot = await placeOfArea(String(draft.locality), String(draft.pincode));
        if (!spot) {
          setPlaceNote('We could not find this area. Tap "Use my location", or pick the nearest area from the list.');
          setMessage({ tone: 'bad', text: 'Please check your area. Nothing was saved.' });
          return;
        }
        changes.latitude = spot.latitude;
        changes.longitude = spot.longitude;
      }
      const saved = await api.updateProfileDetails(profileId, changes);
      client.setQueryData(['details', profileId], saved);
      const keys = Object.keys(changes);
      const waiting = keys.filter((key) => saved.pending?.[key]);
      const parts = [
        waiting.length < keys.length ? 'Saved. Your details are up to date.' : null,
        waiting.length > 0 ? t2('Sent to our team to check: {details}. What we have now stays until then.', { details: waiting.map((key) => t2(labelOf(kind, key)).toLowerCase()).join(', ') }) : null,
      ];
      startAgain();
      setMessage({ tone: 'ok', text: t2Join(parts, ' ') });
      // The name and area show at once on Home and Me.
      void refreshAccount();
      void client.invalidateQueries({ queryKey: queryKeys.homes });
      // The job list goes by these details.
      void client.invalidateQueries({ queryKey: ['suitable-jobs', profileId] });
    } catch (err) {
      const code = isApiError(err) ? err.code : null;
      const field = isApiError(err) ? err.field<unknown>('field') : null;
      if (code === 'FIELD_LOCKED') {
        const text =
          typeof field === 'string' && LABEL[field]
            ? t2('{detail}: this cannot be changed in the app any more. Nothing was saved. Ask us to change it.', { detail: t2(labelOf(kind, field)) })
            : 'This detail cannot be changed in the app any more. Nothing was saved. Ask us to change it.';
        setMessage({ tone: 'bad', text });
        await reload();
        startAgain();
      } else if (code === 'UNDER_18') {
        setRefused({ dateOfBirth: 'details.under18' });
        setMessage({ tone: 'bad', text: 'Please check the date of birth. Nothing was saved.' });
      } else if (code === 'VALIDATION_FAILED') {
        if (typeof field === 'string') setRefused({ [field === 'latitude' || field === 'longitude' ? 'locality' : field]: 'details.checkField' });
        setMessage({ tone: 'bad', text: 'Some of this was not accepted. Please check it and try again. Nothing was saved.' });
      } else {
        setMessage({ tone: 'bad', text: plainError(t, err) });
      }
    } finally {
      setBusy(false);
    }
  };

  /** An emptied box of a detail that was never given is no change. */
  const setText = (key: string, text: string) => set(key, text === '' && (details.values[key] ?? null) === null ? null : text);

  const pickArea = (area: string, pincode: string) => {
    const spot = lists.areas.find((a) => a.name === area);
    const moves = kind === 'job_seeker' && base.pin !== null && spot !== undefined;
    const pin = moves && area !== details.values.locality ? { latitude: spot.latitude, longitude: spot.longitude } : base.pin;
    setPlaceNote('');
    change({ locality: area, pincode, pin: pin ?? null });
  };

  /** Fills the area and PIN code from the phone. A person's own place is kept only to about a kilometre. */
  const locate = async (): Promise<void> => {
    if (locating) return;
    setLocating(true);
    setPlaceNote('');
    const found = await readPin();
    setLocating(false);
    if (found.status !== 'ok') {
      setPlaceNote(found.status === 'denied' ? 'Location is off for Laboura on this phone. Pick your area from the list.' : 'We could not find your place. Pick your area from the list.');
      return;
    }
    const place = areaFromLocation(lists.areas, found.pin, found.postalCode, found.areaName);
    if (!place.area) {
      setPlaceNote('We could not find the name of your area. Type it, or pick the nearest one.');
      return;
    }
    change({ locality: place.area, pincode: place.pincode ?? '', pin: kind === 'job_seeker' && place.pin ? place.pin : base.pin ?? null });
    if (!place.pincode) setPlaceNote('Now type your 6-digit PIN code.');
  };

  // The most businesses pay for each of the person's works, for a month: the tip, the bar under the lowest salary, and a
  // line when more than the highest of them is asked.
  const tops = kind === 'job_seeker' && draft.salaryPeriod !== 'daily' ? topPays(lists.trades, rowsOf(draft)) : [];
  const limit = payLimit(tops);
  const usual = limit?.usual ?? null;
  const asksMore = usual !== null && typeof draft.minSalary === 'number' && draft.minSalary > usual.maxPaise;

  const control = (f: FieldSpec): ReactNode => {
    const value = draft[f.key];
    const label = labelOf(kind, f.key);
    const text = typeof value === 'string' ? value : '';
    const testID = `j2f-${f.key}`;
    if (f.key === 'locality') return <AreaPicker areas={lists.areas} area={text} pincode={typeof draft.pincode === 'string' ? draft.pincode : ''} onPick={pickArea} onPincode={(pincode) => set('pincode', pincode)} onLocate={() => void locate()} locating={locating} note={placeNote} testID="j2f-area" />;
    switch (f.type) {
      case 'text':
        return <Input label={label} value={text} onChangeText={(next) => setText(f.key, next)} testID={testID} />;
      case 'email':
        return <Input label={label} value={text} onChangeText={(next) => setText(f.key, next)} keyboardType="email-address" testID={testID} />;
      case 'pincode':
        return <Input label={label} value={text} onChangeText={(next) => setText(f.key, next.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" maxLength={6} testID={testID} />;
      case 'date':
        if (f.key === 'dateOfBirth') return <DobField value={text} onChange={(key) => set(f.key, key)} today={today} />;
        return (
          <Col gap={6}>
            <Txt v="lbl">{label}</Txt>
            <StartDate value={text} today={today} onChange={(date) => set(f.key, date)} pastIsNow testID={testID} lineTestID={`${testID}-now`} />
          </Col>
        );
      case 'gender':
        return <Choices label={label} choices={withSaved(GENDERS, [text])} values={[text]} onPick={(next) => set(f.key, next)} />;
      case 'period':
        return (
          <Col gap={6}>
            <Txt v="lbl">{label}</Txt>
            <Seg options={PERIODS.map((p) => p.label)} value={PERIODS.find((p) => p.value === text)?.label ?? ''} onChange={(word) => set(f.key, PERIODS.find((p) => p.label === word)?.value ?? text)} />
          </Col>
        );
      case 'money': {
        const paise = typeof value === 'number' ? value : null;
        if (kind === 'job_seeker') {
          const box = <SalaryCard label={label} paise={paise} onChange={(next) => set(f.key, next)} daily={draft.salaryPeriod === 'daily'} from={f.key === 'minSalary' ? limit?.from : null} testID={testID} />;
          return f.key === 'minSalary' ? <Col gap={12}>{box}<LessPayTip testID="j2f-less-tip" /></Col> : box;
        }
        return <Input label={label} prefix="₹" value={rupeesTyped(paise)} onChangeText={(next) => set(f.key, paiseOf(next))} keyboardType="number-pad" maxLength={6} testID={testID} />;
      }
      case 'time':
        return <TimeSelect label={label} value={text} from={f.from ?? '00:00'} to={f.to ?? '23:30'} onChange={(next) => set(f.key, next)} />;
      case 'checkbox':
        return (
          <Tick on={value === true} onPress={() => set(f.key, value !== true)}>
            {label}
          </Tick>
        );
      case 'chips': {
        const picked = listOf(value);
        const flip = (next: string) => set(f.key, picked.includes(next) ? picked.filter((v) => v !== next) : [...picked, next]);
        if (f.choices === 'extras') return <ExtrasPicker label={label} offered={lists.jobSeeker?.wantedExtras ?? []} values={picked} onChange={(next) => set(f.key, next)} testID={testID} />;
        if (f.choices === 'spoken') {
          return (
            <Col gap={8}>
              <Txt v="lbl">{label}</Txt>
              <LanguagePicker values={picked} onChange={(next) => set(f.key, next)} />
            </Col>
          );
        }
        return <Choices label={label} choices={withSaved(choicesOf(f.choices, lists), listOf(base[f.key]))} values={picked} onPick={flip} pictured={f.choices === 'shift' || f.choices === 'jobType'} />;
      }
      case 'select': {
        const now = value === null || value === undefined ? '' : String(value);
        const saved = base[f.key] === null || base[f.key] === undefined ? '' : String(base[f.key]);
        if (f.choices === 'travel') {
          const home = (draft.pin as { latitude: number; longitude: number } | null | undefined) ?? lists.areas.find((a) => a.name === draft.locality) ?? null;
          return (
            <Col gap={6}>
              <Txt v="lbl">{label}</Txt>
              <TravelPicker km={typeof value === 'number' ? value : null} onChange={(next) => set(f.key, next)} bengaluru={nearBengaluru(home)} testID={testID} />
            </Col>
          );
        }
        if (f.choices === 'businessType') return <KindField label={label} lists={lists} value={now} onPick={(next) => set(f.key, next)} testID={testID} />;
        return <Choices label={label} choices={withSaved(choicesOf(f.choices, lists), [saved])} values={[now]} onPick={(next) => set(f.key, next)} pictured={f.choices === 'shift' || f.choices === 'jobType'} />;
      }
      case 'trades':
        return <TradesField rows={rowsOf(draft)} works={lists.trades} onChange={(rows) => set('trades', rows)} />;
      default:
        return null;
    }
  };

  const sections: { title: MessageKey; fields: FieldSpec[] }[] = [];
  for (const f of fields) {
    const last = sections[sections.length - 1];
    if (last && last.title === f.section) last.fields.push(f);
    else sections.push({ title: f.section, fields: [f] });
  }
  // Opened from "Change" beside one detail: that detail's part comes first, so it is what the person sees.
  const asked = sections.findIndex((section) => section.fields.some((f) => f.key === first));
  if (asked > 0) sections.unshift(...sections.splice(asked, 1));
  // The area's own picker has the PIN code in it.
  const inPicker = (f: FieldSpec) => f.key === 'pincode' && editable('pincode') && editable('locality') && fields.some((x) => x.key === 'locality');
  const canSave = fields.some((f) => editable(f.key));

  const footer = canSave ? (
    <>
      {message ? (
        <Note tone={message.tone}>
          <Txt v="note" color={NOTE_FG[message.tone]} testID="j2f-message">
            {message.text}
          </Txt>
        </Note>
      ) : null}
      <Btn label={busy ? 'Saving…' : 'Save'} disabled={busy} onPress={() => void save()} testID="j2f-save" />
    </>
  ) : undefined;

  return (
    <Screen testID="j2f-edit" header={<Header back title="Edit my details" sub={details.code ? t2('Laboura ID {code}', { code: details.code }) : undefined} />} footer={footer}>
      {details.canEdit ? null : (
        <Note tone="info">
          <Txt v="note" color={NOTE_FG.info} testID="j2f-owner-only">
            Only the owner of the business can change these details. Ask the owner, or ask us to call you.
          </Txt>
        </Note>
      )}
      {sections.map((section) => (
        <Card key={section.title} gap={14}>
          <Row gap={12}>
            <TileIcon d={SECTION_ICON[section.title] ?? ic.user} size={38} />
            <Txt v="h2" style={{ flex: 1 }}>{SECTION[section.title] ?? 'Your details'}</Txt>
          </Row>
          {section.fields.some((f) => f.key === 'name' && editable('name')) && kind !== 'business' ? (
            <Txt v="tiny" muted>
              {kind === 'job_seeker'
                ? 'If your ID is already checked and a new name, date of birth or gender does not match it, our team checks the change first.'
                : 'If your ID is already checked and a new name does not match it, our team checks the change first.'}
            </Txt>
          ) : null}
          {section.fields.map((f) => {
            if (inPicker(f)) return null;
            const reason = lockOf(details, f.key);
            return (
              <Col key={`${f.key}-${round}`} gap={6}>
                {editable(f.key) ? (
                  <>
                    {f.key === 'minSalary' ? <PayTip works={tops} testID="j2f-pay-tip" /> : null}
                    {control(f)}
                    <Problem text={problemOf(f)} testID={`j2f-${f.key}-problem`} />
                    {f.key === 'minSalary' && usual && asksMore ? (
                      <Note tone="warn">
                        <Txt v="note" color={NOTE_FG.warn} testID="j2f-asks-more">
                          {t2('Most businesses pay up to {to} a month for {work}.', { to: rupees(usual.maxPaise), work: t2(usual.work) })}
                          {` ${t2('You ask for more than that, so fewer jobs will suit you.')}`}
                        </Txt>
                      </Note>
                    ) : null}
                    {f.key === 'locality' ? <Problem text={errors.pincode && editable('pincode') ? 'Please check the PIN code: it has 6 digits.' : null} testID="j2f-pincode-problem" /> : null}
                  </>
                ) : (
                  <Col gap={2} style={{ paddingVertical: 2 }}>
                    <Txt v="tiny" muted>
                      {labelOf(kind, f.key)}
                    </Txt>
                    <Txt v="small" w={700} testID={`j2f-${f.key}-locked`}>
                      {shownValue(f, base, lists)}
                    </Txt>
                    {details.canEdit && reason ? (
                      <Row gap={6} align="flex-start" style={{ marginTop: 2 }}>
                        <Icon d={ic.lock} size={14} color={C.grey} sw={2} />
                        <Txt v="tiny" muted style={{ flex: 1 }} testID={`j2f-${f.key}-why`}>
                          {LOCK_WORDS[reason]}
                        </Txt>
                      </Row>
                    ) : null}
                  </Col>
                )}
                {details.pending?.[f.key] ? (
                  <Row wrap gap={8} style={{ marginTop: 2 }}>
                    <Pill tone="amber">Being checked</Pill>
                    <Txt v="tiny" muted style={{ flexShrink: 1 }} testID={`j2f-${f.key}-pending`}>
                      Our team is checking the change you sent. What we have now stays until then.
                    </Txt>
                  </Row>
                ) : null}
              </Col>
            );
          })}
        </Card>
      ))}
      {locked.length > 0 ? <AskToChange details={details} locked={locked} /> : null}
    </Screen>
  );
}

// ------------------------------------------------------------------ the page

export default function LiveJ2fSalaryNudge() {
  const api = useCustomerApi();
  const nav = useNav();
  const params = useParams();
  const kind = kindOf(params.for);
  const mine = useMyProfile(kind);
  const profileId = mine.profile?.id ?? '';
  const details = useQuery({ queryKey: ['details', profileId], queryFn: () => api.profileDetails(profileId), enabled: profileId !== '' });
  const lists = useQuery({ queryKey: queryKeys.formOptions, queryFn: () => api.formOptions(), staleTime: 60 * 60_000 });

  if (!mine.error && mine.profile && details.data && lists.data) {
    return <EditForm profileId={profileId} details={details.data} lists={lists.data} first={params.first} add={params.add} reload={() => details.refetch()} />;
  }
  const failed: unknown = mine.error ?? (!details.data && details.isError ? details.error : !lists.data && lists.isError ? lists.error : null);
  const retry = () => {
    if (mine.error) mine.retry();
    if (details.isError) void details.refetch();
    if (lists.isError) void lists.refetch();
  };
  return (
    <Screen testID="j2f-edit" header={<Header back title="Edit my details" />}>
      {failed ? (
        <>
          <ErrorBody error={failed} onRetry={retry} />
          <Btn label="Help" variant="line" onPress={() => nav.go('X2Help')} testID="j2f-help" />
        </>
      ) : (
        <LoadingBody />
      )}
    </Screen>
  );
}
