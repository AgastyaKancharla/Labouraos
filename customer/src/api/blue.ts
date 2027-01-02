import { File } from 'expo-file-system';
import type { AadhaarQrResult, OtherIdType, PhotoFile } from '@/verify/types';
import type { ApiClient } from './client';
import { toSuitableJobs, type SuitableJob } from './interest';

/**
 * The routes of the new app (src/modules/app-blue, contract §30). Each group has its own flag in GET /config and answers 404
 * FEATURE_OFF while it is off: 30.2 `payToApply`, 30.3 `blurredPhotos`, 30.4 `stagedPermissions`, 30.5 `appTerms`, 30.6 `appCalls`,
 * 30.7 `appRequests`, 30.8 with `jobsAndPeople`.
 */

// ------------------------------------------------------------ 30.2 before and after applying

export type ApplyStep = 'permissions' | 'selfie' | 'payment' | 'id_check';
export interface ApplyStatus {
  ready: boolean;
  /** In the server's order. */
  missing: ApplyStep[];
  /** Names of §30.4, or `consent_page`: the permission step of the person's link. */
  missingPermissions: string[];
  fee: { state: 'free' | 'paid' | 'confirming' | 'pending' | 'due'; amountPaise: number; /** Paying again to come back. */ again: boolean; payPageToken: string | null; paymentsOn: boolean };
  id: { selfie: boolean; passed: boolean; lastResult: string; withTeam: boolean; anotherIdRequested: boolean };
  stopped: string | null;
  waitingForWork: boolean;
  heldApplications: number;
}
/** What is agreed to before the fee: this person's own "suitable offer", and which text. */
export interface ApplyTerms {
  amountPaise: number;
  offer: { works: string[]; withinKm: number | null; shift: string | null; payFromPaise: number | null; days: number };
  document: { key: string; version: string; textHash: string };
}
export interface AskedFee { amountPaise: number; payPageToken: string | null; state: 'pending' | 'confirming' }

export type ApplicationStage = 'held' | 'sent' | 'accepted' | 'booked' | 'result';
export type ApplicationJob = Pick<SuitableJob, 'trade' | 'roleTitle' | 'businessKind' | 'area' | 'distanceKm' | 'salaryMinPaise' | 'salaryMaxPaise' | 'shift' | 'workingHours' | 'weeklyOff' | 'extras'>;
export interface ApplicationRow {
  jobId: string;
  /** Null: the job's card is not there any more. */
  job: ApplicationJob | null;
  stage: ApplicationStage;
  /** With `result`: selected, not_selected, no_show, not_taken, you_said_no, not_now, job_closed. */
  result: string | null;
  invited: boolean;
  appliedAt: string | null;
  acceptedAt: string | null;
  startsAt: string | null;
  /** The same id as `matches[].meeting.id`. */
  meetingId: string | null;
  canTakeBack: boolean;
}
export interface ApplicationsAnswer {
  applications: ApplicationRow[];
  /** Jobs whose business accepted, the best paid first. */
  compare: string[];
  invites: { jobId: string; job: ApplicationJob | null; invitedAt: string | null }[];
  /** Kept applications that could not go in the end: work_not_added or job_gone. */
  notSent: { jobId: string; job: ApplicationJob | null; why: string | null }[];
}

// ------------------------------------------------------------ 30.3 photo, 30.4 permissions, 30.5 texts

export interface MyPhoto { hasPhoto: boolean; photoUrl: string | null; /** What a business sees before it pays. */ photoBlurredUrl: string | null }

export type PermissionName = 'account' | 'profile' | 'id_check' | 'calls' | 'offers';
export interface PermissionText { title: string; uses: string; why: string; language: string; /** Sent back with the answer: what is kept is what was on the screen. */ textHash: string }
export interface StagedPermission extends PermissionText {
  permission: PermissionName;
  moment: 'start' | 'profile_ready' | 'before_payment' | 'first_call' | 'settings';
  /** A no changes nothing else. */
  freeChoice: boolean;
  given: boolean;
  givenAt: string | null;
  /** Yes or no was said before: not asked again by itself. */
  answered: boolean;
}
export interface StagedPermissions { canChange: boolean; permissions: StagedPermission[] }
export interface AccountPermission { given: boolean; givenAt: string | null; jobSeeker: PermissionText; business: PermissionText }

export type AppLegalKey = 'app_data_notice' | 'app_job_seeker_terms' | 'app_business_agreement';
export interface AppLegalText {
  key: AppLegalKey;
  version: string;
  /** Not approved by a lawyer yet. */
  draft: boolean;
  language: string;
  title: string;
  summary: string[];
  sections: { number: string; title: string; html: string }[];
  hash: string;
  /** Places in the text that are not filled yet. */
  openPlaces: string[];
}
export interface AppLegalStatus { key: AppLegalKey; currentVersion: string; acceptedVersion: string | null; acceptedAt: string | null; needed: boolean; copyUrl: string | null }

// ------------------------------------------------------------ 30.6 calls, 30.7 requests

/** joined_call: Laboura rings both. team_calls_both: our team gets a call to make to both; never say "Calling…". */
export type CallWay = 'joined_call' | 'team_calls_both';
export interface CallState { canCall: boolean; way: CallWay }
export interface CallPlaced { way: CallWay; placed: boolean; recorded: boolean }

export interface ComplaintView {
  id: string;
  number: string;
  topic: string | null;
  text: string;
  state: 'sent' | 'checking' | 'waiting_for_you' | 'answered' | 'solved';
  sentAt: string;
  checkingSince: string | null;
  answeredAt: string | null;
  answerBy: string | null;
  canAdd: boolean;
  canSaySolved: boolean;
  canSayNotSolved: boolean;
}
export interface ComplaintsAnswer { topics: { topic: string; label: string; urgent: boolean }[]; complaints: ComplaintView[] }

export interface MoneyBackView {
  state: 'not_due' | 'can_ask' | 'asked' | 'checking' | 'sent' | 'not_owed';
  canAsk: boolean;
  why: 'no_offer' | 'id_not_checked' | null;
  amountPaise: number;
  guaranteeEndsAt: string | null;
  askedAt: string | null;
  sentAt: string | null;
  reference: string | null;
  sentTo: { type: 'upi' | 'bank'; masked: string; activeFrom: string | null } | null;
}

// ------------------------------------------------------------ 30.8 all jobs

export interface OpenJob extends SuitableJob { category: string | null; /** False: the work is not on the profile, so applying needs it added first. */ mine: boolean; held: boolean; about?: string | null }
export interface OpenJobsQuery { q?: string; work?: readonly string[]; area?: string; maxKm?: number; minPayPaise?: number; shift?: 'day' | 'night'; extras?: readonly string[]; sort?: 'match' | 'nearest' | 'pay' | 'newest'; page?: number }
export interface OpenJobsPage {
  page: number;
  pageSize: number;
  total: number;
  /** All open jobs, without the filters. */
  open: number;
  waiting: string | null;
  jobs: OpenJob[];
  works: { trade: string; category: string | null; jobs: number }[];
  areas: { area: string; jobs: number }[];
}
export interface JobBusiness {
  kind: string | null;
  area: string | null;
  distanceKm: number | null;
  /** Only when Laboura's own check of the shop passed. */
  checked: boolean;
  checks: { realPlace: boolean; ownerNumber: boolean } | null;
  staffBand: string | null;
  jobsHere: OpenJob[];
}
/** Counts only, for the sign-up. The keys of `withinKm` are 2, 5, 10 and 20. */
export interface JobsSummary {
  jobs: number;
  withinKm: Record<string, number> | null;
  works: { trade: string; category: string | null; jobs: number; withinKm: Record<string, number> | null; pays: { paise: number; jobs: number }[] }[];
}

export interface BlueApi {
  applyStatus(profileId: string): Promise<ApplyStatus>;
  applyTerms(profileId: string): Promise<ApplyTerms>;
  askFee(profileId: string, textHash: string): Promise<AskedFee>;
  applySelfie(profileId: string, photo: PhotoFile): Promise<ApplyStatus>;
  applyAadhaarQr(profileId: string, qrText: string): Promise<AadhaarQrResult>;
  applyOtherId(profileId: string, id: { type: OtherIdType; number: string; photo: PhotoFile }): Promise<void>;
  applications(profileId: string): Promise<ApplicationsAnswer>;
  takeBackApplication(profileId: string, jobId: string): Promise<void>;
  myPhoto(profileId: string): Promise<MyPhoto>;
  setMyPhoto(profileId: string, photo: PhotoFile | null): Promise<MyPhoto>;
  accountPermission(language: string): Promise<AccountPermission>;
  setAccountPermission(given: boolean, textHash: string, language: string): Promise<AccountPermission>;
  stagedPermissions(profileId: string, language: string): Promise<StagedPermissions>;
  setStagedPermission(profileId: string, permission: PermissionName, given: boolean, textHash: string, language: string): Promise<StagedPermissions>;
  appLegalText(key: AppLegalKey): Promise<AppLegalText>;
  appLegalStatus(profileId: string): Promise<AppLegalStatus>;
  /** Two ticks: keep people's details safe; read and agree. The name on it is the one the server holds. */
  signAppAgreement(profileId: string, textHash: string): Promise<void>;
  callState(profileId: string, meetingId: string): Promise<CallState>;
  callOther(profileId: string, meetingId: string): Promise<CallPlaced>;
  complaints(profileId: string): Promise<ComplaintsAnswer>;
  complain(profileId: string, topic: string, text: string): Promise<ComplaintView>;
  sayOnComplaint(profileId: string, complaintId: string, says: 'more' | 'not_solved' | 'solved', text?: string): Promise<ComplaintView>;
  moneyBack(profileId: string): Promise<MoneyBackView>;
  askMoneyBack(profileId: string): Promise<MoneyBackView>;
  notMe(profileId: string): Promise<{ alreadyAsked: boolean }>;
  /** "The person came to work": our team still confirms it with both. */
  sayJoined(profileId: string, placementId: string, joinedOn: string): Promise<{ saidJoinedOn: string | null; confirmed: boolean }>;
  openJobs(profileId: string, query: OpenJobsQuery): Promise<OpenJobsPage>;
  openJob(profileId: string, jobId: string): Promise<OpenJob>;
  jobBusiness(profileId: string, jobId: string): Promise<JobBusiness>;
  jobsSummary(at: { latitude: number; longitude: number } | null): Promise<JobsSummary>;
}
export const BLUE_CALLS: readonly (keyof BlueApi)[] = [
  'applyStatus', 'applyTerms', 'askFee', 'applySelfie', 'applyAadhaarQr', 'applyOtherId', 'applications', 'takeBackApplication', 'myPhoto', 'setMyPhoto', 'accountPermission', 'setAccountPermission', 'stagedPermissions', 'setStagedPermission',
  'appLegalText', 'appLegalStatus', 'signAppAgreement', 'callState', 'callOther', 'complaints', 'complain', 'sayOnComplaint', 'moneyBack', 'askMoneyBack', 'notMe', 'sayJoined', 'openJobs', 'openJob', 'jobBusiness', 'jobsSummary',
];

// ------------------------------------------------------------ live

/** One open job: the same reading as the list of suitable jobs, so nothing else can slip through. */
export function toOpenJob(raw: unknown): OpenJob[] {
  const [job] = toSuitableJobs({ waiting: null, jobs: [raw] }, 1).jobs;
  const r = (raw ?? {}) as { category?: unknown; mine?: unknown; held?: unknown; about?: unknown };
  return job ? [{ ...job, category: typeof r.category === 'string' ? r.category : null, mine: r.mine === true, held: r.held === true, about: typeof r.about === 'string' ? r.about : null }] : [];
}
const rows = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

export function liveBlueApi({ api, profilePath }: { api: ApiClient; profilePath: (profileId: string) => string }): BlueApi {
  const enc = encodeURIComponent;
  const upload = <T>(path: string, photo: PhotoFile, fields: Record<string, string> = {}): Promise<T> => {
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) form.append(key, value);
    form.append('photo', { name: photo.name, type: photo.type, bytes: () => new File(photo.uri).bytes() } as unknown as Blob);
    return api.request<T>(path, { method: 'POST', form, timeoutMs: 60_000 });
  };
  const LIVE = { captureSource: 'live_camera' };
  const meeting = (p: string, id: string) => `${profilePath(p)}/meetings/${enc(id)}/call`;
  const one = (raw: unknown): OpenJob => {
    const [job] = toOpenJob(raw);
    if (!job) throw new Error('not a job');
    return job;
  };
  return {
    applyStatus: (p) => api.get(`${profilePath(p)}/apply-status`),
    applyTerms: (p) => api.get(`${profilePath(p)}/apply-terms`),
    askFee: (p, textHash) => api.post(`${profilePath(p)}/apply-fee`, { acceptTerms: true, textHash }),
    applySelfie: (p, photo) => upload(`${profilePath(p)}/id-check/selfie`, photo, LIVE),
    applyAadhaarQr: (p, qrText) => api.post(`${profilePath(p)}/id-check/aadhaar-qr`, { qrText }),
    applyOtherId: async (p, id) => {
      // It works once and for 2 minutes, so a fresh one is asked for every try.
      const { captureNonce } = await api.post<{ captureNonce: string }>(`${profilePath(p)}/id-check/other-id/capture-nonce`);
      await upload(`${profilePath(p)}/id-check/other-id`, id.photo, { ...LIVE, idType: id.type, idNumber: id.number, captureNonce });
    },
    applications: (p) => api.get(`${profilePath(p)}/applications`),
    takeBackApplication: async (p, jobId) => void (await api.delete(`${profilePath(p)}/applications/${enc(jobId)}`)),
    myPhoto: (p) => api.get(`${profilePath(p)}/photo`),
    setMyPhoto: (p, photo) => (photo ? upload(`${profilePath(p)}/photo`, photo) : api.delete(`${profilePath(p)}/photo`)),
    accountPermission: (lang) => api.get('/me/app-permissions/account', { query: { lang } }),
    setAccountPermission: (given, textHash, lang) => api.post('/me/app-permissions/account', { given, textHash }, { query: { lang } }),
    stagedPermissions: (p, lang) => api.get(`${profilePath(p)}/app-permissions`, { query: { lang } }),
    setStagedPermission: (p, name, given, textHash, lang) => api.post(`${profilePath(p)}/app-permissions/${enc(name)}`, { given, textHash }, { query: { lang } }),
    appLegalText: (key) => api.get(`/app-legal/${enc(key)}`, { auth: false }),
    appLegalStatus: (p) => api.get(`${profilePath(p)}/app-legal`),
    signAppAgreement: async (p, textHash) => void (await api.post(`${profilePath(p)}/app-legal/agreement`, { keepDetailsSafe: true, agree: true, textHash })),
    callState: (p, id) => api.get(meeting(p, id)),
    callOther: (p, id) => api.post(meeting(p, id)),
    complaints: (p) => api.get(`${profilePath(p)}/complaints`),
    complain: (p, topic, text) => api.post(`${profilePath(p)}/complaints`, { topic, text }),
    sayOnComplaint: (p, id, says, text) => api.post(`${profilePath(p)}/complaints/${enc(id)}/say`, { says, ...(text ? { text } : {}) }),
    moneyBack: (p) => api.get(`${profilePath(p)}/money-back`),
    askMoneyBack: (p) => api.post(`${profilePath(p)}/money-back`),
    notMe: (p) => api.post(`${profilePath(p)}/not-me`),
    sayJoined: (p, placementId, joinedOn) => api.post(`${profilePath(p)}/workers/${enc(placementId)}/joined`, { joinedOn }),
    openJobs: async (p, q) => {
      const w = await api.get<Omit<OpenJobsPage, 'jobs'> & { jobs?: unknown }>(`${profilePath(p)}/open-jobs`, {
        query: { q: q.q, work: q.work?.join(','), area: q.area, maxKm: q.maxKm, minPayPaise: q.minPayPaise, shift: q.shift, extras: q.extras?.join(','), sort: q.sort, page: q.page },
      });
      return { ...w, jobs: rows(w.jobs).flatMap(toOpenJob) };
    },
    openJob: async (p, jobId) => one(await api.get(`${profilePath(p)}/open-jobs/${enc(jobId)}`)),
    jobBusiness: async (p, jobId) => {
      const w = await api.get<Omit<JobBusiness, 'jobsHere'> & { jobsHere?: unknown }>(`${profilePath(p)}/open-jobs/${enc(jobId)}/business`);
      return { ...w, jobsHere: rows(w.jobsHere).flatMap(toOpenJob) };
    },
    // The place goes in the body, never in the address.
    jobsSummary: (at) => api.post('/me/open-jobs/summary', at ? { latitude: at.latitude, longitude: at.longitude } : {}),
  };
}

/** The pretend server has none of these, unless a scenario says so (mockScenarios.ts). */
export function mockBlueApi(off: () => never): BlueApi {
  return Object.fromEntries(BLUE_CALLS.map((name) => [name, async () => off()])) as unknown as BlueApi;
}
