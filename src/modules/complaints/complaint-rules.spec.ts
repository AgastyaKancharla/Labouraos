import {
  ackOverdue, canReopenNow, deadlines, escalationLevel, isOverdue, resolveWithinHours, routeComplaint,
} from './complaint-rules';

const T0 = new Date('2026-12-10T05:00:00Z');
const hours = (n: number) => new Date(T0.getTime() + n * 3_600_000);

describe('complaint rules', () => {
  it('routes by who complained and what about', () => {
    expect(routeComplaint('job_seeker', 'refund')).toBe('team_lead');
    expect(routeComplaint('job_seeker', 'agent_behaviour')).toBe('team_lead');
    expect(routeComplaint('business', 'candidate_quality')).toBe('team_lead');
    expect(routeComplaint('business', 'invoice')).toBe('finance');
    expect(routeComplaint('partner', 'payout')).toBe('finance');
    expect(routeComplaint('partner', 'other')).toBe('finance');
    expect(routeComplaint('staff', 'staff_grievance')).toBe('hr');
    expect(routeComplaint('job_seeker', 'staff_grievance')).toBe('hr');
    for (const category of ['money_taken', 'fraud', 'harassment', 'privacy']) {
      expect(routeComplaint('job_seeker', category)).toBe('ceo');
      expect(routeComplaint('staff', category)).toBe('ceo');
    }
  });

  it('gives 24 hours to acknowledge and 7 days to resolve; money 48 hours; fraud the same day', () => {
    expect(deadlines('candidate_quality', T0)).toEqual({ ackDueAt: hours(24), dueAt: hours(168) });
    expect(resolveWithinHours('refund')).toBe(48);
    expect(resolveWithinHours('payout')).toBe(48);
    expect(resolveWithinHours('fraud')).toBe(12);
    expect(deadlines('fraud', T0).ackDueAt).toEqual(hours(4));
  });

  it('escalates to the Manager at 48 hours and the CEO at 5 days, off the clock; never once resolved', () => {
    const row = { status: 'in_progress', createdAt: T0, reopenCount: 0, lastReopenedAt: null };
    expect(escalationLevel(row, hours(47))).toBe(0);
    expect(escalationLevel(row, hours(48))).toBe(1);
    expect(escalationLevel(row, hours(119))).toBe(1);
    expect(escalationLevel(row, hours(120))).toBe(2);
    expect(escalationLevel({ ...row, status: 'resolved' }, hours(500))).toBe(0);
    expect(escalationLevel({ ...row, status: 'closed' }, hours(500))).toBe(0);
  });

  it('counts a reopened complaint from the reopening, and sends one reopened twice to the CEO', () => {
    const reopened = { status: 'reopened', createdAt: T0, reopenCount: 1, lastReopenedAt: hours(200) };
    expect(escalationLevel(reopened, hours(210))).toBe(0);
    expect(escalationLevel(reopened, hours(250))).toBe(1);
    expect(escalationLevel({ ...reopened, reopenCount: 2 }, hours(201))).toBe(2);
  });

  it('is overdue only while open and past the resolve time; the acknowledgement has its own clock', () => {
    const row = { status: 'new', dueAt: hours(48), ackDueAt: hours(24), acknowledgedAt: null };
    expect(isOverdue(row, hours(49))).toBe(true);
    expect(isOverdue({ ...row, status: 'resolved' }, hours(49))).toBe(false);
    expect(ackOverdue(row, hours(25))).toBe(true);
    expect(ackOverdue({ ...row, acknowledgedAt: hours(2) }, hours(25))).toBe(false);
  });

  it('can be reopened for 7 days after it was resolved, not before it is resolved', () => {
    expect(canReopenNow({ status: 'resolved', resolvedAt: T0 }, hours(24 * 7))).toBe(true);
    expect(canReopenNow({ status: 'closed', resolvedAt: T0 }, hours(24 * 7 + 1))).toBe(false);
    expect(canReopenNow({ status: 'in_progress', resolvedAt: null }, hours(1))).toBe(false);
  });
});
