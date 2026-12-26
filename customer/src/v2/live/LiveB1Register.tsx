import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import { PIN_PROOF, type BusinessContactRole, type BusinessType, type EmployeeBand, type FormOptions, type ProfileSummary, type Shift, type Trade } from '@/api/types';
import { useAuth } from '@/auth/AuthProvider';
import { addDays, todayKeyIst } from '@/components/form';
import { readPin } from '@/device/location';
import { useI18n } from '@/i18n';
import { areaFromLocation } from '@/lib/areaFromLocation';
import { clearDraft, useDraft } from '@/lib/drafts';
import { rupees } from '@/lib/money';
import { isPincode } from '@/lib/validate';
import { emptyBusiness, emptyStaffRow, staffTradeName, toBusinessForm, type BusinessDraft, type StaffRow } from '@/screens/RegisterBusiness/form';
import { EXPERIENCE_NEEDED, businessTypeChoices } from '@/screens/shared/choices';
import { asTyped, t2, t2Join } from '../i18n';
import { rich } from '../i18n/rich';
import { useNav } from '../nav';
import { Between, Btn, C, Card, Chip, Col, Grid, Header, Icon, Input, MapBox, Note, NOTE_FG, Pill, Row, Screen, Seg, Stepper, Tick, TickMissing, Txt, ic } from '../ui';
import {
  AreaPicker,
  ErrorBody,
  LoadingBody,
  ProblemNote,
  RegisteredBefore,
  registerProblem,
  serverKindGroups,
  serverKindOtherMax,
  type KindGroup,
  type RegisterProblem,
} from './accountParts';
import { ALL_PICTURE, KIND_PICTURES, LabouraCard, PictureTile, SearchField, WORK_PICTURES, pictured } from './designForms';
import { HOME_SCREEN } from './liveScreens';
import { useMeetingsOn } from './payParts';

/**
 * Business sign-up, connected to Laboura's server (POST /me/register/business). The steps and the look are the
 * sample B1Register's: about you, the business and its kind, where it is, who they need, then a yes before
 * sending, and the real Business ID from the server's answer. It starts empty and nothing is made up. The picture tiles
 * are the server's own kinds of business and work; how many people live near is left out (the server does not say).
 * The answers are kept as the old form's draft (`BusinessDraft`), so the request is built by `toBusinessForm`.
 */

const TITLES = ['What is your name?', 'Tell us about your business', 'Where is it?', 'Who do you need?', 'Your permission', 'You are registered'] as const;

/** One line under each question: why Laboura asks it. */
const WHYS: readonly string[] = [
  'So our team knows who to talk to. Workers never see your number.',
  'Workers want to know what kind of place it is.',
  'Workers see only the area until an interview is fixed.',
  'Tell us once. We look for people who fit.',
  'You decide what we may use.',
];

const ROLES: readonly { value: BusinessContactRole; label: string }[] = [
  { value: 'owner', label: 'Owner' },
  { value: 'manager', label: 'Manager' },
  { value: 'hr', label: 'HR' },
  { value: 'supervisor', label: 'Supervisor' },
];

const BANDS: readonly EmployeeBand[] = ['1-5', '6-20', '21-50', '51-200', '200+'];

const SHIFTS: readonly { value: Shift; label: string }[] = [
  { value: 'day', label: 'Day' },
  { value: 'night', label: 'Night' },
  { value: 'rotational', label: 'Rotational' },
  { value: 'any', label: 'Any shift' },
];

const STARTS: readonly { label: string; days: number }[] = [
  { label: 'Now', days: 0 },
  { label: 'In 1 week', days: 7 },
  { label: 'In 1 month', days: 30 },
];

const EXPERIENCE_WORDS: Record<(typeof EXPERIENCE_NEEDED)[number]['value'], string> = { '0': 'New is fine', '1': '1 year', '2': '2 years', '3': '3 years', '5': '5 years or more' };

/** The two that are needed before the details are sent. The third is the server's own "Laboura may call me" tick. */
export const B1_TICKS = [
  'Use my business details (name, kind, place, my name and mobile number) to find people who fit.',
  'Show my kind of business and area to job seekers. They see the name and address only after an interview is fixed.',
  'Laboura may call or message me to help me finish this sign-up (optional).',
] as const;

const NEEDED_TICKS = 2;

/** The design's "Use my location" icon (a dot with four marks around it). */
const LOCATE = 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 2v4M12 18v4M2 12h4M18 12h4';

/** A fresh form: every answer empty and no staff row. */
function startDraft(): BusinessDraft {
  return { ...emptyBusiness(), staffNeeded: [] };
}

/** "Now", "In 1 week" or "In 1 month" for a saved start date; '' when it is none of today's three. */
function startLabel(startDate: string, today: string): string {
  return STARTS.find((s) => addDays(today, s.days) === startDate)?.label ?? '';
}

/** What is still missing on one staff row, in the person's words. The server needs every one of these. */
export function staffRowMissing(row: StaffRow, today: string): string[] {
  const missing: string[] = [];
  if (!row.count || row.count < 1) missing.push('how many people');
  if (!row.salaryMinPaise || row.salaryMinPaise <= 0) missing.push('pay from');
  if (!row.salaryMaxPaise || row.salaryMaxPaise <= 0) missing.push('pay up to');
  else if (row.salaryMinPaise && row.salaryMaxPaise < row.salaryMinPaise) missing.push('pay up to (it is less than pay from)');
  if (!startLabel(row.startDate, today)) missing.push('when they should start');
  if (!row.experience) missing.push('experience needed');
  return missing;
}

/** Rupees typed in a box → paise (null when empty). */
function typedPaise(text: string): number | null {
  const digits = text.replace(/\D/g, '').slice(0, 7);
  return digits ? Number(digits) * 100 : null;
}

function paiseTyped(paise: number | null): string {
  return paise ? String(Math.round(paise / 100)) : '';
}

interface StaffCardProps {
  row: StaffRow;
  index: number;
  /** The server's trade, for its usual pay. */
  trade: Trade | undefined;
  today: string;
  onChange: (patch: Partial<StaffRow>) => void;
  onRemove: () => void;
}

/** One kind of staff: how many, the pay range, the shift, the start and the experience (all needed by the server). */
function StaffCard({ row, index, trade, today, onChange, onRemove }: StaffCardProps) {
  const name = t2(staffTradeName(row));
  const count = row.count ?? 1;
  const shift = SHIFTS.find((s) => s.value === row.shift)?.label ?? '';
  return (
    <Card gap={10} testID={`b1-staff-${index}`}>
      <Between>
        <Txt v="h2" style={{ flexShrink: 1 }}>
          {name}
        </Txt>
        <Txt v="link" onPress={onRemove} testID={`b1-staff-remove-${index}`}>
          Remove
        </Txt>
      </Between>
      <Txt v="lbl">How many people?</Txt>
      <Stepper
        value={String(count)}
        unit={count === 1 ? 'person' : 'people'}
        onDown={() => onChange({ count: Math.max(1, count - 1) })}
        onUp={() => onChange({ count: Math.min(99, count + 1) })}
        downLabel={t2('Fewer: {work}', { work: name })}
        upLabel={t2('More: {work}', { work: name })}
      />
      <Grid cols={2}>
        <Input label="Pay from (₹ a month)" value={paiseTyped(row.salaryMinPaise)} onChangeText={(text) => onChange({ salaryMinPaise: typedPaise(text) })} keyboardType="number-pad" maxLength={7} testID={`b1-staff-min-${index}`} />
        <Input label="Pay up to (₹ a month)" value={paiseTyped(row.salaryMaxPaise)} onChangeText={(text) => onChange({ salaryMaxPaise: typedPaise(text) })} keyboardType="number-pad" maxLength={7} testID={`b1-staff-max-${index}`} />
      </Grid>
      {trade && trade.salaryMinPaise > 0 && trade.salaryMaxPaise > 0 ? (
        <Txt v="tiny" muted>
          {t2('Usual pay for this work: {from} to {to} a month.', { from: rupees(trade.salaryMinPaise), to: rupees(trade.salaryMaxPaise) })}
        </Txt>
      ) : null}
      <Txt v="lbl">Shift</Txt>
      <Seg
        options={SHIFTS.map((s) => s.label)}
        value={shift}
        onChange={(label) => {
          const next = SHIFTS.find((s) => s.label === label);
          if (next) onChange({ shift: next.value });
        }}
      />
      <Txt v="lbl">When should they start?</Txt>
      <Seg
        options={STARTS.map((s) => s.label)}
        value={startLabel(row.startDate, today)}
        onChange={(label) => {
          const next = STARTS.find((s) => s.label === label);
          if (next) onChange({ startDate: addDays(today, next.days) });
        }}
      />
      <Txt v="lbl">Experience needed</Txt>
      <Row wrap gap={8}>
        {EXPERIENCE_NEEDED.map((x) => (
          <Chip key={x.value} label={EXPERIENCE_WORDS[x.value]} on={row.experience === x.value} onPress={() => onChange({ experience: x.value })} />
        ))}
      </Row>
    </Card>
  );
}

/** What the ID card of the last page says, from what the person typed. */
interface CardFacts {
  kind: string;
  area: string;
  street: string;
  contact: string;
  /** The works they need, by name. */
  needs: readonly string[];
}

interface Done {
  profile: ProfileSummary;
  card: CardFacts;
  /** The account has the "Laboura may call me" tick, so the team's call task is really made. */
  willCall: boolean;
  /** The server lets only the owner take the photos and sign. */
  owner: boolean;
  /** Staff rows went with the details. */
  staffSent: number;
  /** All of them are open already (the server's own word). */
  opened: number;
}

/** One row of the open list. */
function ListRow({ label, on = false, onPress }: { label: string; on?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }} style={[styles.listRow, on ? { backgroundColor: C.blue100 } : null]}>
      <Txt v="small" w={600} style={{ flex: 1 }}>{label}</Txt>
      {on ? <Icon d={ic.check} size={18} color={C.blue} sw={3} /> : null}
    </Pressable>
  );
}

/** The kinds the form offers: the server's own list (never a household); an older server sends none, so the old form's list. */
function kindGroups(options: FormOptions, t: Parameters<typeof businessTypeChoices>[0]): KindGroup[] {
  const sent = serverKindGroups(options);
  return sent.length > 0 ? sent : [{ key: 'all', label: '', types: businessTypeChoices(t) }];
}

function kindLabel(options: FormOptions | undefined, value: string, t: Parameters<typeof businessTypeChoices>[0]): string {
  const kinds = options ? kindGroups(options, t).flatMap((g) => g.types) : [];
  return kinds.find((k) => k.value === value)?.label ?? '';
}

export default function LiveB1Register() {
  const nav = useNav();
  const api = useCustomerApi();
  const { t } = useI18n();
  const { account, refreshAccount, setActiveProfileId } = useAuth();
  const meetings = useMeetingsOn();
  const [draft, setDraft, ready] = useDraft('business', startDraft());
  const options = useQuery({ queryKey: queryKeys.formOptions, queryFn: () => api.formOptions(), staleTime: 60 * 60_000 });

  const [step, setStep] = useState(0);
  const [tried, setTried] = useState<readonly number[]>([]);
  const [kindQ, setKindQ] = useState('');
  const [tradeQ, setTradeQ] = useState('');
  const [moreWork, setMoreWork] = useState(false);
  const [allKindsOpen, setAllKindsOpen] = useState(false);
  const [allWork, setAllWork] = useState(false);
  const [ticks, setTicks] = useState<readonly boolean[]>([false, false, false]);
  const [locating, setLocating] = useState(false);
  const [locateNote, setLocateNote] = useState('');
  const [problem, setProblem] = useState<RegisterProblem | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const today = todayKeyIst();

  // A draft from the older form can hold a staff row with no job picked, or "Other" with no name: such a row has no card here.
  useEffect(() => {
    if (!ready) return;
    setDraft((d) => (d.staffNeeded.some((r) => !staffTradeName(r)) ? { ...d, staffNeeded: d.staffNeeded.filter((r) => staffTradeName(r)) } : d));
  }, [ready, setDraft]);

  const send = useMutation({
    mutationFn: async () => {
      const areas = options.data?.areas ?? [];
      const rows = draft.staffNeeded.filter((r) => staffTradeName(r));
      // "Laboura may call me" is the account's own tick on the server (PATCH /me): only that makes the team's call real.
      let willCall = account?.contactMe === true;
      if (ticks[2] === true && !willCall) {
        willCall = await api
          .updateMe({ contactMe: true })
          .then((me) => me.contactMe === true)
          .catch(() => false);
      }
      // PIN sign-in: a registration carries no code (the server makes the record with the number not yet proven).
      const result = await api.registerBusiness(toBusinessForm({ ...draft, staffNeeded: rows }, areas), { requestId: PIN_PROOF, code: '' });
      await refreshAccount().catch(() => null);
      setActiveProfileId(result.profile.id);
      await clearDraft('business');
      const typedKind = draft.businessType === 'other' ? (draft.businessTypeOther ?? '').trim() : '';
      const card: CardFacts = {
        kind: typedKind ? asTyped(typedKind) : t2(kindLabel(options.data, draft.businessType, t)),
        area: draft.area,
        street: [draft.shopNumber.trim(), draft.street.trim()].filter(Boolean).join(', '),
        contact: draft.contactName.trim(),
        needs: rows.map((r) => staffTradeName(r)),
      };
      return { card, result, willCall, staffSent: rows.length, opened: result.jobs && result.jobs.waiting === 0 ? result.jobs.opened : 0, owner: draft.contactRole === 'owner' };
    },
    onSuccess: ({ card, result, willCall, staffSent, opened, owner }) => {
      setDraft(startDraft());
      if (result.existing) nav.replace(HOME_SCREEN.business);
      else setDone({ card, profile: result.profile, willCall, staffSent, opened, owner });
    },
    onError: (err) => setProblem(registerProblem(t, err)),
  });

  const help = (
    <Txt v="tiny" w={600} color={C.white} onPress={() => nav.go('X2Help')} testID="b1-help">
      Need help?
    </Txt>
  );

  if (done) {
    return (
      <Screen
        testID="b1-register"
        header={<Header kicker="You are in" title={TITLES[5]} progress={100} right={help} />}
        footer={
          <>
            {meetings && done.opened > 0 ? <Btn label="See people" onPress={() => nav.replace('B3People')} testID="b1-people" /> : meetings && done.staffSent > 0 ? <Btn label="Open my vacancy now" onPress={() => nav.replace('B8Setup', { open: '1' })} testID="b1-open-vacancy" /> : null}
            <Btn label="Go to Home" variant={meetings && done.staffSent > 0 ? 'line' : 'primary'} onPress={() => nav.replace(HOME_SCREEN.business)} testID="b1-home" />
            {meetings ? null : done.owner ? <Btn label="Do the photos and agreement now" variant="line" onPress={() => nav.replace('B8Setup')} testID="b1-go-on" /> : <Btn label="See what is still to do" variant="line" onPress={() => nav.replace('B8Setup')} testID="b1-go-on" />}
          </>
        }
      >
        <Col gap={4}>
          <Txt v="big" center>Your Business ID is ready</Txt>
        </Col>
        <View testID="b1-done-card">
          <LabouraCard
            kind="BUSINESS ID"
            verified={false}
            name={done.profile.displayName}
            line1={done.card.kind || undefined}
            line2={done.card.area || undefined}
            chips={[
              done.card.needs.length > 0 ? [t2('Needs: {work}', { work: t2(done.card.needs[0] ?? '') }), done.card.needs.length > 1 ? `+${done.card.needs.length - 1}` : ''].join(' ').trim() : '',
              done.owner && done.card.contact ? t2('Owner: {name}', { name: done.card.contact }) : '',
            ].filter(Boolean)}
            foot={[done.profile.code ? t2('ID {code}', { code: done.profile.code }) : '', done.card.street]}
            photoHint="Add shop photo"
          />
        </View>
        {meetings ? (
          <Note tone="info">
            {done.opened > 0
              ? done.opened === 1
                ? 'Your vacancy is open. Now you can see the people who suit it. Looking and tapping Interested is free.'
                : 'Your vacancies are open. Now you can see the people who suit them. Looking and tapping Interested is free.'
              : done.staffSent > 0
              ? 'One step is left: open your vacancy with your PIN. Then you see the people who suit it. Looking and tapping Interested is free.'
              : 'Next: add a vacancy. Then you see the people who suit it. Looking and tapping Interested is free.'}
          </Note>
        ) : (
          <>
            <Card variant="focus" gap={6} testID="b1-done-next">
              <Txt v="h2">Shop photo, owner check, then your vacancies</Txt>
              <Txt v="small" muted>
                {done.owner
                  ? 'Do them now, or later from your home screen, under Set up and vacancies.'
                  : 'The owner has to do the photo, the check and the business agreement. Your vacancies are on your home screen, under Set up and vacancies.'}
              </Txt>
            </Card>
            {done.willCall ? (
              <Note tone="ok">{"Laboura's team will call you to help you finish the checks."}</Note>
            ) : (
              <Note tone="info">Want help with the next steps? You can ask for a call from Help.</Note>
            )}
          </>
        )}
      </Screen>
    );
  }

  const header = (title: string, kicker?: string, progress?: number, onBack?: () => void) => <Header back onBack={onBack} kicker={kicker} title={title} sub={kicker ? WHYS[step] : undefined} progress={progress} right={help} />;

  if (!ready || options.isLoading) {
    return (
      <Screen testID="b1-register" header={header('Business sign-up')}>
        <LoadingBody />
      </Screen>
    );
  }
  if (options.isError || !options.data) {
    return (
      <Screen testID="b1-register" header={header('Business sign-up')}>
        <ErrorBody error={options.error} onRetry={() => void options.refetch()} />
      </Screen>
    );
  }

  const { areas, trades } = options.data;
  const set = <K extends keyof BusinessDraft>(key: K, value: BusinessDraft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  const groups = kindGroups(options.data, t);
  const allKinds = groups.flatMap((g) => g.types);
  const otherOffered = allKinds.some((k) => k.value === 'other');
  const otherMax = serverKindOtherMax(options.data);
  const kindQq = kindQ.trim().toLowerCase();
  const kindHits = groups.map((g) => ({ ...g, types: kindQq ? g.types.filter((k) => k.label.toLowerCase().includes(kindQq) || t2(k.label).includes(kindQq)) : g.types })).filter((g) => g.types.length > 0);
  const pickedKind = allKinds.find((k) => k.value === draft.businessType);
  const kindTiles = pictured(KIND_PICTURES, allKinds.map((k) => k.value)).flatMap(({ name, d }) => {
    const kind = allKinds.find((k) => k.value === name);
    return kind ? [{ value: name, label: kind.label, d }] : [];
  });
  const showKindList = allKindsOpen || kindQq.length > 0 || kindTiles.length === 0;
  // The server's values (restaurant, dental_clinic…) are newer than the client's `BusinessType` names; the request carries the value as it is.
  const pickKind = (value: string) => {
    setAllKindsOpen(false);
    setDraft((d) => ({ ...d, businessType: value as BusinessType, businessTypeOther: value === 'other' ? d.businessTypeOther : '' }));
    setKindQ('');
  };
  const takeTypedKind = () => {
    setAllKindsOpen(false);
    const typed = kindQ.trim().slice(0, otherMax);
    setDraft((d) => ({ ...d, businessType: 'other', businessTypeOther: typed }));
    setKindQ('');
  };

  // Who they need: jobs from the server's own list.
  const rows = draft.staffNeeded.filter((r) => staffTradeName(r));
  const tradeQq = tradeQ.trim().toLowerCase();
  const tradeHits = tradeQq ? trades.filter((tr) => tr.name.toLowerCase().includes(tradeQq) || t2(tr.name).includes(tradeQq)) : trades;
  const workTiles = pictured(WORK_PICTURES, trades.map((tr) => tr.name));
  const showWorkList = allWork || tradeQq.length > 0 || workTiles.length === 0;
  const toggleTrade = (name: string) => {
    setDraft((d) => ({
      ...d,
      staffNeeded: d.staffNeeded.some((r) => r.trade === name) ? d.staffNeeded.filter((r) => r.trade !== name) : [...d.staffNeeded, { ...emptyStaffRow(), trade: name }],
    }));
    setTradeQ('');
    setMoreWork(false);
    setAllWork(false);
  };
  const sameRow = (a: StaffRow, b: StaffRow) => a.trade === b.trade && staffTradeName(a) === staffTradeName(b);
  const setRow = (row: StaffRow, patch: Partial<StaffRow>) => setDraft((d) => ({ ...d, staffNeeded: d.staffNeeded.map((r) => (sameRow(r, row) ? { ...r, ...patch } : r)) }));
  const removeRow = (row: StaffRow) => setDraft((d) => ({ ...d, staffNeeded: d.staffNeeded.filter((r) => !sameRow(r, row)) }));

  const locate = async () => {
    setLocating(true);
    setLocateNote('');
    const found = await readPin();
    setLocating(false);
    if (found.status !== 'ok') {
      setLocateNote(found.status === 'denied' ? 'Location is off for Laboura on this phone. Pick your area from the list.' : 'We could not find your place. Pick your area from the list.');
      return;
    }
    const place = areaFromLocation(areas, found.pin, found.postalCode, found.areaName);
    setDraft((d) => ({ ...d, pin: found.pin, area: place.area ?? d.area, pincode: place.pincode ?? d.pincode }));
    setLocateNote(place.area ? '' : 'We have your place. Pick your area from the list.');
  };

  /** What is still missing on each step, in the person's words. Only what this form asks is checked. */
  const missingOn = (at: number): string[] => {
    const missing: string[] = [];
    if (at === 0) {
      if (draft.contactName.trim().length < 2) missing.push('your name');
      if (!draft.contactRole) missing.push('what you are at the business');
    }
    if (at === 1) {
      if (draft.boardName.trim().length < 2) missing.push('the business name');
      if (!draft.businessType) missing.push('the kind of business');
      else if (draft.businessType === 'other' && (draft.businessTypeOther ?? '').trim().length < 2) missing.push('the kind of business, in your words');
      if (!draft.employeeBand) missing.push('how many people work there now');
    }
    if (at === 2) {
      if (draft.street.trim().length < 2) missing.push('the street');
      if (!draft.area) missing.push('the area');
      if (!isPincode(draft.pincode)) missing.push('a 6-digit PIN code');
    }
    if (at === 3) {
      rows.forEach((row) => staffRowMissing(row, today).forEach((what) => missing.push(`${t2(staffTradeName(row))}: ${t2(what)}`)));
    }
    return missing;
  };

  const missing = missingOn(step);
  const showMissing = tried.includes(step) && missing.length > 0;
  const ticksReady = ticks.slice(0, NEEDED_TICKS).every(Boolean);
  const ticksTried = tried.includes(4);

  const next = () => {
    if (missing.length > 0) {
      setTried((x) => (x.includes(step) ? x : [...x, step]));
      return;
    }
    setStep(Math.min(4, step + 1));
  };
  const back = () => {
    if (step === 0) nav.back();
    else setStep(step - 1);
    setProblem(null);
  };
  const submit = () => {
    if (send.isPending) return;
    // Every earlier step is checked again: nothing is sent with a needed answer missing.
    const firstBad = [0, 1, 2, 3].find((at) => missingOn(at).length > 0);
    if (firstBad !== undefined) {
      setTried((x) => (x.includes(firstBad) ? x : [...x, firstBad]));
      setStep(firstBad);
      return;
    }
    if (!ticksReady) {
      setTried((x) => (x.includes(4) ? x : [...x, 4]));
      return;
    }
    setProblem(null);
    send.mutate();
  };

  const button =
    step < 4 ? (
      <Btn label="Continue" onPress={next} testID="b1-next" />
    ) : (
      <Btn label={send.isPending ? 'Sending…' : 'Send my details'} variant={send.isPending || !ticksReady ? 'dis' : 'primary'} onPress={submit} testID="b1-send" />
    );
  // Beside the button, so it is seen whatever part of a long page is on the screen.
  const footer = (
    <>
      {showMissing ? (
        <Note tone="bad">
          <Txt v="note" color={NOTE_FG.bad} testID="b1-missing">
            {t2('Please add: {things}.', { things: t2Join(missing) })}
          </Txt>
        </Note>
      ) : null}
      {step === 4 && problem ? <ProblemNote problem={problem} testID="b1-error" /> : null}
      <TickMissing show={step === 4 && ticksTried && !ticksReady} testID="b1-tick-missing" />
      {button}
    </>
  );

  return (
    <Screen testID="b1-register" footer={footer} header={header(TITLES[step] ?? '', t2('{n} of {total}', { n: step + 1, total: 5 }), Math.round(((step + 1) / 5) * 100), back)}>
      {step === 0 ? (
        <>
          <RegisteredBefore testID="b1-before" />
          <Input label="Your name" value={draft.contactName} onChangeText={(text) => set('contactName', text)} testID="b1-name" />
          <Txt v="lbl">You are the</Txt>
          <Row wrap gap={8}>
            {ROLES.map((role) => (
              <Chip key={role.value} label={role.label} on={draft.contactRole === role.value} onPress={() => set('contactRole', role.value)} />
            ))}
          </Row>
          <Note tone="info">We will call you on the number you logged in with.</Note>
        </>
      ) : null}

      {step === 1 ? (
        <>
          <Input label="Business name (as on the board)" value={draft.boardName} onChangeText={(text) => set('boardName', text)} testID="b1-biz-name" />
          {pickedKind ? (
            <Row wrap gap={8}>
              <Txt v="small" muted w={600}>
                Kind:
              </Txt>
              <Chip label={pickedKind.value === 'other' && (draft.businessTypeOther ?? '').trim() ? asTyped((draft.businessTypeOther ?? '').trim()) : pickedKind.label} on />
              <Txt v="link" onPress={() => set('businessType', '')} testID="b1-kind-change">
                Change
              </Txt>
            </Row>
          ) : (
            <>
              <Txt v="lbl">What kind of business?</Txt>
              <SearchField label="What kind of business?" placeholder="Type it: restaurant, shop, hospital…" value={kindQ} onChangeText={setKindQ} testID="b1-kind-search" />
              {showKindList ? (
                <>
                  <View style={styles.listBox}>
                    <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled" style={{ maxHeight: 380 }}>
                      {kindHits.map((g) => (
                        <View key={g.key}>
                          {g.label ? (
                            <View style={styles.listHead}>
                              <Txt v="cap" w={700} muted>{g.label}</Txt>
                            </View>
                          ) : null}
                          {g.types.map((k) => (
                            <ListRow key={k.value} label={k.label} onPress={() => pickKind(k.value)} />
                          ))}
                        </View>
                      ))}
                      {kindHits.length === 0 && otherOffered && kindQq.length > 1 ? (
                        <Pressable onPress={takeTypedKind} accessibilityRole="button" style={styles.addRow} testID="b1-kind-typed">
                          <Icon d={ic.plus} size={20} color={C.orangeText} />
                          <Txt v="small" w={600} color={C.orangeText} style={{ flex: 1 }}>{t2('Use "{words}"', { words: kindQ.trim() })}</Txt>
                        </Pressable>
                      ) : null}
                    </ScrollView>
                  </View>
                  {kindTiles.length > 0 ? (
                    <Btn
                      variant="line"
                      size="sm"
                      label="Show the pictures"
                      onPress={() => {
                        setAllKindsOpen(false);
                        setKindQ('');
                      }}
                      testID="b1-kind-pictures"
                    />
                  ) : null}
                </>
              ) : (
                <>
                  <Txt v="lbl">Or tap a picture</Txt>
                  <Grid cols={3}>
                    {kindTiles.map((tile) => (
                      <PictureTile key={tile.value} label={tile.label} d={tile.d} onPress={() => pickKind(tile.value)} testID={`b1-kind-${tile.value}`} />
                    ))}
                    <PictureTile label="All kinds" d={ALL_PICTURE} onPress={() => setAllKindsOpen(true)} testID="b1-kind-all" />
                  </Grid>
                </>
              )}
            </>
          )}
          {draft.businessType === 'other' ? (
            <Input label="What kind of business is it?" value={draft.businessTypeOther ?? ''} onChangeText={(text) => set('businessTypeOther', text.slice(0, otherMax))} maxLength={otherMax} testID="b1-kind-other" />
          ) : null}
          <Txt v="lbl">How many people work there now?</Txt>
          <Row wrap gap={8}>
            {BANDS.map((band) => (
              <Chip key={band} label={t2('{n} people', { n: band })} on={draft.employeeBand === band} onPress={() => set('employeeBand', band)} />
            ))}
          </Row>
        </>
      ) : null}

      {step === 2 ? (
        <>
          <Btn label={locating ? 'Finding your place…' : 'Use my location'} variant={locating ? 'dis' : 'line'} d={LOCATE} onPress={locating ? undefined : () => void locate()} testID="b1-locate" />
          {draft.pin ? <MapBox height={130} /> : null}
          {draft.pin ? (
            <Row wrap gap={8}>
              <Txt v="tiny" muted testID="b1-located">
                {"Got it. We have the place of your shop."}
              </Txt>
              <Txt v="link" size={14} onPress={() => set('pin', null)} testID="b1-unlocate">
                Remove
              </Txt>
            </Row>
          ) : null}
          {locateNote ? (
            <Txt v="tiny" color={C.amberText} w={600} testID="b1-locate-note">
              {locateNote}
            </Txt>
          ) : null}
          <AreaPicker
            areas={areas}
            area={draft.area}
            pincode={draft.pincode}
            onPick={(area, pincode) => setDraft((d) => ({ ...d, area, pincode }))}
            onPincode={(pincode) => set('pincode', pincode)}
            testID="b1-area"
          />
          <Input label="Door or shop number (optional)" value={draft.shopNumber} onChangeText={(text) => set('shopNumber', text)} testID="b1-door" />
          <Input label="Street" value={draft.street} onChangeText={(text) => set('street', text)} testID="b1-street" />
          <Input label="Landmark (optional)" value={draft.landmark} onChangeText={(text) => set('landmark', text)} testID="b1-landmark" />
          <Note tone="info">
            <Txt v="note" color={NOTE_FG.info}>
              {rich('We save the <b>address</b> so the people you choose can reach you. Job seekers see only the area until an interview is fixed.')}
            </Txt>
          </Note>
        </>
      ) : null}

      {step === 3 ? (
        <>
          <Txt v="note">{meetings ? 'Pick the work, then a few details. You open the vacancy right after signing up.' : 'Pick the work, then a few details. It is saved as a draft until you open it.'}</Txt>
          <Txt v="lbl">Which staff do you need?</Txt>
          {rows.length > 0 ? (
            <Row wrap gap={8}>
              <Txt v="small" muted w={600}>You need:</Txt>
              {rows.map((row) => (
                <Pill key={`${row.trade}-${staffTradeName(row)}`} tone="blue">{`${t2(staffTradeName(row))} · ${row.count ?? 1}`}</Pill>
              ))}
            </Row>
          ) : null}
          <SearchField label="Which staff do you need?" placeholder="Type the work: cook, driver…" value={tradeQ} onChangeText={setTradeQ} testID="b1-trade-search" />
          {/* Once some work is picked its card comes right under the box, not under a long list. */}
          {rows.length > 0 && !tradeQq && !moreWork ? (
            <Btn variant="line" size="sm" label="Add another work" onPress={() => setMoreWork(true)} testID="b1-more-work" />
          ) : showWorkList ? (
            <>
              <View style={styles.listBox}>
                <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled" style={{ maxHeight: 380 }}>
                  {tradeHits.map((tr) => (
                    <ListRow key={tr.id} label={tr.name} on={rows.some((r) => r.trade === tr.name)} onPress={() => toggleTrade(tr.name)} />
                  ))}
                </ScrollView>
              </View>
              {workTiles.length > 0 ? (
                <Btn
                  variant="line"
                  size="sm"
                  label="Show the pictures"
                  onPress={() => {
                    setAllWork(false);
                    setTradeQ('');
                  }}
                  testID="b1-work-pictures"
                />
              ) : null}
            </>
          ) : (
            <>
              <Txt v="lbl">
                Or tap a picture <Txt v="lbl" muted w={400}>(as many as you need)</Txt>
              </Txt>
              <Grid cols={3}>
                {workTiles.map((tile) => (
                  <PictureTile key={tile.name} label={tile.name} d={tile.d} on={rows.some((r) => r.trade === tile.name)} onPress={() => toggleTrade(tile.name)} testID={`b1-work-${tile.name}`} />
                ))}
                <PictureTile label="All work" d={ALL_PICTURE} onPress={() => setAllWork(true)} testID="b1-work-all" />
              </Grid>
            </>
          )}
          {tradeHits.length === 0 ? (
            <Txt v="tiny" muted>
              This work is not in our list yet. Skip it here and tell Laboura in Help.
            </Txt>
          ) : null}
          {rows.map((row, index) => (
            <StaffCard
              key={`${row.trade}-${staffTradeName(row)}`}
              row={row}
              index={index}
              trade={trades.find((tr) => tr.name === row.trade)}
              today={today}
              onChange={(patch) => setRow(row, patch)}
              onRemove={() => removeRow(row)}
            />
          ))}
          {/* Only while nothing is filled in: a tap here must never throw away what was typed. */}
          {rows.length === 0 ? <Btn variant="line" size="sm" label="Not sure yet · skip" onPress={() => setStep(4)} testID="b1-skip" /> : null}
        </>
      ) : null}

      {step === 4 ? (
        <>
          <Txt v="lbl">
            Please tick{' '}
            <Txt v="lbl" muted w={400}>
              · the first 2 are needed
            </Txt>
          </Txt>
          {B1_TICKS.map((words, i) => {
            const on = ticks[i] === true;
            return (
              <Tick key={words} on={on} warn={!on && ticksTried && i < NEEDED_TICKS} onPress={() => setTicks(ticks.map((x, j) => (j === i ? !x : x)))}>
                {words}
              </Tick>
            );
          })}
          <Txt v="tiny" muted>
            This sends your details to Laboura. Call recording and the hiring rules are part of the business agreement. That is a later step, so nothing is signed on this page.{' '}
            <Txt v="link" size={14} onPress={() => nav.go('X4Privacy')} testID="b1-privacy">
              Read the privacy notice
            </Txt>
          </Txt>
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  listBox: { borderWidth: 1.5, borderColor: C.blueLine, borderRadius: 16, backgroundColor: C.white, overflow: 'hidden' },
  listHead: { backgroundColor: C.page, paddingVertical: 6, paddingHorizontal: 14 },
  listRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, minHeight: 48, paddingVertical: 6, paddingHorizontal: 14, borderBottomWidth: 1, borderBottomColor: C.page, backgroundColor: C.white },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingVertical: 8, paddingHorizontal: 14, backgroundColor: C.orange100 },
});
