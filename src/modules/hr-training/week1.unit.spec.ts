import { SEED_COURSES, WEEK1, eligibleAudit, eligibleVisit, isTrainingStartDay, trainingEndsOn, AuditFacts, VisitFacts } from './week1';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const since = new Date('2026-12-14T00:00:00.000Z');
const audit = (over: Partial<AuditFacts> = {}): AuditFacts => ({ staffId: 'agent', scoredByStaffId: 'tl', createdAt: new Date('2026-12-15T05:00:00Z'), formVersion: 2, score: 85, criticalFails: [], ...over });
const visit = (over: Partial<VisitFacts> = {}): VisitFacts => ({ staffId: 'agent', visitedAt: new Date('2026-12-15T05:00:00Z'), boardPhotoPath: 'p.jpg', proofAt: new Date(), outcomeRecordedAt: new Date(), gpsSuspect: false, geofenceFlag: false, businessId: 'b1', ...over });

describe('week-1 certification rules', () => {
  it('configures the two tracks and four seed courses', () => {
    expect(WEEK1.call_agent).toMatchObject({ trainingDays: 3, evidence: { kind: 'audits', count: 3 } });
    expect(WEEK1.field_agent).toMatchObject({ trainingDays: 2, evidence: { kind: 'visits', count: 2 } });
    expect(SEED_COURSES.map((c) => c.key).sort()).toEqual(['ca_week1_classroom', 'ca_week1_quiz', 'fa_week1_quiz', 'fa_week1_ride_along']);
    expect(SEED_COURSES.filter((c) => c.kind === 'skill').every((c) => c.passMarkPercent === 80)).toBe(true);
    expect(SEED_COURSES.filter((c) => c.kind === 'orientation').every((c) => c.passMarkPercent === null)).toBe(true);
  });

  it('training end skips Sunday and holidays', () => {
    const cal = { weeklyOffDays: [0], holidays: new Set(['2026-12-25']) };
    // Thursday 24 Dec start, 3 days: 24 (day 1), 25 is a holiday, 26 (day 2), Sunday 27 off, 28 (day 3).
    expect(trainingEndsOn(d('2026-12-24'), 3, cal).toISOString().slice(0, 10)).toBe('2026-12-28');
    expect(trainingEndsOn(d('2026-12-14'), 3, cal).toISOString().slice(0, 10)).toBe('2026-12-16');
    expect(trainingEndsOn(d('2026-12-14'), 1, cal).toISOString().slice(0, 10)).toBe('2026-12-14');
  });

  it('a start on Sunday or a holiday is not day one: the full working days still follow (Codex #403)', () => {
    const cal = { weeklyOffDays: [0], holidays: new Set(['2026-12-25']) };
    expect(isTrainingStartDay(d('2026-12-13'), cal)).toBe(false); // Sunday
    expect(isTrainingStartDay(d('2026-12-25'), cal)).toBe(false); // holiday
    expect(isTrainingStartDay(d('2026-12-14'), cal)).toBe(true);
    // Sunday 13 Dec, 3 days: 14, 15, 16 (not 13, 14, 15).
    expect(trainingEndsOn(d('2026-12-13'), 3, cal).toISOString().slice(0, 10)).toBe('2026-12-16');
    // Holiday Friday 25 Dec, 2 days: Saturday 26 and Monday 28 (Sunday off).
    expect(trainingEndsOn(d('2026-12-25'), 2, cal).toISOString().slice(0, 10)).toBe('2026-12-28');
  });

  it('counts only a passing audit by someone else, on the agent\'s own call, after the start, with no critical fail', () => {
    expect(eligibleAudit(audit(), 'agent', since)).toBe(true);
    expect(eligibleAudit(audit({ scoredByStaffId: 'agent' }), 'agent', since)).toBe(false);
    expect(eligibleAudit(audit({ staffId: 'other' }), 'agent', since)).toBe(false);
    expect(eligibleAudit(audit({ createdAt: new Date('2026-12-13T05:00:00Z') }), 'agent', since)).toBe(false);
    expect(eligibleAudit(audit({ formVersion: null }), 'agent', since)).toBe(false);
    expect(eligibleAudit(audit({ score: 79 }), 'agent', since)).toBe(false);
    expect(eligibleAudit(audit({ score: 80 }), 'agent', since)).toBe(true);
    expect(eligibleAudit(audit({ criticalFails: ['X1'] }), 'agent', since)).toBe(false);
  });

  it('counts only a complete, unflagged visit of his own after the start', () => {
    expect(eligibleVisit(visit(), 'agent', since)).toBe(true);
    expect(eligibleVisit(visit({ staffId: 'other' }), 'agent', since)).toBe(false);
    expect(eligibleVisit(visit({ boardPhotoPath: null }), 'agent', since)).toBe(false);
    expect(eligibleVisit(visit({ proofAt: null }), 'agent', since)).toBe(false);
    expect(eligibleVisit(visit({ outcomeRecordedAt: null }), 'agent', since)).toBe(false);
    expect(eligibleVisit(visit({ gpsSuspect: true }), 'agent', since)).toBe(false);
    expect(eligibleVisit(visit({ geofenceFlag: true }), 'agent', since)).toBe(false);
    expect(eligibleVisit(visit({ visitedAt: new Date('2026-12-13T05:00:00Z') }), 'agent', since)).toBe(false);
  });
});
