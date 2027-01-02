import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import type { PeopleCount } from '@/api/interest';
import type { Match } from '@/api/meetings';
import { queryKeys } from '@/api/queryClient';
import type { BusinessHome, FirstHireStatus, TimeChangeRequestResult, VacancyStatus, WorkersAnswer } from '@/api/types';
import { v3bQueryKeys, type BusinessAgreement, type HiringAnswer, type HiringVacancy, type StaffClaim, type StaffMember, type TeamMember } from '@/api/v3b';
import { useStepsApi } from '@/verify/StepsApiProvider';
import type { AgreementDetails, LegalTick } from '@/verify/types';
import type { Params, ScreenName } from '../nav';
import { asLoad, line, problemOf, useAct, type Act, type Line, type Load, type Words } from './core';
import { switchOf, useFlags } from './useFlags';
import { useLegal, type LegalText } from './useLegal';
import { useLink, useLinkAct } from './useLink';
import { firstName, nextFixed, stateOf } from './useMeetings';
import { useDetails, useHome, type DetailsNow } from './useSeeker';
import { useShopCheck, type ShopCheckNow } from './useShopCheck';
import { daysFrom } from './when';

// ------------------------------------------------------------------ vacancies

export const VACANCY_WORDS: Readonly<Record<VacancyStatus, { word: string; tone: 'good' | 'warn' | 'info' | 'quiet' }>> = {
  draft: { word: 'Not live yet', tone: 'warn' },
  awaiting_otp: { word: 'Not live yet', tone: 'warn' },
  waiting_for_visit: { word: 'Saved', tone: 'info' },
  open: { word: 'Live', tone: 'good' },
  filled: { word: 'Filled', tone: 'info' },
  closed: { word: 'Closed', tone: 'quiet' },
  being_checked: { word: 'Our team looks at it', tone: 'warn' },
};
export const isOver = (v: Pick<HiringVacancy, 'status'>): boolean => v.status === 'filled' || v.status === 'closed';
export const notLive = (v: Pick<HiringVacancy, 'status'>): boolean => v.status === 'draft' || v.status === 'awaiting_otp';

/** Every vacancy (B14): the drafts of the home first, then the rest. A draft that is in both lists shows once. */
export function vacancyRows(home: BusinessHome | null, hiring: HiringAnswer | null): HiringVacancy[] {
  const rows = hiring?.vacancies ?? [];
  const drafts = (home?.vacancies ?? [])
    .filter((v) => v.status === 'draft' && !rows.some((r) => r.id === v.id))
    .map((v): HiringVacancy => ({ id: v.id, code: null, trade: v.trade, role: v.roleTitle ?? null, openings: v.openings ?? 1, filled: 0, salaryMinPaise: v.salaryMinPaise ?? null, salaryMaxPaise: v.salaryMaxPaise ?? null, salaryPeriod: v.salaryPeriod ?? 'monthly', status: 'draft', startDate: null, counts: { shown: 0, interviews: 0, selected: 0, joined: 0 } }));
  return [...drafts, ...rows];
}

// ------------------------------------------------------------------ the one thing to do next (B10)

export interface NextStep {
  key: 'result' | 'today' | 'pick_time' | 'new_times' | 'pay' | 'again' | 'not_live' | 'pin' | 'shop' | 'add' | 'applied' | 'suit' | 'fixed' | 'joining' | 'looking';
  title: Line;
  button: string | null;
  to: { name: ScreenName; params?: Params };
}

export interface NextFacts {
  home: BusinessHome | null;
  matches: readonly Match[];
  vacancies: readonly HiringVacancy[];
  counts: readonly PeopleCount[] | null;
  staff: readonly StaffMember[];
  /** False: the shop is not on the map. Null: not known, or not asked. */
  onMap: boolean | null;
  /** The shop photo or the proof is due and holds the first payment back. */
  shopDue: boolean;
  now: number;
}

const at = (m: Match): Params => ({ vacancy: m.vacancyId, ...(m.person ? { ref: m.person.ref } : {}), ...(m.meeting ? { meeting: m.meeting.id } : {}) });

/** Chosen from the top: what waits for an answer, what stops the business, then the people to look at. */
export function businessNext({ home, matches, vacancies, counts, staff, onMap, shopDue, now }: NextFacts): NextStep {
  const find = (...states: string[]) => matches.find((m) => states.includes(stateOf(m)));
  const step = (key: NextStep['key'], title: Line, button: string | null, name: ScreenName, params?: Params): NextStep => ({ key, title, button, to: { name, ...(params ? { params } : {}) } });
  const answer = find('answer_due');
  if (answer) return step('result', line('How did the interview go?'), 'Tell us', 'B26-Result', at(answer));
  const staffDue = home?.interviews.find((i) => i.state === 'result_due');
  if (staffDue) return step('result', line('How did the interview go?'), 'Tell us', 'B26-Result', { interview: staffDue.id });
  const fixed = nextFixed(matches, now);
  const when = fixed?.meeting?.startsAt ? daysFrom(fixed.meeting.startsAt, now) : null;
  if (fixed && when === 0) return step('today', line('You have an interview today'), 'See the interview', 'B25-Interview', at(fixed));
  const pay = find('waiting_payment');
  if (pay) return step('pay', line('Finish your payment'), 'See how to pay', 'B21-Pay', at(pay));
  const times = find('needs_times');
  if (times) return step('new_times', line('Pick new times for {name}', { name: firstName(times) }), 'Pick times', 'B23-InterviewTime', at(times));
  const both = find('none', 'waiting_business');
  if (both) return step('pick_time', line('{name} also said yes', { name: firstName(both) }), 'Call for interview', 'B20-ChoosePlan', at(both));
  const again = find('not_taken', 'declined', 'no_show');
  if (again) return step('again', line('The interview did not happen'), 'Pick someone else', 'B17-Applicants', { vacancy: again.vacancyId });
  const waiting = vacancies.find(notLive);
  if (waiting) return step('not_live', line('Your {work} vacancy is not live yet', { work: waiting.trade }), 'Make it live', 'B15-OneJob', { vacancy: waiting.id });
  const live = vacancies.filter((v) => !isOver(v));
  if (live.length === 0) return step('add', line('Tell us who you need'), 'Post a vacancy', 'B11-PostJob');
  if (onMap === false) return step('pin', line('Put your shop on the map'), 'Put it on the map', 'B03d-SetPinLater');
  const ranked = [...(counts ?? [])].sort((a, b) => b.theyInterested - a.theyInterested || b.suit - a.suit);
  const top = ranked[0];
  const work = live.find((v) => v.id === top?.vacancyId)?.trade ?? '';
  if (top && top.theyInterested > 0) return step('applied', line(top.theyInterested === 1 ? '1 person applied for your {work} job' : '{n} people applied for your {work} job', { n: top.theyInterested, work }), 'See people', 'B17-Applicants', { vacancy: top.vacancyId });
  const joining = staff.find((s) => s.state === 'joining_soon');
  if (joining) return step('joining', line('{name} joins soon', { name: joining.firstName }), 'See my staff', 'B31-Worker', { placement: joining.placementId });
  if (shopDue) return step('shop', line('Show us your shop'), 'Take the photo', 'B04-ShopPhoto');
  if (top && top.suit > 0) return step('suit', line(top.suit === 1 ? '1 person suits your {work} vacancy' : '{n} people suit your {work} vacancy', { n: top.suit, work }), 'See people', 'B17b-PeopleWhoSuit', { vacancy: top.vacancyId });
  if (fixed) return step('fixed', line('Your interview is fixed'), 'See the interview', 'B25-Interview', at(fixed));
  return step('looking', line('We are looking for people for you'), null, 'B14-Jobs');
}

// ------------------------------------------------------------------ the business

export interface BusinessNow {
  home: ReturnType<typeof useHome<'business'>>;
  details: DetailsNow;
  hiring: Load<HiringAnswer>;
  vacancies: HiringVacancy[];
  shop: ShopCheckNow;
  /** Suspended or paused by our team: a plain banner, and nothing new can start. */
  onHold: Line | null;
  /** The gold tag: only the server's own word. */
  verified: boolean;
  /** Before everything else. */
  first: ScreenName | null;
  /** A staff-booked interview: asks our team for another time. */
  askNewTime: Act<[interviewId: string, text?: string], TimeChangeRequestResult>;
}

/** Home, details, vacancies and the shop of a business. Staff, agreement, prices and team have their own hooks below. */
export function useBusiness(profileId: string): BusinessNow {
  const api = useCustomerApi();
  const client = useQueryClient();
  const home = useHome(profileId, 'business');
  const hiring = asLoad<HiringAnswer>(useQuery({ queryKey: v3bQueryKeys.hiring(profileId), queryFn: () => api.hiring(profileId), enabled: profileId !== '' }), { ready: profileId !== '' });
  const h = home.data;
  return {
    home,
    details: useDetails(profileId),
    hiring,
    vacancies: vacancyRows(h, hiring.data),
    shop: useShopCheck(profileId),
    onHold: h?.suspension || h?.tracker.approval === 'paused' ? line('Your business is on hold. Message us to know why and what to do next.') : null,
    verified: h?.tracker.approval === 'approved',
    first: h?.legal?.needsReconsent ? 'X06-NewTerms' : null,
    askNewTime: useAct((interviewId: string, text?: string) => api.askInterviewTimeChange(profileId, interviewId, text), { after: () => void client.invalidateQueries({ queryKey: queryKeys.home(profileId) }) }),
  };
}

// ------------------------------------------------------------------ staff and a worker who left

/** Where a replacement stands (B33), only as far as the server says. `days`: when it gave a date. */
export function claimSteps(c: StaffClaim): { text: Line; done: boolean; by: string | null }[] {
  const order = ['reported', 'checking', 'accepted', 'replacing', 'replaced'];
  const now = order.indexOf(c.state);
  if (now < 0) return [];
  return [
    { text: line('You told us'), done: true, by: c.reportedAt },
    { text: line('Our team asks you both'), done: now >= 2, by: now < 2 ? c.decisionDueAt : null },
    { text: line('We look for a new person'), done: now >= 3, by: now === 2 ? c.replacementDueAt : null },
    { text: line('The new person joins'), done: now >= 4, by: null },
  ];
}
/** A claim that does not go on. Null: see `claimSteps`. */
export function claimEnd(c: StaffClaim): Line | null {
  const words: Record<string, string> = { rejected: 'A free replacement was not accepted for this person. Message us if you think this is wrong.', ended: 'The time for a free replacement is over.', refund_due: 'No replacement came in time. Your fee comes back to you.', refunded: 'Your fee was given back.' };
  const text = words[c.state];
  return text ? line(text) : claimSteps(c).length === 0 ? line('Our team is working on this.') : null;
}

const REASONS: Readonly<Record<string, string>> = {
  resigned: 'They left the job', absconded_3_days: 'They stopped coming for 3 days or more without telling', serious_misconduct: 'We let them go for serious misconduct', repeated_absence: 'They were absent again and again',
  skill_gap_15_days: 'They could not do the agreed work (first 15 days)', misrepresentation: 'They lied about their skills or experience', medically_unfit_or_relocated: 'They became unfit for the work, or moved out of the city',
  business_closed: 'Our business closed, or the job is gone', role_changed: 'We changed the job, pay, hours or place', salary_unpaid: 'The salary was not paid, or paid late', unsafe_workplace: 'The workplace was not safe',
  fired_without_reason: 'We let them go without a reason', hired_own_person: 'We hired our own person instead', never_joined: 'They were selected but never came',
};
/** The server's own list of reasons in words; a new one is made readable. */
export const reasonWords = (reason: string): string => REASONS[reason] ?? reason.replace(/_/g, ' ');

const LEFT_WHY: Readonly<Record<string, string>> = {
  reported: 'You already told us about this person. Our team calls you.', claim_open: 'This is already with our team.', not_again: 'This was already decided, so it cannot be reported again here.',
  guarantee_over: 'The time to report this is over.', not_started: 'This person has not started yet.', no_guarantee: 'This hire has no free replacement.',
};

/** My staff (B30 to B33). `left` is hidden while the server has it switched off. It tells our team; it is not the replacement itself. */
export function useStaff(profileId: string) {
  const api = useCustomerApi();
  const client = useQueryClient();
  const ready = profileId !== '';
  const on = switchOf(useFlags(), 'workerLeft');
  const staff = asLoad<StaffMember[]>(useQuery({ queryKey: v3bQueryKeys.staff(profileId), queryFn: () => api.staff(profileId), enabled: ready }), { ready });
  const workers = asLoad<WorkersAnswer>(useQuery({ queryKey: queryKeys.workers(profileId), queryFn: () => api.workers(profileId), enabled: ready && on === true }), { on, ready });
  return {
    ...staff,
    find: (placementId: string) => staff.data?.find((s) => s.placementId === placementId) ?? null,
    /** The days and reasons the server takes for one person: `workers.data`. */
    workers,
    canReport: (placementId: string) => workers.data?.open === true && workers.data.workers.some((w) => w.placementId === placementId && w.state === 'can_report'),
    left: useAct((placementId: string, input: { workerLeftOn: string; reason: string; note: string | null }) => api.reportWorkerLeft(profileId, placementId, input), {
      problem: (err) => {
        const base = problemOf(err, { VALIDATION_FAILED: 'The day was not accepted. Check the last working day.' });
        const why = base.code === 'NOT_ALLOWED' ? (err as { field: (name: string) => unknown }).field('reason') : undefined;
        const words = typeof why === 'string' ? LEFT_WHY[why] : undefined;
        return words ? { ...base, text: words, vars: undefined } : base;
      },
      after: () => [v3bQueryKeys.staff(profileId), queryKeys.workers(profileId), queryKeys.home(profileId)].forEach((queryKey) => void client.invalidateQueries({ queryKey })),
    }),
  };
}

// ------------------------------------------------------------------ agreement, prices, team

export interface AgreementNow extends Load<BusinessAgreement | null> {
  signed: boolean;
  /** B20b: the live text and its ticks (the server's three, none ticked beforehand). Asked only with `toSign`. */
  text: Load<LegalText>;
  /** Names and numbers of this business's own agreement. */
  paper: Load<AgreementDetails>;
  /** The signed copy as a page; null while there is none (`data.pdfUrl` is the older one). */
  copyUrl: string | null;
  /** False: the server puts the name on it itself. */
  asksName: boolean;
  /** The owner only. All needed ticks must be there. With an app text there are two ticks: `AGREE_TICKS`. */
  sign: Act<[name: string, ticked: string[]], void>;
}

/** The two ticks of the app's own agreement (contract §30.5). Both are needed; neither is ticked beforehand. */
export const AGREE_TICKS: LegalTick[] = [
  { purpose: 'keep_details_safe', required: true, title: "I keep people's details safe", description: 'Only to hire. I do not share or sell them.' },
  { purpose: 'agree', required: true, title: 'I have read and agree', description: 'To the business agreement' },
];

/** My agreement (B38), and signing it before the first payment (B20b). */
export function useAgreement(profileId: string, { toSign = false }: { toSign?: boolean } = {}): AgreementNow {
  const api = useCustomerApi();
  const steps = useStepsApi();
  const client = useQueryClient();
  const ready = profileId !== '';
  const load = asLoad<BusinessAgreement | null>(useQuery({ queryKey: v3bQueryKeys.agreement(profileId), queryFn: () => api.agreement(profileId), enabled: ready }), { ready });
  const text = useLegal('business_agreement', { wanted: toSign });
  const { flags, ready: known } = useFlags();
  const own = flags.appTerms;
  const mine = useQuery({ queryKey: ['app-legal', profileId], queryFn: () => api.appLegalStatus(profileId), enabled: own && ready });
  const link = useLink('business_agreement', profileId, toSign && known && !own);
  const paper = useQuery({ queryKey: ['blue', 'agreement-paper', link.token], queryFn: () => steps.agreementDetails(link.token ?? ''), enabled: link.token !== null, retry: false });
  const signedNow = () => [v3bQueryKeys.agreement(profileId), ['app-legal', profileId], queryKeys.home(profileId), ['meeting-plans', profileId]].forEach((queryKey) => void client.invalidateQueries({ queryKey }));
  const signOnPage = useLinkAct(
    link,
    async ({ token }, name: string, ticked: string[]) => {
      if (name.trim().length < 2 || !text.data || text.data.ticks.some((tick) => tick.required && !ticked.includes(tick.purpose))) throw new Error('something is missing');
      // Opens the page gate of this link first, when nothing did yet.
      if (!paper.data) await steps.agreementDetails(token);
      await steps.signAgreementWithoutCode(token, name.trim(), text.data.hash);
    },
    { after: signedNow },
  );
  const signHere = useAct(
    async (_name: string, ticked: string[]) => {
      if (!text.data || AGREE_TICKS.some((tick) => !ticked.includes(tick.purpose))) throw new Error('something is missing');
      await api.signAppAgreement(profileId, text.data.hash);
    },
    { after: signedNow },
  );
  return {
    ...load,
    signed: own && mine.data ? !mine.data.needed : Boolean(load.data?.signedAt),
    text: own && text.data ? { ...text, data: { ...text.data, ticks: AGREE_TICKS } } : text,
    paper: asLoad<AgreementDetails>(paper, { ready: link.token !== null }),
    copyUrl: mine.data?.copyUrl ?? null,
    asksName: !own,
    sign: own ? signHere : signOnPage,
  };
}

const PRICE_WORDS: Words = { NOT_ALLOWED: 'Only the owner of the business can see this.' };
/** The prices before there is a person to pay for (B06b, H02): fee for one person, percent of later ones, GST. Show GST only when `gstPercent` is above 0. */
export function usePlans(profileId: string): Load<Pick<FirstHireStatus, 'firstHireFeePaise' | 'laterHireFeePercent' | 'gstPercent' | 'guarantee'>> {
  const api = useCustomerApi();
  return asLoad<FirstHireStatus>(useQuery({ queryKey: queryKeys.firstHire(profileId), queryFn: () => api.firstHire(profileId), enabled: profileId !== '', retry: false }), { ready: profileId !== '', words: PRICE_WORDS });
}

/** People who can log in (B39). Nobody can be invited from the app: "To add a manager, message us". */
export function useTeam(profileId: string): Load<TeamMember[]> & { remove: Act<[memberProfileId: string], void> } {
  const api = useCustomerApi();
  const client = useQueryClient();
  const queryKey = v3bQueryKeys.team(profileId);
  return {
    ...asLoad<TeamMember[]>(useQuery({ queryKey, queryFn: () => api.team(profileId), enabled: profileId !== '' }), { ready: profileId !== '' }),
    remove: useAct((memberProfileId: string) => api.removeTeamMember(profileId, memberProfileId), { after: () => void client.invalidateQueries({ queryKey }) }),
  };
}
