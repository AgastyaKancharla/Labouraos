import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { isApiError } from '@/api/errors';
import type { errorText } from '@/api/errorText';
import { queryKeys } from '@/api/queryClient';
import type { HitReason, JobSeekerHome, Journey, JourneyEntry, JourneyKind, OfferReply } from '@/api/types';
import { countdown } from '@/lib/countdown';
import { rupees } from '@/lib/money';
import { t2, t2Join } from '../i18n';
import { formatDayIst, formatTimeIst } from '../i18n/format';
import type { Tone } from '../ui';
import { plainError, useMyJobSeeker } from './jobSeekerForm';

/**
 * What the connected "Interview offers", "Interview" and "My jobs" screens share: the job seeker's
 * journey as Laboura's server answers it (GET …/journey), the yes / no to an offer (POST …/reply) and
 * plain English words for each step. The rules are the old app's (src/screens/Jobs): a business is
 * named only from a booked interview on, a "no" the server counts as a warning is asked again before
 * it is sent, and nothing is shown that the server did not send.
 */

type T = Parameters<typeof errorText>[0];

// ------------------------------------------------------------------ words

/** "Mon 28 Dec, 11:00 AM" (India time, 12-hour). */
export const whenIst = (iso: string): string => `${formatDayIst(iso)}, ${formatTimeIst(iso)}`;

/** "₹17,000 – ₹19,000 a month" (or one amount); null when the server sent no salary. */
export function salaryWords(e: Pick<JourneyEntry, 'salaryMinPaise' | 'salaryMaxPaise' | 'salaryPeriod'>): string | null {
  const low = e.salaryMinPaise || e.salaryMaxPaise;
  const high = e.salaryMaxPaise || e.salaryMinPaise;
  if (!low || !high) return null;
  const amount = low === high ? rupees(low) : `${rupees(low)} – ${rupees(high)}`;
  return t2(e.salaryPeriod === 'daily' ? '{amount} a day' : '{amount} a month', { amount });
}

/** "Walk-in" or "Phone call"; null when the server does not say. */
export function interviewKind(e: Pick<JourneyEntry, 'interviewType'>): string | null {
  return e.interviewType === 'phone' ? t2('Phone call') : e.interviewType === 'in_person' ? t2('Walk-in') : null;
}

/** "in 20 min", "in 3 hours", "in 2 days" until a time; null once it has passed. */
export function leftWords(iso: string | null, now: number): string | null {
  const left = countdown(iso, now);
  if (!left) return null;
  const n = left.params.count;
  if (left.key === 'time.inMinutes') return t2('in {n} min', { n });
  if (left.key === 'time.inHours') return n === 1 ? t2('in 1 hour') : t2('in {n} hours', { n });
  return t2('in {n} days', { n });
}

const BEFORE_BOOKING: readonly JourneyKind[] = ['shared', 'offer', 'offer_declined', 'offer_no_reply'];

/** The business's name, only from a booked interview on (the server's rule, kept here as well). */
export function businessOf(e: Pick<JourneyEntry, 'kind' | 'businessName'>): string | null {
  if (BEFORE_BOOKING.includes(e.kind)) return null;
  return e.businessName && e.businessName.trim() ? e.businessName.trim() : null;
}

/** The business's address, only from a booked interview on. */
export function addressOf(e: Pick<JourneyEntry, 'kind' | 'address'>): string | null {
  if (BEFORE_BOOKING.includes(e.kind)) return null;
  return e.address && e.address.trim() ? e.address.trim() : null;
}

/** Google Maps directions to a booked interview, from the pin or the address the server sent; else null. */
export function directionsUrl(e: JourneyEntry): string | null {
  if (e.kind !== 'interview_booked' || e.interviewType === 'phone') return null;
  if (e.latitude !== null && e.longitude !== null) return `https://www.google.com/maps/dir/?api=1&destination=${e.latitude},${e.longitude}`;
  const address = addressOf(e);
  return address ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}` : null;
}

/** One line for a step of the journey. */
export function titleOf(e: JourneyEntry): string {
  const job = e.trade ? t2(e.trade) : t2('a job');
  const area = e.area;
  const business = businessOf(e);
  // Each step has its own two sentences: with the business's name, and with the work when there is no name yet.
  const said = (at: string, forJob: string) => (business ? t2(at, { business }) : t2(forJob, { job }));
  switch (e.kind) {
    case 'shared':
      return area ? t2('Your profile was sent to a business for {job} in {area}', { job, area }) : t2('Your profile was sent to a business for {job}', { job });
    case 'offer':
      return area ? t2('Interview offer: {job} in {area}', { job, area }) : t2('Interview offer: {job}', { job });
    case 'offer_declined':
      return t2('You said no to an offer for {job}', { job });
    case 'offer_no_reply':
      return t2('You did not reply in time to an offer for {job}', { job });
    case 'interview_booked':
      return said('Interview booked at {business}', 'Interview booked for {job}');
    case 'interview_done':
      if (e.result === 'selected') return said('Selected at {business}', 'Selected for {job}');
      if (e.result === 'not_selected') return said('Not selected at {business}', 'Not selected for {job}');
      return said('You went to the interview at {business}', 'You went to the interview for {job}');
    case 'interview_missed':
      return said('You did not go to the interview at {business}', 'You did not go to the interview for {job}');
    case 'interview_cancelled':
      return said('The interview at {business} was cancelled', 'The interview for {job} was cancelled');
    case 'interview_rescheduled':
      return said('The interview at {business} moved to a new time', 'The interview for {job} moved to a new time');
    case 'joined':
      return said('You joined {business}', 'You joined a job: {job}');
  }
}

/** The status word of a step and its colour. */
export function statusOf(e: JourneyEntry): { label: string; tone: Tone } {
  switch (e.kind) {
    case 'shared':
      return { label: 'Profile sent', tone: 'grey' };
    case 'offer':
      return e.canReply ? { label: 'Waiting for your answer', tone: 'orange' } : { label: 'Offer', tone: 'amber' };
    case 'offer_declined':
      return { label: 'You said no', tone: 'grey' };
    case 'offer_no_reply':
      return { label: 'No reply', tone: 'grey' };
    case 'interview_booked':
      return { label: 'Interview booked', tone: 'blue' };
    case 'interview_done':
      return e.result === 'selected' ? { label: 'Selected', tone: 'green' } : e.result === 'not_selected' ? { label: 'Not selected', tone: 'grey' } : { label: 'Interview done', tone: 'grey' };
    case 'interview_missed':
      return { label: 'Missed', tone: 'red' };
    case 'interview_cancelled':
      return { label: 'Cancelled', tone: 'grey' };
    case 'interview_rescheduled':
      return { label: 'New time', tone: 'amber' };
    case 'joined':
      return { label: 'Joined', tone: 'green' };
  }
}

/** Why a warning was given, as the server records it. */
export const WARNING_WORDS: Record<HitReason, string> = {
  no_pickup: 'Calls not answered all day',
  offer_declined: 'Said no to a suitable offer',
  offer_no_reply: 'Did not reply to an offer in time',
  interview_no_show: 'Did not go to an interview',
};

// ------------------------------------------------------------------ picking from the journey

/** Offers still open for a yes or no. */
export function openOffers(journey: Journey): JourneyEntry[] {
  return journey.entries.filter((e) => e.kind === 'offer' && e.canReply);
}

const time = (iso: string | null): number => (iso ? Date.parse(iso) || 0 : 0);

/** Booked interviews still ahead (or started in the last 3 hours), the next one first. */
export function upcomingInterviews(journey: Journey, now: number): JourneyEntry[] {
  return journey.entries
    .filter((e) => e.kind === 'interview_booked' && e.startsAt !== null && time(e.startsAt) > now - 3 * 3_600_000)
    .sort((a, b) => time(a.startsAt) - time(b.startsAt));
}

/** Every step, newest first. */
export function newestFirst(entries: readonly JourneyEntry[]): JourneyEntry[] {
  return [...entries].sort((a, b) => time(b.at) - time(a.at));
}

// ------------------------------------------------------------------ before offers can come

export interface Waiting {
  title: string;
  body: string;
}

/** The sign-up steps the server still waits for, in the order it asks for them. */
export function stepsLeft(home: JobSeekerHome): string[] {
  const s = home.steps;
  const left: string[] = [];
  if (s.profile !== 'done') left.push('your details');
  if (s.consent !== 'done') left.push('permission');
  if (s.selfie !== 'done') left.push('photo');
  if (s.payment !== 'done') left.push(home.payment.status === 'confirming' ? 'fee (being confirmed)' : 'fee');
  if (s.idCheck !== 'done') left.push('ID check');
  return left;
}

/**
 * Why no interview offer can come yet, from the server's own Home answer; null when nothing is missing
 * (or Home could not be read). `payOn`: the fee can be paid in this app now; else it says that it cannot yet.
 */
export function waitingOf(home: JobSeekerHome | null, payOn = false, feeWithInterview = false): Waiting | null {
  if (!home) return null;
  if (home.guarantee.status === 'deactivated') {
    return {
      title: 'Your profile is paused',
      body: t2Join([t2('After {n} warnings interview offers stop. To start again, talk to Laboura from Help.', { n: home.guarantee.maxHits }), payOn ? null : "Laboura's team will tell you how to pay the fee."], ' '),
    };
  }
  // Paid interviews on: looking and Interested wait for nothing, so no list of steps stands in the way.
  if (feeWithInterview) return null;
  const left = stepsLeft(home);
  if (left.length === 0) return null;
  const pay = home.steps.payment !== 'done' && home.payment.status === 'not_paid' ? (payOn ? 'The fee is under Me, My payments.' : "Laboura's team will tell you how to pay the fee.") : null;
  const s = home.steps;
  const here = s.consent !== 'done' || s.selfie !== 'done' || s.idCheck !== 'done' ? 'Go to Home to do your permission, photo and ID check.' : 'Talk to Laboura from Help and our team will tell you the next step.';
  return {
    title: 'Interviews start after your sign-up is complete',
    body: t2Join([t2('Still to do: {things}.', { things: t2Join(left) }), here, pay], ' '),
  };
}

// ------------------------------------------------------------------ the journey of the signed-in job seeker

export interface MyJourney {
  profileId: string;
  /** The server's answer; null until it has come. */
  data: Journey | null;
  /** The server's Home answer (for the sign-up steps); null when it has not come or could not be read. */
  home: JobSeekerHome | null;
  /** Home has answered (or failed): an empty list may now say why it is empty. */
  homeSettled: boolean;
  /** Home says the guarantee is running now: Laboura's team is looking for a job for him. */
  running: boolean;
  loading: boolean;
  /** The account or the journey could not be loaded. */
  error: unknown;
  retry: () => void;
}

/** The signed-in job seeker's journey. With no job seeker profile (or signed out) they go to the start. */
export function useMyJourney(): MyJourney {
  const api = useCustomerApi();
  const me = useMyJobSeeker();
  // Asked again each time a screen opens: an offer has a time limit, so an old answer is not enough.
  const profileId = me.profile?.id ?? '';
  const journey = useQuery({ queryKey: queryKeys.journey(profileId), queryFn: () => api.journey(profileId), enabled: profileId !== '', refetchOnMount: 'always' });
  const home = useQuery({ queryKey: queryKeys.home(profileId), queryFn: () => api.home(profileId), enabled: profileId !== '' });
  const loading = me.loading || (profileId !== '' && journey.isLoading);
  const failed = !loading && (me.error !== null || journey.isError);
  return {
    profileId,
    data: journey.data ?? null,
    home: home.data && home.data.kind === 'job_seeker' ? home.data : null,
    homeSettled: profileId !== '' && !home.isLoading,
    running: home.data?.kind === 'job_seeker' && home.data.guarantee.status === 'running',
    loading,
    error: failed ? (me.error ?? journey.error) : null,
    retry: () => (me.error !== null ? me.retry() : void journey.refetch()),
  };
}

// ------------------------------------------------------------------ yes / no to an offer

/** The server's "saying no counts as a warning" answer: which warning it would be, out of how many. */
export interface WarningAsk {
  now: number;
  max: number;
}

/** The body of a "no": the reason only when one was picked, `confirmHit` only after the warning was shown. */
export function noBody(reason: string | null, confirmHit: boolean): OfferReply {
  return { answer: 'no', ...(reason ? { reason } : {}), ...(confirmHit ? { confirmHit: true } : {}) };
}

/**
 * What a "no" to this offer costs, as the old app says it: the warning's number from the server, and the
 * refund it ends. The amount is named only when Home says the fee was paid (or is being confirmed).
 */
export function warningBody(ask: WarningAsk, home: JobSeekerHome | null): string {
  const count = { now: ask.now, max: ask.max };
  if (!home) return t2('This offer matches what you asked for. Saying no makes it warning {now} of {max} and ends your refund.', count);
  if (home.payment.status === 'not_paid') return t2('This offer matches what you asked for. Saying no makes it warning {now} of {max}.', count);
  return t2('This offer matches what you asked for. Saying no makes it warning {now} of {max} and ends your {amount} refund.', { ...count, amount: rupees(home.payment.amountPaise) });
}

interface OfferAnswerOptions {
  /** The answer was saved. */
  onDone?: (answer: 'yes' | 'no') => void;
  /** The server says this offer is no longer waiting for an answer. */
  onGone?: () => void;
}

/**
 * Yes / No to an offer, by the old app's rules (`useOfferReply`): the answer is sent as it is; when the
 * server answers 409 CONFIRM_HIT nothing was saved, the warning is shown with the server's count, and
 * only "Say no anyway" sends it again with `confirmHit`. The server answers the journey after.
 */
export function useOfferAnswer(profileId: string, interviewId: string | null, options: OfferAnswerOptions = {}) {
  const api = useCustomerApi();
  const client = useQueryClient();
  const { onDone, onGone } = options;
  const [warning, setWarning] = useState<WarningAsk | null>(null);
  const reply = useMutation({
    mutationFn: (input: OfferReply): Promise<Journey> => (interviewId ? api.replyToOffer(profileId, interviewId, input) : Promise.reject(new Error('This offer has no interview to answer'))),
    onSuccess: (journey, input) => {
      client.setQueryData(queryKeys.journey(profileId), journey);
      void client.invalidateQueries({ queryKey: queryKeys.home(profileId) });
      setWarning(null);
      onDone?.(input.answer);
    },
    onError: (err) => {
      if (!isApiError(err)) return;
      if (err.code === 'CONFIRM_HIT') {
        const now = err.field<number>('hitsNow');
        const max = err.field<number>('hitsMax');
        setWarning({ now: (typeof now === 'number' ? now : 0) + 1, max: typeof max === 'number' ? max : 3 });
      } else if (err.code === 'NOT_ALLOWED') {
        setWarning(null);
        void client.invalidateQueries({ queryKey: queryKeys.journey(profileId) });
        onGone?.();
      }
    },
  });
  const asked = isApiError(reply.error) && reply.error.code === 'CONFIRM_HIT';
  return { reply, warning, clearWarning: () => setWarning(null), error: reply.error && !asked ? reply.error : null };
}

/** Plain words for a refused answer to an offer (never the server's own wording). */
export function replyError(t: T, err: unknown): string {
  if (isApiError(err) && !err.isNetworkError) {
    if (err.code === 'NOT_ALLOWED') return 'This offer is no longer waiting for an answer.';
    if (err.code === 'RECONSENT_REQUIRED') return "Laboura's terms have changed. Open Home, tap Read the new terms and say yes, then answer again.";
    if (err.code === 'UNDER_REVIEW') return 'Our team is checking your details. We will call you.';
  }
  return plainError(t, err);
}

/** Plain words for a refused "ask to change the time". */
export function timeChangeError(t: T, err: unknown): string {
  if (isApiError(err) && !err.isNetworkError && err.code === 'NOT_ALLOWED') return 'The time of this interview can no longer be changed from here. Talk to Laboura from Help.';
  return plainError(t, err);
}
