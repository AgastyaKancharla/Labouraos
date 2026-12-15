import { AttendanceDaysService, DayRow } from './attendance-days.service';
import { MENSTRUAL_LEAVE_KIND, PAID_OTHER_LEAVE_KIND } from './leave-kind-visibility';

/**
 * Unit check for the Codex P1 finding on PR #429 (field-agent fixes): maskRow()
 * masked DayRow.leaveKind but not the nested DayRow.approvedLeaveNotApplied.kind,
 * so a Team Lead or Manager could see "menstrual" through that field even though
 * every other path hides it. No DB/Nest bootstrap needed: maskRow is pure.
 */
describe('AttendanceDaysService.maskRow — approvedLeaveNotApplied masking', () => {
  const service = Object.create(AttendanceDaysService.prototype) as AttendanceDaysService;
  const ownerId = 'staff-1';
  const teamLeadViewer = { id: 'tl-1', role: 'team_lead' };
  const ceoViewer = { id: 'ceo-1', role: 'ceo' };

  function baseRow(overrides: Partial<DayRow>): DayRow {
    return {
      date: '2026-12-10',
      dayType: 'absent',
      leaveKind: null,
      leaveHalf: null,
      approvedLeaveNotApplied: null,
      ...overrides,
    } as DayRow;
  }

  it('masks a menstrual kind inside approvedLeaveNotApplied for a Team Lead', () => {
    const row = baseRow({
      approvedLeaveNotApplied: { leaveRequestId: 'lr-1', kind: MENSTRUAL_LEAVE_KIND },
    });
    const masked = service.maskRow(row, teamLeadViewer, ownerId);
    expect(masked.approvedLeaveNotApplied?.kind).toBe(PAID_OTHER_LEAVE_KIND);
    expect(masked.approvedLeaveNotApplied?.leaveRequestId).toBe('lr-1');
  });

  it('leaves the real kind visible to the CEO', () => {
    const row = baseRow({
      approvedLeaveNotApplied: { leaveRequestId: 'lr-2', kind: MENSTRUAL_LEAVE_KIND },
    });
    const masked = service.maskRow(row, ceoViewer, ownerId);
    expect(masked.approvedLeaveNotApplied?.kind).toBe(MENSTRUAL_LEAVE_KIND);
  });

  it('leaves the real kind visible to the owner herself', () => {
    const row = baseRow({
      approvedLeaveNotApplied: { leaveRequestId: 'lr-3', kind: MENSTRUAL_LEAVE_KIND },
    });
    const masked = service.maskRow(row, { id: ownerId, role: 'call_agent' }, ownerId);
    expect(masked.approvedLeaveNotApplied?.kind).toBe(MENSTRUAL_LEAVE_KIND);
  });

  it('is a no-op (same object) when there is nothing to mask', () => {
    const row = baseRow({ approvedLeaveNotApplied: { leaveRequestId: 'lr-4', kind: 'casual' } });
    const masked = service.maskRow(row, teamLeadViewer, ownerId);
    expect(masked).toBe(row);
  });

  it('is a no-op when approvedLeaveNotApplied is null', () => {
    const row = baseRow({});
    const masked = service.maskRow(row, teamLeadViewer, ownerId);
    expect(masked).toBe(row);
  });

  it('does not mutate the original row', () => {
    const row = baseRow({
      approvedLeaveNotApplied: { leaveRequestId: 'lr-5', kind: MENSTRUAL_LEAVE_KIND },
    });
    service.maskRow(row, teamLeadViewer, ownerId);
    expect(row.approvedLeaveNotApplied?.kind).toBe(MENSTRUAL_LEAVE_KIND);
  });
});
