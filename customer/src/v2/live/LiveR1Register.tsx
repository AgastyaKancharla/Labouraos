import { useState } from 'react';
import { View } from 'react-native';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import { MESSAGE_LANGUAGE, PIN_PROOF, type BusinessType, type ProfileSummary, type ReferralForm } from '@/api/types';
import { useAuth } from '@/auth/AuthProvider';
import { readPin } from '@/device/location';
import { useI18n } from '@/i18n';
import { areaFromLocation } from '@/lib/areaFromLocation';
import { clearDraft, useDraft } from '@/lib/drafts';
import { rupees } from '@/lib/money';
import { isPincode } from '@/lib/validate';
import { shareOnWhatsApp } from '@/screens/partner/share';
import { emptyReferral, toReferralForm, validateReferral, type ReferralDraft } from '@/screens/RegisterReferral/form';
import { businessTypeChoices } from '@/screens/shared/choices';
import { asTyped, t2, t2Join } from '../i18n';
import { rich } from '../i18n/rich';
import { useNav } from '../nav';
import { Btn, C, Card, Chip, Col, Header, Hero, Input, Li, List, Note, NOTE_FG, Row, Screen, Tick, TickMissing, Tile, Txt, type Tone } from '../ui';
import {
  AreaPicker,
  ErrorBody,
  LoadingBody,
  ProblemNote,
  RegisteredBefore,
  registerProblem,
  serverKindGroups,
  serverPartnerRoles,
  type KindGroup,
  type RegisterProblem,
} from './accountParts';
import { LinkQr, PARTNER_ROLE_WORDS, PartnerCard } from './designPartner';
import { HOME_SCREEN } from './liveScreens';
import { rewardOf } from './partnerParts';

/**
 * Referral partner sign-up, connected to Laboura's server (POST /me/register/referral). The steps and the look
 * are the sample R1Register's: how you earn, about you, your area, the rules and a yes before sending, and the
 * real partner code, link and QR from the server's answers. It starts empty; the reward is the server's own figure or is not
 * shown. The answers are kept as the old form's draft (`ReferralDraft`), so the request is built by `toReferralForm`.
 */

const TITLES = ['How you earn', 'About you', 'Your area', 'Our simple rules', 'You are registered'] as const;

/** One line under each page name: why it is here. */
const WHYS: readonly string[] = [
  'You help someone find work. We thank you with money.',
  'So we know who to pay.',
  'So we know where you can help people.',
  'Simple rules that keep it fair for everyone.',
];

type Role = NonNullable<ReferralForm['individualKind']>;

/** The order the roles are shown in when the server sends no list of its own. */
const ROLES: readonly Role[] = ['shop_owner', 'shop_staff', 'auto_driver', 'security_guard', 'existing_worker', 'other'];

function isRole(value: string): value is Role {
  return (ROLES as readonly string[]).includes(value);
}

const RULES: readonly { i: string; tone: Tone; x: string }[] = [
  { i: '!', tone: 'red', x: 'Never take money from anyone for Laboura.' },
  { i: '1', tone: 'blue', x: 'You earn when a person you referred joins a job.' },
  { i: '2', tone: 'blue', x: 'Your own code never pays you for yourself.' },
  { i: '3', tone: 'blue', x: 'Nothing is paid today for referring a business.' },
  { i: '4', tone: 'blue', x: 'You see only first names, never their number.' },
  { i: '5', tone: 'blue', x: 'Fake sign-ups are never paid.' },
];

/** The two that are needed before the details are sent. The third is the server's own "Laboura may call me" tick. */
export const R1_TICKS = [
  'Use my details (name, what I do, area and mobile number) to make me a referral partner.',
  'I have read the rules above.',
  'Laboura may call or message me to help me finish this sign-up (optional).',
] as const;

const NEEDED_TICKS = 2;

/** The design's "Use my location" icon: a small circle with four marks around it. */
const LOCATE = 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 2v4M12 18v4M2 12h4M18 12h4';

interface Done {
  profile: ProfileSummary;
  /** The account has the "Laboura may call me" tick, so the team's call task is really made. */
  willCall: boolean;
  /** What the person picked and typed a moment ago, for the card. */
  role: string | null;
  area: string | null;
}

/** The design's WhatsApp bubble. */
const WHATSAPP = 'M4 20l1.300-3.800A8 8 0 1 1 8 19z';

export default function LiveR1Register() {
  const nav = useNav();
  const api = useCustomerApi();
  const { t } = useI18n();
  const { account, refreshAccount, setActiveProfileId } = useAuth();
  const [draft, setDraft, ready] = useDraft('referral_partner', emptyReferral(MESSAGE_LANGUAGE));
  const options = useQuery({ queryKey: queryKeys.formOptions, queryFn: () => api.formOptions(), staleTime: 60 * 60_000 });

  const [step, setStep] = useState(0);
  const [tried, setTried] = useState<readonly number[]>([]);
  const [kindQ, setKindQ] = useState('');
  const [ticks, setTicks] = useState<readonly boolean[]>([false, false, false]);
  const [locating, setLocating] = useState(false);
  const [locateNote, setLocateNote] = useState('');
  const [problem, setProblem] = useState<RegisterProblem | null>(null);
  const [done, setDone] = useState<Done | null>(null);

  // The new partner's own home: its share link and reward for the last page. When it cannot be read, those pieces are left out.
  const newId = done?.profile.id ?? '';
  const newHome = useQuery({ queryKey: queryKeys.home(newId), queryFn: () => api.home(newId), enabled: newId !== '' });

  const send = useMutation({
    mutationFn: async () => {
      const areas = options.data?.areas ?? [];
      // "Laboura may call me" is the account's own tick on the server (PATCH /me): only that makes the team's call real.
      let willCall = account?.contactMe === true;
      if (ticks[2] === true && !willCall) {
        willCall = await api
          .updateMe({ contactMe: true })
          .then((me) => me.contactMe === true)
          .catch(() => false);
      }
      // The WhatsApp number the server needs is the account's own number. PIN sign-in: a registration carries no code.
      const form = toReferralForm({ ...draft, whatsappSame: true, whatsappPhone: '' }, areas, account?.phone ?? null);
      const result = await api.registerReferralPartner(form, { requestId: PIN_PROOF, code: '' });
      await refreshAccount().catch(() => null);
      setActiveProfileId(result.profile.id);
      await clearDraft('referral_partner');
      const words = form.individualKind ? PARTNER_ROLE_WORDS[form.individualKind] : null;
      const role = form.businessName ? asTyped(form.businessName) : words ? t2(words) : null;
      return { result, willCall, role, area: form.area || null };
    },
    onSuccess: ({ result, willCall, role, area }) => {
      setDraft(emptyReferral(MESSAGE_LANGUAGE));
      if (result.existing) nav.replace(HOME_SCREEN.referral_partner);
      else setDone({ profile: result.profile, willCall, role, area });
    },
    onError: (err) => setProblem(registerProblem(t, err)),
  });

  const help = (
    <Txt v="tiny" w={600} color={C.white} onPress={() => nav.go('X2Help')} testID="r1-help">
      Need help?
    </Txt>
  );

  if (done) {
    const home = newHome.data?.kind === 'referral_partner' ? newHome.data : null;
    const code = done.profile.code ?? home?.code ?? null;
    const link = home?.shareLink ?? null;
    const shareText = link ? home?.shareText || t2('Looking for a job in Bengaluru? Register with Laboura: {link}', { link }) : '';
    return (
      <Screen testID="r1-register" header={<Header kicker="You are in" title={TITLES[4]} progress={100} right={help} />}>
        <Col gap={4} style={{ alignItems: 'center' }}>
          <Txt v="big" center>
            {code ? 'Your partner code is ready' : 'We have your details. Thank you.'}
          </Txt>
          {code ? (
            <Txt v="note" center>
              Share it now. People can join with it straight away.
            </Txt>
          ) : null}
        </Col>
        {home ? (
          <View testID="r1-done-name">
            <PartnerCard name={done.profile.displayName} code={code} role={done.role} area={done.area} reward={rewardOf(home)} home={home} />
          </View>
        ) : (
          <Card variant="focus" tone="good" gap={6}>
            <Txt v="tiny" muted w={600}>
              REFERRAL PARTNER
            </Txt>
            <Txt v="big" testID="r1-done-name">
              {asTyped(done.profile.displayName)}
            </Txt>
            {done.role ? <Txt v="small" muted>{done.role}</Txt> : null}
          </Card>
        )}
        {code || link ? (
          <Card row style={{ padding: 12, gap: 14 }}>
            {link ? <LinkQr link={link} size={84} testID="r1-done-qr" /> : null}
            <Col grow gap={4}>
              {code ? (
                <Txt v="h2" testID="r1-done-code">
                  {t2('Your code {code}', { code })}
                </Txt>
              ) : null}
              {link ? <Txt v="tiny" muted>Let them scan this with their phone camera</Txt> : null}
            </Col>
          </Card>
        ) : null}
        {link ? <Btn label="Share on WhatsApp" variant="green" d={WHATSAPP} onPress={() => void shareOnWhatsApp(shareText)} testID="r1-share" /> : null}
        <Note tone="warn">
          <Txt v="note" color={NOTE_FG.warn}>
            {rich('<b>To be paid:</b> accept the terms, then add your photo, ID and UPI ID.')}
          </Txt>
        </Note>
        {done.willCall ? (
          <Note tone="ok">{"Laboura's team will call you to help you finish these steps."}</Note>
        ) : null}
        <Btn label="Do my checks now" onPress={() => nav.replace('J9Verify', { for: 'referral_partner' })} testID="r1-go-on" />
        <Btn label="Go to Home" variant="line" onPress={() => nav.replace(HOME_SCREEN.referral_partner)} testID="r1-home" />
      </Screen>
    );
  }

  const header = (title: string, kicker?: string, progress?: number, onBack?: () => void) => <Header back onBack={onBack} kicker={kicker} title={title} sub={kicker ? WHYS[step] : undefined} progress={progress} right={help} />;

  if (!ready || options.isLoading) {
    return (
      <Screen testID="r1-register" header={header('Partner sign-up')}>
        <LoadingBody />
      </Screen>
    );
  }
  if (options.isError || !options.data) {
    return (
      <Screen testID="r1-register" header={header('Partner sign-up')}>
        <ErrorBody error={options.error} onRetry={() => void options.refetch()} />
      </Screen>
    );
  }

  const areas = options.data.areas;
  const set = <K extends keyof ReferralDraft>(key: K, value: ReferralDraft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  // The reward is the CEO's setting on the server. With none in the answer, no figure is shown.
  const rewardPaise = options.data.referral?.rewardPaise;
  const reward = typeof rewardPaise === 'number' && rewardPaise > 0 ? rupees(rewardPaise) : null;

  // What the person does: the roles the server lists (its order), else the form's own six.
  const listed = serverPartnerRoles(options.data).filter(isRole);
  const roles: readonly Role[] = listed.length > 0 ? listed : ROLES;

  // "A business": the server's own kinds of business; an older server sends none, so the old form's list.
  const fromServer = serverKindGroups(options.data);
  const groups: KindGroup[] = fromServer.length > 0 ? fromServer : [{ key: 'all', label: '', types: businessTypeChoices(t) }];
  const allKinds = groups.flatMap((g) => g.types);
  const kindQq = kindQ.trim().toLowerCase();
  const kindHits = groups.map((g) => ({ ...g, types: kindQq ? g.types.filter((k) => k.label.toLowerCase().includes(kindQq) || t2(k.label).includes(kindQq)) : g.types })).filter((g) => g.types.length > 0);
  const pickedKind = allKinds.find((k) => k.value === draft.businessType);
  const business = draft.partnerType === 'business';

  const pickRole = (role: Role) => setDraft((d) => ({ ...d, partnerType: 'individual', individualKind: role }));
  const pickBusiness = () => setDraft((d) => ({ ...d, partnerType: 'business', individualKind: '' }));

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

  /** What is still missing on each step, in the person's words. */
  const missingOn = (at: number): string[] => {
    const missing: string[] = [];
    if (at === 1) {
      if (draft.name.trim().length < 2) missing.push('your name');
      if (!draft.partnerType || (draft.partnerType === 'individual' && !draft.individualKind)) missing.push('what you do');
      if (draft.partnerType === 'business') {
        if (!draft.businessType) missing.push('the kind of business');
        if (draft.businessName.trim().length < 2) missing.push('the business name');
      }
    }
    if (at === 2) {
      if (!draft.area) missing.push('your area');
      if (!isPincode(draft.pincode)) missing.push('a 6-digit PIN code');
    }
    return missing;
  };

  const missing = missingOn(step);
  const showMissing = tried.includes(step) && missing.length > 0;
  const ticksReady = ticks.slice(0, NEEDED_TICKS).every(Boolean);
  const ticksTried = tried.includes(3);

  const next = () => {
    if (missing.length > 0) {
      setTried((x) => (x.includes(step) ? x : [...x, step]));
      return;
    }
    setStep(Math.min(3, step + 1));
  };
  const back = () => {
    if (step === 0) nav.back();
    else setStep(step - 1);
    setProblem(null);
  };
  const submit = () => {
    if (send.isPending) return;
    // Every earlier step is checked again: nothing is sent with a needed answer missing.
    const firstBad = [1, 2].find((at) => missingOn(at).length > 0);
    if (firstBad !== undefined) {
      setTried((x) => (x.includes(firstBad) ? x : [...x, firstBad]));
      setStep(firstBad);
      return;
    }
    if (!ticksReady) {
      setTried((x) => (x.includes(3) ? x : [...x, 3]));
      return;
    }
    if (!account?.phone) {
      setProblem({ text: 'We could not read your mobile number. Log out, log in again and try once more.', call: false });
      return;
    }
    // The old form's own check, as a last guard (it asks nothing this form does not).
    if (Object.keys(validateReferral({ ...draft, whatsappSame: true })).length > 0) {
      setProblem({ text: 'Some of your details are not complete. Go back and check them.', call: false });
      return;
    }
    setProblem(null);
    send.mutate();
  };

  // Always in sight, with what is missing beside it (phone run, 26 Dec 2026).
  const footer = (
    <>
      {showMissing ? (
        <Note tone="bad">
          <Txt v="note" color={NOTE_FG.bad} testID="r1-missing">
            {t2('Please add: {things}.', { things: t2Join(missing) })}
          </Txt>
        </Note>
      ) : null}
      {step === 3 && problem ? <ProblemNote problem={problem} testID="r1-error" /> : null}
      <TickMissing show={step === 3 && ticksTried && !ticksReady} testID="r1-tick-missing" />
      {step < 3 ? (
        <Btn label="Continue" onPress={next} testID="r1-cta" />
      ) : (
        <Btn label={send.isPending ? 'Sending…' : 'Become a partner'} variant={send.isPending || !ticksReady ? 'dis' : 'primary'} onPress={submit} testID="r1-cta" />
      )}
    </>
  );

  return (
    <Screen testID="r1-register" footer={footer} header={header(TITLES[step] ?? '', t2('{n} of {total}', { n: step + 1, total: 4 }), Math.round(((step + 1) / 4) * 100), back)}>
      {step === 0 ? (
        <>
          <List>
            <Li left={<Tile tone="blue">1</Tile>} title="You get your own partner code" sub="It links the people you refer to you" />
            <Li left={<Tile tone="blue">2</Tile>} title="They register on Laboura with your code" />
            <Li left={<Tile tone="blue">3</Tile>} title="One of them joins a job" sub="Laboura confirms it" />
            <Li left={<Tile tone="green">₹</Tile>} title={reward ? t2('{amount} for you', { amount: reward }) : 'You earn a reward'} sub="After your checks, when Laboura approves it" last />
          </List>
          {reward ? (
            <Hero gap={8}>
              <Txt v="money" size={30} color={C.white} testID="r1-reward">
                {reward}
              </Txt>
              <Txt v="hs">for each person you refer who joins a job.</Txt>
            </Hero>
          ) : null}
          <Note tone="info">After you sign up you can share your code from the app and do your ID check. You add your payout details under Payouts.</Note>
          <RegisteredBefore testID="r1-before" />
        </>
      ) : null}

      {step === 1 ? (
        <>
          <Input label="Your name" value={draft.name} onChangeText={(text) => set('name', text)} testID="r1-name" />
          <Txt v="tiny" muted>You must be 18 or older.</Txt>
          <Txt v="lbl">You are a</Txt>
          <Row wrap gap={8}>
            {roles.map((role) => (
              <Chip key={role} label={PARTNER_ROLE_WORDS[role] ?? 'Other'} on={draft.partnerType === 'individual' && draft.individualKind === role} onPress={() => pickRole(role)} />
            ))}
            <Chip label="A business" on={business} onPress={pickBusiness} />
          </Row>
          {business ? (
            <>
              <Input label="Business name" value={draft.businessName} onChangeText={(text) => set('businessName', text)} testID="r1-biz-name" />
              {pickedKind ? (
                <Row wrap gap={8}>
                  <Txt v="small" muted w={600}>
                    Kind:
                  </Txt>
                  <Chip label={pickedKind.label} on />
                  <Txt v="link" onPress={() => set('businessType', '')} testID="r1-kind-change">
                    Change
                  </Txt>
                </Row>
              ) : (
                <>
                  <Input label="What kind of business?" placeholder="Type it: shop, security agency, office…" value={kindQ} onChangeText={setKindQ} testID="r1-kind-search" />
                  {kindHits.map((g) => (
                    <Col key={g.key} gap={6}>
                      {g.label ? (
                        <Txt v="tiny" muted w={600}>
                          {g.label}
                        </Txt>
                      ) : null}
                      <Row wrap gap={8}>
                        {g.types.map((k) => (
                          <Chip
                            key={k.value}
                            label={k.label}
                            onPress={() => {
                              // The server's values are newer than the client's `BusinessType` names; the request carries the value as it is.
                              set('businessType', k.value as BusinessType);
                              setKindQ('');
                            }}
                          />
                        ))}
                      </Row>
                    </Col>
                  ))}
                  {kindHits.length === 0 ? (
                    <Txt v="tiny" muted>
                      No kind matches. Try another word, or pick Other.
                    </Txt>
                  ) : null}
                </>
              )}
            </>
          ) : null}
        </>
      ) : null}

      {step === 2 ? (
        <>
          <Btn label={locating ? 'Finding your place…' : 'Use my location'} variant={locating ? 'dis' : 'line'} d={LOCATE} onPress={locating ? undefined : () => void locate()} testID="r1-locate" />
          {draft.pin ? (
            <Row wrap gap={8}>
              <Txt v="tiny" muted testID="r1-located">
                {"Got it. We have your place."}
              </Txt>
              <Txt v="link" size={14} onPress={() => set('pin', null)} testID="r1-unlocate">
                Remove
              </Txt>
            </Row>
          ) : null}
          {locateNote ? (
            <Txt v="tiny" color={C.amberText} w={600} testID="r1-locate-note">
              {locateNote}
            </Txt>
          ) : null}
          <AreaPicker
            areas={areas}
            area={draft.area}
            pincode={draft.pincode}
            onPick={(area, pincode) => setDraft((d) => ({ ...d, area, pincode }))}
            onPincode={(pincode) => set('pincode', pincode)}
            testID="r1-area"
          />
          <Note tone="info">Your area is saved with your partner details.</Note>
        </>
      ) : null}

      {step === 3 ? (
        <>
          <List>
            {RULES.map((rule, i) => (
              <Li key={rule.i} left={<Tile small tone={rule.tone}>{rule.i}</Tile>} last={i === RULES.length - 1}>
                <Txt v="small">{rule.x}</Txt>
              </Li>
            ))}
          </List>
          <Txt v="lbl">
            Please tick{' '}
            <Txt v="lbl" muted w={400}>
              · the first 2 are needed
            </Txt>
          </Txt>
          {R1_TICKS.map((words, i) => {
            const on = ticks[i] === true;
            return (
              <Tick key={words} on={on} warn={!on && ticksTried && i < NEEDED_TICKS} onPress={() => setTicks(ticks.map((x, j) => (j === i ? !x : x)))}>
                {words}
              </Tick>
            );
          })}
          <Txt v="tiny" muted>
            This sends your details to Laboura. The partner terms and the ID check are later steps. Nothing is signed on this page.{' '}
            <Txt v="link" size={14} onPress={() => nav.go('X4Privacy')} testID="r1-privacy">
              Read the privacy notice
            </Txt>
          </Txt>
        </>
      ) : null}
    </Screen>
  );
}
