import { useQuery } from '@tanstack/react-query';
import { api } from '../../../lib/api/client';

/** The one outcome list (owner, 21 Dec 2026): names, groups and reasons come from the server, never typed here. */
export interface OutcomeOption {
  code: string;
  label: string;
  group: 'won' | 'later' | 'closed' | 'dead';
  needs: 'none' | 'date_time' | 'month' | 'reasons';
}
export interface OutcomeOptions {
  groups: Array<OutcomeOption['group']>;
  outcomes: OutcomeOption[];
  reasons: Array<{ code: string; label: string }>;
  noteMin: number;
  noteMax: number;
}
export interface OutcomePayload {
  outcome: string;
  reasons?: string[];
  note?: string;
  followUpAt?: string;
  month?: string;
  reason?: string;
}

export const outcomeKeys = {
  options: ['contact-outcomes', 'options'] as const,
  pending: ['contact-outcomes', 'pending'] as const,
  sweep: ['contact-outcomes', 'sweep'] as const,
  mine: ['contact-outcomes', 'mine'] as const,
  report: (from: string, to: string, groupBy: string) => ['contact-outcomes', 'report', from, to, groupBy] as const,
};

export function useOutcomeOptions() {
  return useQuery({ queryKey: outcomeKeys.options, queryFn: () => api.get<OutcomeOptions>('/contact-outcomes/options'), staleTime: Infinity });
}
