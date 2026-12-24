import { clipChatLine, NOTE_LINE_MAX, requestNote, stageWords } from './call-request.rules';
import { compareWorkItems, KIND_RANK, WorkItem } from '../screens-call-agent/work-queue';

const item = (kind: WorkItem['kind'], dueAt: string, over: Partial<WorkItem> = {}): WorkItem => ({
  key: `${kind}:${dueAt}`, kind, category: 'callbacks', subjectType: 'job_seeker', subjectId: kind, code: null, name: kind, maskedPhone: null, trade: null,
  dueAt, priority: false, daysLeft: null, guaranteeDay: null, guaranteeDays: null, detail: {}, call: { purpose: 'general', relatedType: null, relatedId: null },
  callable: true, lockedReason: null, ...over,
});

describe('call request rules', () => {
  it('keeps the first 200 characters of the last chat line, white space flattened', () => {
    const line = `  call   me\nplease ${'a'.repeat(400)}`;
    const clipped = clipChatLine(line);
    expect(clipped.length).toBe(NOTE_LINE_MAX);
    expect(clipped.startsWith('call me please')).toBe(true);
    expect(clipChatLine(null)).toBe('');
  });

  it('the note says who asked and the line', () => {
    expect(requestNote('Asha Rao', 'call me')).toBe('Asked by Asha Rao. Last chat line: "call me"');
    expect(requestNote('Asha Rao', '')).toBe('Asked by Asha Rao.');
  });

  it('stage words say registered / paid and carry no money', () => {
    expect(stageWords(null)).toBe('New person, not registered');
    expect(stageWords({ type: 'job_seeker', paid: true })).toBe('Registered and paid');
    expect(stageWords({ type: 'job_seeker', paid: false, status: 'active' })).toBe('Registered, not paid');
    expect(stageWords({ type: 'job_seeker', paid: false, status: 'consented' })).toBe('Registration not finished');
    expect(stageWords({ type: 'business' })).toBe('Business registered');
  });

  it('a call request outranks callbacks, missed calls and every other kind; only the refund-priority window goes before it', () => {
    for (const [kind, rank] of Object.entries(KIND_RANK)) if (kind !== 'chat_request') expect(KIND_RANK.chat_request).toBeLessThan(rank);
    const request = item('chat_request', '2026-12-22T10:00:00Z');
    const callback = item('callback', '2026-12-22T08:00:00Z');
    const missed = item('missed_call', '2026-12-22T07:00:00Z');
    expect([callback, missed, request].sort(compareWorkItems)[0]).toBe(request);
    const refund = item('close_to_refund', '2026-12-22T09:00:00Z', { priority: true, daysLeft: 2 });
    expect([request, refund].sort(compareWorkItems)[0]).toBe(refund);
  });
});
