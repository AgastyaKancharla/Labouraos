import { APPEAL_WINDOW_DAYS, addDays } from './hr-case-limits';

export type DisciplineStatus = 'show_cause' | 'replied' | 'hearing_set' | 'decided' | 'appealed' | 'closed';

/** The part of a case the step rules read. */
export interface FlowCase {
  status: string;
  replyAt: Date | null;
  replyDueAt: Date;
  hearingAt: Date | null;
  decision: string | null;
  decidedAt: Date | null;
}

export type FlowStep = 'reply' | 'hearing' | 'decision' | 'appeal' | 'appeal_decision' | 'close';

export const appealDeadline = (decidedAt: Date): Date => addDays(decidedAt, APPEAL_WINDOW_DAYS);

/** A reply can be recorded while the show cause is open (a late reply is still recorded; the screen shows it as late). */
export const canReply = (c: FlowCase): boolean => c.status === 'show_cause';

/** A hearing is set only after the reply, or once the reply date has passed with no reply. It can be moved until it is held. */
export function canSetHearing(c: FlowCase, now: Date): boolean {
  if (c.status === 'replied') return true;
  if (c.status === 'show_cause') return now.getTime() >= c.replyDueAt.getTime();
  if (c.status === 'hearing_set') return c.hearingAt !== null && now.getTime() < c.hearingAt.getTime();
  return false;
}

/** A decision only after a hearing has been held (its time has come). */
export const canDecide = (c: FlowCase, now: Date): boolean => c.status === 'hearing_set' && c.hearingAt !== null && now.getTime() >= c.hearingAt.getTime();

/** An appeal only against a decision that did something, and inside the window. */
export function canAppeal(c: FlowCase, now: Date): boolean {
  return c.status === 'decided' && c.decision !== null && c.decision !== 'no_action' && c.decidedAt !== null && now.getTime() <= appealDeadline(c.decidedAt).getTime();
}

export const canDecideAppeal = (c: FlowCase): boolean => c.status === 'appealed';

/** Closing by hand: a decided case once the appeal window is over. (No action closes at once; an appeal decision closes by itself.) */
export const canClose = (c: FlowCase, now: Date): boolean => c.status === 'decided' && c.decidedAt !== null && now.getTime() > appealDeadline(c.decidedAt).getTime();

/** The steps open right now, for the screen. The server checks the same rule again on every step. */
export function openSteps(c: FlowCase, now: Date): FlowStep[] {
  const out: FlowStep[] = [];
  if (canReply(c)) out.push('reply');
  if (canSetHearing(c, now)) out.push('hearing');
  if (canDecide(c, now)) out.push('decision');
  if (canAppeal(c, now)) out.push('appeal');
  if (canDecideAppeal(c)) out.push('appeal_decision');
  if (canClose(c, now)) out.push('close');
  return out;
}
