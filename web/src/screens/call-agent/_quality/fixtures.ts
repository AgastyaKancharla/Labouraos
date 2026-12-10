import type { AuditDetail, AuditRow, MyQualityList, QualitySummary, Thread } from './api';

/** Fixtures for the "My quality" screens: the shapes GET /me/quality and GET /me/quality/:id send. */
export function summary(over: Partial<QualitySummary> = {}): QualitySummary {
  return {
    passMark: 80,
    lastWeek: { from: '2026-11-30', to: '2026-12-06', count: 3, average: 82, criticalFails: 0, passMark: 80, mostMissed: [{ key: 'B3', label: 'Said the call notice', missed: 2, of: 3 }], text: 'Last week: 3 reviews, average 82 (pass 80). Most missed: B3 (Said the call notice). 0 fails.' },
    lastMonth: { from: '2026-11-01', label: '2026-11', count: 9, average: 79, criticalFails: 1, passMark: 80, mostMissed: [], text: 'Last month: 9 reviews, average 79 (pass 80). 1 fail.' },
    week: { from: '2026-12-07', average: 84, count: 3, criticalFails: 1, passMark: 80, byType: [{ auditType: 'team_lead', label: 'Team Lead audit', average: 90, count: 2 }, { auditType: 'manager', label: 'Manager spot check', average: 72, count: 1 }] },
    month: { from: '2026-12-01', label: '2026-12', average: 81, count: 5, criticalFails: 1, passMark: 80, byType: [{ auditType: 'team_lead', label: 'Team Lead audit', average: 85, count: 4 }] },
    lastWeeks: Array.from({ length: 8 }, (_, i) => ({ weekStart: `2026-10-${String(19 + i).padStart(2, '0')}`, average: i === 7 ? 84 : i % 2 ? 70 : null, count: i === 7 ? 3 : i % 2 ? 1 : 0 })),
    mostMissed: [{ key: 'A1', label: 'Greeted and said who is calling', missed: 3, of: 5 }],
    counts: { new: 1, read: 2, under_review: 0, final: 0 },
    needsAttention: 1,
    newCount: 1,
    unreadMessages: 2,
    ...over,
  };
}

export function auditRow(over: Partial<AuditRow> = {}): AuditRow {
  return {
    id: 'a1',
    callCode: 'CR-00041',
    callAt: '2026-12-08T05:30:00.000Z',
    direction: 'outbound',
    with: 'Suresh',
    score: 88,
    criticalFail: false,
    band: 'good',
    auditType: 'team_lead',
    auditLabel: 'Team Lead audit',
    by: { name: 'Ravi Shankar', role: 'team_lead' },
    status: 'read',
    acknowledged: false,
    needsAcknowledge: false,
    unreadMessages: 0,
    isRecheck: false,
    sharedAt: '2026-12-08T07:00:00.000Z',
    createdAt: '2026-12-08T07:00:00.000Z',
    reviewOpenUntil: '2026-12-10T07:00:00.000Z',
    ...over,
  };
}

export function list(audits: AuditRow[] = [auditRow()], over: Partial<MyQualityList> = {}): MyQualityList {
  return { summary: summary(), page: 1, pageSize: 50, total: audits.length, audits, ...over };
}

export function thread(over: Partial<Thread> = {}): Thread {
  return { auditId: 'a1', open: true, canPost: true, openUntil: '2026-12-15T07:00:00.000Z', heldOpenByReview: false, unread: 0, messages: [], ...over };
}

export function detail(over: Partial<AuditDetail['audit']> = {}, extra: Partial<AuditDetail> = {}): AuditDetail {
  return {
    form: {
      passMark: 80,
      groups: [{ key: 'A', label: 'Opening', points: 20 }, { key: 'B', label: 'Listening', points: 80 }],
      questions: [
        { key: 'A1', group: 'A', label: 'Greeted and said who is calling', help: '', points: 10, partlyAllowed: true },
        { key: 'A2', group: 'A', label: 'Said the call is recorded', help: '', points: 10, partlyAllowed: false },
        { key: 'B1', group: 'B', label: 'Listened without interrupting', help: '', points: 80, partlyAllowed: true },
      ],
      criticalItems: [{ key: 'X2', label: 'Promise beyond the terms', help: '' }],
    },
    audit: {
      id: 'a1',
      callId: 'call-1',
      score: 88,
      band: 'good',
      criticalFail: false,
      formVersion: 2,
      answers: { A1: 'partly', A2: 'yes', B1: 'yes' },
      groups: [{ key: 'A', label: 'Opening', points: 20, earned: 15, possible: 20 }, { key: 'B', label: 'Listening', points: 80, earned: 80, possible: 80 }],
      oldChecks: null,
      criticalFails: [],
      whatWentWell: 'Calm and clear.',
      whatToDoDifferently: 'Say your name first.',
      coachingAction: 'one_to_one',
      followUpOn: null,
      by: { name: 'Ravi Shankar', role: 'team_lead' },
      auditType: 'team_lead',
      auditLabel: 'Team Lead audit',
      isRecheck: false,
      status: 'read',
      needsAcknowledge: false,
      acknowledgedAt: null,
      sharedAt: '2026-12-08T07:00:00.000Z',
      createdAt: '2026-12-08T07:00:00.000Z',
      revision: 1,
      originalScore: null,
      revisions: [{ revision: 1, score: 88, source: 'edit', at: '2026-12-08T07:00:00.000Z' }],
      reviewOpenUntil: '2026-12-10T07:00:00.000Z',
      reviewWindowOpen: true,
      review: null,
      coachingNotes: [],
      ...over,
    },
    call: { code: 'CR-00041', at: '2026-12-08T05:30:00.000Z', direction: 'outbound', callType: 'job_seeker', with: 'Suresh', phoneLast4: '3210', durationSec: 125, outcome: 'interested', note: 'He asked about the fee', hasRecording: true, canPlay: true, noRecordingReason: null },
    thread: thread(),
    ...extra,
  };
}
