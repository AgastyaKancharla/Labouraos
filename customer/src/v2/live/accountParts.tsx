import { useEffect, useState, type ReactNode } from 'react';
import { useRouter } from 'expo-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { isApiError } from '@/api/errors';
import { errorText } from '@/api/errorText';
import { queryKeys } from '@/api/queryClient';
import type { Area, CallbackTopic, CustomerAccount, FormOptions, ProfileKind, ProfileSummary } from '@/api/types';
import { useAuth } from '@/auth/AuthProvider';
import { useI18n } from '@/i18n';
import { rupees } from '@/lib/money';
import { routes } from '@/navigation/routes';
import { useUnreadCount } from '@/push/unread';
import { rupeesExact } from '@/screens/Receipt/receipt';
import { useCompany } from '@/screens/shared/useCompany';
import { callUrl, openUrl, useSupport } from '@/screens/shared/useSupport';
import { asTyped, t2 } from '../i18n';
import { useNav, type V2Route } from '../nav';
import { Btn, C, Card, Chip, Col, Grid, Header, Input, Li, List, NOTE_FG, Note, Pill, Row, Screen, Sec, Side, Tabs, Txt, ic } from '../ui';
import { AreaTile } from './areaTile';
import { LanguageRow } from './LanguageRow';

/**
 * Parts shared by the connected business and partner screens (sign-up, home, account).
 * Everything here shows only what the person typed or what Laboura's server answered.
 */

type Translate = Parameters<typeof errorText>[0];

// ------------------------------------------------------------------ who is signed in

export interface MyProfile {
  account: CustomerAccount | null;
  /** The signed-in person's own profile of this kind; null while loading and when there is none. */
  profile: ProfileSummary | null;
  loading: boolean;
  /** The account could not be loaded. */
  error: unknown;
  retry: () => void;
}

/** The account's own profile of one kind. With no such profile (or signed out) the person goes to the start. */
export function useMyProfile(kind: ProfileKind): MyProfile {
  const router = useRouter();
  const { status, account, accountError, refreshAccount, activeProfile } = useAuth();
  // The profile the person last opened when it is of this kind (a manager can have more than one business), else their first of this kind.
  const profile = (activeProfile?.kind === kind ? activeProfile : account?.profiles.find((p) => p.kind === kind)) ?? null;
  const missing = status === 'signed_out' || (status === 'signed_in' && account !== null && profile === null);
  useEffect(() => {
    if (missing) router.replace(routes.start);
  }, [missing, router]);
  const failed = !missing && !profile && !!accountError;
  return {
    account,
    profile,
    loading: !missing && !profile && !failed,
    error: failed ? accountError : null,
    retry: () => void refreshAccount(),
  };
}

/** "+91 ••••••4321": the number is never shown in full. Empty when the server gave none. */
export function maskedMobile(account: CustomerAccount | null): string {
  return account?.phoneLast4 ? `+91 ••••••${account.phoneLast4}` : '';
}

// ------------------------------------------------------------------ loading and failing

export function LoadingBody() {
  return (
    <Txt v="note" testID="live-loading">
      Loading…
    </Txt>
  );
}

export function ErrorBody({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const { t } = useI18n();
  return (
    <>
      <Note tone="bad">{errorText(t, error)}</Note>
      <Btn label="Try again" variant="line" onPress={onRetry} testID="live-retry" />
    </>
  );
}

// ------------------------------------------------------------------ sign-up refusals in plain words

export interface RegisterProblem {
  text: string;
  /** Show Laboura's phone number with it. */
  call: boolean;
}

export const ALREADY_WITH_TEAM = "This number is already with Laboura's team. Talk to them and they will help you go on.";

/** Why a sign-up was refused, in the person's words. The server's own wording (written for staff) is never shown. */
export function registerProblem(t: Translate, err: unknown): RegisterProblem {
  if (!isApiError(err) || err.isNetworkError) return { text: errorText(t, err), call: false };
  const code = err.code;
  if (err.status === 409 && (code === 'VALIDATION_FAILED' || code === null)) {
    if (/already registered/i.test(err.message)) return { text: ALREADY_WITH_TEAM, call: true };
    return { text: 'We could not finish this sign-up in the app. Call Laboura and we will complete it with you.', call: true };
  }
  if (code === 'OTP_INVALID' || code === 'OTP_EXPIRED' || code === 'OTP_LIMIT' || code === 'STEP_UP_REQUIRED') {
    return { text: 'Sign-up in the app needs a code that we cannot send right now. Call Laboura and we will register you.', call: true };
  }
  if (code === 'VALIDATION_FAILED' || (code === null && (err.status === 400 || err.status === 422))) {
    return { text: 'Some of your details were not accepted. Go back and check them, or call Laboura and we will help.', call: true };
  }
  return { text: errorText(t, err), call: false };
}

/** A refusal, with Laboura's own number from the server when it gives one. */
export function ProblemNote({ problem, testID }: { problem: RegisterProblem; testID?: string }) {
  const support = useSupport();
  const phone = support.phone;
  return (
    <Col gap={8}>
      <Note tone="bad">
        <Txt v="note" color={NOTE_FG.bad} testID={testID}>
          {problem.text}
        </Txt>
      </Note>
      {problem.call && phone ? <Btn label={t2('Call Laboura · {phone}', { phone })} variant="green" d={ic.phone} onPress={() => openUrl(callUrl(phone))} testID={testID ? `${testID}-call` : undefined} /> : null}
      {problem.call ? <AskForCall profileId={null} topic="registration" variant="line" testID={testID ? `${testID}-ask` : 'problem-ask'} /> : null}
    </Col>
  );
}

// ------------------------------------------------------------------ the number is already with the team

const OTHER_NUMBER_NOTE = 'Says they joined on a call with another number. Wants to use the app.';

/** Sent with the call-back request, for the agent. */
const WITH_TEAM_NOTE = 'Was registered by the team on a call before. Wants to use the app.';

/**
 * Someone Laboura's team already registered on a call. The app has no way to open that record by itself, and it
 * never says whose number it is or shows any detail: only what to do next, a call or a call-back.
 */
export function WithTeamCard({ known, testID }: { known: boolean; testID: string }) {
  const phone = useSupport().phone;
  return (
    <Card variant="focus" tone="due" gap={10} testID={testID}>
      <Txt v="h2">{known ? "This number is already with Laboura's team" : 'Registered on a call before?'}</Txt>
      <Txt v="small" muted>
        {known
          ? 'It was registered on a call, so there is no form to fill here. Talk to the team and they will help you go on.'
          : 'Then do not fill the form again: it will not be accepted for the same number. Talk to the team and they will help you go on.'}
      </Txt>
      {phone ? <Btn label={t2('Call Laboura · {phone}', { phone })} variant="green" d={ic.phone} onPress={() => openUrl(callUrl(phone))} testID={`${testID}-call`} /> : null}
      <AskForCall profileId={null} topic="registration" variant="line" note={WITH_TEAM_NOTE} testID={`${testID}-ask`} />
    </Card>
  );
}

/**
 * With the WhatsApp code on, a record made on a call joins by itself when the person logs in with that number. So a
 * person on the form has another number with the team: they are sent to log in with it, or to a call.
 */
function OtherNumberCard({ testID }: { testID: string }) {
  const phone = useSupport().phone;
  const nav = useNav();
  const { signOut } = useAuth();
  const [leaving, setLeaving] = useState(false);
  const goToLogin = async () => {
    setLeaving(true);
    await signOut();
    nav.replace('S2Login', { mode: 'Returning user' });
  };
  return (
    <Card variant="focus" tone="due" gap={10} testID={testID}>
      <Txt v="h2">Joined with another number?</Txt>
      <Txt v="small" muted>
        Log in with that number. Your details are already there.
      </Txt>
      <Btn label="Use that number" disabled={leaving} onPress={() => void goToLogin()} testID={`${testID}-use`} />
      <Side>
        {phone ? <Btn label={t2('Call Laboura · {phone}', { phone })} variant="green" d={ic.phone} onPress={() => openUrl(callUrl(phone))} testID={`${testID}-call`} /> : null}
        <AskForCall profileId={null} topic="registration" variant="line" note={OTHER_NUMBER_NOTE} testID={`${testID}-ask`} />
      </Side>
    </Card>
  );
}

/** On the first step of each sign-up: the way out for someone the team already registered, before any typing. */
export function RegisteredBefore({ testID }: { testID: string }) {
  const [open, setOpen] = useState(false);
  const api = useCustomerApi();
  const config = useQuery({ queryKey: queryKeys.config, queryFn: () => api.config(), staleTime: 10 * 60_000 });
  const codes = config.data?.pinNeedsCode === true;
  if (open) return codes ? <OtherNumberCard testID={`${testID}-card`} /> : <WithTeamCard known={false} testID={`${testID}-card`} />;
  return (
    <Txt v="link" center onPress={() => setOpen(true)} testID={testID}>
      {codes ? 'Joined on a call with another number?' : 'Already joined on a call with us?'}
    </Txt>
  );
}

// ------------------------------------------------------------------ lists the server sends

export interface KindOption {
  value: string;
  label: string;
}

export interface KindGroup {
  key: string;
  label: string;
  types: KindOption[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isKindOption(value: unknown): value is KindOption {
  return isRecord(value) && typeof value.value === 'string' && typeof value.label === 'string';
}

function isKindGroup(value: unknown): value is KindGroup {
  return isRecord(value) && typeof value.key === 'string' && typeof value.label === 'string' && Array.isArray(value.types) && value.types.every(isKindOption);
}

/** One part of the form options that the client's type leaves out (`business`, the extra keys of `referral`). */
function optionsPart(options: FormOptions, key: string): Record<string, unknown> | null {
  const all: unknown = options;
  if (!isRecord(all)) return null;
  const part = all[key];
  return isRecord(part) ? part : null;
}

/**
 * The server's own kinds of business, in its groups (form options `business.businessTypeGroups`).
 * Households are refused by the server, so they are never offered. Empty on a server that sends none.
 */
export function serverKindGroups(options: FormOptions): KindGroup[] {
  const groups = optionsPart(options, 'business')?.businessTypeGroups;
  if (!Array.isArray(groups)) return [];
  return groups
    .filter(isKindGroup)
    .map((g) => ({ key: g.key, label: g.label, types: g.types.filter((type) => type.value !== 'household') }))
    .filter((g) => g.types.length > 0);
}

/** The longest typed "what kind of business" the server keeps (80 unless it says otherwise). */
export function serverKindOtherMax(options: FormOptions): number {
  const max = optionsPart(options, 'business')?.businessTypeOtherMax;
  return typeof max === 'number' && max > 0 ? max : 80;
}

/** The partner roles the server lists (form options `referral.individualRoles`); empty when it sends none. */
export function serverPartnerRoles(options: FormOptions): string[] {
  const roles = optionsPart(options, 'referral')?.individualRoles;
  return Array.isArray(roles) ? roles.filter((role): role is string => typeof role === 'string') : [];
}

// ------------------------------------------------------------------ area and PIN code

interface AreaPickerProps {
  areas: readonly Area[];
  /** The picked area's name ('' = none yet). */
  area: string;
  pincode: string;
  onPick: (area: string, pincode: string) => void;
  onPincode: (pincode: string) => void;
  /** "Use my location" inside the picker (a page with its own button leaves it out). */
  onLocate?: () => void;
  locating?: boolean;
  /** Why the place was not found, or what to do next. */
  note?: string;
  testID: string;
}

/** Most areas shown at once; typing narrows the list. */
const AREAS_SHOWN = 8;

/** A real area from Laboura's own list (searched by name or PIN code), and its PIN code. */
export function AreaPicker({ areas, area, pincode, onPick, onPincode, onLocate, locating = false, note, testID }: AreaPickerProps) {
  const [q, setQ] = useState('');
  const qq = q.trim().toLowerCase();
  const hits = qq ? areas.filter((a) => a.name.toLowerCase().includes(qq) || a.pincode.includes(qq)) : areas;
  const shown = hits.slice(0, AREAS_SHOWN);
  const own = q.trim().replace(/\s+/g, ' ');
  const canUseOwn = own.length > 2 && !/^\d+$/.test(own) && !areas.some((a) => a.name.toLowerCase() === own.toLowerCase());
  const typePincode = (text: string) => {
    const code = text.replace(/\D/g, '').slice(0, 6);
    // The PIN code of one listed area says which area it is.
    const same = !area && code.length === 6 ? areas.filter((a) => a.pincode === code) : [];
    if (same.length === 1) onPick(same[0]!.name, code);
    else onPincode(code);
  };
  return (
    <>
      {onLocate ? <Btn label={locating ? 'Finding your area…' : 'Use my location'} d={ic.pin} disabled={locating} onPress={onLocate} testID={`${testID}-locate`} /> : null}
      {note ? (
        <Note tone="warn">
          <Txt v="note" color={NOTE_FG.warn} testID={`${testID}-note`}>
            {note}
          </Txt>
        </Note>
      ) : null}
      {area ? (
        <Row wrap gap={8}>
          <Txt v="small" muted w={600}>
            Area:
          </Txt>
          <Chip label={area} on />
          <Txt v="link" onPress={() => onPick('', '')} testID={`${testID}-change`}>
            Change
          </Txt>
        </Row>
      ) : (
        <>
          <Input label="Area" placeholder="Type your area or PIN code" value={q} onChangeText={setQ} testID={`${testID}-search`} />
          <Grid cols={2} gap={8}>
            {shown.map((a) => (
              <AreaTile
                key={`${a.name}-${a.pincode}`}
                name={a.name}
                under={a.pincode}
                onPress={() => {
                  onPick(a.name, a.pincode);
                  setQ('');
                }}
                testID={`${testID}-area-${a.name}`}
              />
            ))}
          </Grid>
          {canUseOwn ? (
            <Chip
              label={t2('Use "{words}" as my area', { words: own })}
              onPress={() => {
                onPick(own, pincode);
                setQ('');
              }}
            />
          ) : null}
          {hits.length === 0 && !canUseOwn ? (
            <Txt v="tiny" muted>
              No area matches. Check the spelling, or pick the nearest area.
            </Txt>
          ) : null}
          {hits.length > shown.length ? (
            <Txt v="tiny" muted>
              Type a few letters to see more areas.
            </Txt>
          ) : null}
        </>
      )}
      <Input label="PIN code" value={pincode} onChangeText={typePincode} keyboardType="number-pad" maxLength={6} testID={`${testID}-pincode`} />
    </>
  );
}

// ------------------------------------------------------------------ ask for a call

/** "Ask Laboura to call me": a real call-back request (POST /me/callback-requests). */
export function AskForCall({ profileId, topic, testID, note = null, variant = 'green' }: { profileId: string | null; topic: CallbackTopic; testID: string; note?: string | null; variant?: 'green' | 'line' }) {
  const api = useCustomerApi();
  const nav = useNav();
  const { t } = useI18n();
  const ask = useMutation({ mutationFn: () => api.requestCallback({ profileId, topic, when: 'now', from: null, to: null, note }) });
  if (ask.isSuccess) {
    return (
      <Note tone="ok">
        <Txt v="note" color={NOTE_FG.ok} testID={`${testID}-done`}>
          We have your request. Someone from our team will call you.
        </Txt>
      </Note>
    );
  }
  return (
    <Col gap={8}>
      <Btn label={ask.isPending ? 'Sending…' : 'Ask Laboura to call me'} variant={ask.isPending ? 'dis' : variant} d={ic.phone} onPress={ask.isPending ? undefined : () => ask.mutate()} testID={testID} />
      {ask.isError ? (
        <Note tone="bad" onPress={() => nav.go('X2Help')}>
          <Txt v="note" color={NOTE_FG.bad} testID={`${testID}-error`}>
            {t2('{problem} Tap here to open Help.', { problem: errorText(t, ask.error) })}
          </Txt>
        </Note>
      ) : null}
    </Col>
  );
}

// ------------------------------------------------------------------ the company

/** The registered company and its Grievance Officer. Only what the server sent: with none of it, nothing is drawn. */
export function CompanyCard({ testID, title }: { testID: string; /** A heading over the card's words ("Who we are"). */ title?: string }) {
  const company = useCompany();
  const officer = company.grievanceOfficer;
  const officerLine = [officer.name, officer.email, officer.phone].filter(Boolean).join(' · ');
  const companyLine = [company.cin ? `CIN ${company.cin}` : null, company.registeredOffice].filter(Boolean).join('\n');
  if (companyLine === '' && officerLine === '') return null;
  return (
    <Card variant="soft" gap={4} testID={testID}>
      {title ? <Txt v="h2">{title}</Txt> : null}
      <Txt v="small" w={700}>{company.legalName}</Txt>
      {companyLine ? <Txt v="tiny" muted>{companyLine}</Txt> : null}
      {officerLine ? <Txt v="tiny" muted>{t2('Grievance Officer: {who}', { who: officerLine })}</Txt> : null}
    </Card>
  );
}

// ------------------------------------------------------------------ money: read only

/** Said wherever money is due while paying is switched off (`isPayOn`). */
export const PAY_OFF_TEXT = 'Nothing is paid in the app right now, and nothing is charged.';

/** "₹499", and "₹588.82" when the server's amount has paise (GST), so it matches what the bank shows. */
export function amountText(paise: number): string {
  return paise % 100 === 0 ? rupees(paise) : rupeesExact(paise);
}

/** The owner of the business itself: the server lets nobody else see its payments, choose its plan or pay. */
export function isBusinessOwner(profile: ProfileSummary): boolean {
  return profile.kind === 'business' && (profile.businessRole ?? 'owner') === 'owner' && !profile.branchName;
}

// ------------------------------------------------------------------ who signs for a business

/** The server lets only the owner take the photos and sign: someone else is told so, with a real way on. */
export function OwnerMustSign({ profileId, testID }: { profileId: string; testID: string }) {
  return (
    <Card variant="soft" gap={10} testID={testID}>
      <Txt v="h2">The owner has to sign</Txt>
      <Txt v="small" muted>{"Only the owner of the business can take the photos and sign the agreement. Ask Laboura for a call, and our team will do it with the owner."}</Txt>
      <AskForCall profileId={profileId} topic="registration" note="The owner has to sign the agreement; the app account is not the owner's." testID={`${testID}-call`} />
    </Card>
  );
}

// ------------------------------------------------------------------ what a home must say first

/** Laboura's terms changed since the person said yes (home `legal.needsReconsent`): read them and answer. */
export function TermsChangedCard({ kind, needed }: { kind: ProfileKind; needed: boolean }) {
  const nav = useNav();
  if (!needed) return null;
  return (
    <Card variant="focus" tone="due" gap={6} testID="terms-changed">
      <Txt v="h2">{"Laboura's terms have changed"}</Txt>
      <Txt v="small" muted>{kind === 'business' ? 'Please read the new agreement and sign it, so that we can go on with your hiring.' : 'Please read them and say yes, so that we can go on.'}</Txt>
      <Btn label="Read the new terms" size="sm" style={{ marginTop: 6 }} onPress={() => nav.go('J9Verify', { for: kind })} testID="terms-changed-read" />
    </Card>
  );
}

/** The person asked to delete the account and it is not done yet: said on every home, with the way to take it back. */
export function DeletionCard() {
  const nav = useNav();
  const { account } = useAuth();
  if (account?.status !== 'deletion_requested') return null;
  return (
    <Card variant="focus" tone="due" gap={6} testID="deletion-asked">
      <Txt v="h2">You asked us to delete your account</Txt>
      <Txt v="small" muted>{"Laboura's team does this by hand. Until then you cannot start anything new here."}</Txt>
      <Btn label="Changed your mind?" size="sm" variant="line" style={{ marginTop: 6 }} onPress={() => nav.go('X3Delete')} testID="deletion-asked-open" />
    </Card>
  );
}

// ------------------------------------------------------------------ account (business "Account", partner "Me")

const KIND_WORDS: Record<ProfileKind, string> = { job_seeker: 'Job seeker', business: 'Business', referral_partner: 'Referral partner' };
const PROFILE_HOME: Record<ProfileKind, V2Route> = { job_seeker: 'J2Home', business: 'B2Home', referral_partner: 'R2Home' };

/** One number can be a job seeker, a business and a partner: the other profiles to open, and the way to add one. */
export function OtherProfiles({ current }: { current: ProfileSummary }) {
  const nav = useNav();
  const { account, setActiveProfileId } = useAuth();
  const profiles = account?.profiles ?? [];
  const others = profiles.filter((p) => p.id !== current.id);
  const canAdd = (Object.keys(KIND_WORDS) as ProfileKind[]).some((kind) => !profiles.some((p) => p.kind === kind));
  if (others.length === 0 && !canAdd) return null;
  const open = (profile: ProfileSummary) => {
    setActiveProfileId(profile.id);
    nav.replace(PROFILE_HOME[profile.kind]);
  };
  return (
    <>
      <Sec title="Your other profiles" />
      <List>
        {others.map((profile, i) => (
          <Li
            key={profile.id}
            title={profile.displayName || KIND_WORDS[profile.kind]}
            sub={[KIND_WORDS[profile.kind], profile.code].filter(Boolean).join(' · ')}
            chevron
            last={!canAdd && i === others.length - 1}
            onPress={() => open(profile)}
            testID={`other-profile-${profile.id}`}
          />
        ))}
        {canAdd ? <Li title="Add another profile" sub="With the same number: find a job, find staff or refer people" chevron last onPress={() => nav.go('S2Login', { add: '1' })} testID="other-profile-add" /> : null}
      </List>
    </>
  );
}

/**
 * The connected account page: the real name, mobile number and code; Edit my details; the money page (a business's
 * payments, a partner's payouts); Alerts, Help, Privacy, Delete my account; Log out.
 */
export function AccountScreen({ kind, title, testID }: { kind: ProfileKind; title: string; testID: string }) {
  const router = useRouter();
  const nav = useNav();
  const { signOut } = useAuth();
  const mine = useMyProfile(kind);
  // The real number of messages not read yet (GET /me/inbox), as the bell of the present app counts them.
  const unread = useUnreadCount();
  const [leaving, setLeaving] = useState(false);
  const mobile = maskedMobile(mine.account);

  const logOut = async () => {
    setLeaving(true);
    await signOut();
    router.replace(routes.start);
  };

  let body: ReactNode = null;
  if (mine.error) body = <ErrorBody error={mine.error} onRetry={mine.retry} />;
  else if (!mine.profile) body = <LoadingBody />;
  else {
    body = (
      <>
        <Card variant="lift" gap={6}>
          <Txt v="title" testID={`${testID}-name`}>
            {asTyped(mine.profile.displayName)}
          </Txt>
          <Txt v="small" muted>
            {KIND_WORDS[kind]}
          </Txt>
          {mine.profile.code ? (
            <Txt v="small" w={700} testID={`${testID}-code`}>
              {t2('ID {code}', { code: mine.profile.code })}
            </Txt>
          ) : null}
          {mobile ? (
            <Txt v="small" muted testID={`${testID}-mobile`}>
              {t2('Mobile {number}', { number: mobile })}
            </Txt>
          ) : null}
        </Card>
        <List>
          <Li title="Edit my details" sub={kind === 'business' ? 'Your business, address and bills' : 'Your name, what you do and your area'} chevron onPress={() => nav.go('J2fSalaryNudge', { for: kind })} testID={`${testID}-details`} />
          {kind === 'referral_partner' ? (
            <Li title="Payouts" sub="Money Laboura sent you" chevron onPress={() => nav.go('R4Payouts')} testID={`${testID}-payouts`} />
          ) : (
            <Li title="My payments" sub="What you paid, and your receipts" chevron onPress={() => nav.go('Q1Payment', { for: kind })} testID={`${testID}-payments`} />
          )}
          <Li title="Alerts" chevron right={unread > 0 ? <Pill tone="red">{t2('{n} new', { n: unread })}</Pill> : undefined} onPress={() => nav.go('X1Alerts')} testID={`${testID}-alerts`} />
          <LanguageRow testID={`${testID}-language`} />
          <Li title="Help and talk to Laboura" chevron onPress={() => nav.go('X2Help')} testID={`${testID}-help`} />
          <Li title="Privacy and my data" chevron onPress={() => nav.go('X4Privacy')} testID={`${testID}-privacy`} />
          <Li chevron last onPress={() => nav.go('X3Delete')} testID={`${testID}-delete`}>
            <Txt v="small" w={700} color={C.redText}>
              Delete my account
            </Txt>
          </Li>
        </List>
        <OtherProfiles current={mine.profile} />
        <Btn label={leaving ? 'Logging out…' : 'Log out'} variant={leaving ? 'dis' : 'line'} onPress={leaving ? undefined : () => void logOut()} testID={`${testID}-logout`} />
      </>
    );
  }

  return (
    <Screen testID={testID} header={<Header title={title} />} tabs={<Tabs kind={kind === 'business' ? 'biz' : 'ref'} active={kind === 'business' ? 'account' : 'me'} plain />}>
      {body}
    </Screen>
  );
}
