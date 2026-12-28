import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import { PIN_PROOF, type BusinessContactRole, type BusinessType, type EmployeeBand, type FormOptions, type Pin, type ProfileSummary, type Shift, type Trade } from '@/api/types';
import { useAuth } from '@/auth/AuthProvider';
import { todayKeyIst } from '@/components/form';
import { useI18n } from '@/i18n';
import { clearDraft, useDraft } from '@/lib/drafts';
import { areaFromLocation } from '@/lib/areaFromLocation';
import { isPincode } from '@/lib/validate';
import { LegalBox } from '@/verify/LegalBox';
import { openWithoutCode, tokenFromLink } from '@/verify/stepsApi';
import { useStepsApi } from '@/verify/StepsApiProvider';
import type { LegalTick } from '@/verify/types';
import { ConsentLinks, ConsentNotice, LockTick, PermissionTick, useReadGate } from './consentParts';
import { emptyBusiness, emptyStaffRow, staffTradeName, toBusinessForm, type BusinessDraft, type StaffRow } from '@/screens/RegisterBusiness/form';
import { EXPERIENCE_NEEDED, businessTypeChoices } from '@/screens/shared/choices';
import { asTyped, t2 } from '../i18n';
import { rich } from '../i18n/rich';
import { CHOICE_PIC, Pic, workPic } from '../pictures';
import { useNav } from '../nav';
import { Between, Btn, C, Card, Chip, Col, Grid, Header, Icon, Input, Need, Note, NOTE_FG, Row, Screen, Side, Stepper, TickMissing, Txt, ic } from '../ui';
import {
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
import { ALL_PICTURE, FairPayTip, LabouraCard, PictureTile, SalaryCard, SearchField, StartDate, WORK_PICTURES, pictured } from './designForms';
import { LowPay } from './bizParts';
import { usableStart } from './jobSeekerForm';
import { kindFromName } from './businessKinds';
import { ExtrasPicker } from './extras';
import { KindPicker } from './kindPicker';
import { PlacePicker, placePoint } from './placePicker';
import { PickedShop, ShopChoices, useShopSearch } from './shopFinder';
import { HOME_SCREEN } from './liveScreens';
import { useMeetingsOn } from './payParts';
import { findWork, WorkList } from './workSearch';

/**
 * Business sign-up, connected to Laboura's server (POST /me/register/business). The steps and the look are the
 * sample B1Register's: about you, the business with its kind and its exact place, who they need, then a yes before
 * sending, and the real Business ID from the server's answer. It starts empty and nothing is made up. The picture tiles
 * are the server's own kinds of business and work; how many people live near is left out (the server does not say).
 * The answers are kept as the old form's draft (`BusinessDraft`), so the request is built by `toBusinessForm`.
 */

const TITLES = ['What is your name?', 'Tell us about your business', 'Who do you need?', 'Your agreement', 'You are registered'] as const;

/** One line under each question: why Laboura asks it. */
const WHYS: readonly string[] = [
  'For our team. Workers never see your number.',
  'Workers see only the area until an interview is fixed.',
  'Tell us once. We look for people who fit.',
  'Read it, then tick. No box is ticked for you.',
];

const ROLES: readonly { value: BusinessContactRole; label: string }[] = [
  { value: 'owner', label: 'Owner' },
  { value: 'manager', label: 'Manager' },
  { value: 'hr', label: 'HR' },
  { value: 'supervisor', label: 'Supervisor' },
];

const BANDS: readonly EmployeeBand[] = ['1-5', '6-20', '21-50', '51-200', '200+'];

const SHIFTS: readonly { value: Shift; label: string; sub: string }[] = [
  { value: 'day', label: 'Day', sub: 'Same day hours' },
  { value: 'night', label: 'Night', sub: 'Same night hours' },
  { value: 'rotational', label: 'Rotational', sub: 'Changes every week' },
  { value: 'any', label: 'Any shift', sub: 'Any hours are fine' },
];

const EXPERIENCE_WORDS: Record<(typeof EXPERIENCE_NEEDED)[number]['value'], string> = { '0': 'New is fine', '1': '1 year', '2': '2 years', '3': '3 years', '5': '5 years or more' };

/** The optional one: the account's own "Laboura may call me" tick. */
export const B1_CONTACT_TICK = 'Laboura may call or message me about offers and to help me finish.';
const CONTACT = 'contact_me';

/** The two that belong to the contract; everything else the server lists is a permission, asked under its own heading. */
const AGREEMENT_PURPOSES: readonly string[] = ['agreement_terms', 'agreement_authority'];

const SAME_SHOP_KM = 0.3;

function kmBetween(a: Pin, b: Pin): number {
  return 111.2 * Math.hypot(a.latitude - b.latitude, (a.longitude - b.longitude) * Math.cos((a.latitude * Math.PI) / 180));
}

/** A fresh form: every answer empty and no staff row. */
function startDraft(): BusinessDraft {
  return { ...emptyBusiness(), staffNeeded: [] };
}

/** What is still missing on one staff row, in the person's words. The server needs every one of these. */
export function staffRowMissing(row: StaffRow, today: string): string[] {
  const missing: string[] = [];
  if (!row.count || row.count < 1) missing.push('how many people');
  if (!row.salaryMinPaise || row.salaryMinPaise <= 0) missing.push('pay from');
  if (!row.salaryMaxPaise || row.salaryMaxPaise <= 0) missing.push('pay up to');
  else if (row.salaryMinPaise && row.salaryMaxPaise < row.salaryMinPaise) missing.push('pay up to (it is less than pay from)');
  if (!usableStart(row.startDate, today)) missing.push('when they should start');
  if (!row.experience) missing.push('experience needed');
  return missing;
}

interface StaffCardProps {
  row: StaffRow;
  index: number;
  /** The server's trade, for its usual pay. */
  trade: Trade | undefined;
  /** What a job may give, by the server's list. */
  offered: readonly string[];
  today: string;
  /** What still needs an answer is red: 0, or how many times Continue was tapped. */
  tries: number;
  onChange: (patch: Partial<StaffRow>) => void;
  onRemove: () => void;
}

/** One kind of staff: how many, the pay range, the shift, the start and the experience (all needed by the server). */
function StaffCard({ row, index, trade, offered, today, tries, onChange, onRemove }: StaffCardProps) {
  const name = t2(staffTradeName(row));
  const count = row.count ?? 1;
  const usual = trade && trade.salaryMinPaise > 0 && trade.salaryMaxPaise > 0 ? { minPaise: trade.salaryMinPaise, maxPaise: trade.salaryMaxPaise, work: trade.name } : null;
  return (
    <Card gap={10} testID={`b1-staff-${index}`}>
      <Between>
        <Row gap={10} style={{ flex: 1 }}>
          <Pic name={workPic(staffTradeName(row))} size={38} />
          <Txt v="h2" style={{ flex: 1 }}>
            {name}
          </Txt>
        </Row>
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
      <SalaryCard label="Pay from, a month" paise={row.salaryMinPaise} onChange={(paise) => onChange({ salaryMinPaise: paise })} daily={false} from={usual?.minPaise} bad={!row.salaryMinPaise && tries} testID={`b1-staff-min-${index}`} />
      <FairPayTip testID={`b1-fair-pay-${index}`} />
      <SalaryCard label="Pay up to, a month" from={row.salaryMinPaise} paise={row.salaryMaxPaise} onChange={(paise) => onChange({ salaryMaxPaise: paise })} daily={false} bad={!row.salaryMaxPaise && tries} wrong={tries > 0 && row.salaryMinPaise && row.salaryMaxPaise && row.salaryMaxPaise < row.salaryMinPaise ? 'This is less than "Pay from".' : null} testID={`b1-staff-max-${index}`} />
      {usual && row.salaryMaxPaise ? <LowPay from={row.salaryMinPaise} upTo={row.salaryMaxPaise} usual={usual} onFix={onChange} testID={`b1-low-pay-${index}`} /> : null}
      <ExtrasPicker label="What do you give besides the pay? (optional)" offered={offered} values={row.extras ?? []} onChange={(extras) => onChange({ extras })} testID={`b1-extras-${index}`} />
      <Txt v="lbl">Shift</Txt>
      <Grid cols={2} gap={8}>
        {SHIFTS.map((s) => (
          <Chip key={s.value} label={s.label} block half pic={CHOICE_PIC[s.value]} on={row.shift === s.value} onPress={() => onChange({ shift: s.value })} style={{ minHeight: 60 }}>
            <Col grow>
              <Txt v="small" w={600} size={16}>{s.label}</Txt>
              <Txt v="cap" muted size={13}>{s.sub}</Txt>
            </Col>
          </Chip>
        ))}
      </Grid>
      <Txt v="lbl">When should they start?</Txt>
      <Need on={!usableStart(row.startDate, today) && tries} testID={`b1-staff-start-red-${index}`}>
        <StartDate business value={row.startDate} today={today} onChange={(startDate) => onChange({ startDate })} testID={`b1-staff-start-${index}`} />
      </Need>
      <Txt v="lbl">Experience needed</Txt>
      <Need on={!row.experience && tries} testID={`b1-staff-experience-red-${index}`}>
        <Grid cols={2} gap={8} fill>
          {EXPERIENCE_NEEDED.map((x) => (
            <Chip key={x.value} label={EXPERIENCE_WORDS[x.value]} on={row.experience === x.value} onPress={() => onChange({ experience: x.value })} center style={{ alignSelf: 'stretch' }} />
          ))}
        </Grid>
      </Need>
    </Card>
  );
}

/** What the ID card of the last page says, from what the person typed. */
interface CardFacts {
  kind: string;
  area: string;
  contact: string;
  /** The works they need, by name. */
  needs: readonly string[];
}

interface Done {
  profile: ProfileSummary;
  card: CardFacts;
  /** The agreement was signed with the sign-up. */
  signed: boolean;
  /** The account has the "Laboura may call me" tick, so the team's call task is really made. */
  willCall: boolean;
  /** The server lets only the owner take the photos and sign. */
  owner: boolean;
  /** Staff rows went with the details. */
  staffSent: number;
  /** All of them are open already (the server's own word). */
  opened: number;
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
  const { t, language } = useI18n();
  const steps = useStepsApi();
  const { account, refreshAccount, setActiveProfileId } = useAuth();
  const meetings = useMeetingsOn();
  const [draft, setDraft, ready] = useDraft('business', startDraft());
  const options = useQuery({ queryKey: queryKeys.formOptions, queryFn: () => api.formOptions(), staleTime: 60 * 60_000 });

  const [step, setStep] = useState(0);
  // Only the owner can bind the business: a manager gives the permissions, and the owner signs later.
  const isOwner = draft.contactRole === 'owner';
  const terms = useQuery({ queryKey: ['verify', 'legal', 'business_agreement', language], queryFn: () => steps.legalDocument('business_agreement', language), staleTime: 10 * 60_000, enabled: step >= 2 });
  const doc = terms.data ?? null;
  const agreementTicks = isOwner ? (doc?.consents ?? []).filter((c) => AGREEMENT_PURPOSES.includes(c.purpose)) : [];
  const permissionTicks = [...(doc?.signupPermissions ?? []), ...(isOwner ? (doc?.consents ?? []).filter((c) => !AGREEMENT_PURPOSES.includes(c.purpose)) : [])];
  /** How many times the button was tapped on this step with something still missing: those boxes are red. */
  const [tries, setTries] = useState(0);
  const [tradeQ, setTradeQ] = useState('');
  const [moreWork, setMoreWork] = useState(false);
  const [allWork, setAllWork] = useState(false);
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  const gate = useReadGate(doc?.hash, () => setTicks({}));
  /** Only the owner has a text to read here. */
  const locked = isOwner && !gate.read;
  const ticksReady = doc !== null && !locked && permissionTicks.length > 0 && [...agreementTicks, ...permissionTicks].every((c) => !c.required || ticks[c.purpose] === true);
  const [problem, setProblem] = useState<RegisterProblem | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const today = todayKeyIst();

  // The shop is looked for on Google while its name is typed; without Google, or when it is not there, the owner gives the place.
  const [addressOpen, setAddressOpen] = useState(false);
  const byHand = draft.placeByHand === true || (draft.area !== '' && !draft.googleShop);
  const guessKind = (d: BusinessDraft): Partial<BusinessDraft> => {
    const kind = d.businessType ? null : kindFromName(d.boardName, options.data ? kindGroups(options.data, t).flatMap((g) => g.types.map((k) => k.value)) : []);
    return kind ? { businessType: kind as BusinessType } : {};
  };
  const search = useShopSearch(draft.boardName, step === 1 && !draft.googleShop && !byHand, draft.pin, (shop) => {
    const pin = { latitude: shop.latitude, longitude: shop.longitude };
    const where = areaFromLocation([...(options.data?.areas ?? [])], pin, shop.pincode, shop.area);
    setAddressOpen(false);
    setTries(0);
    // Google's spelling of the name takes the place of the typed one; he can still change it in the box.
    setDraft((d) => ({
      ...d,
      ...guessKind({ ...d, boardName: shop.name }),
      boardName: shop.name,
      googleShop: { name: shop.name, address: shop.address, mapsLink: shop.mapsLink },
      placeByHand: false,
      pin,
      pinIsGoogles: true,
      pinSure: true,
      area: where.area ?? shop.area,
      pincode: shop.pincode || where.pincode || '',
      street: shop.street,
      shopNumber: shop.shopNumber,
    }));
  });
  /** "Not my shop", "Search again": nothing of the other place may stay behind. */
  const forgetShop = () => {
    setAddressOpen(false);
    setDraft((d) => ({ ...d, googleShop: null, placeByHand: false, pin: null, pinIsGoogles: false, pinSure: false, area: '', pincode: '', street: '', shopNumber: '', landmark: '' }));
  };
  const askShop = search.usable && !draft.googleShop && !byHand;
  const addressDone = draft.street.trim().length > 1 && draft.area !== '' && isPincode(draft.pincode);
  const placeOpen = draft.googleShop ? addressOpen || !addressDone : !askShop;
  /** Neither picked nor typed yet. */
  const needsShop = askShop;
  // The exact place of the shop (owner, 28 Dec 2026). An area nobody knows the place of has no map to put a pin on.
  const pinDue = draft.pinSure !== true && placePoint(options.data?.areas ?? [], { area: draft.area, pincode: draft.pincode, pin: draft.pin }) !== null;

  // A draft from the older form can hold a staff row with no job picked, or "Other" with no name: such a row has no card here.
  useEffect(() => {
    if (!ready) return;
    setDraft((d) => (d.staffNeeded.some((r) => !staffTradeName(r)) ? { ...d, staffNeeded: d.staffNeeded.filter((r) => staffTradeName(r)) } : d));
  }, [ready, setDraft]);

  /** Signed on the business's own link, with the very text of this page. False: nothing was signed, and the home asks for it. */
  const sign = async (profileId: string, name: string, hash: string, triesLeft = 2): Promise<boolean> => {
    try {
      const token = tokenFromLink((await api.sheetLink(profileId, 'business_agreement')).url);
      if (!token) return false;
      if (!openWithoutCode(await steps.agreementDetails(token))) return false;
      await steps.signAgreementWithoutCode(token, name, hash);
      return true;
    } catch {
      // The business is saved already: a weak network must not leave it without its agreement.
      if (triesLeft === 0) return false;
      await new Promise((resolve) => setTimeout(resolve, 300));
      return sign(profileId, name, hash, triesLeft - 1);
    }
  };

  const send = useMutation({
    mutationFn: async () => {
      const areas = options.data?.areas ?? [];
      const rows = draft.staffNeeded.filter((r) => staffTradeName(r));
      // "Laboura may call me" is the account's own tick on the server (PATCH /me): only that makes the team's call real.
      let willCall = account?.contactMe === true;
      if (ticks[CONTACT] === true && !willCall) {
        willCall = await api
          .updateMe({ contactMe: true })
          .then((me) => me.contactMe === true)
          .catch(() => false);
      }
      // PIN sign-in: a registration carries no code (the server makes the record with the number not yet proven).
      const result = await api.registerBusiness({ ...toBusinessForm({ ...draft, staffNeeded: rows }, areas), permissions: (doc?.signupPermissions ?? []).filter((c) => ticks[c.purpose] === true).map((c) => c.purpose) }, { requestId: PIN_PROOF, code: '' });
      await refreshAccount().catch(() => null);
      setActiveProfileId(result.profile.id);
      await clearDraft('business');
      const signed = isOwner && doc && !result.existing ? await sign(result.profile.id, draft.contactName.trim(), doc.hash) : false;
      const typedKind = draft.businessType === 'other' ? (draft.businessTypeOther ?? '').trim() : '';
      const card: CardFacts = {
        kind: typedKind ? asTyped(typedKind) : t2(kindLabel(options.data, draft.businessType, t)),
        area: draft.area,
        contact: draft.contactName.trim(),
        needs: rows.map((r) => staffTradeName(r)),
      };
      return { card, result, signed, willCall, staffSent: rows.length, opened: result.jobs && result.jobs.waiting === 0 ? result.jobs.opened : 0, owner: draft.contactRole === 'owner' };
    },
    onSuccess: ({ card, result, signed, willCall, staffSent, opened, owner }) => {
      setDraft(startDraft());
      if (result.existing) nav.replace(HOME_SCREEN.business);
      else setDone({ card, signed, profile: result.profile, willCall, staffSent, opened, owner });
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
        header={<Header kicker="You are in" title={TITLES[4]} progress={100} right={help} />}
        footer={
          <>
            {meetings && done.opened > 0 ? <Btn label="See people" onPress={() => nav.replace('B3People')} testID="b1-people" /> : meetings && done.staffSent > 0 ? <Btn label="Make my vacancy live" onPress={() => nav.replace('B8Setup', { open: '1' })} testID="b1-open-vacancy" /> : meetings ? <Btn label="Add a vacancy" onPress={() => nav.replace('B8Setup', { add: '1' })} testID="b1-add-vacancy" /> : null}
            <Btn label="Go to Home" variant={meetings ? 'line' : 'primary'} onPress={() => nav.replace(HOME_SCREEN.business)} testID="b1-home" />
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
            foot={[done.profile.code ? t2('ID {code}', { code: done.profile.code }) : '']}
            photoHint="Add shop photo"
          />
        </View>
        {done.signed ? <Note tone="ok"><Txt v="note" color={NOTE_FG.ok} testID="b1-signed">Your agreement is signed. You can read it any time under Account.</Txt></Note> : null}
        {meetings ? (
          <Note tone="info">
            {done.opened > 0
              ? done.opened === 1
                ? 'Your vacancy is live. Now you can see the people who suit it. Looking and tapping Interested is free.'
                : 'Your vacancies are live. Now you can see the people who suit them. Looking and tapping Interested is free.'
              : done.staffSent > 0
              ? 'Your vacancy is not live yet. No one can see it. Make it live with your PIN to find people.'
              : 'Next: add a vacancy. Then you see the people who suit it. Looking and tapping Interested is free.'}
          </Note>
        ) : (
          <>
            <Card variant="focus" gap={6} testID="b1-done-next">
              <Txt v="h2">Shop photo, owner check, then your vacancies</Txt>
              <Txt v="small" muted>
                {done.owner
                  ? 'Do them now, or later from your home screen, under Vacancies.'
                  : 'The owner has to do the photo, the check and the business agreement. Your vacancies are on your home screen, under Vacancies.'}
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
  const pickedKind = allKinds.find((k) => k.value === draft.businessType);
  // The server's values (restaurant, dental_clinic…) are newer than the client's `BusinessType` names; the request carries the value as it is.
  const pickKind = (value: string) => setDraft((d) => ({ ...d, businessType: value as BusinessType, businessTypeOther: value === 'other' ? d.businessTypeOther : '' }));
  const takeTypedKind = (words: string) => setDraft((d) => ({ ...d, businessType: 'other', businessTypeOther: words.slice(0, otherMax) }));

  // Who they need: jobs from the server's own list.
  const rows = draft.staffNeeded.filter((r) => staffTradeName(r));
  const tradeQq = tradeQ.trim().toLowerCase();
  const tradeHits = findWork(trades, tradeQ);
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
  /** The list of every work is open: "skip" stands beside "Show the pictures". */
  const listShown = showWorkList && !(rows.length > 0 && !tradeQq && !moreWork);
  const skip = <Btn variant="line" size="sm" label="Not sure yet · skip" onPress={() => setStep(3)} testID="b1-skip" />;
  const sameRow = (a: StaffRow, b: StaffRow) => a.trade === b.trade && staffTradeName(a) === staffTradeName(b);
  const setRow = (row: StaffRow, patch: Partial<StaffRow>) => setDraft((d) => ({ ...d, staffNeeded: d.staffNeeded.map((r) => (sameRow(r, row) ? { ...r, ...patch } : r)) }));
  const removeRow = (row: StaffRow) => setDraft((d) => ({ ...d, staffNeeded: d.staffNeeded.filter((r) => !sameRow(r, row)) }));

  /** What is still missing on each step, in the person's words. Only what this form asks is checked. */
  const missingOn = (at: number): string[] => {
    const missing: string[] = [];
    if (at === 0) {
      if (draft.contactName.trim().length < 2) missing.push('your name');
      if (!draft.contactRole) missing.push('what you are at the business');
    }
    if (at === 1) {
      if (draft.boardName.trim().length < 2) missing.push('the business name');
      if (needsShop) missing.push('your shop');
      if (!needsShop) {
        if (draft.street.trim().length < 2) missing.push('the street');
        if (!draft.area) missing.push('the area');
        if (!isPincode(draft.pincode)) missing.push('a 6-digit PIN code');
        if (pinDue) missing.push('the pin on your shop');
      }
      if (!draft.businessType) missing.push('the kind of business');
      else if (draft.businessType === 'other' && (draft.businessTypeOther ?? '').trim().length < 2) missing.push('the kind of business, in your words');
      if (!draft.employeeBand) missing.push('how many people work there now');
    }
    if (at === 2) {
      rows.forEach((row) => staffRowMissing(row, today).forEach((what) => missing.push(`${t2(staffTradeName(row))}: ${t2(what)}`)));
    }
    return missing;
  };

  const missing = missingOn(step);
  const ticksTried = step === 3 && tries > 0;

  const next = () => {
    if (missing.length > 0) {
      setTries((n) => n + 1);
      return;
    }
    setTries(0);
    setStep(Math.min(3, step + 1));
  };
  const back = () => {
    if (step === 0) nav.back();
    else setStep(step - 1);
    setTries(0);
    setProblem(null);
  };
  const submit = () => {
    if (send.isPending) return;
    // Every earlier step is checked again: nothing is sent with a needed answer missing.
    const firstBad = [0, 1, 2, 3].find((at) => missingOn(at).length > 0);
    if (firstBad !== undefined) {
      setTries(1);
      setStep(firstBad);
      return;
    }
    if (!ticksReady) {
      setTries((n) => n + 1);
      return;
    }
    setProblem(null);
    send.mutate();
  };

  /** One tick with the server's own words, in the reader's language when there is a reading. Never ticked for anyone. */
  const tickOf = (c: LegalTick) => {
    const on = ticks[c.purpose] === true;
    return (
      <PermissionTick key={`${doc?.hash}-${c.purpose}`} consent={c} on={on} locked={locked} warn={c.required && !on && ticksTried} onToggle={() => setTicks((x) => ({ ...x, [c.purpose]: !on }))} />
    );
  };

  const button =
    step < 3 ? (
      <Btn label="Continue" onPress={next} testID="b1-next" />
    ) : (
      <Btn label={send.isPending ? 'Sending…' : isOwner ? 'I agree and join' : 'Send my details'} variant={send.isPending || !ticksReady ? 'dis' : 'primary'} onPress={submit} testID="b1-send" />
    );
  const footer = (
    <>
      {step === 2 && rows.length > 0 ? (
        <View style={{ gap: 8 }} testID="b1-chosen">
          <Txt v="small" w={700}>You need</Txt>
          <Row wrap gap={8}>
            {rows.map((row) => (
              <View key={`${row.trade}-${staffTradeName(row)}`} style={styles.chosen}>
                <Icon d={ic.check} size={16} color={C.white} sw={3.2} />
                <Txt v="small" w={700} color={C.white} style={{ flexShrink: 1 }}>{`${t2(staffTradeName(row))} · ${row.count ?? 1}`}</Txt>
              </View>
            ))}
          </Row>
        </View>
      ) : null}
      {step === 3 && problem ? <ProblemNote problem={problem} testID="b1-error" /> : null}
      <TickMissing show={ticksTried && doc !== null && !locked && !ticksReady} testID="b1-tick-missing" />
      {button}
    </>
  );

  return (
    <Screen testID="b1-register" middle={step === 0} footer={footer} header={header(TITLES[step] ?? '', t2('{n} of {total}', { n: step + 1, total: 4 }), Math.round(((step + 1) / 4) * 100), back)}>
      {step === 0 ? (
        <>
          <RegisteredBefore testID="b1-before" />
          <Input label="Your name" value={draft.contactName} onChangeText={(text) => set('contactName', text)} bad={draft.contactName.trim().length < 2 && tries} testID="b1-name" />
          <Txt v="lbl">You are the</Txt>
          <Need on={!draft.contactRole && tries} testID="b1-role-red">
            <Grid cols={2} gap={8} fill>
              {ROLES.map((role) => (
                <Chip key={role.value} label={role.label} on={draft.contactRole === role.value} onPress={() => set('contactRole', role.value)} center style={{ alignSelf: 'stretch' }} />
              ))}
            </Grid>
          </Need>
          <Note tone="info">We will call you on the number you logged in with.</Note>
        </>
      ) : null}

      {step === 1 ? (
        <>
          <Input label="Business name (as on the board)" value={draft.boardName} onChangeText={(text) => set('boardName', text)} bad={draft.boardName.trim().length < 2 && tries} testID="b1-biz-name" />
          {draft.googleShop ? (
            <PickedShop shop={draft.googleShop} onClear={forgetShop} testID="b1-shop" />
          ) : askShop ? (
            <ShopChoices search={search} typed={draft.boardName.trim().length > 2} bad={tries > 0 && draft.boardName.trim().length > 1} onByHand={() => setDraft((d) => ({ ...d, placeByHand: true, ...guessKind(d) }))} testID="b1-shop" />
          ) : null}
          {draft.googleShop && !placeOpen ? <Btn label="See or change the address" variant="line" size="sm" onPress={() => setAddressOpen(true)} testID="b1-address-open" /> : null}
          {placeOpen ? (
            <>
              <Between>
                <Txt v="h2" style={{ flexShrink: 1 }}>Where is it?</Txt>
                {search.usable && !draft.googleShop ? <Txt v="link" onPress={forgetShop} testID="b1-shop-again">Search again</Txt> : null}
              </Between>
              <PlacePicker
                exact
                tries={tries}
                googlePin={draft.pinIsGoogles === true}
                areas={areas}
                value={{ area: draft.area, pincode: draft.pincode, pin: draft.pin, sure: draft.pinSure === true }}
                onChange={(change) =>
                  setDraft((d) => {
                    const next = change({ area: d.area, pincode: d.pincode, pin: d.pin, sure: d.pinSure === true });
                    // The owner moved the pin or picked another place: from now on it is his own pin. Far from the shop he picked on
                // Google it is another shop: that one is let go, or its photo check could never pass (28 Dec 2026).
                const other = d.googleShop && d.pin && (!next.pin || kmBetween(d.pin, next.pin) > SAME_SHOP_KM);
                    return { ...d, area: next.area, pincode: next.pincode, pin: next.pin, pinSure: next.sure === true, pinIsGoogles: d.pinIsGoogles === true && next.pin?.latitude === d.pin?.latitude && next.pin?.longitude === d.pin?.longitude , ...(other ? { googleShop: null, placeByHand: true } : {}) };
                  })
                }
                title="Area of your shop"
                testPrefix="b1"
              />
              <Input label="Door or shop number (optional)" value={draft.shopNumber} onChangeText={(text) => set('shopNumber', text)} testID="b1-door" />
              <Input label="Street" value={draft.street} onChangeText={(text) => set('street', text)} bad={draft.street.trim().length < 2 && tries} testID="b1-street" />
              <Input label="Landmark (optional)" value={draft.landmark} onChangeText={(text) => set('landmark', text)} testID="b1-landmark" />
              <Note tone="info">
                <Txt v="note" color={NOTE_FG.info}>
                  {rich('We save the <b>address</b> so the people you choose can reach you. Job seekers see only the area until an interview is fixed.')}
                </Txt>
              </Note>
            </>
          ) : null}
          {askShop ? null : (
            <>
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
            <KindPicker groups={groups} onPick={pickKind} onTyped={otherOffered ? takeTypedKind : undefined} bad={!draft.businessType && tries} testID="b1-kind" />
          )}
          {draft.businessType === 'other' ? (
            <Input label="What kind of business is it?" value={draft.businessTypeOther ?? ''} onChangeText={(text) => set('businessTypeOther', text.slice(0, otherMax))} maxLength={otherMax} bad={(draft.businessTypeOther ?? '').trim().length < 2 && tries} testID="b1-kind-other" />
          ) : null}
          <Txt v="lbl">How many people work there now?</Txt>
          <Need on={!draft.employeeBand && tries} testID="b1-band-red">
            <Grid cols={2} gap={8} fill>
              {BANDS.map((band) => (
                <Chip key={band} label={t2('{n} people', { n: band })} on={draft.employeeBand === band} onPress={() => set('employeeBand', band)} center style={{ alignSelf: 'stretch' }} />
              ))}
            </Grid>
          </Need>
            </>
          )}
        </>
      ) : null}

      {step === 2 ? (
        <>
          <Txt v="lbl">Which staff do you need?</Txt>
          <SearchField label="Which staff do you need?" placeholder="Type the work: cook, driver…" value={tradeQ} onChangeText={setTradeQ} testID="b1-trade-search" />
          {/* Once some work is picked its card comes right under the box, not under a long list. */}
          {rows.length > 0 && !tradeQq && !moreWork ? (
            <Btn variant="line" size="sm" label="Add another work" onPress={() => setMoreWork(true)} testID="b1-more-work" />
          ) : showWorkList ? (
            <>
              <WorkList trades={trades} typed={tradeQ} isOn={(name) => rows.some((r) => r.trade === name)} onPick={toggleTrade} testPrefix="b1-trade" />
              <Side>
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
                {rows.length === 0 ? skip : null}
              </Side>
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
              offered={options.data.vacancy?.extras ?? []}
              today={today}
              tries={tries}
              onChange={(patch) => setRow(row, patch)}
              onRemove={() => removeRow(row)}
            />
          ))}
          {/* Only while nothing is filled in: a tap here must never throw away what was typed. */}
          {rows.length === 0 && !listShown ? skip : null}
        </>
      ) : null}

      {step === 3 ? (
        <>
          {terms.isLoading ? <LoadingBody /> : null}
          {!terms.isLoading && !doc ? (
            <>
              <Note tone="bad">We could not open the agreement. Check your internet and try again.</Note>
              <Btn label="Try again" variant="line" onPress={() => void terms.refetch()} testID="b1-terms-retry" />
            </>
          ) : null}
          {doc ? (
            <>
              {isOwner ? (
                <>
                  <LegalBox kind="business_agreement" summaryHtml={doc.summaryHtml} bodyHtml={doc.bodyHtml} version={doc.version} hash={doc.hash} read={gate.read} onReadEnd={gate.markRead} changed={gate.changed} warn={ticksTried && !gate.read} testID="b1-legal" />
                  <Txt v="lbl">The agreement</Txt>
                  {agreementTicks.map((c) => tickOf(c))}
                </>
              ) : (
                <Note tone="info">Only the owner can sign the business agreement. The owner signs it before the first interview is paid for.</Note>
              )}
              <Txt v="lbl">Your permissions</Txt>
              {isOwner ? <Txt v="small" muted>These are apart from the agreement.</Txt> : null}
              <ConsentNotice kind="business" />
              {permissionTicks.map((c) => tickOf(c))}
              <LockTick on={ticks[CONTACT] === true} locked={locked} label={`${t2(B1_CONTACT_TICK)} ${t2('(if you want)')}`} onToggle={() => setTicks((x) => ({ ...x, [CONTACT]: x[CONTACT] !== true }))}>
                <Txt v="tiny" w={500}>{`${t2(B1_CONTACT_TICK)} ${t2('(if you want)')}`}</Txt>
              </LockTick>
              <ConsentLinks consents={[...agreementTicks, ...permissionTicks]} onPrivacy={() => nav.go('X4Privacy')} privacyTestID="b1-privacy" englishTestID="b1-english-toggle" />
            </>
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  chosen: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, borderRadius: 22, paddingHorizontal: 14, backgroundColor: C.blue, maxWidth: '100%' },
});
