import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiBaseUrl } from '@/api/config';
import { useCustomerApi } from '@/api/ApiProvider';
import type { ApplyStatus } from '@/api/blue';
import { queryKeys } from '@/api/queryClient';
import type { JobSeekerHome } from '@/api/types';
import { receiptUrl } from '@/verify/stepsApi';
import { useStepsApi } from '@/verify/StepsApiProvider';
import type { AadhaarQrResult, LegalTick, OtherIdType, PhotoFile, RegistrationStatus } from '@/verify/types';
import type { ScreenName } from '../nav';
import { line, problemOf, toLoad, useAct, type Act, type Line, type Load } from './core';
import { useFlags } from './useFlags';
import { useLegal, type LegalText } from './useLegal';
import { linkOpen, proofOf, stepProblem, useLink, useLinkAct, useLinkCode } from './useLink';
import { usePayments } from './usePayments';
import { usePermissions } from './usePermissions';
import { usePayRequest, useRefreshMoney, type PayNow } from './usePayRequest';

/**
 * From the first Apply to "application sent" (J20–J29): permission and terms, selfie, ₹499, ID check, all on the person's own
 * link. The server decides the order and every step; the fee is always its number.
 */
export type PayStage =
  /** The link asks for a WhatsApp code first. */
  | 'code'
  /** The terms changed: X06. */
  | 'new_terms'
  | 'under_18'
  /** Only works that our team still has to add: no payment yet. */
  | 'waiting_for_work'
  | 'permission'
  | 'selfie'
  | 'pay'
  /** The UPI number was given, or the bank is looked at: never ask for the money again. */
  | 'checking'
  | 'id_check'
  /** Another ID is with our team. */
  | 'id_with_team'
  | 'done';

export function stageOf(s: RegistrationStatus | null, open: boolean): PayStage | null {
  if (!s) return null;
  if (s.otpRequired || !open) return 'code';
  if (s.reconsent?.needsReconsent) return 'new_terms';
  if (s.stopped === 'under_18') return 'under_18';
  if (!s.steps.consent) return 'permission';
  if (!s.steps.selfie) return 'selfie';
  const paid = s.steps.payment || s.payment.state === 'confirmed';
  if (!paid && s.waitingForTrade) return 'waiting_for_work';
  if (!paid && s.payment.state !== 'confirming') return 'pay';
  if (!s.steps.idCheck) return s.idCheck.waitingForTeamLead ? 'id_with_team' : 'id_check';
  return paid ? 'done' : 'checking';
}

/** The page of a stage. */
export const PAGE_OF: Record<PayStage, ScreenName> = {
  code: 'S05-Code', new_terms: 'X06-NewTerms', under_18: 'J02-Under18', waiting_for_work: 'J03b-AddOwnWork', permission: 'J20d-BeforeYouPay', selfie: 'J25-Selfie',
  pay: 'J20b-PayPopup', checking: 'J22-PayChecking', id_check: 'J26-IdCard', id_with_team: 'J28-IdChecking', done: 'J30-ApplicationSent',
};

/**
 * Apply tapped: can it be sent at once, or which page comes first? From the home alone, without making a link.
 * Null = send it now.
 */
export function beforeApply(home: JobSeekerHome): ScreenName | null {
  if (home.guarantee.status === 'deactivated') return 'X05-OnHold';
  if (home.stopped === 'under_18') return 'J02-Under18';
  const paid = home.payment.status === 'paid' || home.steps.payment === 'done';
  const checked = home.steps.idCheck === 'done';
  if (paid && checked) return null;
  // Paid, or being looked for in the bank: the ID check is what is left. Nobody is asked for the same money twice.
  if (paid || home.payment.status === 'confirming') return checked ? 'J22-PayChecking' : home.idWaitingForTeamLead ? 'J28-IdChecking' : 'J26-IdCard';
  return 'J20-Pay499';
}

export type IdResult = { ok: true; maskedReference: string | null } | { ok: false; why: AadhaarQrResult['result']; words: Line; offerOtherId: boolean };

const QR_WORDS: Readonly<Record<Exclude<AadhaarQrResult['result'], 'verified'>, string>> = {
  name_mismatch: 'The name on your Aadhaar is not written like the name you gave. Our team looks at it, or you can use another ID.',
  under_18: 'This ID says that you are under 18. Laboura is for people of 18 years or older.',
  bad_signature: 'This QR code is not from a real Aadhaar card. Scan the QR code on your own card, or use another ID.',
  cert_missing: 'We could not check this QR code now. Use another ID.',
  old_qr: 'This is an old Aadhaar card, and its QR code cannot be checked. Use another ID.',
  unreadable: 'We could not read the QR code. Clean the camera, hold the card still and try again.',
};

export function idResult(r: AadhaarQrResult): IdResult {
  if (r.result === 'verified') return { ok: true, maskedReference: r.maskedReference };
  return { ok: false, why: r.result, words: line(QR_WORDS[r.result]), offerOtherId: r.offerOtherId };
}

/** The other IDs (J27) and the shape of their numbers. The typed number is needed with the photo. */
export const OTHER_IDS: readonly { type: OtherIdType; label: string; numberLabel: string; pattern: RegExp }[] = [
  { type: 'pan', label: 'PAN card', numberLabel: 'PAN number', pattern: /^[A-Z]{5}\d{4}[A-Z]$/ },
  { type: 'driving_licence', label: 'Driving licence', numberLabel: 'Driving licence number', pattern: /^[A-Z0-9-]{8,20}$/ },
  { type: 'voter_id', label: 'Voter ID', numberLabel: 'Voter ID number', pattern: /^[A-Z]{3}\d{7}$/ },
];
export const cleanId = (typed: string): string => typed.toUpperCase().replace(/\s+/g, '');
export const idNumberOk = (type: OtherIdType, typed: string): boolean => OTHER_IDS.find((id) => id.type === type)?.pattern.test(cleanId(typed)) ?? false;

/** What the server says about the fee and the ID. The screens need no more of it. */
export interface PayFacts {
  feePaise: number;
  /** Coming back after hits, a refund or an own job: the fee is asked again. */
  again: boolean;
  /** Of the last ID check: `name_mismatch`…; null when there was none. */
  lastId: string | null;
  /** Our team asks for another ID. */
  anotherId: boolean;
}
/** J20c, "a suitable offer": only what the server says about this very person. */
export interface PayRules {
  works: string[];
  withinKm: number | null;
  shift: string | null;
  payFromPaise: number | null;
  days: number;
  feePaise: number;
}

export interface SeekerPay extends Load<PayFacts> {
  stage: PayStage | null;
  page: ScreenName | null;
  /** The fee as the server names it; null until it did. */
  feePaise: number | null;
  /** The switch for paying in the app. False: no pay button, no QR code, and `payOffWords`. */
  payOn: boolean;
  payOffWords: Line | null;
  /** J20d and J20e: the live terms, and the ticks that are still to give (none is ticked beforehand). */
  terms: Load<LegalText>;
  toTick: LegalTick[];
  /** J20c: work, distance, shift, least pay and days of this very person. */
  rules: Load<PayRules>;
  /** The ticked purposes. Refused here when a needed one is missing. */
  agree: Act<[purposes: string[]], void>;
  selfie: Act<[photo: PhotoFile], void>;
  /** J20b "Pay": accepts the terms and makes the payment request. Then `pay` has the QR code and the UPI link. */
  askToPay: Act<[], void>;
  pay: PayNow;
  /** J26: the text of the Aadhaar QR code. It leaves the phone once; no picture is taken. */
  scan: Act<[qrText: string], IdResult>;
  /** J27. */
  otherId: Act<[id: { type: OtherIdType; number: string; photo: PhotoFile }], void>;
  /** Only while `stage` is `code`. */
  code: ReturnType<typeof useLinkCode>;
  /** How many applications wait and go by themselves once all is done; null when the phone keeps the one job (`useApplications().held`). */
  waitingApplications: number | null;
  /** J24: amount, day, and the receipt page once the money is found. */
  paid: { amountPaise: number; at: string | null; receiptUrl: string | null; daysEndAt: string | null } | null;
  refresh: () => void;
}

export const PAY_OFF: Line = line('Paying in the app is not open yet. Nothing is charged.');

/** All of it on the person's own link: for a server without `payToApply`. */
function useLinkRoad(profileId: string, wanted: boolean): SeekerPay {
  const steps = useStepsApi();
  const client = useQueryClient();
  const { flags } = useFlags();
  const refreshMoney = useRefreshMoney(profileId);
  const link = useLink('registration', profileId, wanted);
  const { token } = link;
  const statusKey = ['verify', 'registration', token] as const;
  const query = useQuery({
    queryKey: statusKey,
    queryFn: () => steps.registrationStatus(token ?? '', proofOf(token)),
    enabled: token !== null,
    staleTime: 0,
    // While a payment is looked for: again every 15 seconds.
    refetchInterval: (q) => (q.state.data && !q.state.data.otpRequired && ['pending', 'confirming'].includes(q.state.data.payment.state) ? 15_000 : false),
  });
  const refresh = () => {
    void client.invalidateQueries({ queryKey: ['verify', 'registration'] });
    refreshMoney();
  };

  const answer = query.data ?? null;
  const usable = answer !== null && token !== null && linkOpen(answer, token);
  const status = usable && answer && !answer.otpRequired ? answer : null;
  const stage = stageOf(answer, usable);
  const base = toLoad(
    query,
    (): PayFacts | null => status && { feePaise: status.payment.amountPaise, again: false, lastId: status.idCheck.lastResult === 'none' ? null : status.idCheck.lastResult, anotherId: status.idCheck.anotherIdRequested === true },
    { ready: token !== null },
  );

  const terms = useLegal('job_seeker_terms', { wanted: wanted && profileId !== '', page: true });
  const given = new Set(status?.consentGiven ?? []);
  const toTick = (terms.data?.ticks ?? []).filter((tick) => !given.has(tick.purpose));
  const rules = useQuery({ queryKey: ['verify', 'reg-terms', token], queryFn: () => steps.registrationTerms(token ?? '', link.requestId), enabled: status !== null && status.steps.consent && !status.waitingForTrade && status.stopped === null, retry: false });

  const agree = useLinkAct(
    link,
    async (at, purposes: string[]) => {
      const text = terms.data;
      if (!text || toTick.some((tick) => tick.required && !purposes.includes(tick.purpose))) throw new Error('a needed tick is missing');
      await steps.submitConsent(at.token, at.requestId, toTick.filter((tick) => purposes.includes(tick.purpose)).map((tick) => tick.purpose), text.hash);
    },
    { after: refresh },
  );
  const selfie = useLinkAct(link, async (at, photo: PhotoFile) => void (await steps.registrationSelfie(at.token, at.requestId, photo)), { after: refresh });
  const askToPay = useLinkAct(
    link,
    async (at) => {
      await steps.acceptRegistrationTerms(at.token, at.requestId);
      // The pay page's own token comes with the status, never with this answer.
      await client.invalidateQueries({ queryKey: ['verify', 'registration'] });
    },
    { after: refresh },
  );
  const scan = useLinkAct(link, async (at, qrText: string) => idResult(await steps.registrationAadhaarQr(at.token, at.requestId, qrText)), { after: refresh });
  const otherId = useLinkAct(
    link,
    async (at, id: { type: OtherIdType; number: string; photo: PhotoFile }) => {
      if (!idNumberOk(id.type, id.number)) throw new Error('the number is not complete');
      // It works once and for 2 minutes, so a fresh one is asked for every try.
      const { captureNonce } = await steps.registrationCaptureNonce(at.token, at.requestId);
      await steps.registrationOtherId(at.token, at.requestId, id.type, cleanId(id.number), id.photo, captureNonce);
    },
    { after: refresh },
  );
  const code = useLinkCode(token, async (requestId, typed) => {
    client.setQueryData(statusKey, await steps.verifyRegistrationOtp(token ?? '', requestId, typed));
  });
  const pay = usePayRequest(status?.payPageToken ?? null, { profileId, payOn: flags.pay });

  const p = status?.payment;
  return {
    ...base,
    loading: wanted && link.error === null && (link.loading || base.loading),
    error: link.error ? problemOf(link.error) : base.error,
    retry: () => {
      if (link.error || !token) link.renew();
      else base.retry();
    },
    stage,
    page: stage ? PAGE_OF[stage] : null,
    feePaise: p?.amountPaise ?? null,
    payOn: flags.pay,
    payOffWords: flags.pay ? null : PAY_OFF,
    terms,
    toTick,
    rules: toLoad(rules, (r): PayRules => ({ works: r.trade ? [r.trade] : [], withinKm: r.travelDistanceKm, shift: r.shiftPreference, payFromPaise: r.guaranteeFloorPaise, days: r.guaranteeDays, feePaise: r.amountPaise })),
    agree,
    selfie,
    askToPay,
    pay,
    scan,
    otherId,
    code,
    waitingApplications: null,
    paid: p?.state === 'confirmed' ? { amountPaise: p.amountPaise, at: p.confirmedAt, receiptUrl: p.paymentId && status?.receiptToken ? receiptUrl(apiBaseUrl(), p.paymentId, status.receiptToken) : null, daysEndAt: p.guaranteeEndsAt } : null,
    refresh: () => {
      refresh();
      void client.invalidateQueries({ queryKey: queryKeys.home(profileId) });
    },
  };
}

/** The link's one missing permission page, when `stagedPermissions` is off. */
const CONSENT_PAGE = 'consent_page';

export function stageOfApply(s: ApplyStatus | null): PayStage | null {
  if (!s) return null;
  if (s.stopped === 'under_18') return 'under_18';
  if (s.ready) return 'done';
  const paying = s.fee.state === 'confirming';
  const next = s.missing.find((step) => !(step === 'payment' && paying));
  if (next === 'permissions') return 'permission';
  if (next === 'selfie') return 'selfie';
  if (next === 'payment') return s.waitingForWork ? 'waiting_for_work' : 'pay';
  if (next === 'id_check') return s.id.withTeam ? 'id_with_team' : 'id_check';
  return 'checking';
}

/** The same steps by the signed-in person, without a link (`payToApply`, contract §30.2). The server keeps the applications and sends them itself. */
function useAppRoad(profileId: string, on: boolean, link: SeekerPay): SeekerPay {
  const api = useCustomerApi();
  const client = useQueryClient();
  const { flags } = useFlags();
  const refreshMoney = useRefreshMoney(profileId);
  const key = ['apply', profileId] as const;
  const enabled = on && profileId !== '';
  const query = useQuery({ queryKey: [...key, 'status'], queryFn: () => api.applyStatus(profileId), enabled, staleTime: 0, refetchInterval: (q) => (['pending', 'confirming'].includes(q.state.data?.fee.state ?? '') ? 15_000 : false) });
  const status = query.data ?? null;
  const stage = stageOfApply(status);
  const termsQuery = useQuery({ queryKey: [...key, 'terms'], queryFn: () => api.applyTerms(profileId), enabled: enabled && status !== null && !status.ready && !status.waitingForWork, retry: false });
  const text = useLegal('job_seeker_terms', { wanted: enabled });
  const permissions = usePermissions(enabled ? profileId : '', 'job_seeker');
  const refresh = () => {
    void client.invalidateQueries({ queryKey: key });
    void client.invalidateQueries({ queryKey: ['applications', profileId] });
    refreshMoney();
  };
  const options = { problem: stepProblem, after: refresh };
  const onLinkPage = status?.missingPermissions.includes(CONSENT_PAGE) === true;
  const wantedNames = new Set(status?.missingPermissions ?? []);
  const rows = (permissions.data ?? []).filter((p) => wantedNames.has(p.id));

  const agreeHere = useAct(async (ids: string[]) => {
    if (rows.length === 0 || rows.some((p) => !ids.includes(p.id))) throw new Error('a needed tick is missing');
    for (const p of rows) await permissions.give(p.id);
  }, options);
  const askToPay = useAct(async () => {
    const terms = termsQuery.data;
    if (!terms) throw new Error('the terms are not read yet');
    await api.askFee(profileId, terms.document.textHash);
    await client.invalidateQueries({ queryKey: [...key, 'status'] });
  }, options);
  const pay = usePayRequest(status?.fee.payPageToken ?? null, { profileId, payOn: flags.pay && status?.fee.paymentsOn === true });
  const payOn = flags.pay && status?.fee.paymentsOn !== false;
  const payments = usePayments(enabled && status?.fee.state === 'paid' ? profileId : '');
  const fee = payments.data?.paid.find((p) => p.kind === 'job_seeker_fee') ?? null;

  return {
    ...toLoad(query, (s): PayFacts => ({ feePaise: s.fee.amountPaise, again: s.fee.again, lastId: s.id.lastResult === 'none' ? null : s.id.lastResult, anotherId: s.id.anotherIdRequested }), { ready: enabled }),
    stage,
    page: stage ? PAGE_OF[stage] : null,
    feePaise: status?.fee.amountPaise ?? null,
    payOn,
    payOffWords: payOn ? null : PAY_OFF,
    terms: text,
    toTick: onLinkPage ? link.toTick : rows.map((p) => ({ purpose: p.id, required: true, title: p.title, description: p.what })),
    rules: toLoad(termsQuery, (r): PayRules => ({ ...r.offer, feePaise: r.amountPaise })),
    agree: onLinkPage ? link.agree : agreeHere,
    selfie: useAct(async (photo: PhotoFile) => void (await api.applySelfie(profileId, photo)), options),
    askToPay,
    pay,
    scan: useAct(async (qrText: string) => idResult(await api.applyAadhaarQr(profileId, qrText)), options),
    otherId: useAct(async (id: { type: OtherIdType; number: string; photo: PhotoFile }) => {
      if (!idNumberOk(id.type, id.number)) throw new Error('the number is not complete');
      await api.applyOtherId(profileId, { ...id, number: cleanId(id.number) });
    }, options),
    code: link.code,
    waitingApplications: status?.heldApplications ?? null,
    paid: status?.fee.state === 'paid' ? { amountPaise: fee?.amountPaise ?? status.fee.amountPaise, at: fee?.paidAt ?? null, receiptUrl: fee?.receiptUrl ?? null, daysEndAt: null } : null,
    refresh,
  };
}

/** From the first Apply to "application sent" (J20 to J30). Which road the server has does not show on the pages. */
export function useSeekerPay(profileId: string, { wanted = true }: { wanted?: boolean } = {}): SeekerPay {
  const { flags, ready, error } = useFlags();
  const own = flags.payToApply;
  const settled = ready || error !== null;
  const client = useQueryClient();
  const needsPage = client.getQueryData<ApplyStatus>(['apply', profileId, 'status'])?.missingPermissions.includes(CONSENT_PAGE) === true;
  const link = useLinkRoad(profileId, wanted && settled && (!own || needsPage));
  const app = useAppRoad(profileId, wanted && own, link);
  if (own) return app;
  return settled ? link : { ...link, loading: wanted };
}
