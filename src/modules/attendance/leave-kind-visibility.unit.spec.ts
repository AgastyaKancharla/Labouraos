import { leaveKindOf, LEAVE_KINDS } from './leave.service';
import {
  MENSTRUAL_LEAVE_KIND,
  PAID_OTHER_LEAVE_KIND,
  canSeeMenstrualLeave,
  shownLeaveKind,
  shownLeaveReason,
} from './leave-kind-visibility';

const HER = { id: 'her', role: 'call_agent' };
const OWNER_ID = 'her';

describe('menstrual leave is only named to her, the CEO and HR', () => {
  it('shows "menstrual" to the person, the CEO and HR', () => {
    expect(shownLeaveKind('menstrual', HER, OWNER_ID)).toBe('menstrual');
    expect(shownLeaveKind('menstrual', { id: 'c', role: 'ceo' }, OWNER_ID)).toBe('menstrual');
    expect(shownLeaveKind('menstrual', { id: 'h', role: 'hr' }, OWNER_ID)).toBe('menstrual');
  });

  it('shows "paid_other" to every other role and to nobody in particular', () => {
    for (const role of ['team_lead', 'manager', 'finance', 'call_agent', 'field_agent', 'quality_auditor']) {
      expect(shownLeaveKind('menstrual', { id: 'someone-else', role }, OWNER_ID)).toBe(PAID_OTHER_LEAVE_KIND);
    }
    // Another call agent is not her, even with the same role.
    expect(shownLeaveKind('menstrual', { id: 'other', role: 'call_agent' }, OWNER_ID)).toBe(PAID_OTHER_LEAVE_KIND);
    // Forgetting the viewer hides it, never shows it.
    expect(shownLeaveKind('menstrual', undefined, OWNER_ID)).toBe(PAID_OTHER_LEAVE_KIND);
    expect(shownLeaveKind('menstrual', null, null)).toBe(PAID_OTHER_LEAVE_KIND);
  });

  it('leaves every other kind (and no kind) as it is', () => {
    const viewer = { id: 'tl', role: 'team_lead' };
    expect(shownLeaveKind('casual', viewer, OWNER_ID)).toBe('casual');
    expect(shownLeaveKind('emergency', viewer, OWNER_ID)).toBe('emergency');
    expect(shownLeaveKind(null, viewer, OWNER_ID)).toBeNull();
  });

  it('hides the fixed request text the same way', () => {
    const tl = { id: 'tl', role: 'team_lead' };
    expect(shownLeaveReason('menstrual', 'Menstrual leave', tl, OWNER_ID)).toBe('Paid leave');
    expect(shownLeaveReason('menstrual', 'Menstrual leave', HER, OWNER_ID)).toBe('Menstrual leave');
    expect(shownLeaveReason('paid_other', 'Paid leave', { id: 'c', role: 'ceo' }, OWNER_ID)).toBe('Paid leave');
    expect(shownLeaveReason('casual', 'Bank work', tl, OWNER_ID)).toBe('Bank work');
  });

  it('canSeeMenstrualLeave needs an owner id for the person herself', () => {
    expect(canSeeMenstrualLeave({ id: 'x', role: 'call_agent' }, undefined)).toBe(false);
    expect(canSeeMenstrualLeave({ id: 'x', role: 'call_agent' }, 'x')).toBe(true);
  });
});

describe('leaveKindOf', () => {
  it('knows every leave kind, menstrual included', () => {
    expect([...LEAVE_KINDS]).toEqual(['casual', 'emergency', MENSTRUAL_LEAVE_KIND]);
    for (const kind of LEAVE_KINDS) expect(leaveKindOf(kind)).toBe(kind);
  });

  it('refuses an unknown kind instead of reading it as casual', () => {
    for (const bad of ['paid_other', 'sick', '', null, undefined, 3]) {
      expect(() => leaveKindOf(bad)).toThrow(/Unknown leave kind/);
    }
  });
});
