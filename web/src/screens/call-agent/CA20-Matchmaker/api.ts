import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../../lib/api/client';

/**
 * The matchmaker console's data (owner decision 12 Dec 2026): GET /call-work/matchmaker and the result routes.
 * Phones arrive as the last 4 digits and there is no rupee figure in any list: rows carry ages and counts only.
 */
export interface ChaseTask {
  taskId: string;
  code: string;
  assignedStaffId: string | null;
  nextCallAt: string;
  note: string | null;
}

interface PersonRow {
  businessId: string;
  businessCode: string;
  businessName: string;
  ownerPhoneMasked: string;
  candidateName: string;
  candidateCode: string;
}

export interface InterviewTodayRow extends PersonRow {
  interviewId: string;
  interviewCode: string;
  jobTitle: string;
  slotStartsAt: string;
  slotEndsAt: string;
  state: 'upcoming' | 'in_progress' | 'over';
}

export interface WaitingResultRow extends PersonRow {
  interviewId: string;
  interviewCode: string;
  jobTitle: string;
  slotEndsAt: string;
  hoursSinceSlot: number;
  ageDays: number;
  chaseFrom: string;
  chaseDue: boolean;
  /** offered_yes, offered_no or no_answer: how the candidate answered "Were you offered the job?". */
  candidateAnswer: string;
  resultLinkSentAt: string | null;
  task: ChaseTask | null;
}

export interface FeeUnpaidRow extends PersonRow {
  placementId: string;
  placementCode: string;
  selectedAt: string;
  hoursSinceSelected: number;
  ageDays: number;
  pastWindow: boolean;
  linkLastSentAt: string | null;
  task: ChaseTask | null;
}

export interface MatchmakerCounts {
  interviewsToday: number;
  resultsWaiting: { count: number; chaseDueCount: number; oldestDays: number };
  feeUnpaid: { count: number; pastWindowCount: number; oldestDays: number };
}

export interface MatchmakerLists {
  now: string;
  lane: string | null;
  interviewsToday: InterviewTodayRow[];
  waitingForResult: WaitingResultRow[];
  feeUnpaid: FeeUnpaidRow[];
  counts: MatchmakerCounts;
}

export const matchmakerKeys = { lists: ['call-work', 'matchmaker'] as const };

export function useMatchmaker() {
  return useQuery({ queryKey: matchmakerKeys.lists, queryFn: () => api.get<MatchmakerLists>('/call-work/matchmaker'), refetchInterval: 60_000 });
}

/** What the agent fills in to record a result. Salary is the monthly salary the owner agreed, in paise (a job salary). */
export interface StaffResultInput {
  decision: 'selected' | 'not_selected' | 'candidate_no_show';
  salaryPaise?: number;
  joiningDate?: string;
  reason?: string;
  /** 21 Dec 2026: selected below the legal minimum wage needs this (the owner was told). */
  ownerToldMinimumWage?: boolean;
}

export interface StaffResultOtpAnswer {
  otpRequestId: string;
  sentToLast4: string;
  /** The whole number the code went to ("98765 43210"); older servers leave it out. */
  sentToPhone?: string | null;
  contactName: string | null;
  contactRole: string | null;
}

export interface StaffResultAnswer {
  interviewId: string;
  decision: string;
  source: string;
  placementCode: string | null;
  paymentLinkSent: boolean;
}

export function useSendResultCode(interviewId: string) {
  return useMutation({
    mutationFn: (input: StaffResultInput & { otpRequestId?: string }) =>
      api.post<StaffResultOtpAnswer>(`/interviews/${encodeURIComponent(interviewId)}/staff-result/otp`, input),
  });
}

export function useRecordResult(interviewId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: StaffResultInput & { otpRequestId?: string; code?: string; note?: string }) =>
      api.post<StaffResultAnswer>(`/interviews/${encodeURIComponent(interviewId)}/staff-result`, input),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['call-work'] }),
  });
}

export function useMarkChasing() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { taskId: string; note?: string; nextCallAt?: string }) =>
      api.post(`/call-work/matchmaker/chases/${encodeURIComponent(v.taskId)}/mark`, { note: v.note, nextCallAt: v.nextCallAt }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: matchmakerKeys.lists }),
  });
}
