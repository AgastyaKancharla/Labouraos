import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import type { ComplaintsAnswer, ComplaintView } from '@/api/blue';
import { queryKeys } from '@/api/queryClient';
import { v3bQueryKeys } from '@/api/v3b';
import { asLoad, problemOf, useAct, type Act, type Load, type Problem } from './core';
import { useFlags } from './useFlags';

/** What people ask our team for, each with its own place on the server (`appRequests`, contract §30.7). `available: false`: send the same through the chat (`teamText`). */

export const COMPLAINT_LEAST = 10;
export const COMPLAINT_MOST = 500;
/** An ID, bank or phone number must not be written here; the server refuses it too. */
export const hasLongNumber = (text: string): boolean => /\d{9,}/.test(text.replace(/[\s-]/g, ''));
/** What is wrong with the words, or null. Show it only after a try to send. */
export function complaintMissing(text: string): string | null {
  const n = text.trim().length;
  if (n < COMPLAINT_LEAST) return 'Write a little more: what happened, and when.';
  if (n > COMPLAINT_MOST) return 'This is too long. Keep the most important part.';
  return hasLongNumber(text) ? 'Do not write phone, ID or bank numbers here.' : null;
}

const STATES: Readonly<Record<ComplaintView['state'], { word: string; tone: 'good' | 'warn' | 'info' }>> = {
  sent: { word: 'Sent', tone: 'info' },
  checking: { word: 'Our team looks at it', tone: 'info' },
  waiting_for_you: { word: 'We need an answer from you', tone: 'warn' },
  answered: { word: 'Answered', tone: 'good' },
  solved: { word: 'Solved', tone: 'good' },
};
export const complaintWord = (state: ComplaintView['state']) => STATES[state] ?? STATES.sent;

/** Complaints (H05, H06): the topics come from the server, `urgent` ones first. No photo can be added: the server has no place for one. */
export function useComplaints(profileId: string): Load<ComplaintsAnswer> & {
  one: (id: string | undefined) => ComplaintView | null;
  send: Act<[topic: string, text: string], ComplaintView>;
  say: Act<[id: string, says: 'more' | 'not_solved' | 'solved', text?: string], ComplaintView>;
} {
  const api = useCustomerApi();
  const client = useQueryClient();
  const { flags, ready } = useFlags();
  const on = ready ? flags.appRequests : null;
  const queryKey = ['complaints', profileId] as const;
  const load = asLoad<ComplaintsAnswer>(useQuery({ queryKey, queryFn: () => api.complaints(profileId), enabled: on === true && profileId !== '' }), { on, ready: profileId !== '' });
  const options = { words: { VALIDATION_FAILED: 'This was not accepted. Write what happened, without phone, ID or bank numbers.', LIMIT_REACHED: 'You sent many complaints today. Write more in one of them, or message us.' }, after: () => void client.invalidateQueries({ queryKey }) };
  return {
    ...load,
    one: (id) => load.data?.complaints.find((c) => c.id === id) ?? null,
    send: useAct(async (topic: string, text: string) => {
      if (!topic || complaintMissing(text)) throw new Error('not complete');
      return api.complain(profileId, topic, text.trim());
    }, options),
    say: useAct((id: string, says: 'more' | 'not_solved' | 'solved', text?: string) => api.sayOnComplaint(profileId, id, says, text?.trim()), options),
  };
}

/** "This is not my profile" (S06). Our team looks at it; nothing is changed or shown until then. */
export function useNotMe(profileId: string): { available: boolean } & Act<[], { alreadyAsked: boolean }> {
  const api = useCustomerApi();
  const { flags } = useFlags();
  return { available: flags.appRequests, ...useAct(() => api.notMe(profileId)) };
}

/** "The person came to work" (B28, B29). `joinedOn` is YYYY-MM-DD, today or earlier. Our team still confirms it with both: say so. */
export function useSayJoined(profileId: string): { available: boolean } & Act<[placementId: string, joinedOn: string], { saidJoinedOn: string | null; confirmed: boolean }> {
  const api = useCustomerApi();
  const client = useQueryClient();
  const { flags } = useFlags();
  const act = useAct((placementId: string, joinedOn: string) => api.sayJoined(profileId, placementId, joinedOn), {
    words: { VALIDATION_FAILED: 'Pick the day the person came: today or earlier.', NOT_ALLOWED: ['This cannot be told here now. Message us and we will help.', true] },
    after: () => [v3bQueryKeys.staff(profileId), queryKeys.workers(profileId), queryKeys.home(profileId)].forEach((queryKey) => void client.invalidateQueries({ queryKey })),
  });
  return { available: flags.appRequests, ...act };
}

/**
 * Calling the other side of a fixed interview through Laboura (J36, B27; `appCalls`). No number is ever shown. `way` is known before
 * the tap: `joined_call` = "We ring you, then connect you"; `team_calls_both` = "Our team calls both of you", never "Calling…".
 */
export function useCall(profileId: string, meetingId: string | undefined): { available: boolean; way: 'joined_call' | 'team_calls_both' | null; loading: boolean; error: Problem | null; call: Act<[], { way: 'joined_call' | 'team_calls_both'; placed: boolean; recorded: boolean }> } {
  const api = useCustomerApi();
  const { flags } = useFlags();
  const enabled = flags.appCalls && profileId !== '' && Boolean(meetingId);
  const query = useQuery({ queryKey: ['call', profileId, meetingId], queryFn: () => api.callState(profileId, meetingId ?? ''), enabled, retry: false });
  return {
    available: enabled && query.data?.canCall === true,
    way: query.data?.way ?? null,
    loading: enabled && query.isPending,
    error: enabled && query.isError ? problemOf(query.error) : null,
    call: useAct(() => api.callOther(profileId, meetingId ?? ''), { words: { NOT_ALLOWED: ['This call is not possible now. Message us and we will help.', true], LIMIT_REACHED: 'You called many times. Try again in an hour.' } }),
  };
}
