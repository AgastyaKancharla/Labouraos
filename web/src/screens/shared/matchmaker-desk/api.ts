import { useQuery } from '@tanstack/react-query';
import { api } from '../../../lib/api/client';
import type { BusinessDesk, BusinessRow, CallQuestions, CloseToRefund, DeskSummary, InterviewRow, InterviewTab, NoShowRow, SideBySide, WorkPeople, WorkRow } from './types';

/** Every desk query starts with 'matches', so a booking or a saved answer refreshes the whole desk. */
export const deskKeys = {
  all: ['matches'] as const,
  summary: (from: string, to: string) => ['matches', 'desk', 'summary', from, to] as const,
  byWork: ['matches', 'desk', 'by-work'] as const,
  people: (tradeKey: string) => ['matches', 'desk', 'by-work', tradeKey] as const,
  sideBySide: ['matches', 'desk', 'side-by-side'] as const,
  byBusiness: ['matches', 'desk', 'by-business'] as const,
  business: (id: string) => ['matches', 'desk', 'by-business', id] as const,
  interviews: (tab: InterviewTab) => ['matches', 'desk', 'interviews', tab] as const,
  refund: ['matches', 'desk', 'close-to-refund'] as const,
};

export const useSummary = (from: string, to: string) =>
  useQuery({ queryKey: deskKeys.summary(from, to), queryFn: () => api.get<DeskSummary>('/matches/desk/summary', { query: { from, to } }) });
export const useByWork = () => useQuery({ queryKey: deskKeys.byWork, queryFn: () => api.get<{ rows: WorkRow[] }>('/matches/desk/by-work') });
export const fetchPeople = (tradeKey: string) => api.get<WorkPeople>(`/matches/desk/by-work/${encodeURIComponent(tradeKey)}/people`);
export const useWorkPeople = (tradeKey: string | null) =>
  useQuery({ queryKey: deskKeys.people(tradeKey ?? ''), queryFn: () => fetchPeople(tradeKey!), enabled: Boolean(tradeKey) });
export const useSideBySide = () => useQuery({ queryKey: deskKeys.sideBySide, queryFn: () => api.get<SideBySide>('/matches/desk/side-by-side') });
export const useByBusiness = () => useQuery({ queryKey: deskKeys.byBusiness, queryFn: () => api.get<{ rows: BusinessRow[] }>('/matches/desk/by-business') });
export const fetchBusiness = (id: string) => api.get<BusinessDesk>(`/matches/desk/by-business/${encodeURIComponent(id)}`);
export const useBusinessDesk = (id: string | null) =>
  useQuery({ queryKey: deskKeys.business(id ?? ''), queryFn: () => fetchBusiness(id!), enabled: Boolean(id) });
export const useInterviews = <T extends InterviewRow | NoShowRow = InterviewRow>(tab: InterviewTab) =>
  useQuery({ queryKey: deskKeys.interviews(tab), queryFn: () => api.get<{ tab: InterviewTab; rows: T[] }>('/matches/desk/interviews', { query: { tab } }) });
export const useCloseToRefund = () => useQuery({ queryKey: deskKeys.refund, queryFn: () => api.get<CloseToRefund>('/matches/desk/close-to-refund') });
export const fetchCallQuestions = (callRecordId: string) => api.get<CallQuestions>(`/matchmaking/call-questions/${encodeURIComponent(callRecordId)}`);
