import { APPEAL_WINDOW_DAYS, HEARING_NOTICE_DAYS, SHOW_CAUSE_REPLY_DAYS, addDays } from './hr-case-limits';
import { FlowCase, appealDeadline, canAppeal, canClose, canDecide, canDecideAppeal, canReply, canSetHearing, openSteps } from './discipline-flow';

const T0 = new Date('2026-12-28T04:00:00.000Z');
const base = (over: Partial<FlowCase> = {}): FlowCase => ({ status: 'show_cause', replyAt: null, replyDueAt: addDays(T0, SHOW_CAUSE_REPLY_DAYS), hearingAt: null, decision: null, decidedAt: null, ...over });

describe('discipline flow (limits come from hr-case-limits.ts)', () => {
  it('takes a reply only while the show cause is open', () => {
    expect(canReply(base())).toBe(true);
    for (const status of ['replied', 'hearing_set', 'decided', 'appealed', 'closed']) expect(canReply(base({ status }))).toBe(false);
  });

  it('sets a hearing only after the reply, or once the reply date has passed with none', () => {
    expect(canSetHearing(base(), T0)).toBe(false);
    expect(canSetHearing(base(), addDays(T0, SHOW_CAUSE_REPLY_DAYS - 1))).toBe(false);
    expect(canSetHearing(base(), addDays(T0, SHOW_CAUSE_REPLY_DAYS))).toBe(true);
    expect(canSetHearing(base({ status: 'replied', replyAt: T0 }), T0)).toBe(true);
    expect(canSetHearing(base({ status: 'decided' }), addDays(T0, 30))).toBe(false);
  });

  it('lets a hearing be moved only until it is held', () => {
    const hearingAt = addDays(T0, 10);
    const c = base({ status: 'hearing_set', hearingAt });
    expect(canSetHearing(c, addDays(T0, 9))).toBe(true);
    expect(canSetHearing(c, hearingAt)).toBe(false);
  });

  it('decides only once the hearing has been held', () => {
    const hearingAt = addDays(T0, HEARING_NOTICE_DAYS);
    const c = base({ status: 'hearing_set', hearingAt });
    expect(canDecide(c, new Date(hearingAt.getTime() - 1))).toBe(false);
    expect(canDecide(c, hearingAt)).toBe(true);
    expect(canDecide(base({ status: 'replied' }), addDays(T0, 99))).toBe(false);
  });

  it('allows an appeal against a real decision, inside the window to the millisecond', () => {
    const decidedAt = T0;
    const c = base({ status: 'decided', decision: 'warning', decidedAt });
    expect(canAppeal(c, appealDeadline(decidedAt))).toBe(true);
    expect(canAppeal(c, new Date(appealDeadline(decidedAt).getTime() + 1))).toBe(false);
    expect(appealDeadline(decidedAt).getTime()).toBe(addDays(decidedAt, APPEAL_WINDOW_DAYS).getTime());
    expect(canAppeal(base({ status: 'decided', decision: 'no_action', decidedAt }), T0)).toBe(false);
    expect(canAppeal(base({ status: 'appealed', decision: 'warning', decidedAt }), T0)).toBe(false);
  });

  it('decides an appeal only when one is open, and closes a decided case only after the window', () => {
    expect(canDecideAppeal(base({ status: 'appealed' }))).toBe(true);
    expect(canDecideAppeal(base({ status: 'decided' }))).toBe(false);
    const c = base({ status: 'decided', decision: 'final_warning', decidedAt: T0 });
    expect(canClose(c, appealDeadline(T0))).toBe(false);
    expect(canClose(c, new Date(appealDeadline(T0).getTime() + 1))).toBe(true);
    expect(canClose(base({ status: 'closed' }), addDays(T0, 90))).toBe(false);
  });

  it('lists the open steps for the screen', () => {
    expect(openSteps(base(), T0)).toEqual(['reply']);
    expect(openSteps(base(), addDays(T0, SHOW_CAUSE_REPLY_DAYS))).toEqual(['reply', 'hearing']);
    expect(openSteps(base({ status: 'replied', replyAt: T0 }), T0)).toEqual(['hearing']);
    expect(openSteps(base({ status: 'closed' }), T0)).toEqual([]);
  });
});
