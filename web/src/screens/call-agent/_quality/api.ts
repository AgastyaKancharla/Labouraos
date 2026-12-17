import '../_lib/console.css';
import './quality.css';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../../lib/api/client';

/**
 * Data for "My quality" (audit feedback to agents, 9 Dec 2026): GET /me/quality (his own audits, this week and month,
 * the last 8 weeks, what he misses most, unread messages) and GET /me/quality/:auditId (one audit with the form, every
 * comment, the coaching step and the chat). Own audits only, worked out on the server. Phone numbers arrive as the
 * last 4 digits; nothing here exports and no other agent's score is ever sent.
 */
export type Band = 'excellent' | 'good' | 'needs_coaching' | 'below_standard' | 'fail';
export type AuditStatus = 'new' | 'read' | 'under_review' | 'final';
export type Answer = 'yes' | 'partly' | 'no' | 'na';

export interface TypeAverage {
  auditType: string;
  label: string;
  average: number | null;
  count: number;
}
export interface PeriodSummary {
  from: string;
  average: number | null;
  count: number;
  criticalFails: number;
  passMark: number;
  byType: TypeAverage[];
  label?: string;
}
/** Last week (Monday to Sunday) or last month, as the Monday / 1st bell tells it. `text` is the same sentence. */
export interface Digest {
  from: string;
  to?: string;
  label?: string;
  count: number;
  average: number | null;
  criticalFails: number;
  passMark: number;
  mostMissed: Array<{ key: string; label: string; missed: number; of: number }>;
  text: string;
}
export interface QualitySummary {
  passMark: number;
  lastWeek: Digest;
  lastMonth: Digest;
  week: PeriodSummary;
  month: PeriodSummary;
  lastWeeks: Array<{ weekStart: string; average: number | null; count: number }>;
  mostMissed: Array<{ key: string; label: string; missed: number; of: number }>;
  counts: Record<AuditStatus, number>;
  needsAttention: number;
  newCount: number;
  unreadMessages: number;
}
export interface AuditRow {
  id: string;
  callCode: string | null;
  callAt: string | null;
  direction: string | null;
  with: string | null;
  score: number;
  criticalFail: boolean;
  band: Band;
  auditType: string | null;
  auditLabel: string | null;
  by: { name: string; role: string } | null;
  status: AuditStatus;
  acknowledged: boolean;
  needsAcknowledge: boolean;
  unreadMessages: number;
  isRecheck: boolean;
  sharedAt: string;
  createdAt: string;
  reviewOpenUntil: string;
}
export interface MyQualityList {
  summary: QualitySummary;
  page: number;
  pageSize: number;
  total: number;
  audits: AuditRow[];
}

export interface FormQuestion {
  key: string;
  group: string;
  label: string;
  help: string;
  points: number;
  partlyAllowed: boolean;
}
export interface ThreadMessage {
  id: string;
  kind: string;
  text: string;
  by: { name: string | null; role: string };
  mine: boolean;
  at: string;
}
export interface Thread {
  auditId: string;
  open: boolean;
  canPost: boolean;
  openUntil: string;
  heldOpenByReview: boolean;
  unread: number;
  messages: ThreadMessage[];
}
export interface AuditDetail {
  form: {
    passMark: number;
    groups: Array<{ key: string; label: string; points: number }>;
    questions: FormQuestion[];
    criticalItems: Array<{ key: string; label: string; help: string }>;
  };
  audit: {
    id: string;
    callId: string;
    score: number;
    band: Band;
    criticalFail: boolean;
    formVersion: number | null;
    answers: Record<string, Answer> | null;
    groups: Array<{ key: string; label: string; points: number; earned: number; possible: number }> | null;
    oldChecks: unknown;
    criticalFails: Array<{ key: string; label: string; note: string | null }>;
    whatWentWell: string | null;
    whatToDoDifferently: string | null;
    coachingAction: string;
    followUpOn: string | null;
    by: { name: string; role: string } | null;
    auditType: string | null;
    auditLabel: string | null;
    isRecheck: boolean;
    status: AuditStatus;
    needsAcknowledge: boolean;
    acknowledgedAt: string | null;
    sharedAt: string;
    createdAt: string;
    revision: number;
    originalScore: number | null;
    revisions: Array<{ revision: number; score: number; source: string; at: string }>;
    reviewOpenUntil: string;
    reviewWindowOpen: boolean;
    review: { status: string; reason: string | null; auditorDecision: string | null; auditorReason: string | null; managerDecision: string | null; managerReason: string | null; createdAt: string } | null;
    coachingNotes: Array<{ id: string; text: string | null; by: string | null; at: string }>;
  };
  call: {
    code: string;
    at: string;
    direction: string | null;
    callType: string | null;
    with: string | null;
    phoneLast4: string | null;
    phone?: string | null;
    durationSec: number | null;
    outcome: string | null;
    note: string | null;
    hasRecording: boolean;
    canPlay: boolean;
    noRecordingReason: string | null;
  };
  thread: Thread;
}

export const qualityKeys = {
  list: (month: string, page: number) => ['me-quality', 'list', month, page] as const,
  summary: ['me-quality', 'summary'] as const,
  detail: (id: string) => ['me-quality', 'detail', id] as const,
};

export function useMyQuality(month: string, page: number) {
  return useQuery({
    queryKey: qualityKeys.list(month, page),
    queryFn: () => api.get<MyQualityList>('/me/quality', { query: { ...(month ? { month } : {}), ...(page > 1 ? { page: String(page) } : {}) } }),
  });
}

export function useQualitySummary() {
  return useQuery({
    queryKey: qualityKeys.summary,
    queryFn: async () => (await api.get<{ summary: QualitySummary }>('/me/quality', { query: { summary: '1' } })).summary,
    retry: false,
  });
}

export function useAuditDetail(id: string) {
  return useQuery({ queryKey: qualityKeys.detail(id), queryFn: () => api.get<AuditDetail>(`/me/quality/${encodeURIComponent(id)}`), enabled: Boolean(id) });
}

export const BAND_WORDS: Record<Band, string> = { excellent: 'Excellent', good: 'Good', needs_coaching: 'Needs coaching', below_standard: 'Below standard', fail: 'FAIL' };
