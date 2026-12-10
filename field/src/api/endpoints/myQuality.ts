import type { ApiClient } from '../client';

/**
 * "My call reviews" (audit feedback to agents, 9 Dec 2026, read only on the phone): the audits of the field agent's own
 * calls, with the score and the comments. GET /me/quality and GET /me/quality/:id (own audits only; another person's is
 * 404) and GET /calls/:id/recording (his own audited call, a short-lived link). Asking for a review and the chat are on
 * the web console.
 */
export type ReviewBand = 'excellent' | 'good' | 'needs_coaching' | 'below_standard' | 'fail';

export interface MyReviewRow {
  id: string;
  callCode: string | null;
  callAt: string | null;
  with: string | null;
  score: number;
  criticalFail: boolean;
  band: ReviewBand;
  auditLabel: string | null;
  by: { name: string; role: string } | null;
  status: 'new' | 'read' | 'under_review' | 'final';
  needsAcknowledge: boolean;
}

export interface MyReviews {
  summary: { lastWeek: { text: string; count: number }; lastMonth: { text: string; count: number }; newCount: number };
  total: number;
  audits: MyReviewRow[];
}

export interface MyReview {
  audit: {
    id: string;
    callId: string;
    score: number;
    band: ReviewBand;
    criticalFail: boolean;
    criticalFails: { key: string; label: string; note: string | null }[];
    whatWentWell: string | null;
    whatToDoDifferently: string | null;
    by: { name: string; role: string } | null;
    auditLabel: string | null;
    needsAcknowledge: boolean;
    acknowledgedAt: string | null;
    sharedAt: string;
  };
  call: { code: string | null; at: string | null; with: string | null; hasRecording: boolean; canPlay: boolean };
}

export const myQualityApi = (api: ApiClient) => ({
  list: () => api.get<MyReviews>('/me/quality'),
  one: (id: string) => api.get<MyReview>(`/me/quality/${encodeURIComponent(id)}`),
  /** "I have read this" (needed after a critical fail). Needs signal. */
  acknowledge: (id: string) => api.post<{ acknowledgedAt: string }>(`/me/quality/${encodeURIComponent(id)}/acknowledge`),
  recording: (callId: string) => api.get<{ url: string }>(`/calls/${encodeURIComponent(callId)}/recording`),
});
